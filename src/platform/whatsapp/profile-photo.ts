import { logCommandError } from "../../lib/command-error.js";
import type { IncomingMessage } from "./types.js";

const PHOTO_TIMEOUT_MS = 8000;
const PHOTO_MAX_BYTES = 8 * 1024 * 1024;

export async function fetchProfilePhoto(
  message: IncomingMessage,
  context = "profil",
): Promise<Buffer | null> {
  if (typeof message.sock.profilePictureUrl !== "function") return null;
  const ids = [message.senderJid, message.senderAlt].filter(
    (jid): jid is string => typeof jid === "string" && jid.length > 0,
  );
  for (const jid of ids) {
    try {
      const url = await message.sock.profilePictureUrl(jid, "image");
      if (!url) continue;
      const response = await fetch(url, { signal: AbortSignal.timeout(PHOTO_TIMEOUT_MS) });
      if (!response.ok) continue;
      const buffer = Buffer.from(await response.arrayBuffer());
      if (buffer.length > 0 && buffer.length <= PHOTO_MAX_BYTES) return buffer;
    } catch (error) {
      logCommandError(`whatsapp foto ${context}`, error);
    }
  }
  return null;
}
