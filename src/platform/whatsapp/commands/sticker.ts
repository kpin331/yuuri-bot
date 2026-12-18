import { logCommandError } from "../../../lib/command-error.js";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { addStickerExif, makeAnimatedSticker, makeSoundSticker, makeStaticSticker } from "../../../lib/stickers.js";
import { makeTempDir, removeDir } from "../../../lib/temp.js";
import { downloadMedia, mediaSourceOf } from "../message.js";
import { isMediaSendTimeout, replyTo, sendSoundSticker, sendSticker, sendText, withProcessingReaction } from "../reply.js";
import type { IncomingMessage, WaCommand } from "../types.js";

// Pack name and author WhatsApp shows on every sticker this bot creates.
export const PACK_NAME = "build with love❤";
export const PACK_AUTHOR = "Yuuri Bot";
export const PACK_ID = "com.yuuri.bot.sticker";

export const stickerCommand: WaCommand = {
  name: "s",
  run: ({ message }) => createSticker(message, false),
};

export const soundStickerCommand: WaCommand = {
  name: "ss",
  run: ({ message }) => createSticker(message, true),
};

async function createSticker(message: IncomingMessage, withSound: boolean): Promise<void> {
  const reply = replyTo(message);
  const source = message.quoted ?? message.message;
  const media = mediaSourceOf(source);
  if (!media || (withSound && media.kind !== "video")) {
    await sendText(reply, withSound
      ? "Balas video dengan .ss atau kirim video dengan caption .ss."
      : "Balas gambar atau video dengan .s, atau kirim file media dengan .s sebagai keterangannya.");
    return;
  }

  await withProcessingReaction(message, async () => {
    const dir = await makeTempDir("wa-sticker");
    try {
      const input = join(dir, `input${media.ext}`);
      const output = join(dir, "sticker.webp");
      const audio = join(dir, "sound.ogg");
      await writeFile(input, await downloadMedia(source, message.sock));
      const metadata = { packId: PACK_ID, packName: PACK_NAME, publisher: PACK_AUTHOR };
      if (withSound) {
        const result = await makeSoundSticker(input, output, audio, metadata);
        await sendSoundSticker(reply, result.sticker, result.audio);
        return;
      }
      if (media.kind === "image") await makeStaticSticker(input, output);
      else await makeAnimatedSticker(input, output);

      const sticker = addStickerExif(await readFile(output), metadata);
      await sendSticker(reply, sticker, media.kind === "image" ? "sticker.webp" : "sticker.webm");
    } catch (error) {
      logCommandError(withSound ? "whatsapp .ss" : "whatsapp .s", error);
      if (isMediaSendTimeout(error)) return false;
      const reason = error instanceof Error ? error.message : String(error);
      await sendText(reply, `Stiker tidak dapat dibuat: ${reason}`);
      return false;
    } finally {
      await removeDir(dir);
    }
  });
}
