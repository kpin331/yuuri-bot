import { normalizeMessageContent } from "@whiskeysockets/baileys";
import { logCommandError } from "../../../lib/command-error.js";
import { cachedStickerAudio, stickerAudio } from "../sound-sticker.js";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { stickerToMp4 } from "../../../lib/stickers.js";
import { makeTempDir, removeDir } from "../../../lib/temp.js";
import { downloadMedia } from "../message.js";
import { isMediaSendTimeout, replyTo, sendText, sendVideo, withProcessingReaction } from "../reply.js";
import type { WaCommand } from "../types.js";

export const tovidCommand: WaCommand = {
  name: "tovid",
  run: async ({ message }) => {
    const reply = replyTo(message);
    const source = message.quoted ?? message.message;

    const sticker = normalizeMessageContent(source.message)?.stickerMessage;
    if (!sticker) {
      await sendText(reply, "Balas stiker dengan .tovid untuk mengubahnya menjadi video MP4.");
      return;
    }

    await withProcessingReaction(message, async () => {
      const dir = await makeTempDir("wa-tovid");
      try {
        const input = join(dir, "input.webp");
        const output = join(dir, "sticker.mp4");

        await writeFile(input, await downloadMedia(source, message.sock));
        const audio = stickerAudio(sticker) ?? (source.key.id
          ? cachedStickerAudio(message.chatId, source.key.id)
          : undefined);
        const audioPath = audio ? join(dir, "sound.ogg") : undefined;
        if (audio && audioPath) {
          await writeFile(audioPath, await downloadMedia({ key: source.key, message: { audioMessage: audio } }, message.sock));
        }
        await stickerToMp4(input, output, audioPath);
        await sendVideo(reply, await readFile(output), undefined, "sticker.mp4");
      } catch (error) {
        logCommandError("whatsapp .tovid", error);
        if (isMediaSendTimeout(error)) return false;
        const reason = error instanceof Error ? error.message : String(error);
        await sendText(reply, `Stiker tidak dapat dikonversi: ${reason}`);
        return false;
      } finally {
        await removeDir(dir);
      }
    });
  },
};
