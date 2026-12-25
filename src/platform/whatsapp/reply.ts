import { readFile } from "node:fs/promises";
import { extname } from "node:path";
import type { AnyMessageContent, WASocket, WAMessage } from "@whiskeysockets/baileys";
import type { MediaFile } from "../../lib/media.js";
import { logCommandError } from "../../lib/command-error.js";
import type { IncomingMessage } from "./types.js";
import { getMediaSendTimeoutMs } from "../../lib/config.js";
import { archiveMediaBuffer } from "../../lib/runtime.js";
import { relaySoundSticker } from "./sound-sticker.js";

// Everything needed to answer a message: the socket, where to send, and the
// message to quote so replies stay threaded.
export interface ReplyTarget {
  sock: WASocket;
  jid: string;
  quoted?: WAMessage | null;
}

export const MEDIA_SEND_TIMEOUT_MESSAGE = "pengiriman media waktu habis! coba lagi";

export class MediaSendTimeoutError extends Error {
  constructor() {
    super(MEDIA_SEND_TIMEOUT_MESSAGE);
    this.name = "MediaSendTimeoutError";
  }
}

export function isMediaSendTimeout(error: unknown): error is MediaSendTimeoutError {
  return error instanceof MediaSendTimeoutError;
}

const sentMessageIds = new Map<string, Set<string>>();

export function wasSentByBot(chatId: string, messageId: string): boolean {
  return sentMessageIds.get(chatId)?.has(messageId) ?? false;
}

// Builds a ReplyTarget that quotes the message being answered.
export function replyTo(message: IncomingMessage): ReplyTarget {
  return { sock: message.sock, jid: message.chatId, quoted: message.message };
}

export async function withProcessingReaction(message: IncomingMessage, work: () => Promise<void | false>): Promise<void> {
  const react = async (text: string): Promise<void> => {
    const key = message.message.key;
    if (key?.id) {
      await message.sock.sendMessage(message.chatId, { react: { text, key } })
        .catch((error) => logCommandError("whatsapp reaksi", error));
    }
  };

  await react("⌛");
  let completed = false;
  try {
    completed = (await work()) !== false;
  } finally {
    await react(completed ? "✔️" : "❌");
  }
}

async function send(
  target: ReplyTarget,
  content: AnyMessageContent,
  options: { media?: boolean } = {},
): Promise<void> {
  const work = target.sock.sendMessage(
    target.jid,
    content,
    target.quoted ? { quoted: target.quoted } : {},
  );
  const result = options.media ? await withMediaTimeout(target, work) : await work;
  rememberSentMessage(target.jid, result?.key?.id);
}

function rememberSentMessage(chatId: string, id: string | null | undefined): void {
  if (!id) return;
  let ids = sentMessageIds.get(chatId);
  if (!ids) {
    ids = new Set();
    sentMessageIds.set(chatId, ids);
  }
  ids.add(id);
  if (ids.size > 5000) ids.delete(ids.values().next().value as string);
}

// Reports the timeout once, then rejects so the command can mark itself failed
// without sending a second, prefixed error message.
export function withMediaTimeout<T>(
  target: ReplyTarget,
  work: Promise<T>,
  timeoutMs = getMediaSendTimeoutMs(),
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      settled = true;
      void sendText(target, MEDIA_SEND_TIMEOUT_MESSAGE)
        .catch((error) => logCommandError("whatsapp balas timeout", error));
      reject(new MediaSendTimeoutError());
    }, timeoutMs);
    work.then(
      (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export interface SendTextOptions {
  mentions?: string[];
}

export function sendText(target: ReplyTarget, text: string, options: SendTextOptions = {}): Promise<void> {
  const mentions = options.mentions?.filter((jid) => jid.trim().length > 0);
  return send(target, mentions?.length ? { text, mentions } : { text });
}

export interface ContactCard {
  displayName?: string;
  vcard: string;
}

export function sendContacts(target: ReplyTarget, displayName: string, contacts: ContactCard[]): Promise<void> {
  return send(target, { contacts: { displayName, contacts } });
}

export function sendImage(
  target: ReplyTarget,
  image: Buffer,
  caption?: string,
  fileName = "image.jpg",
  options: SendTextOptions = {},
): Promise<void> {
  const mentions = options.mentions?.filter((jid) => jid.trim().length > 0);
  const content: AnyMessageContent = {
    image,
    ...(caption ? { caption } : {}),
    ...(mentions?.length ? { mentions } : {}),
  };
  return archiveMediaBuffer(image, fileName).then(() => send(target, content, { media: true }));
}

export async function sendImageAlbum(
  target: ReplyTarget,
  images: Array<{ image: Buffer; caption?: string; fileName?: string }>,
): Promise<void> {
  if (images.length === 0) return;
  if (images.length === 1) {
    const image = images[0]!;
    await sendImage(target, image.image, image.caption, image.fileName);
    return;
  }

  await Promise.all(images.map((item) => archiveMediaBuffer(item.image, item.fileName ?? "image.jpg")));
  const parent = await withMediaTimeout(target, target.sock.sendMessage(
    target.jid,
    { album: { expectedImageCount: images.length } },
    target.quoted ? { quoted: target.quoted } : {},
  ));
  if (!parent?.key) throw new Error("Tidak dapat membuat album WhatsApp.");
  rememberSentMessage(target.jid, parent.key.id);

  for (const item of images) {
    const result = await withMediaTimeout(target, target.sock.sendMessage(target.jid, {
      image: item.image,
      ...(item.caption ? { caption: item.caption } : {}),
      albumParentKey: parent.key,
    }));
    rememberSentMessage(target.jid, result?.key?.id);
  }
}

export function sendVideo(
  target: ReplyTarget,
  video: Buffer,
  caption?: string,
  fileName = "video.mp4",
): Promise<void> {
  return archiveMediaBuffer(video, fileName).then(() =>
    send(target, caption ? { video, caption } : { video }, { media: true }));
}

export function sendLoopVideo(
  target: ReplyTarget,
  video: Buffer,
  caption?: string,
  fileName = "video.mp4",
): Promise<void> {
  return archiveMediaBuffer(video, fileName).then(() => send(target, {
    video,
    gifPlayback: true,
    ...(caption ? { caption } : {}),
  }, { media: true }));
}

export function sendAudio(target: ReplyTarget, audio: Buffer, seconds?: number): Promise<void> {
  const content: AnyMessageContent = {
    audio,
    mimetype: "audio/mp4",
    ptt: false,
    ...(seconds !== undefined ? { seconds } : {}),
  };
  return archiveMediaBuffer(audio, "audio.mp4").then(() => send(target, content, { media: true }));
}

export function sendSticker(target: ReplyTarget, sticker: Buffer, fileName = "sticker.webp"): Promise<void> {
  return archiveMediaBuffer(sticker, fileName).then(() => send(target, { sticker }, { media: true }));
}

export async function sendSoundSticker(target: ReplyTarget, sticker: Buffer, audio: Buffer): Promise<void> {
  const id = await withMediaTimeout(target, relaySoundSticker(target, sticker, audio));
  rememberSentMessage(target.jid, id);
}

export function sendDocument(
  target: ReplyTarget,
  document: Buffer,
  fileName: string,
  caption?: string,
): Promise<void> {
  const mimetype = guessMime(fileName);
  return archiveMediaBuffer(document, fileName).then(() => send(target, {
    document,
    mimetype,
    fileName,
    ...(caption ? { caption } : {}),
  }, { media: true }));
}

// Formats WhatsApp renders as an inline photo/video. Anything else (e.g. an
// HEIC image or an MKV video) is sent as a document so it still arrives.
const INLINE_IMAGE = new Set([".jpg", ".jpeg", ".png", ".webp"]);
const INLINE_VIDEO = new Set([".mp4", ".mov", ".m4v", ".3gp"]);

// Sends a downloaded media file (photo or video) as a native WhatsApp message,
// falling back to a document when the extension is not an image/video WhatsApp
// renders inline.
export async function sendMediaFile(
  target: ReplyTarget,
  file: MediaFile,
  caption?: string,
): Promise<void> {
  const buffer = await readFile(file.path);
  const ext = extname(file.path).toLowerCase();
  if (file.kind === "photo" && INLINE_IMAGE.has(ext)) {
    await sendImage(target, buffer, caption, file.name);
  } else if (file.kind === "video" && INLINE_VIDEO.has(ext)) {
    await sendVideo(target, buffer, caption, file.name);
  } else {
    await sendDocument(target, buffer, file.name, caption);
  }
}

function guessMime(fileName: string): string {
  switch (extname(fileName).toLowerCase()) {
    case ".png":
      return "image/png";
    case ".webp":
      return "image/webp";
    case ".gif":
      return "image/gif";
    case ".mp4":
      return "video/mp4";
    case ".m4a":
      return "audio/mp4";
    case ".mp3":
      return "audio/mpeg";
    case ".pdf":
      return "application/pdf";
    default:
      return "application/octet-stream";
  }
}
