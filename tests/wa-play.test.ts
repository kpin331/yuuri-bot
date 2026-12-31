import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import sharp from "sharp";
import { PLAY_COVER_SIZE } from "../src/lib/play-thumbnail.js";
import type { SearchResult } from "../src/lib/play.js";
import { YTMUSIC_EMPTY_MESSAGE, YTMUSIC_SEARCH_FAILED_MESSAGE } from "../src/lib/ytmusic.js";
import {
  maybeHandlePlayReply,
  playStore,
  runPlay,
} from "../src/platform/whatsapp/commands/play.js";
import type { IncomingMessage } from "../src/platform/whatsapp/types.js";

interface SentContent {
  text?: string;
  image?: Buffer;
  caption?: string;
  audio?: Buffer;
  mimetype?: string;
  seconds?: number;
  react?: { text?: string };
}

interface Sent {
  jid: string;
  content: SentContent;
}

const dirs: string[] = [];

function textMessages(sent: Sent[]): string[] {
  return sent
    .map((item) => item.content.text)
    .filter((text): text is string => typeof text === "string");
}

async function audioFixture(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "wa-play-test-"));
  dirs.push(dir);
  const path = join(dir, "track.m4a");
  await writeFile(path, Buffer.from("audio-bytes"));
  return path;
}

async function wideCoverFixture(): Promise<Buffer> {
  const center = await sharp({
    create: { width: 500, height: 500, channels: 3, background: { r: 0, g: 0, b: 255 } },
  }).png().toBuffer();
  return sharp({
    create: { width: 1000, height: 500, channels: 3, background: { r: 255, g: 0, b: 0 } },
  })
    .composite([{ input: center, left: 250, top: 0 }])
    .png()
    .toBuffer();
}

function makeMessage(text: string, sent: Sent[], events?: string[]): IncomingMessage {
  return {
    sock: {
      sendMessage: async (jid: string, content: unknown) => {
        const parsed = content as SentContent & { react?: { text?: string } };
        sent.push({ jid, content: parsed });
        if (events) {
          if (parsed.react) events.push("react");
          else if (parsed.image) events.push("image");
          else if (parsed.audio) events.push("audio");
          else if (parsed.text) events.push(`text:${parsed.text}`);
          else events.push("other");
        }
        return { key: { id: `sent-${sent.length}` } };
      },
    },
    chatId: "chat-1@s.whatsapp.net",
    isGroup: false,
    senderJid: "62811@s.whatsapp.net",
    senderAlt: null,
    userId: "62811",
    phone: "62811",
    name: "Tester",
    text,
    message: { key: { id: "incoming" } },
    quoted: null,
  } as unknown as IncomingMessage;
}

function sessionWith(result: SearchResult): void {
  playStore.create({
    chatId: "chat-1@s.whatsapp.net",
    userId: "62811",
    results: [result],
  });
}

afterEach(async () => {
  playStore.clear();
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("WhatsApp .play selection", () => {
  it("rejects a long media before downloading and keeps the session", async () => {
    sessionWith({
      index: 1,
      id: "long",
      title: "Long mix",
      url: "https://example.invalid/long",
      duration: 3600,
    });
    const sent: Sent[] = [];
    let probes = 0;
    let downloads = 0;

    const handled = await maybeHandlePlayReply(makeMessage("1", sent), {
      probe: async () => {
        probes += 1;
        return null;
      },
      download: async () => {
        downloads += 1;
        return null;
      },
    });

    assert.equal(handled, true);
    assert.deepEqual(textMessages(sent), ["Durasi terlalu panjang!"]);
    assert.equal(probes, 0);
    assert.equal(downloads, 0);
    assert.ok(playStore.get("chat-1@s.whatsapp.net", "62811"));
  });

  it("downloads audio immediately when the selected result has a duration", async () => {
    const file = await audioFixture();
    sessionWith({
      index: 1,
      id: "clip",
      title: "Short clip",
      url: "https://example.invalid/clip",
      duration: 60,
      uploader: "Uploader",
    });
    const sent: Sent[] = [];
    let probes = 0;
    let downloads = 0;
    let downloadPathArg = "";
    let downloadedUrl = "";

    const handled = await maybeHandlePlayReply(makeMessage("1", sent), {
      probe: async () => {
        probes += 1;
        return null;
      },
      download: async (dir, url) => {
        downloads += 1;
        downloadPathArg = dir;
        downloadedUrl = url;
        return { path: file };
      },
    });

    assert.equal(handled, true);
    assert.equal(probes, 0);
    assert.equal(downloads, 1);
    assert.ok(downloadPathArg.length > 0);
    assert.equal(downloadedUrl, "https://example.invalid/clip");
    assert.equal(playStore.get("chat-1@s.whatsapp.net", "62811"), undefined);
    assert.ok(!textMessages(sent).some((text) => text.includes("Sedang mengunduh audio")));
    assert.ok(!textMessages(sent).some((text) => text.includes("audio atau video")));
    const captionIndex = sent.findIndex((item) => item.content.text?.includes("Short clip"));
    const audioIndex = sent.findIndex((item) => item.content.audio);
    assert.ok(captionIndex >= 0 && audioIndex > captionIndex);
    const audio = sent[audioIndex];
    assert.ok(audio?.content.audio);
    assert.deepEqual(audio?.content.audio, Buffer.from("audio-bytes"));
    assert.equal(audio?.content.mimetype, "audio/mp4");
    assert.equal(audio?.content.seconds, 60);
  });

  it("probes the duration first when missing, then downloads audio right away", async () => {
    const file = await audioFixture();
    sessionWith({
      index: 1,
      id: "clip",
      title: "Short clip",
      url: "https://example.invalid/clip",
      uploader: "Uploader",
      thumbnail: "https://img.test/clip.jpg",
    });
    const sent: Sent[] = [];
    let probedUrl = "";
    let seenInfoJson: string | undefined;

    const handled = await maybeHandlePlayReply(makeMessage("1", sent), {
      probe: async (url) => {
        probedUrl = url;
        return {
          meta: { id: "clip", title: "Probed song", uploader: "Uploader", duration: 75, webpageUrl: url },
          infoJson: '{"id":"clip"}',
        };
      },
      download: async (_dir, _url, options) => {
        seenInfoJson = options?.infoJson;
        return { path: file };
      },
      thumbnail: async () => null,
    });

    assert.equal(handled, true);
    assert.equal(probedUrl, "https://example.invalid/clip");
    assert.equal(seenInfoJson, '{"id":"clip"}');
    assert.ok(textMessages(sent).includes("Sedang mengambil info media…"));
    assert.ok(!textMessages(sent).some((text) => text.includes("Sedang mengunduh audio")));
    assert.ok(textMessages(sent).some((text) => text.includes("Probed song") && text.includes("Uploader")));
    assert.equal(sent.find((item) => item.content.audio)?.content.seconds, 75);
    assert.equal(playStore.get("chat-1@s.whatsapp.net", "62811"), undefined);
  });

  it("downloads both files, then sends the cropped cover before the audio", async () => {
    const file = await audioFixture();
    const cover = await wideCoverFixture();
    sessionWith({
      index: 1,
      id: "clip",
      title: "Short clip",
      url: "https://example.invalid/clip",
      duration: 60,
      uploader: "Artis",
      album: "Album",
      thumbnail: "https://img.test/clip.jpg",
    });
    const sent: Sent[] = [];
    const events: string[] = [];
    let thumbnailUrl = "";

    const handled = await maybeHandlePlayReply(makeMessage("1", sent, events), {
      probe: async () => null,
      download: async () => {
        events.push("download:done");
        return { path: file };
      },
      thumbnail: async (url) => {
        thumbnailUrl = url;
        events.push("thumbnail:done");
        return { data: cover, fileName: "thumbnail.jpg" };
      },
    });

    assert.equal(handled, true);
    assert.equal(thumbnailUrl, "https://img.test/clip.jpg");
    const imageIndex = sent.findIndex((item) => item.content.image);
    const audioIndex = sent.findIndex((item) => item.content.audio);
    assert.ok(imageIndex >= 0 && audioIndex > imageIndex);
    assert.ok(events.indexOf("download:done") >= 0);
    assert.ok(events.indexOf("thumbnail:done") >= 0);
    assert.ok(events.indexOf("download:done") < events.indexOf("image"));
    assert.ok(events.indexOf("thumbnail:done") < events.indexOf("image"));
    assert.ok(!textMessages(sent).some((text) => text.includes("Sedang mengunduh audio")));

    const sentCover = sent[imageIndex]!.content.image!;
    const meta = await sharp(sentCover).metadata();
    assert.equal(meta.width, PLAY_COVER_SIZE);
    assert.equal(meta.height, PLAY_COVER_SIZE);
    const { data, info } = await sharp(sentCover).raw().toBuffer({ resolveWithObject: true });
    const leftOffset = (Math.floor(info.height / 2) * info.width + 10) * info.channels;
    assert.ok(data[leftOffset]! < 50, "side panel color should be gone");
    assert.ok(data[leftOffset + 2]! > 200, "center cover should remain");

    const caption = sent[imageIndex]?.content.caption ?? "";
    assert.ok(caption.includes("Short clip"));
    assert.ok(caption.includes("Artis"));
    assert.ok(caption.includes("1:00"));
    assert.ok(caption.includes("Album"));
  });

  it("falls back to the original thumbnail when it cannot be cropped", async () => {
    const file = await audioFixture();
    sessionWith({
      index: 1,
      id: "clip",
      title: "Short clip",
      url: "https://example.invalid/clip",
      duration: 60,
      thumbnail: "https://img.test/clip.jpg",
    });
    const sent: Sent[] = [];

    const handled = await maybeHandlePlayReply(makeMessage("1", sent), {
      probe: async () => null,
      download: async () => ({ path: file }),
      thumbnail: async () => ({ data: Buffer.from("not-an-image"), fileName: "thumbnail.jpg" }),
    });

    assert.equal(handled, true);
    const imageIndex = sent.findIndex((item) => item.content.image);
    const audioIndex = sent.findIndex((item) => item.content.audio);
    assert.ok(imageIndex >= 0 && audioIndex > imageIndex);
    assert.deepEqual(sent[imageIndex]?.content.image, Buffer.from("not-an-image"));
  });

  it("rejects a probed duration above the limit without downloading", async () => {
    sessionWith({
      index: 1,
      id: "unknown",
      title: "Unknown length",
      url: "https://example.invalid/long",
    });
    const sent: Sent[] = [];
    let downloads = 0;

    const handled = await maybeHandlePlayReply(makeMessage("1", sent), {
      probe: async (url) => ({
        meta: { id: "unknown", title: "Unknown length", duration: 3600, webpageUrl: url },
        infoJson: "{}",
      }),
      download: async () => {
        downloads += 1;
        return null;
      },
    });

    assert.equal(handled, true);
    assert.equal(downloads, 0);
    assert.deepEqual(textMessages(sent), ["Sedang mengambil info media…", "Durasi terlalu panjang!"]);
    assert.ok(playStore.get("chat-1@s.whatsapp.net", "62811"));
  });

  it("asks for a valid result number and keeps the session", async () => {
    sessionWith({
      index: 1,
      id: "a",
      title: "A",
      url: "https://example.invalid/a",
      duration: 30,
    });
    const sent: Sent[] = [];

    const handled = await maybeHandlePlayReply(makeMessage("9", sent), {
      probe: async () => null,
      download: async () => null,
    });

    assert.equal(handled, true);
    assert.match(
      textMessages(sent)[0] ?? "",
      /Balas dengan angka 1 sampai 1, atau kirim .*play <kata kunci> untuk mencari lagi\./,
    );
    assert.ok(playStore.get("chat-1@s.whatsapp.net", "62811"));
  });

  it("ignores real commands while a session exists", async () => {
    sessionWith({
      index: 1,
      id: "a",
      title: "A",
      url: "https://example.invalid/a",
      duration: 30,
    });
    const sent: Sent[] = [];
    const handled = await maybeHandlePlayReply(makeMessage(".play lagu lain", sent), {
      probe: async () => null,
      download: async () => null,
    });
    assert.equal(handled, false);
    assert.deepEqual(sent, []);
  });
});

describe("WhatsApp .play search and links", () => {
  const results: SearchResult[] = [
    {
      index: 1,
      id: "yt1",
      title: "Lagu A",
      uploader: "Artis A",
      url: "https://www.youtube.com/watch?v=yt1",
      duration: 65,
    },
    {
      index: 2,
      id: "yt2",
      title: "Lagu B",
      url: "https://www.youtube.com/watch?v=yt2",
    },
  ];

  it("searches YouTube Music and lists numbered songs with a session", async () => {
    const sent: Sent[] = [];
    let searchQuery = "";

    await runPlay(makeMessage("", sent), "lagu galau", {
      searchMusic: async (query) => {
        searchQuery = query;
        return results;
      },
      probe: async () => null,
      download: async () => null,
    });

    assert.equal(searchQuery, "lagu galau");
    const texts = textMessages(sent);
    assert.ok(texts.includes("Sedang mencari lagu di YouTube Music…"));
    const list = texts.find((text) => text.includes("Hasil YouTube Music"));
    assert.ok(list);
    assert.ok(list?.includes("*Hasil YouTube Music*"));
    assert.ok(list?.includes("1. Lagu A - Artis A _(1:05)_"));
    assert.ok(list?.includes("2. Lagu B"));
    assert.deepEqual(playStore.get("chat-1@s.whatsapp.net", "62811")?.results, results);
  });

  it("reports search failures without creating a session", async () => {
    const sent: Sent[] = [];
    await runPlay(makeMessage("", sent), "error", {
      searchMusic: async () => {
        throw new Error("service down");
      },
      probe: async () => null,
      download: async () => null,
    });
    assert.ok(textMessages(sent).includes(YTMUSIC_SEARCH_FAILED_MESSAGE));
    assert.equal(playStore.get("chat-1@s.whatsapp.net", "62811"), undefined);
  });

  it("reports empty search results without creating a session", async () => {
    const sent: Sent[] = [];
    await runPlay(makeMessage("", sent), "kosong", {
      searchMusic: async () => [],
      probe: async () => null,
      download: async () => null,
    });
    assert.ok(textMessages(sent).includes(YTMUSIC_EMPTY_MESSAGE));
    assert.equal(playStore.get("chat-1@s.whatsapp.net", "62811"), undefined);
  });

  it("probes supported links and downloads their audio without a search", async () => {
    const file = await audioFixture();
    const sent: Sent[] = [];
    let searches = 0;
    let probes = 0;
    let downloads = 0;

    await runPlay(makeMessage("", sent), "https://youtu.be/link123", {
      searchMusic: async () => {
        searches += 1;
        return [];
      },
      probe: async (url) => {
        probes += 1;
        return {
          meta: { id: "link123", title: "Link Song", uploader: "Up", duration: 120, webpageUrl: url },
          infoJson: '{"id":"link123"}',
        };
      },
      download: async () => {
        downloads += 1;
        return { path: file };
      },
    });

    assert.equal(searches, 0);
    assert.equal(probes, 1);
    assert.equal(downloads, 1);
    assert.ok(textMessages(sent).includes("Sedang mengambil info media…"));
    assert.ok(!textMessages(sent).some((text) => text.includes("Sedang mengunduh audio")));
    assert.equal(sent.find((item) => item.content.audio)?.content.seconds, 120);
    assert.equal(playStore.get("chat-1@s.whatsapp.net", "62811"), undefined);
  });
});
