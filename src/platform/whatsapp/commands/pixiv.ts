import { logCommandError } from "../../../lib/command-error.js";
import { getCommandPrefix, getPixivRefreshToken, isAiImageFilterEnabled } from "../../../lib/config.js";
import { formatInfo } from "../../../lib/info.js";
import { classifyAiImageWithCache, detectAiImageMetadata, sniffImageMime } from "../../../lib/ai-image.js";
import { isNsfwEnabled } from "../../../lib/nsfw-setting.js";
import { downloadIllust, searchIllusts, type PixivIllust } from "../../../lib/pixiv.js";
import { writeLog } from "../../../lib/runtime.js";
import { htmlToWhatsApp } from "../../../lib/text.js";
import { isMediaSendTimeout, replyTo, sendImage, sendText, withProcessingReaction } from "../reply.js";
import type { WaCommand } from "../types.js";

export const pixivCommand: WaCommand = {
  name: "pixiv",
  ownerOnly: false,
  run: async ({ message, args }) => {
    const reply = replyTo(message);
    const query = args.trim();

    if (!query) {
      await sendText(reply, `Cara pakai: ${getCommandPrefix()}pixiv <kata kunci>`);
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
          isNsfwEnabled(),
          filterEnabled ? 6 : 1,
          filterEnabled,
        );
        if (illusts.length === 0) {
          writeLog(
            "AI_FILTER",
            `source=pixiv enabled=${filterEnabled} query="${query}" candidates=0 kept=0 rejected_metadata=0 rejected_vision=0 degraded=false`,
          );
          await sendText(reply, "Ilustrasi Pixiv tidak ditemukan untuk kata kunci tersebut.");
          return false;
        }

        const candidates = illusts.slice(0, filterEnabled ? 3 : 1);
        let chosen: PixivIllust | null = null;
        let buffer: Buffer | null = null;
        let degraded = false;
        let rejectedMetadata = 0;
        let rejectedVision = 0;
        let downloadError: unknown = null;

        for (const illust of candidates) {
          if (filterEnabled && illust.aiType === 2) {
            rejectedMetadata += 1;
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
              rejectedMetadata += 1;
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
              rejectedVision += 1;
              continue;
            }

            chosen = illust;
            buffer = downloaded;
            break;
          } catch (error) {
            logCommandError("whatsapp .pixiv", error);
            downloadError = error;
          }
        }

        writeLog(
          "AI_FILTER",
          `source=pixiv enabled=${filterEnabled} query="${query}" candidates=${candidates.length} kept=${chosen && buffer ? 1 : 0} rejected_metadata=${rejectedMetadata} rejected_vision=${rejectedVision} degraded=${degraded}`,
        );

        if (!chosen || !buffer) {
          if (rejectedMetadata + rejectedVision > 0) {
            await sendText(reply, "Ilustrasi Pixiv tidak ditemukan untuk kata kunci tersebut.");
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
      } catch (error) {
        logCommandError("whatsapp .pixiv", error);
        if (isMediaSendTimeout(error)) return false;
        const reason = error instanceof Error ? error.message : String(error);
        await sendText(reply, `Pencarian Pixiv gagal: ${reason}`);
        return false;
      }
    });
  },
};
