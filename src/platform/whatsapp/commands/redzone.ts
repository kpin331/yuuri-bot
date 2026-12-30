import { getCommandPrefix } from "../../../lib/config.js";
import { forgetWaUser, isDatabaseReady, resetAllData, resetAllMoney, resolveWaUserId } from "../../../lib/db.js";
import { canonicalUserId } from "../identity.js";
import { replyTo, sendText } from "../reply.js";
import type { IncomingMessage, WaCommand } from "../types.js";

function quotedSenderId(message: IncomingMessage): string | null {
  const quoted = message.quoted;
  if (!quoted) return null;
  const jid = quoted.key.participant ?? quoted.key.remoteJid ?? null;
  return canonicalUserId(jid, null);
}

function parseConfirm(args: string): { confirmed: boolean; rest: string } {
  const parts = args.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { confirmed: false, rest: "" };
  const last = parts[parts.length - 1]?.toLowerCase();
  if (last !== "confirm") return { confirmed: false, rest: args.trim() };
  return { confirmed: true, rest: parts.slice(0, -1).join(" ") };
}

function requireConfirm(args: string, p: string, name: string): string | null {
  const { confirmed } = parseConfirm(args);
  if (confirmed) return null;
  return `Perintah ini menghapus data permanen. Tambahkan kata confirm di akhir: ${p}${name} confirm`;
}

function parseTarget(token: string): string | null {
  const cleaned = token.trim().replace(/^@/, "");
  if (!cleaned) return null;
  if (/^lid:\d+$/i.test(cleaned)) return cleaned.toLowerCase();
  const lidJid = /^(\d+)(?::\d+)?@lid$/i.exec(cleaned);
  if (lidJid?.[1]) return `lid:${lidJid[1]}`;
  const digits = cleaned.replace(/\D/g, "");
  return digits.length > 0 ? digits : null;
}

export const resetAllCommand: WaCommand = {
  name: "resetall",
  ownerOnly: true,
  free: true,
  awardXp: false,
  run: async ({ message, args }) => {
    const reply = replyTo(message);
    const p = getCommandPrefix();
    const warning = requireConfirm(args, p, "resetall");
    if (warning) {
      await sendText(reply, warning);
      return;
    }
    if (!isDatabaseReady()) {
      await sendText(reply, "Penyimpanan belum siap.");
      return;
    }
    resetAllData();
    await sendText(reply, "Semua data bot sudah dihapus. Bot mulai dari nol.");
  },
};

export const resetMoneyCommand: WaCommand = {
  name: "resetmoney",
  ownerOnly: true,
  free: true,
  awardXp: false,
  run: async ({ message, args }) => {
    const reply = replyTo(message);
    const p = getCommandPrefix();
    const warning = requireConfirm(args, p, "resetmoney");
    if (warning) {
      await sendText(reply, warning);
      return;
    }
    if (!isDatabaseReady()) {
      await sendText(reply, "Penyimpanan belum siap.");
      return;
    }
    resetAllMoney();
    await sendText(reply, "Semua saldo, Point, bank, pinjaman, dan investasi user sudah dihapus.");
  },
};

export const forgetUserCommand: WaCommand = {
  name: "forgetuser",
  ownerOnly: true,
  free: true,
  awardXp: false,
  run: async ({ message, args }) => {
    const reply = replyTo(message);
    const p = getCommandPrefix();
    const { confirmed, rest } = parseConfirm(args);
    if (!confirmed) {
      await sendText(reply, `Tambahkan kata confirm di akhir: ${p}forgetuser <nomor|balasan> confirm`);
      return;
    }
    if (!isDatabaseReady()) {
      await sendText(reply, "Penyimpanan belum siap.");
      return;
    }
    const token = rest.trim();
    const parsedTarget = token ? parseTarget(token) : quotedSenderId(message);
    if (!parsedTarget) {
      await sendText(reply, "Balas pesan pengguna atau masukkan nomor, contoh: 6281234567890.");
      return;
    }
    const target = resolveWaUserId(parsedTarget);
    forgetWaUser(target);
    await sendText(reply, `Semua data user ${target} sudah dihapus.`);
  },
};
