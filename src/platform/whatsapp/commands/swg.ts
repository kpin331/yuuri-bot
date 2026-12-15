import type { AnyMessageContent, WAMessage, WASocket } from "@whiskeysockets/baileys";
import { isPnJid } from "../identity.js";
import { downloadMedia, isStickerMessage, mediaSourceOf } from "../message.js";
import { isMediaSendTimeout, replyTo, sendText, withMediaTimeout, withProcessingReaction } from "../reply.js";
import type { IncomingMessage, WaCommand } from "../types.js";

export const STATUS_JID = "status@broadcast";

const USAGE = "Balas foto atau video dengan .swg, atau kirim media dengan caption .swg <keterangan>.";

export interface StatusParticipant {
  id: string;
  phoneNumber?: string | null;
}

type MediaDownloader = (message: WAMessage, sock: WASocket) => Promise<Buffer>;

function baseJid(jid: string | null | undefined): string {
  if (!jid) return "";
  const [user, host] = jid.split("@");
  const id = user?.split(":")[0] ?? "";
  if (!id) return "";
  return host ? `${id}@${host}` : id;
}

// Status audiences are phone-number JIDs. A LID stays only when the group
// metadata has no phone number for that member.
export function statusAudience(
  participants: StatusParticipant[],
  selfJids: Array<string | null | undefined> = [],
): string[] {
  const self = new Set(selfJids.map(baseJid).filter(Boolean));
  const audience = new Set<string>();
  for (const participant of participants) {
    const jid = baseJid(isPnJid(participant.phoneNumber) ? participant.phoneNumber : participant.id);
    if (!jid || self.has(jid)) continue;
    audience.add(jid);
  }
  return [...audience];
}

// WhatsApp swaps the literal "@<group JID>" token for the group chip, so the
// token has to be inside the caption. No text means no caption at all.
export function statusCaption(args: string, groupJid: string): string {
  const text = args.trim();
  if (!text) return "";
  return `${text}\n\n@${groupJid}`;
}

export async function postStatus(
  message: IncomingMessage,
  args: string,
  download: MediaDownloader = downloadMedia,
): Promise<void> {
  const reply = replyTo(message);
  if (!message.isGroup) {
    await sendText(reply, "Fitur ini hanya untuk grup.");
    return;
  }

  const source = message.quoted ?? message.message;
  const media = mediaSourceOf(source);
  if (!media || isStickerMessage(source)) {
    await sendText(reply, USAGE);
    return;
  }

  await withProcessingReaction(message, async () => {
    try {
      const metadata = await message.sock.groupMetadata(message.chatId);
      const audience = statusAudience(metadata.participants, [message.sock.user?.id, message.sock.user?.lid]);
      if (audience.length === 0) {
        await sendText(reply, "Tidak ada anggota grup yang bisa melihat status ini.");
        return false;
      }

      const buffer = await download(source, message.sock);
      const contextInfo = {
        groupMentions: [{ groupJid: message.chatId, groupSubject: metadata.subject || message.chatId }],
      };
      const caption = statusCaption(args, message.chatId);
      const shared = { contextInfo, ...(caption ? { caption } : {}) };
      const content: AnyMessageContent = media.kind === "video"
        ? { video: buffer, ...shared }
        : { image: buffer, ...shared };

      await withMediaTimeout(reply, message.sock.sendMessage(STATUS_JID, content, { statusJidList: audience }));
      await sendText(reply, "Status sudah dikirim ke anggota grup.");
    } catch (error) {
      if (isMediaSendTimeout(error)) return false;
      const reason = error instanceof Error ? error.message : String(error);
      await sendText(reply, `Status tidak dapat dikirim: ${reason}`);
      return false;
    }
  });
}

export const swgCommand: WaCommand = {
  name: "swg",
  groupOnly: true,
  run: ({ message, args }) => postStatus(message, args),
};
