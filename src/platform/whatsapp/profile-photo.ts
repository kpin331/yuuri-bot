import { logCommandError } from "../../lib/command-error.js";
import type { IncomingMessage } from "./types.js";

const PHOTO_TIMEOUT_MS = 8000;
const PHOTO_MAX_BYTES = 8 * 1024 * 1024;

export async function fetchProfilePhotoForJids(
  sock: IncomingMessage["sock"],
  jids: Array<string | null | undefined>,
  context = "profil",
): Promise<Buffer | null> {
  if (typeof sock.profilePictureUrl !== "function") return null;
  const ids = [...new Set(jids.filter((jid): jid is string => typeof jid === "string" && jid.length > 0))];
  for (const jid of ids) {
    try {
      const url = await sock.profilePictureUrl(jid, "image");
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

export async function fetchProfilePhoto(
  message: IncomingMessage,
  context = "profil",
): Promise<Buffer | null> {
  return fetchProfilePhotoForJids(
    message.sock,
    [message.senderJid, message.senderAlt],
    context,
  );
}
