import { logCommandError } from "../../../lib/command-error.js";
import { getCommandPrefix, isAiImageFilterEnabled } from "../../../lib/config.js";
import { filterAiImageCandidates, sniffImageMime } from "../../../lib/ai-image.js";
import {
  downloadBooruImage,
  isBooruRatingAllowed,
  parseBooruArgs,
  searchDanbooru,
  searchGelbooru,
  type BooruPost,
  type BooruSource,
} from "../../../lib/booru.js";
import { formatInfo } from "../../../lib/info.js";
import { isNsfwEnabled } from "../../../lib/nsfw-setting.js";
import { writeLog } from "../../../lib/runtime.js";
import { htmlToWhatsApp } from "../../../lib/text.js";
import { isMediaSendTimeout, replyTo, sendImageAlbum, sendText, withProcessingReaction } from "../reply.js";
import type { WaCommand } from "../types.js";

interface DownloadedPost {
  post: BooruPost;
  buffer: Buffer;
}

function captionFor(post: BooruPost): string | undefined {
  const tags = post.tags.length > 0 ? post.tags.slice(0, 12).map((tag) => `#${tag}`).join(" ") : undefined;
  const caption = formatInfo({
    author: post.author,
    date: post.date,
    caption: tags,
    source: post.pageUrl,
  });
  return caption ? htmlToWhatsApp(caption) : undefined;
}

function makeBooruCommand(source: BooruSource): WaCommand {
  const label = source === "gelbooru" ? "Gelbooru" : "Danbooru";
  return {
    name: source,
    run: async ({ message, args }) => {
      const reply = replyTo(message);
      const usage = `Cara pakai: ${getCommandPrefix()}${source} <tag,comma,separated> <aman|moderate|explicit>`;
      const parsed = parseBooruArgs(args);
      if (!parsed) {
        await sendText(reply, usage);
        return;
      }
      if (!isBooruRatingAllowed(parsed.rating, isNsfwEnabled())) {
        await sendText(
          reply,
          `Rating ${parsed.rating} hanya bisa dipakai saat mode NSFW global aktif. Gunakan rating aman atau minta pemilik menjalankan $nsfw on.`,
        );
        return;
      }

      await withProcessingReaction(message, async () => {
        await sendText(reply, `Sedang mencari gambar ${label}…`);
        try {
          const posts = source === "gelbooru"
            ? await searchGelbooru(parsed.tags, parsed.rating)
            : await searchDanbooru(parsed.tags, parsed.rating);
          if (posts.length === 0) {
            await sendText(reply, `Gambar ${label} tidak ditemukan untuk tag tersebut.`);
            return false;
          }

          const downloads = await Promise.allSettled(
            posts.map((post) => downloadBooruImage(post.imageUrl)),
          );
          const downloaded: DownloadedPost[] = downloads.flatMap((result, index) => {
            const post = posts[index];
            return result.status === "fulfilled" && post ? [{ post, buffer: result.value }] : [];
          });
          if (downloaded.length === 0) throw new Error(`Gambar ${label} gagal diunduh.`);

          const filterEnabled = isAiImageFilterEnabled();
          let images = downloaded.slice(0, 4);
          if (filterEnabled) {
            const filtered = await filterAiImageCandidates(
              downloaded.map(({ post, buffer }) => ({
                key: `${source}:${post.id}`,
                buffer,
                mimeType: sniffImageMime(buffer),
                value: { post, buffer },
              })),
              { limit: 4, concurrency: 2 },
            );
            images = filtered.kept.map((item) => item.value);
            writeLog(
              "AI_FILTER",
              `source=${source} rating=${parsed.rating} tags="${parsed.tags.join(",")}" candidates=${downloaded.length} kept=${images.length} rejected_metadata=${filtered.rejectedMetadata} rejected_vision=${filtered.rejectedVision} degraded=${filtered.degraded}`,
            );
            if (images.length === 0) {
              await sendText(reply, `Gambar ${label} tidak ditemukan untuk tag tersebut.`);
              return false;
            }
          } else {
            writeLog(
              "AI_FILTER",
              `source=${source} enabled=false rating=${parsed.rating} tags="${parsed.tags.join(",")}" candidates=${downloaded.length} kept=${images.length} rejected_metadata=0 rejected_vision=0 degraded=false`,
            );
          }

          const album = images.map(({ post, buffer }, index) => {
            const caption = captionFor(post);
            return {
              image: buffer,
              ...(caption ? { caption } : {}),
              fileName: `${source}-${post.id ?? index + 1}.jpg`,
            };
          });
          await sendImageAlbum(reply, album);
          return;
        } catch (error) {
          logCommandError(`whatsapp .${source}`, error);
          if (isMediaSendTimeout(error)) return false;
          const reason = error instanceof Error ? error.message : String(error);
          await sendText(reply, `Pencarian ${label} gagal: ${reason}`);
          return false;
        }
      });
    },
  };
}

export const gelbooruCommand = makeBooruCommand("gelbooru");
export const danbooruCommand = makeBooruCommand("danbooru");
