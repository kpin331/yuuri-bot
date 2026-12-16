import { getCommandPrefix } from "../../../lib/config.js";
import {
  getWaDisplayName,
  getWaRegistration,
  isDatabaseReady,
  upsertWaRegistration,
  type WaRegistration,
} from "../../../lib/db.js";
import { isLidJid, jidDigits } from "../identity.js";
import { replyTo, sendText } from "../reply.js";
import type { IncomingMessage, WaCommand } from "../types.js";

export const DAFTAR_SESSION_TTL_MS = 2 * 60 * 1000;

export const GENDER_PROMPT = "Pilih gender:\n1. Pria\n2. Wanita\n3. Custom\n\nBalas dengan angka 1, 2, atau 3.";
export const CUSTOM_GENDER_PROMPT = "Tulis gender kamu:";
export const AGE_PROMPT = "Masukkan umur kamu (angka 1-120):";

export type DaftarStage = "gender" | "custom-gender" | "age";

export interface DaftarSession {
  key: string;
  chatId: string;
  userId: string;
  stage: DaftarStage;
  gender?: string;
  createdAt: number;
}

export class DaftarSessionStore {
  private readonly sessions = new Map<string, DaftarSession>();

  constructor(
    private readonly ttlMs: number = DAFTAR_SESSION_TTL_MS,
    private readonly now: () => number = Date.now,
  ) {}

  private key(chatId: string, userId: string): string {
    return `${chatId}:${userId}`;
  }

  create(input: { chatId: string; userId: string; stage: DaftarStage }): DaftarSession {
    const session: DaftarSession = {
      key: this.key(input.chatId, input.userId),
      chatId: input.chatId,
      userId: input.userId,
      stage: input.stage,
      createdAt: this.now(),
    };
    this.sessions.set(session.key, session);
    return session;
  }

  get(chatId: string, userId: string): DaftarSession | null {
    const key = this.key(chatId, userId);
    const session = this.sessions.get(key);
    if (!session) return null;
    if (this.now() - session.createdAt >= this.ttlMs) {
      this.sessions.delete(key);
      return null;
    }
    return session;
  }

  delete(chatId: string, userId: string): void {
    this.sessions.delete(this.key(chatId, userId));
  }

  clear(): void {
    this.sessions.clear();
  }
}

export const daftarStore = new DaftarSessionStore();

function parseGenderChoice(text: string): "Pria" | "Wanita" | "custom" | null {
  const value = text.trim().toLowerCase();
  if (value === "1" || value === "pria") return "Pria";
  if (value === "2" || value === "wanita") return "Wanita";
  if (value === "3" || value === "custom") return "custom";
  return null;
}

function registrationSummary(registration: WaRegistration): string {
  return [
    "Kamu sudah terdaftar.",
    "",
    `nama: ${registration.displayName ?? "-"}`,
    `umur: ${registration.age}`,
    `gender: ${registration.gender}`,
  ].join("\n");
}

function mentionFor(message: IncomingMessage): { token: string; jid: string } {
  const digits = jidDigits(message.senderJid) ?? message.phone ?? jidDigits(message.userId);
  const token = digits ?? message.userId.replace(/^lid:/, "");
  if (isLidJid(message.senderJid) && digits) {
    return { token, jid: `${digits}@lid` };
  }
  if (digits) {
    return { token, jid: `${digits}@s.whatsapp.net` };
  }
  return { token, jid: message.senderJid };
}

async function completeRegistration(message: IncomingMessage, session: DaftarSession): Promise<void> {
  const reply = replyTo(message);
  if (!session.gender) {
    daftarStore.delete(message.chatId, message.userId);
    await sendText(reply, "Pendaftaran dibatalkan. Mulai lagi dengan " + `${getCommandPrefix()}daftar.`);
    return;
  }

  const text = message.text.trim();
  if (!/^\d+$/.test(text)) {
    await sendText(reply, "Umur harus berupa angka 1 sampai 120.");
    return;
  }
  const age = Number(text);
  if (!Number.isInteger(age) || age < 1 || age > 120) {
    await sendText(reply, "Umur harus berupa angka 1 sampai 120.");
    return;
  }

  const storedName = getWaDisplayName(message.userId);
  const displayName = message.name?.trim() || storedName || null;
  const registration = upsertWaRegistration({
    userId: message.userId,
    displayName,
    age,
    gender: session.gender,
  });
  if (!registration) {
    await sendText(reply, "Penyimpanan belum siap. Pendaftaran belum disimpan.");
    return;
  }

  daftarStore.delete(message.chatId, message.userId);
  const mention = mentionFor(message);
  await sendText(
    reply,
    [
      `selamat datang,@${mention.token} ! kamu sudah didaftarkan ke bot ini.`,
      "",
      `nama: ${registration.displayName ?? displayName ?? "-"}`,
      `umur: ${registration.age}`,
      `gender: ${registration.gender}`,
      "",
      "dan semua fitur sudah tidak digate lagi",
    ].join("\n"),
    { mentions: [mention.jid] },
  );
}

export const daftarCommand: WaCommand = {
  name: "daftar",
  free: true,
  awardXp: false,
  run: async ({ message }) => {
    const reply = replyTo(message);
    if (!isDatabaseReady()) {
      await sendText(reply, "Penyimpanan belum siap. Pendaftaran belum dapat dilakukan.");
      return;
    }

    const existing = getWaRegistration(message.userId);
    if (existing) {
      await sendText(reply, registrationSummary(existing));
      return;
    }

    daftarStore.delete(message.chatId, message.userId);
    daftarStore.create({ chatId: message.chatId, userId: message.userId, stage: "gender" });
    await sendText(reply, GENDER_PROMPT);
  },
};

export async function maybeHandleDaftarReply(message: IncomingMessage): Promise<boolean> {
  const session = daftarStore.get(message.chatId, message.userId);
  if (!session) return false;

  const text = message.text.trim();
  if (!text) return false;
  if (
    text.startsWith(getCommandPrefix()) ||
    text.startsWith("$") ||
    text.startsWith("!")
  ) {
    return false;
  }

  const reply = replyTo(message);

  if (session.stage === "gender") {
    const choice = parseGenderChoice(text);
    if (!choice) {
      await sendText(reply, `Pilihan tidak valid. ${GENDER_PROMPT}`);
      return true;
    }
    if (choice === "custom") {
      session.stage = "custom-gender";
      await sendText(reply, CUSTOM_GENDER_PROMPT);
      return true;
    }
    session.gender = choice;
    session.stage = "age";
    await sendText(reply, AGE_PROMPT);
    return true;
  }

  if (session.stage === "custom-gender") {
    const custom = text.replace(/\s+/g, " ");
    if (custom.length > 40) {
      await sendText(reply, "Gender terlalu panjang. Tulis maksimal 40 karakter.");
      return true;
    }
    session.gender = custom;
    session.stage = "age";
    await sendText(reply, AGE_PROMPT);
    return true;
  }

  await completeRegistration(message, session);
  return true;
}
