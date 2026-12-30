import { logCommandError } from "../../../lib/command-error.js";
import { readFile } from "node:fs/promises";
import { getCommandPrefix, getMaxDurationMinutes } from "../../../lib/config.js";
import { exceedsUploadLimit, uploadLimitError } from "../../../lib/media.js";
import { buildPlayCaption, formatSearchList, type PlayMeta, type SearchResult } from "../../../lib/play.js";
import { fetchPlayThumbnail } from "../../../lib/play-thumbnail.js";
import { DURATION_LIMIT_MESSAGE, durationLimitError, parsePlayLink, resolvePlayInput } from "../../../lib/playlink.js";
import { makeTempDir, removeDir } from "../../../lib/temp.js";
import { htmlToWhatsApp } from "../../../lib/text.js";
import { downloadAudio, probeInfo } from "../../../lib/youtube.js";
import {
  searchYouTubeMusic,
  YTMUSIC_EMPTY_MESSAGE,
  YTMUSIC_SEARCH_FAILED_MESSAGE,
} from "../../../lib/ytmusic.js";
import { isMediaSendTimeout, replyTo, sendAudio, sendImage, sendText, withProcessingReaction } from "../reply.js";
import { WaPlaySessionStore } from "../session.js";
import type { IncomingMessage, WaCommand } from "../types.js";

export const playStore = new WaPlaySessionStore();

export interface PlayDeliveryDeps {
  probe: typeof probeInfo;
  download: typeof downloadAudio;
  thumbnail?: typeof fetchPlayThumbnail;
}

export interface PlayCommandDeps extends PlayDeliveryDeps {
  searchMusic: (query: string) => Promise<SearchResult[]>;
}

const DEFAULT_DEPS: PlayDeliveryDeps = { probe: probeInfo, download: downloadAudio, thumbnail: fetchPlayThumbnail };
const DEFAULT_COMMAND_DEPS: PlayCommandDeps = { ...DEFAULT_DEPS, searchMusic: searchYouTubeMusic };

async function sendTrackInfo(message: IncomingMessage, meta: PlayMeta, deps: PlayDeliveryDeps): Promise<void> {
  const reply = replyTo(message);
  const caption = htmlToWhatsApp(buildPlayCaption(meta, "audio"));
  if (meta.thumbnail) {
    const loadThumbnail = deps.thumbnail ?? fetchPlayThumbnail;
    const thumbnail = await loadThumbnail(meta.thumbnail);
    if (thumbnail) {
      try {
        await sendImage(reply, thumbnail.data, caption, thumbnail.fileName);
        return;
      } catch (error) {
        logCommandError("whatsapp .play cover", error);
      }
    }
  }
  await sendText(reply, caption);
}

async function downloadAndSendAudio(
  message: IncomingMessage,
  target: { url: string; meta: PlayMeta; infoJson?: string },
  deps: PlayDeliveryDeps = DEFAULT_DEPS,
): Promise<boolean> {
  const reply = replyTo(message);
  await sendTrackInfo(message, target.meta, deps);
  await sendText(reply, "Sedang mengunduh audio…");
  const dir = await makeTempDir("wa-play");
  try {
    const result = await deps.download(dir, target.url, { infoJson: target.infoJson });
    if (!result) {
      await sendText(reply, "Pengunduhan gagal.");
      return false;
    }

    const buffer = await readFile(result.path);
    if (exceedsUploadLimit(buffer.length)) {
      await sendText(reply, uploadLimitError(buffer.length));
      return false;
    }

    await sendAudio(reply, buffer, target.meta.duration);
    return true;
  } catch (error) {
    logCommandError("whatsapp .play", error);
    if (isMediaSendTimeout(error)) return false;
    const reason = error instanceof Error ? error.message : String(error);
    await sendText(reply, `Pengunduhan gagal: ${reason}`);
    return false;
  } finally {
    await removeDir(dir);
  }
}

async function searchAndList(
  message: IncomingMessage,
  query: string,
  deps: PlayCommandDeps,
): Promise<void> {
  const reply = replyTo(message);
  await withProcessingReaction(message, async () => {
    await sendText(reply, "Sedang mencari lagu di YouTube Music…");
    let results: SearchResult[];
    try {
      results = await deps.searchMusic(query);
    } catch (error) {
      logCommandError("whatsapp .play", error);
      await sendText(reply, YTMUSIC_SEARCH_FAILED_MESSAGE);
      return false;
    }
    if (results.length === 0) {
      await sendText(reply, YTMUSIC_EMPTY_MESSAGE);
      return false;
    }

    playStore.create({
      chatId: message.chatId,
      userId: message.userId,
      results,
    });
    await sendText(reply, htmlToWhatsApp(formatSearchList(results)));
  });
}

async function playLink(
  message: IncomingMessage,
  query: string,
  deps: PlayCommandDeps,
): Promise<void> {
  const reply = replyTo(message);
  await withProcessingReaction(message, async () => {
    await sendText(reply, "Sedang mengambil info media…");
    const resolved = await resolvePlayInput(query, {
      searchMusic: deps.searchMusic,
      probe: deps.probe,
    });
    if (resolved.type === "error") {
      await sendText(reply, resolved.message);
      return false;
    }
    if (resolved.type !== "media") return false;

    const { url, meta, infoJson } = resolved.value;
    const sent = await downloadAndSendAudio(message, { url, meta, infoJson }, deps);
    return sent ? undefined : false;
  });
}

export async function runPlay(
  message: IncomingMessage,
  args: string,
  deps: PlayCommandDeps = DEFAULT_COMMAND_DEPS,
): Promise<void> {
  const reply = replyTo(message);
  const prefix = getCommandPrefix();
  const query = args.trim();

  if (!query) {
    await sendText(reply, `Cara pakai: ${prefix}play <judul lagu atau tautan>`);
    return;
  }

  const parsed = parsePlayLink(query);

  // Unsupported domain or a playlist/album link: reject without any network call.
  if (parsed.type === "error") {
    await sendText(reply, parsed.message);
    return;
  }

  if (parsed.type === "search") {
    await searchAndList(message, query, deps);
    return;
  }

  await playLink(message, query, deps);
}

export const playCommand: WaCommand = {
  name: "play",
  run: async ({ message, args }) => {
    await runPlay(message, args);
  },
};

// Handles the numbered follow-up for an in-progress ".play". Returns true when
// the message was consumed, so the router does not treat it as a new command.
export async function maybeHandlePlayReply(
  message: IncomingMessage,
  deps: PlayDeliveryDeps = DEFAULT_DEPS,
): Promise<boolean> {
  const session = playStore.get(message.chatId, message.userId);
  if (!session) return false;

  const text = message.text.trim();
  const reply = replyTo(message);
  const prefix = getCommandPrefix();

  // Let real commands through instead of swallowing them.
  if (text.startsWith(prefix) || text.startsWith("$") || text.startsWith("!")) return false;

  const num = Number.parseInt(text, 10);
  if (!/^\d+$/.test(text) || num < 1 || num > session.results.length) {
    await sendText(
      reply,
      `Balas dengan angka 1 sampai ${session.results.length}, atau kirim ${prefix}play <kata kunci> untuk mencari lagi.`,
    );
    return true;
  }

  const selected = session.results[num - 1]!;
  const maxMinutes = getMaxDurationMinutes();
  if (durationLimitError({ title: selected.title, duration: selected.duration }, maxMinutes)) {
    await sendText(reply, DURATION_LIMIT_MESSAGE);
    return true;
  }

  await withProcessingReaction(message, async () => {
    let infoJson: string | undefined;
    let meta: PlayMeta = {
      id: selected.id,
      title: selected.title,
      uploader: selected.uploader,
      ...(selected.album ? { album: selected.album } : {}),
      duration: selected.duration,
      webpageUrl: selected.url,
      thumbnail: selected.thumbnail,
    };

    if (selected.duration === undefined) {
      await sendText(reply, "Sedang mengambil info media…");
      const probed = await deps.probe(selected.url);
      if (probed) {
        infoJson = probed.infoJson;
        const album = probed.meta.album ?? selected.album;
        meta = {
          ...probed.meta,
          thumbnail: probed.meta.thumbnail ?? selected.thumbnail,
          ...(album ? { album } : {}),
        };
      }
    }

    if (durationLimitError(meta, maxMinutes)) {
      await sendText(reply, DURATION_LIMIT_MESSAGE);
      return false;
    }

    playStore.delete(session.chatId, session.userId);
    const sent = await downloadAndSendAudio(message, { url: selected.url, meta, infoJson }, deps);
    return sent ? undefined : false;
  });
  return true;
}
