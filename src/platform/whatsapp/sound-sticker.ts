import { generateWAMessageFromContent, prepareWAMessageMedia, proto } from "@whiskeysockets/baileys";
import type { ReplyTarget } from "./reply.js";

const audioBySticker = new WeakMap<proto.Message.IStickerMessage, Uint8Array>();
let installed = false;

export function attachStickerAudio(sticker: proto.Message.IStickerMessage, audio: proto.Message.IAudioMessage): void {
  if (!installed) {
    // Baileys rc14 omits StickerMessage field 26, an embedded AudioMessage.
    const encode = proto.Message.StickerMessage.encode;
    proto.Message.StickerMessage.encode = (message, writer) => {
      const encoded = encode(message, writer);
      const bytes = audioBySticker.get(message);
      if (bytes) encoded.uint32(24 << 3).uint32(0).uint32((26 << 3) | 2).bytes(bytes);
      return encoded;
    };
    // Keep stickerMessage visible to Baileys for media routing. On the wire,
    // WhatsApp uses audioStickerMessage (134) containing a FutureProofMessage.
    const encodeMessage = proto.Message.encode;
    proto.Message.encode = (message, writer) => {
      if (!message.stickerMessage || !audioBySticker.has(message.stickerMessage)) return encodeMessage(message, writer);
      const { stickerMessage, ...outer } = message;
      const encoded = encodeMessage(outer, writer);
      const envelope = encoded.uint32((134 << 3) | 2).fork();
      encodeMessage({ stickerMessage }, envelope.uint32(10).fork()).ldelim();
      return envelope.ldelim();
    };
    installed = true;
  }
  audioBySticker.set(sticker, proto.Message.AudioMessage.encode(audio).finish());
}

export async function relaySoundSticker(target: ReplyTarget, sticker: Buffer, audio: Buffer): Promise<string> {
  const { sock, jid } = target;
  if (!sock.user) throw new Error("WhatsApp belum terhubung.");
  const options = { upload: sock.waUploadToServer };
  const [visual, sound] = await Promise.all([
    prepareWAMessageMedia({ sticker, isAnimated: true, mimetype: "image/webp" }, options),
    prepareWAMessageMedia({ audio, mimetype: "audio/ogg; codecs=opus", ptt: false }, options),
  ]);
  const outgoing = generateWAMessageFromContent(jid, visual, {
    userJid: sock.user.id, quoted: target.quoted ?? undefined,
  });
  const message = outgoing.message;
  if (!message?.stickerMessage || !sound.audioMessage) throw new Error("Media stiker belum siap.");
  attachStickerAudio(message.stickerMessage, sound.audioMessage);
  return sock.relayMessage(jid, message, { messageId: outgoing.key.id ?? undefined });
}
