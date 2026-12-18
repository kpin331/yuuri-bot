import { logCommandError } from "../../../lib/command-error.js";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { stickerToPng } from "../../../lib/stickers.js";
import { makeTempDir, removeDir } from "../../../lib/temp.js";
import { downloadMedia, isStickerMessage, mediaSourceOf } from "../message.js";
import { isMediaSendTimeout, replyTo, sendImage, sendText, withProcessingReaction } from "../reply.js";
import type { WaCommand } from "../types.js";

export const toimgCommand: WaCommand = {
  name: "toimg",
  run: async ({ message }) => {
    const reply = replyTo(message);
    const source = message.quoted ?? message.message;

    if (!isStickerMessage(source)) {
      await sendText(reply, "Balas stiker dengan .toimg untuk mengubahnya menjadi gambar PNG.");
      return;
    }

    await withProcessingReaction(message, async () => {
      const dir = await makeTempDir("wa-toimg");
      try {
        const media = mediaSourceOf(source);
        const input = join(dir, `input${media?.ext ?? ".webp"}`);
        const output = join(dir, "sticker.png");

        await writeFile(input, await downloadMedia(source, message.sock));
        await stickerToPng(input, output);

        await sendImage(reply, await readFile(output), undefined, "sticker.png");
      } catch (error) {
        logCommandError("whatsapp .toimg", error);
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
