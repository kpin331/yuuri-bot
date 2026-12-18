import { logCommandError } from "../../../lib/command-error.js";
import { getCommandPrefix, isAiImageFilterEnabled } from "../../../lib/config.js";
import { filterAiImageCandidates, sniffImageMime } from "../../../lib/ai-image.js";
import { formatPinterestInfo, parseInfo } from "../../../lib/info.js";
import { bestImageUrl, buildSearchUrl, downloadPin, searchPins, topPins } from "../../../lib/pinterest.js";
import { writeLog } from "../../../lib/runtime.js";
import { htmlToWhatsApp } from "../../../lib/text.js";
import { extractText } from "../message.js";
import { isMediaSendTimeout, replyTo, sendImageAlbum, sendText, withProcessingReaction } from "../reply.js";
import type { WaCommand } from "../types.js";

function pinCacheKey(pin: Record<string, unknown>): string {
  const id = pin.id;
  if (typeof id === "string" || typeof id === "number") return `pinterest:${id}`;
  return `pinterest:${bestImageUrl(pin) ?? "unknown"}`;
}

export const pinCommand: WaCommand = {
  name: "pin",
  run: async ({ message, args }) => {
    const reply = replyTo(message);
    const quotedText = message.quoted ? extractText(message.quoted) : "";
    const query = args.trim() || quotedText.trim();
    if (!query) {
      await sendText(reply, `Cara pakai: ${getCommandPrefix()}pin <kata kunci atau tautan Pinterest>`);
      return;
    }

    await withProcessingReaction(message, async () => {
      const filterEnabled = isAiImageFilterEnabled();
      await sendText(reply, "Sedang mencari gambar Pinterest…");
      try {
        const pins = topPins(await searchPins(buildSearchUrl(query)), filterEnabled ? 5 : 4);
        if (pins.length === 0) {
          writeLog(
            "AI_FILTER",
            `source=pinterest enabled=${filterEnabled} query="${query}" candidates=0 kept=0 rejected_metadata=0 rejected_vision=0 degraded=false`,
          );
          await sendText(reply, "Gambar Pinterest tidak ditemukan untuk kata kunci tersebut.");
          return false;
        }

        const downloads = await Promise.allSettled(pins.map(downloadPin));
        const downloaded = downloads.flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
        if (downloaded.length === 0) throw new Error("Gambar Pinterest teratas gagal diunduh.");

        let images = downloaded;
        if (filterEnabled) {
          const filtered = await filterAiImageCandidates(
            downloaded.map(({ pin, buffer }) => ({
              key: pinCacheKey(pin),
              buffer,
              mimeType: sniffImageMime(buffer),
              value: { pin, buffer },
            })),
            { limit: 4, concurrency: 2 },
          );
          images = filtered.kept.map((item) => item.value);
          writeLog(
            "AI_FILTER",
            `source=pinterest enabled=true query="${query}" candidates=${downloaded.length} kept=${images.length} rejected_metadata=${filtered.rejectedMetadata} rejected_vision=${filtered.rejectedVision} degraded=${filtered.degraded}`,
          );

          if (images.length === 0) {
            await sendText(reply, "Gambar Pinterest tidak ditemukan untuk kata kunci tersebut.");
            return false;
          }
        } else {
          images = downloaded.slice(0, 4);
          writeLog(
            "AI_FILTER",
            `source=pinterest enabled=false query="${query}" candidates=${downloaded.length} kept=${images.length} rejected_metadata=0 rejected_vision=0 degraded=false`,
          );
        }

        const album = images.map(({ pin, buffer }, index) => {
          const pinId = typeof pin.id === "string" || typeof pin.id === "number" ? String(pin.id) : undefined;
          const info = parseInfo(pin);
          const caption = formatPinterestInfo({
            ...info,
            source: pinId ? `https://www.pinterest.com/pin/${pinId}/` : info.source,
          });
          return {
            image: buffer,
            caption: htmlToWhatsApp(caption),
            fileName: `pinterest-${pinId ?? index + 1}.jpg`,
          };
        });
        await sendImageAlbum(reply, album);
      } catch (error) {
        logCommandError("whatsapp .pin", error);
        if (isMediaSendTimeout(error)) return false;
        const reason = error instanceof Error ? error.message : String(error);
        await sendText(reply, `Pencarian Pinterest gagal: ${reason}`);
        return false;
      }
    });
  },
};
