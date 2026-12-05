import { getCommandPrefix, getPixivRefreshToken } from "../../../lib/config.js";
import { formatInfo } from "../../../lib/info.js";
import { downloadIllust, searchIllust } from "../../../lib/pixiv.js";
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
        const illust = await searchIllust(refreshToken, query, isPixivNsfwEnabled());
        if (!illust) {
          await sendText(reply, "Ilustrasi Pixiv tidak ditemukan untuk kata kunci tersebut.");
          return false;
        }

        const buffer = await downloadIllust(illust.imageUrl);
        const caption = formatInfo({
          title: illust.title,
          author: illust.author,
          date: illust.createDate?.slice(0, 10),
          caption:
            illust.tags.length > 0 ? illust.tags.map((tag) => `#${tag}`).join(" ") : undefined,
          source: illust.pageUrl,
        });

        await sendImage(reply, buffer, caption ? htmlToWhatsApp(caption) : undefined);
      } catch (error) {
        if (isMediaSendTimeout(error)) return false;
        const reason = error instanceof Error ? error.message : String(error);
        await sendText(reply, `Pencarian Pixiv gagal: ${reason}`);
        return false;
      }
    });
  },
};
