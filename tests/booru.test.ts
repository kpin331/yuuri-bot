import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { clearAiImageCache } from "../src/lib/ai-image.js";
import { BOT_VERSION } from "../src/lib/bot-info.js";
import {
  booruRatingTag,
  buildBooruQueryTags,
  danbooruUserAgent,
  downloadBooruImage,
  isBooruRatingAllowed,
  isDanbooruHost,
  isStillImageUrl,
  normalizeBooruRating,
  parseBooruArgs,
  searchDanbooru,
  searchGelbooru,
} from "../src/lib/booru.js";
import { closeDatabase, initDatabase } from "../src/lib/db.js";
import { setNsfwEnabled } from "../src/lib/nsfw-setting.js";
import { danbooruCommand, gelbooruCommand } from "../src/platform/whatsapp/commands/booru.js";
import type { IncomingMessage } from "../src/platform/whatsapp/types.js";

const ENV_KEYS = [
  "GELBOORU_API_KEY",
  "GELBOORU_USER_ID",
  "DANBOORU_USERNAME",
  "DANBOORU_API_KEY",
  "AI_IMAGE_FILTER",
  "GEMINI_API",
  "OPENROUTER_API",
  "GEMINI_MODEL",
  "AI_IMAGE_FILTER_MODEL",
] as const;

let saved: Record<string, string | undefined> = {};

function urlOf(input: Parameters<typeof fetch>[0]): URL {
  if (input instanceof URL) return input;
  if (typeof input === "string") return new URL(input);
  return new URL(input.url);
}

beforeEach(() => {
  saved = {};
  for (const key of ENV_KEYS) {
    saved[key] = process.env[key];
    delete process.env[key];
  }
  clearAiImageCache();
  closeDatabase();
  initDatabase(":memory:");
});

afterEach(() => {
  closeDatabase();
  clearAiImageCache();
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key]!;
  }
});

describe("booru argument parsing and rating rules", () => {
  it("parses comma-separated tags with a final rating", () => {
    assert.deepEqual(parseBooruArgs("cat, dog,  blue_sky  aman"), {
      tags: ["cat", "dog", "blue_sky"],
      rating: "aman",
    });
    assert.deepEqual(parseBooruArgs("cat moderate"), { tags: ["cat"], rating: "moderate" });
    assert.deepEqual(parseBooruArgs("cat explicit"), { tags: ["cat"], rating: "explicit" });
    assert.equal(parseBooruArgs(""), null);
    assert.equal(parseBooruArgs("cat"), null);
    assert.equal(parseBooruArgs("cat, dog unknown"), null);
    assert.equal(parseBooruArgs(" , aman"), null);
  });

  it("normalizes rating aliases and rejects unknown values", () => {
    assert.equal(normalizeBooruRating("aman"), "aman");
    assert.equal(normalizeBooruRating("SAFE"), "aman");
    assert.equal(normalizeBooruRating("Moderate"), "moderate");
    assert.equal(normalizeBooruRating("explicit"), "explicit");
    assert.equal(normalizeBooruRating("unknown"), null);
  });

  it("only allows the safe rating while global NSFW is off", () => {
    assert.equal(isBooruRatingAllowed("aman", false), true);
    assert.equal(isBooruRatingAllowed("moderate", false), false);
    assert.equal(isBooruRatingAllowed("explicit", false), false);
    assert.equal(isBooruRatingAllowed("aman", true), true);
    assert.equal(isBooruRatingAllowed("moderate", true), true);
    assert.equal(isBooruRatingAllowed("explicit", true), true);
  });

  it("maps each rating to the source API tag and query", () => {
    assert.equal(booruRatingTag("gelbooru", "aman"), "rating:general");
    assert.equal(booruRatingTag("gelbooru", "moderate"), "rating:questionable");
    assert.equal(booruRatingTag("gelbooru", "explicit"), "rating:explicit");
    assert.equal(booruRatingTag("danbooru", "aman"), "rating:g");
    assert.equal(booruRatingTag("danbooru", "moderate"), "rating:q");
    assert.equal(booruRatingTag("danbooru", "explicit"), "rating:e");
    assert.equal(
      buildBooruQueryTags(["cat", "blue_sky"], "aman", "gelbooru"),
      "cat blue_sky rating:general",
    );
  });

  it("accepts still image URLs only", () => {
    assert.equal(isStillImageUrl("https://img.example/a.jpg"), true);
    assert.equal(isStillImageUrl("https://img.example/a.jpeg?x=1"), true);
    assert.equal(isStillImageUrl("https://img.example/a.png"), true);
    assert.equal(isStillImageUrl("https://img.example/a.webp"), true);
    assert.equal(isStillImageUrl("https://img.example/a.gif"), false);
    assert.equal(isStillImageUrl("https://img.example/a.mp4"), false);
    assert.equal(isStillImageUrl("https://img.example/image"), false);
    assert.equal(isStillImageUrl("https://img.example/a.jpg", "mp4"), false);
    assert.equal(isStillImageUrl("https://img.example/image", "png"), true);
  });
});

describe("booru API requests and normalization", () => {
  it("sends Gelbooru credentials as query parameters and keeps still images", async () => {
    process.env.GELBOORU_API_KEY = "gel-key";
    process.env.GELBOORU_USER_ID = "42";
    let requested: URL | null = null;
    const fetchImpl = (async (input: Parameters<typeof fetch>[0]) => {
      requested = urlOf(input);
      return new Response(JSON.stringify({
        post: [
          {
            id: 1,
            file_url: "https://img.example/a.jpg",
            tags: "cat blue_sky",
            owner: "alice",
            created_at: 1_700_000_000,
            rating: "questionable",
          },
          { id: 2, file_url: "https://img.example/b.mp4", tags: "cat" },
          { id: "3", sample_url: "https://img.example/c.png", tags: "cat" },
          {
            id: 4,
            file_url: "https://img.example/d.webp",
            tags: "cat",
            created_at: "2024-01-02T03:04:05Z",
          },
        ],
      }), { status: 200 });
    }) as typeof fetch;

    const posts = await searchGelbooru(["cat", "dog"], "moderate", { fetchImpl });

    assert.ok(requested);
    assert.equal(requested.hostname, "gelbooru.com");
    assert.equal(requested.searchParams.get("page"), "dapi");
    assert.equal(requested.searchParams.get("s"), "post");
    assert.equal(requested.searchParams.get("q"), "index");
    assert.equal(requested.searchParams.get("json"), "1");
    assert.equal(requested.searchParams.get("tags"), "cat dog rating:questionable");
    assert.equal(requested.searchParams.get("limit"), "5");
    assert.equal(requested.searchParams.get("api_key"), "gel-key");
    assert.equal(requested.searchParams.get("user_id"), "42");

    assert.deepEqual(posts.map((post) => post.id), [1, 3, 4]);
    assert.equal(posts[0]?.imageUrl, "https://img.example/a.jpg");
    assert.deepEqual(posts[0]?.tags, ["cat", "blue_sky"]);
    assert.equal(posts[0]?.author, "alice");
    assert.equal(posts[0]?.date, "2023-11-14");
    assert.match(posts[0]?.pageUrl ?? "", /id=1$/);
    assert.equal(posts[1]?.imageUrl, "https://img.example/c.png");
    assert.equal(posts[2]?.date, "2024-01-02");
  });

  it("sends Danbooru Basic Auth only when both credentials are set", async () => {
    process.env.DANBOORU_USERNAME = "booru-user";
    process.env.DANBOORU_API_KEY = "booru-key";
    let requested: URL | null = null;
    let headers: HeadersInit | undefined;
    const fetchImpl = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      requested = urlOf(input);
      headers = init?.headers;
      return new Response(JSON.stringify([
        {
          id: 10,
          file_ext: "jpg",
          large_file_url: "https://cdn.example/10.jpg",
          file_url: "https://cdn.example/original-10.jpg",
          tag_string: "cat 1girl",
          tag_string_artist: "some_artist",
          created_at: "2024-05-06T07:08:09Z",
          rating: "e",
          source: "https://pixiv.example/1",
        },
        { id: 11, file_ext: "mp4", large_file_url: "https://cdn.example/11.mp4" },
        { id: 12, file_ext: "png", file_url: "https://cdn.example/12.png", is_deleted: true },
        { id: 13, file_ext: "png", file_url: "https://cdn.example/13.png", is_banned: true },
        {
          id: 14,
          file_ext: "webp",
          preview_file_url: "https://cdn.example/14.webp",
          tag_string: "cat",
        },
      ]), { status: 200 });
    }) as typeof fetch;

    const posts = await searchDanbooru(["cat"], "explicit", { fetchImpl });

    assert.ok(requested);
    assert.equal(requested.hostname, "danbooru.donmai.us");
    assert.equal(requested.pathname, "/posts.json");
    assert.equal(requested.searchParams.get("tags"), "cat rating:e");
    assert.equal(requested.searchParams.get("limit"), "5");
    const auth = new Headers(headers).get("authorization");
    assert.equal(auth, `Basic ${Buffer.from("booru-user:booru-key").toString("base64")}`);
    const userAgent = new Headers(headers).get("user-agent");
    assert.equal(userAgent, `YuuriBot/${BOT_VERSION} (user booru-user)`);
    assert.doesNotMatch(userAgent ?? "", /Mozilla/);

    assert.deepEqual(posts.map((post) => post.id), [10, 14]);
    assert.equal(posts[0]?.imageUrl, "https://cdn.example/10.jpg");
    assert.equal(posts[0]?.author, "some artist");
    assert.deepEqual(posts[0]?.tags, ["cat", "1girl"]);
    assert.equal(posts[0]?.date, "2024-05-06");
    assert.equal(posts[0]?.pageUrl, "https://danbooru.donmai.us/posts/10");
    assert.equal(posts[1]?.imageUrl, "https://cdn.example/14.webp");

    delete process.env.DANBOORU_API_KEY;
    let headersWithoutKey: HeadersInit | undefined;
    const fetchWithoutAuth = (async (_input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      headersWithoutKey = init?.headers;
      return new Response(JSON.stringify([]), { status: 200 });
    }) as typeof fetch;
    await searchDanbooru(["cat"], "aman", { fetchImpl: fetchWithoutAuth });
    assert.equal(new Headers(headersWithoutKey).get("authorization"), null);
  });

  it("builds a non-browser Danbooru user agent", () => {
    assert.equal(danbooruUserAgent("booru-user"), `YuuriBot/${BOT_VERSION} (user booru-user)`);
    assert.equal(danbooruUserAgent(undefined), `YuuriBot/${BOT_VERSION}`);
    assert.doesNotMatch(danbooruUserAgent("booru-user"), /Mozilla|Chrome/);
  });

  it("recognizes Danbooru hosts and picks the matching image UA", async () => {
    assert.equal(isDanbooruHost("danbooru.donmai.us"), true);
    assert.equal(isDanbooruHost("cdn.donmai.us"), true);
    assert.equal(isDanbooruHost("gelbooru.com"), false);
    assert.equal(isDanbooruHost("notdonmai.us"), false);

    process.env.DANBOORU_USERNAME = "booru-user";
    const seen: string[] = [];
    const fetchImpl = (async (_input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      seen.push(new Headers(init?.headers).get("user-agent") ?? "");
      return new Response(new Uint8Array([1, 2, 3]), { status: 200 });
    }) as typeof fetch;

    await downloadBooruImage("https://cdn.donmai.us/sample.jpg", fetchImpl);
    await downloadBooruImage("https://img.example/sample.jpg", fetchImpl);

    assert.equal(seen[0], `YuuriBot/${BOT_VERSION} (user booru-user)`);
    assert.match(seen[1] ?? "", /Mozilla\/5\.0/);
  });
});

interface Sent {
  jid: string;
  content: {
    text?: string;
    image?: Buffer;
    react?: unknown;
    album?: { expectedImageCount: number };
  };
}

function makeMessage(text: string): { message: IncomingMessage; sent: Sent[] } {
  const sent: Sent[] = [];
  let counter = 0;
  const sock = {
    sendMessage: async (jid: string, content: Sent["content"]) => {
      counter += 1;
      sent.push({ jid, content });
      return { key: { id: `sent-${counter}` } };
    },
  };
  const message = {
    sock,
    chatId: "chat-1@s.whatsapp.net",
    isGroup: false,
    senderJid: "62811@s.whatsapp.net",
    senderAlt: null,
    userId: "62811",
    phone: "62811",
    name: "Tester",
    text,
    message: { key: { id: "incoming", remoteJid: "chat-1@s.whatsapp.net" } },
    quoted: null,
  } as unknown as IncomingMessage;
  return { message, sent };
}

function imageResponse(): Response {
  return new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), { status: 200 });
}

describe("WhatsApp booru commands", () => {
  it("returns usage when tags or rating are missing", async () => {
    const { message, sent } = makeMessage(".gelbooru cat");
    await gelbooruCommand.run({ message, args: "cat", role: "member" });
    assert.match(sent[0]?.content.text ?? "", /Cara pakai: \.gelbooru <tag,comma,separated> <aman\|moderate\|explicit>/);
  });

  it("blocks explicit ratings while global NSFW is off", async () => {
    let fetched = false;
    globalThis.fetch = (async () => {
      fetched = true;
      return new Response("[]", { status: 200 });
    }) as typeof fetch;
    const { message, sent } = makeMessage(".danbooru cat explicit");
    await danbooruCommand.run({ message, args: "cat explicit", role: "member" });
    assert.equal(fetched, false);
    assert.match(sent[0]?.content.text ?? "", /mode NSFW global aktif/);
  });

  it("sends at most four image messages and allows explicit ratings when NSFW is on", async () => {
    process.env.AI_IMAGE_FILTER = "off";
    setNsfwEnabled(true);
    const requestedUrls: string[] = [];
    globalThis.fetch = (async (input: Parameters<typeof fetch>[0]) => {
      const url = urlOf(input);
      requestedUrls.push(url.toString());
      if (url.hostname.endsWith("gelbooru.com")) {
        return new Response(JSON.stringify({
          post: Array.from({ length: 5 }, (_, index) => ({
            id: index + 1,
            file_url: `https://img.example/${index + 1}.jpg`,
            tags: "cat",
          })),
        }), { status: 200 });
      }
      return imageResponse();
    }) as typeof fetch;

    const { message, sent } = makeMessage(".gelbooru cat explicit");
    await gelbooruCommand.run({ message, args: "cat explicit", role: "member" });

    const apiUrl = new URL(requestedUrls.find((url) => url.includes("gelbooru.com")) ?? "");
    assert.equal(apiUrl.searchParams.get("tags"), "cat rating:explicit");
    const images = sent.filter((item) => Buffer.isBuffer(item.content.image));
    assert.equal(images.length, 4);
    assert.equal(sent.some((item) => item.content.album?.expectedImageCount === 4), true);
    for (const item of sent) {
      assert.doesNotMatch(item.content.text ?? "", /AI|terdeteksi|penyaringan/i);
    }
  });

  it("filters out AI images without announcing it in chat", async () => {
    process.env.AI_IMAGE_FILTER = "on";
    process.env.GEMINI_API = "test-key";
    let visionCalls = 0;
    globalThis.fetch = (async (input: Parameters<typeof fetch>[0]) => {
      const url = urlOf(input);
      if (url.hostname.endsWith("gelbooru.com")) {
        return new Response(JSON.stringify({
          post: Array.from({ length: 5 }, (_, index) => ({
            id: index + 1,
            file_url: `https://img.example/${index + 1}.jpg`,
            tags: "cat",
          })),
        }), { status: 200 });
      }
      if (url.hostname === "generativelanguage.googleapis.com") {
        visionCalls += 1;
        return new Response(JSON.stringify({
          candidates: [{ content: { parts: [{ text: '{"verdict":"ai","reason":"uji"}' }] } }],
        }), { status: 200 });
      }
      return imageResponse();
    }) as typeof fetch;

    const { message, sent } = makeMessage(".gelbooru cat aman");
    await gelbooruCommand.run({ message, args: "cat aman", role: "member" });

    assert.ok(visionCalls > 0);
    assert.equal(sent.some((item) => Buffer.isBuffer(item.content.image)), false);
    assert.ok(sent.some((item) => item.content.text === "Gambar Gelbooru tidak ditemukan untuk tag tersebut."));
    for (const item of sent) {
      assert.doesNotMatch(item.content.text ?? "", /AI|terdeteksi|penyaringan/i);
    }
  });
});
