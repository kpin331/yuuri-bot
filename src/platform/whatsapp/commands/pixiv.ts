import { getCommandPrefix, getPixivRefreshToken, isAiImageFilterEnabled } from "../../../lib/config.js";
import { formatInfo } from "../../../lib/info.js";
import { classifyAiImageWithCache, detectAiImageMetadata, sniffImageMime } from "../../../lib/ai-image.js";
import { downloadIllust, searchIllusts, type PixivIllust } from "../../../lib/pixiv.js";
import { htmlToWhatsApp } from "../../../lib/text.js";
import { isMediaSendTimeout, replyTo, sendImage, sendText, withProcessingReaction } from "../reply.js";
import type { WaCommand } from "../types.js";
import { isPixivNsfwEnabled, isPixivSettingInput, pixivSettingReply } from "../../../lib/pixiv-settings.js";

export const pixivCommand: WaCommand = {
  name: "pixiv",
  ownerOnly: false,
  run: async ({ message, args, role }) => {
    const reply = replyTo(message);
    const raw = args.trim();

    if (isPixivSettingInput(raw)) {
      if (role !== "owner") {
        await sendText(reply, "Pengaturan pixiv hanya untuk pemilik bot.");
        return;
      }
      const settingReply = pixivSettingReply(raw);
      if (settingReply !== null) {
        await sendText(reply, settingReply);
        return;
      }
    }

    const query = raw;
    if (!query) {
      await sendText(reply, `Cara pakai: ${getCommandPrefix()}pixiv <kata kunci> atau !pixiv nsfw true|false`);
      return;
    }

    const refreshToken = getPixivRefreshToken();
    if (!refreshToken) {
      await sendText(reply, "Pixiv belum dikonfigurasi. Atur PIXIV_REFRESH_TOKEN di file .env.");
      return;
    }

    await withProcessingReaction(message, async () => {
      await sendText(reply, "Sedang mencari di Pixiv…");
      try {
        const filterEnabled = isAiImageFilterEnabled();
        const illusts = await searchIllusts(
          refreshToken,
          query,
          isPixivNsfwEnabled(),
          filterEnabled ? 6 : 1,
          filterEnabled,
        );
        if (illusts.length === 0) {
          await sendText(reply, filterEnabled
            ? "Ilustrasi Pixiv non-AI tidak ditemukan untuk kata kunci tersebut."
            : "Ilustrasi Pixiv tidak ditemukan untuk kata kunci tersebut.");
          return false;
        }

        let chosen: PixivIllust | null = null;
        let buffer: Buffer | null = null;
        let degraded = false;
        let rejected = 0;
        let downloadError: unknown = null;

        for (const illust of illusts.slice(0, filterEnabled ? 3 : 1)) {
          if (filterEnabled && illust.aiType === 2) {
            rejected += 1;
            continue;
          }

          try {
            const downloaded = await downloadIllust(illust.imageUrl);
            if (!filterEnabled) {
              chosen = illust;
              buffer = downloaded;
              break;
            }

            const metadata = detectAiImageMetadata(downloaded);
            if (metadata.flagged) {
              rejected += 1;
              continue;
            }

            const classification = await classifyAiImageWithCache(
              `pixiv:${illust.id}`,
              downloaded,
              sniffImageMime(downloaded),
            );
            if (!classification) {
              chosen = illust;
              buffer = downloaded;
              degraded = true;
              break;
            }
            if (classification.verdict === "ai") {
              rejected += 1;
              continue;
            }

            chosen = illust;
            buffer = downloaded;
            break;
          } catch (error) {
            downloadError = error;
          }
        }

        if (!chosen || !buffer) {
          if (rejected > 0) {
            await sendText(reply, "Semua kandidat Pixiv yang berhasil diperiksa terdeteksi sebagai hasil AI. Coba kata kunci lain.");
            return false;
          }
          throw downloadError instanceof Error ? downloadError : new Error("Gambar Pixiv gagal diunduh.");
        }

        const caption = formatInfo({
          title: chosen.title,
          author: chosen.author,
          date: chosen.createDate?.slice(0, 10),
          caption:
            chosen.tags.length > 0 ? chosen.tags.map((tag) => `#${tag}`).join(" ") : undefined,
          source: chosen.pageUrl,
        });

        await sendImage(reply, buffer, caption ? htmlToWhatsApp(caption) : undefined);
        if (degraded) {
          await sendText(reply, "Catatan: pemeriksaan AI sedang tidak tersedia. Gambar dikirim setelah penyaringan metadata dan flag AI Pixiv.");
        }
      } catch (error) {
        if (isMediaSendTimeout(error)) return false;
        const reason = error instanceof Error ? error.message : String(error);
        await sendText(reply, `Pencarian Pixiv gagal: ${reason}`);
        return false;
      }
    });
  },
};
