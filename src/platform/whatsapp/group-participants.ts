import type { GroupParticipant, WASocket } from "@whiskeysockets/baileys";
import { isGroupAllowed } from "../../lib/config.js";
import { logCommandError } from "../../lib/command-error.js";
import { renderGroupCard, type GroupCardKind } from "./group-card.js";
import { jidDigits } from "./identity.js";
import { sendImage, sendText, type ReplyTarget } from "./reply.js";
import type { GroupParticipantsEvent } from "./types.js";

const PHOTO_TIMEOUT_MS = 8000;
const PHOTO_MAX_BYTES = 8 * 1024 * 1024;
const GREETING_DEDUPE_MS = 10_000;
const DEDUPE_LIMIT = 500;
const recentGreetings = new Map<string, number>();

export function welcomeCaption(mention: string): string {
  return `selamat datang,@${mention}! semoga kamu betah disini ^^`;
}

export function goodbyeCaption(mention: string): string {
  return `bye-bye @${mention}, semoga harimu menyenangkan diluar sana :)`;
}

function normalizeJid(jid: string): string {
  const [user, server] = jid.split("@");
  return `${user?.split(":")[0] ?? ""}@${server ?? ""}`;
}

function asJid(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.includes("@")) return normalizeJid(trimmed);
  const digits = trimmed.replace(/\D/g, "");
  return digits ? `${digits}@s.whatsapp.net` : null;
}

function participantIds(participant: GroupParticipant): string[] {
  const ids = [participant.phoneNumber, participant.id, participant.lid]
    .map(asJid)
    .filter((jid): jid is string => jid !== null);
  return [...new Set(ids)];
}

function mentionTarget(participant: GroupParticipant): { jid: string; token: string } | null {
  const ids = participantIds(participant);
  const jid = ids.find((id) => id.endsWith("@s.whatsapp.net")) ?? ids[0];
  if (!jid) return null;
  const token = jid.slice(0, jid.indexOf("@"));
  return token ? { jid, token } : null;
}

function displayName(participant: GroupParticipant): string {
  const name = participant.notify?.trim() || participant.name?.trim() || participant.username?.trim();
  if (name) return name;
  return jidDigits(participant.phoneNumber) ?? jidDigits(participant.id) ?? "Anggota";
}

async function fetchProfilePhoto(
  sock: WASocket,
  participant: GroupParticipant,
  ids: string[],
): Promise<Buffer | null> {
  const urls = new Set<string>();
  if (typeof participant.imgUrl === "string" && /^https?:\/\//i.test(participant.imgUrl)) {
    urls.add(participant.imgUrl);
  }
  for (const jid of ids) {
    try {
      const url = await sock.profilePictureUrl(jid, "image");
      if (url) urls.add(url);
    } catch {
      // A LID or phone-number JID may have no public photo; try the other one.
    }
  }
  for (const url of urls) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(PHOTO_TIMEOUT_MS) });
      if (!response.ok) continue;
      const buffer = Buffer.from(await response.arrayBuffer());
      if (buffer.length > 0 && buffer.length <= PHOTO_MAX_BYTES) return buffer;
    } catch {
      // Try the next URL.
    }
  }
  return null;
}

function greetingKey(groupId: string, kind: GroupCardKind, ids: string[]): string {
  return `${groupId}:${kind}:${ids.join("|")}`;
}

// The same join event can arrive twice around a reconnect; skip an exact repeat
// within a few seconds without blocking a real leave and rejoin later.
function isDuplicateGreeting(key: string, now: number): boolean {
  for (const [seenKey, seenAt] of recentGreetings) {
    if (now - seenAt >= GREETING_DEDUPE_MS) recentGreetings.delete(seenKey);
  }
  const seenAt = recentGreetings.get(key);
  if (seenAt !== undefined && now - seenAt < GREETING_DEDUPE_MS) return true;
  recentGreetings.set(key, now);
  if (recentGreetings.size > DEDUPE_LIMIT) {
    const oldest = recentGreetings.keys().next().value;
    if (oldest !== undefined) recentGreetings.delete(oldest);
  }
  return false;
}

export async function handleGroupParticipants(event: GroupParticipantsEvent): Promise<void> {
  const { sock, groupId, action, participants } = event;
  if (!groupId.endsWith("@g.us")) return;
  if (!isGroupAllowed(groupId)) return;

  const kind: GroupCardKind = action === "add" ? "welcome" : "goodbye";
  const target: ReplyTarget = { sock, jid: groupId };
  const selfIds = new Set(
    [sock.user?.id, sock.user?.lid]
      .map(asJid)
      .filter((jid): jid is string => jid !== null),
  );

  for (const participant of participants) {
    const ids = participantIds(participant);
    if (ids.length === 0) continue;
    if (ids.some((id) => selfIds.has(id))) continue;
    if (isDuplicateGreeting(greetingKey(groupId, kind, ids), Date.now())) continue;

    const mention = mentionTarget(participant);
    const mentionToken = mention?.token ?? displayName(participant);
    const caption = kind === "welcome" ? welcomeCaption(mentionToken) : goodbyeCaption(mentionToken);
    const mentions = mention ? [mention.jid] : [];

    let card: Buffer | null = null;
    try {
      const photo = await fetchProfilePhoto(sock, participant, ids);
      card = await renderGroupCard({ kind, name: displayName(participant), photo });
    } catch (error) {
      logCommandError("whatsapp kartu anggota grup", error);
    }

    if (card) {
      try {
        await sendImage(target, card, caption, kind === "welcome" ? "sambutan.jpg" : "perpisahan.jpg", { mentions });
        continue;
      } catch (error) {
        logCommandError("whatsapp kirim kartu anggota grup", error);
      }
    }
    try {
      await sendText(target, caption, { mentions });
    } catch (error) {
      logCommandError("whatsapp sambutan anggota grup", error);
    }
  }
}
