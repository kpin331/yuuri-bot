import { logCommandError } from "../../../lib/command-error.js";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { burikPhoto, burikVideo } from "../../../lib/burik.js";
import { formatBytes } from "../../../lib/media.js";
import { makeTempDir, removeDir } from "../../../lib/temp.js";
import { downloadMedia, mediaSourceOf } from "../message.js";
import { isMediaSendTimeout, replyTo, sendImage, sendText, sendVideo, withProcessingReaction } from "../reply.js";
import type { WaCommand } from "../types.js";

const USAGE = "Balas foto atau video dengan .burik, atau kirim media dengan caption .burik.";

export const burikCommand: WaCommand = {
  name: "burik",
  run: async ({ message }) => {
    const reply = replyTo(message);
    const source = message.quoted ?? message.message;
    const media = mediaSourceOf(source);
    if (!media) {
      await sendText(reply, USAGE);
      return;
    }

    await withProcessingReaction(message, async () => {
      const dir = await makeTempDir("wa-burik");
      try {
        const input = join(dir, `input${media.ext}`);
        const fileName = media.kind === "image" ? "burik.jpg" : "burik.3gp";
        const output = join(dir, fileName);
        await writeFile(input, await downloadMedia(source, message.sock));

        if (media.kind === "image") {
          await burikPhoto(input, output);
          const result = await readFile(output);
          await sendImage(reply, result, `Jadi burik: 176 px, ${formatBytes(result.length)}.`, fileName);
        } else {
          await burikVideo(input, output);
          const result = await readFile(output);
          await sendVideo(reply, result, `Video burik 176×144 8 fps 3GP (${formatBytes(result.length)}).`, fileName);
        }
      } catch (error) {
        logCommandError("whatsapp .burik", error);
        if (isMediaSendTimeout(error)) return false;
        const reason = error instanceof Error ? error.message : String(error);
        await sendText(reply, `Media tidak dapat diburikkan: ${reason}`);
        return false;
      } finally {
        await removeDir(dir);
      }
    });
  },
};
