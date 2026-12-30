import type { WAMessage } from "@whiskeysockets/baileys";
import { logCommandError } from "../../../lib/command-error.js";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { addStickerExif, makeAnimatedSticker, makeSoundSticker, makeStaticSticker } from "../../../lib/stickers.js";
import { makeTempDir, removeDir } from "../../../lib/temp.js";
import { downloadMedia, mediaSourceOf } from "../message.js";
import { isMediaSendTimeout, replyTo, sendSoundSticker, sendSticker, sendText, withProcessingReaction } from "../reply.js";
import { albumParentIdOf, stickerAlbumStore } from "../sticker-album.js";
import type { IncomingMessage, WaCommand } from "../types.js";

// Pack name and author WhatsApp shows on every sticker this bot creates.
export const PACK_NAME = "build with love❤";
export const PACK_AUTHOR = "Yuuri Bot";
export const PACK_ID = "com.yuuri.bot.sticker";

const STICKER_METADATA = { packId: PACK_ID, packName: PACK_NAME, publisher: PACK_AUTHOR };

export interface StickerDeps {
  createImageSticker: (message: IncomingMessage, source: WAMessage, ext: string) => Promise<Buffer>;
}

async function convertImageToSticker(
  message: IncomingMessage,
  source: WAMessage,
  ext: string,
): Promise<Buffer> {
  const dir = await makeTempDir("wa-sticker");
  try {
    const input = join(dir, `input${ext}`);
    const output = join(dir, "sticker.webp");
    await writeFile(input, await downloadMedia(source, message.sock));
    await makeStaticSticker(input, output);
    return addStickerExif(await readFile(output), STICKER_METADATA);
  } finally {
    await removeDir(dir);
  }
}

const DEFAULT_STICKER_DEPS: StickerDeps = { createImageSticker: convertImageToSticker };

export const stickerCommand: WaCommand = {
  name: "s",
  run: ({ message }) => createSticker(message, false),
};

export const soundStickerCommand: WaCommand = {
  name: "ss",
  run: ({ message }) => createSticker(message, true),
};

export async function createSticker(
  message: IncomingMessage,
  withSound: boolean,
  deps: StickerDeps = DEFAULT_STICKER_DEPS,
): Promise<void> {
  const reply = replyTo(message);
  const source = message.quoted ?? message.message;
  const media = mediaSourceOf(source);
  if (!media || (withSound && media.kind !== "video")) {
    await sendText(reply, withSound
      ? "Balas video dengan .ss atau kirim video dengan caption .ss."
      : "Balas gambar atau video dengan .s, atau kirim file media dengan .s sebagai keterangannya.");
    return;
  }

  const parentId = message.message.key.id;
  // The first photo carries the caption, so it opens the batch the album children join.
  const album = !withSound && source === message.message && media.kind === "image" && parentId
    ? stickerAlbumStore.open({ chatId: message.chatId, parentId, userId: message.userId })
    : null;

  const run = () => withProcessingReaction(message, async () => {
    try {
      if (media.kind === "image" && !withSound) {
        const sticker = await deps.createImageSticker(message, source, media.ext);
        await sendSticker(reply, sticker, "sticker.webp");
        return;
      }

      const dir = await makeTempDir("wa-sticker");
      try {
        const input = join(dir, `input${media.ext}`);
        const output = join(dir, "sticker.webp");
        const audio = join(dir, "sound.ogg");
        await writeFile(input, await downloadMedia(source, message.sock));
        if (withSound) {
          const result = await makeSoundSticker(input, output, audio, STICKER_METADATA);
          await sendSoundSticker(reply, result.sticker, result.audio);
          return;
        }
        await makeAnimatedSticker(input, output);
        const sticker = addStickerExif(await readFile(output), STICKER_METADATA);
        await sendSticker(reply, sticker, "sticker.webm");
      } finally {
        await removeDir(dir);
      }
    } catch (error) {
      logCommandError(withSound ? "whatsapp .ss" : "whatsapp .s", error);
      if (isMediaSendTimeout(error)) return false;
      const reason = error instanceof Error ? error.message : String(error);
      await sendText(reply, `Stiker tidak dapat dibuat: ${reason}`);
      return false;
    }
  });

  if (album) await stickerAlbumStore.enqueue(album, run);
  else await run();
}

// Converts the remaining photos of an album opened by a captioned ".s" image.
export async function maybeHandleStickerAlbumImage(
  message: IncomingMessage,
  deps: StickerDeps = DEFAULT_STICKER_DEPS,
): Promise<boolean> {
  const parentId = albumParentIdOf(message.message);
  if (!parentId) return false;
  const batch = stickerAlbumStore.get(message.chatId, parentId, message.userId);
  if (!batch) return false;

  const reply = replyTo(message);
  const media = mediaSourceOf(message.message);
  if (!media || media.kind !== "image") return true;

  await stickerAlbumStore.enqueue(batch, async () => {
    try {
      const sticker = await deps.createImageSticker(message, message.message, media.ext);
      await sendSticker(reply, sticker, "sticker.webp");
    } catch (error) {
      logCommandError("whatsapp .s album", error);
      if (isMediaSendTimeout(error)) return;
      const reason = error instanceof Error ? error.message : String(error);
      await sendText(reply, `Stiker tidak dapat dibuat: ${reason}`)
        .catch((sendError) => logCommandError("whatsapp .s album balasan", sendError));
    }
  });
  return true;
}
