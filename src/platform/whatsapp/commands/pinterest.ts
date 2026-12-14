import { getCommandPrefix, isAiImageFilterEnabled } from "../../../lib/config.js";
import { filterAiImageCandidates, sniffImageMime } from "../../../lib/ai-image.js";
import { formatPinterestInfo, parseInfo } from "../../../lib/info.js";
import { bestImageUrl, buildSearchUrl, downloadPin, searchPins, topPins } from "../../../lib/pinterest.js";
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
      await sendText(reply, filterEnabled
        ? "Sedang mencari gambar Pinterest dan menyaring hasil AI…"
        : "Sedang mencari 4 gambar teratas di Pinterest…");
      try {
        const pins = topPins(await searchPins(buildSearchUrl(query)), filterEnabled ? 5 : 4);
        if (pins.length === 0) {
          await sendText(reply, "Gambar Pinterest tidak ditemukan untuk kata kunci tersebut.");
          return false;
        }

        const downloads = await Promise.allSettled(pins.map(downloadPin));
        const downloaded = downloads.flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
        if (downloaded.length === 0) throw new Error("Gambar Pinterest teratas gagal diunduh.");

        let images = downloaded;
        let degraded = false;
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
          degraded = filtered.degraded;

          if (images.length === 0) {
            if (filtered.rejectedMetadata + filtered.rejectedVision > 0) {
              await sendText(reply, "Semua kandidat Pinterest yang berhasil diperiksa terdeteksi sebagai hasil AI. Coba kata kunci lain.");
              return false;
            }
            throw new Error("Gambar Pinterest teratas gagal diunduh.");
          }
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

        if (degraded) {
          await sendText(reply, "Catatan: pemeriksaan AI sedang tidak tersedia. Gambar dikirim setelah penyaringan metadata.");
        }
      } catch (error) {
        if (isMediaSendTimeout(error)) return false;
        const reason = error instanceof Error ? error.message : String(error);
        await sendText(reply, `Pencarian Pinterest gagal: ${reason}`);
        return false;
      }
    });
  },
};
