import {
  generateWAMessageFromContent,
  normalizeMessageContent,
  prepareWAMessageMedia,
  proto,
  type WAMessage,
} from "@whiskeysockets/baileys";
import protobuf from "protobufjs/minimal.js";
import type { ReplyTarget } from "./reply.js";

const audioBySticker = new WeakMap<proto.Message.IStickerMessage, Uint8Array>();
// WhatsApp drops audioMessage from quoted sound stickers, so keep recent metadata by chat and message id.
const audioCache = new Map<string, Uint8Array>();
const AUDIO_CACHE_LIMIT = 2000;
let installed = false;
let decoderInstalled = false;

// rc14 skips these two fields, including when decoding a sticker inside a quoted message.
function embeddedField(bytes: Uint8Array, field: number): Uint8Array | undefined {
  const reader = protobuf.Reader.create(bytes);
  while (reader.pos < reader.len) {
    const tag = reader.uint32();
    if (tag === field * 8 + 2) return reader.bytes();
    reader.skipType(tag & 7);
  }
}

export function installSoundStickerDecoder(): void {
  if (decoderInstalled) return;
  const decodeSticker = proto.Message.StickerMessage.decode;
  proto.Message.StickerMessage.decode = (input, length) => {
    const reader = input instanceof Uint8Array ? protobuf.Reader.create(input) : input;
    const start = reader.pos;
    const sticker = decodeSticker(reader, length);
    const audio = embeddedField(reader.buf.subarray(start, reader.pos), 26);
    if (audio) audioBySticker.set(sticker, audio);
    return sticker;
  };
  const decodeMessage = proto.Message.decode;
  proto.Message.decode = (input, length) => {
    const reader = input instanceof Uint8Array ? protobuf.Reader.create(input) : input;
    const start = reader.pos;
    const message = decodeMessage(reader, length);
    if (!message.stickerMessage) {
      const envelope = embeddedField(reader.buf.subarray(start, reader.pos), 134);
      if (envelope) {
        const inner = proto.Message.FutureProofMessage.decode(envelope).message;
        if (inner?.stickerMessage) message.stickerMessage = inner.stickerMessage;
      }
    }
    return message;
  };
  decoderInstalled = true;
}

export function stickerAudio(sticker: proto.Message.IStickerMessage): proto.Message.IAudioMessage | undefined {
  if (sticker.audioMessage) return sticker.audioMessage;
  const bytes = audioBySticker.get(sticker);
  return bytes && proto.Message.AudioMessage.decode(bytes);
}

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

export function rememberStickerAudio(
  chatId: string,
  messageId: string,
  audio: proto.Message.IAudioMessage,
): void {
  const key = `${chatId}:${messageId}`;
  audioCache.delete(key);
  audioCache.set(key, proto.Message.AudioMessage.encode(audio).finish());
  if (audioCache.size > AUDIO_CACHE_LIMIT) {
    const oldest = audioCache.keys().next().value;
    if (oldest !== undefined) audioCache.delete(oldest);
  }
}

export function cachedStickerAudio(chatId: string, messageId: string): proto.Message.IAudioMessage | undefined {
  const bytes = audioCache.get(`${chatId}:${messageId}`);
  return bytes ? proto.Message.AudioMessage.decode(bytes) : undefined;
}

export function rememberIncomingSoundSticker(message: WAMessage): void {
  const chatId = message.key?.remoteJid;
  const messageId = message.key?.id;
  const sticker = normalizeMessageContent(message.message)?.stickerMessage;
  const audio = sticker ? stickerAudio(sticker) : undefined;
  if (chatId && messageId && audio) rememberStickerAudio(chatId, messageId, audio);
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
  const audioMessage = sound.audioMessage;
  if (!message?.stickerMessage || !audioMessage) throw new Error("Media stiker belum siap.");
  attachStickerAudio(message.stickerMessage, audioMessage);
  const id = await sock.relayMessage(jid, message, { messageId: outgoing.key.id ?? undefined });
  rememberStickerAudio(jid, id, audioMessage);
  return id;
}
