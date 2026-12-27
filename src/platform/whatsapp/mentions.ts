import { isLidJid, jidDigits } from "./identity.js";
import type { IncomingMessage } from "./types.js";

export interface MentionTarget {
  token: string;
  jid: string;
}

// Builds the "@token" text plus the JID WhatsApp needs to render a mention.
export function mentionFor(message: IncomingMessage): MentionTarget {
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
