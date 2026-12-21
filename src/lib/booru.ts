import { lookup as systemLookup } from "node:dns";
import { Resolver } from "node:dns/promises";
import { request as httpRequest, type IncomingMessage } from "node:http";
import { request as httpsRequest, type RequestOptions as HttpsRequestOptions } from "node:https";
import type { LookupFunction } from "node:net";
import { BOT_VERSION } from "./bot-info.js";
import {
  getDanbooruApiKey,
  getDanbooruUsername,
  getGelbooruApiKey,
  getGelbooruUserId,
} from "./config.js";

export type BooruSource = "gelbooru" | "danbooru";
export type BooruRating = "aman" | "moderate" | "explicit";
export type FetchLike = typeof fetch;

export interface ParsedBooruArgs {
  tags: string[];
  rating: BooruRating;
}

export interface BooruPost {
  id: number | string;
  imageUrl: string;
  pageUrl: string;
  tags: string[];
  author?: string;
  date?: string;
  rating?: string;
  source?: string;
}

export interface BooruFetchOptions {
  fetchImpl?: FetchLike;
  limit?: number;
}

const API_TIMEOUT_MS = 20_000;
const DEFAULT_LIMIT = 5;
const STILL_IMAGE_EXTENSIONS = new Set(["jpg", "jpeg", "png", "webp"]);
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const DANBOORU_USER_AGENT_NAME = "YuuriBot";
const DANBOORU_HOST_PATTERN = /(^|\.)donmai\.us$/i;
const DANBOORU_DNS_SERVERS = ["1.1.1.1", "1.0.0.1"];

export function isDanbooruHost(hostname: string): boolean {
  return DANBOORU_HOST_PATTERN.test(hostname);
}

function isDanbooruUrl(value: string): boolean {
  try {
    return isDanbooruHost(new URL(value).hostname);
  } catch {
    return false;
  }
}

export function danbooruUserAgent(username?: string | null): string {
  const base = `${DANBOORU_USER_AGENT_NAME}/${BOT_VERSION}`;
  const user = username?.trim();
  return user ? `${base} (user ${user})` : base;
}

// The ISP DNS hijacks danbooru.donmai.us and cdn.donmai.us on some networks.
const danbooruResolver = new Resolver({ timeout: 5_000, tries: 2 });
danbooruResolver.setServers(DANBOORU_DNS_SERVERS);
const fallbackLookup = systemLookup as LookupFunction;

const danbooruLookup: LookupFunction = (hostname, options, callback) => {
  if (!isDanbooruHost(hostname)) {
    fallbackLookup(hostname, options, callback);
    return;
  }
  danbooruResolver.resolve4(hostname).then(
    (addresses) => {
      const [first] = addresses;
      if (!first) {
        fallbackLookup(hostname, options, callback);
        return;
      }
      if (options.all) {
        callback(null, addresses.map((address) => ({ address, family: 4 })));
      } else {
        callback(null, first, 4);
      }
    },
    () => fallbackLookup(hostname, options, callback),
  );
};

function toRequestUrl(input: Parameters<typeof fetch>[0]): URL {
  if (input instanceof URL) return input;
  if (typeof input === "string") return new URL(input);
  return new URL(input.url);
}

function requestWithLookup(
  url: URL,
  init: RequestInit,
  lookup: LookupFunction,
  redirectsLeft = 5,
): Promise<Response> {
  return new Promise((resolve, reject) => {
    const headerObject: Record<string, string> = {};
    new Headers(init.headers).forEach((value, key) => {
      headerObject[key] = value;
    });
    const options: HttpsRequestOptions = {
      method: init.method ?? "GET",
      headers: headerObject,
      lookup,
      signal: init.signal ?? undefined,
    };
    const onResponse = (res: IncomingMessage): void => {
      const status = res.statusCode ?? 0;
      const location = res.headers.location;
      if (status >= 300 && status < 400 && location && redirectsLeft > 0) {
        res.resume();
        const nextUrl = new URL(location, url);
        let nextInit = init;
        if (nextUrl.origin !== url.origin) {
          const nextHeaders = new Headers(init.headers);
          nextHeaders.delete("authorization");
          nextHeaders.delete("cookie");
          nextInit = { ...init, headers: nextHeaders };
        }
        requestWithLookup(nextUrl, nextInit, lookup, redirectsLeft - 1).then(resolve, reject);
        return;
      }
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("error", reject);
      res.on("end", () => {
        const responseHeaders = new Headers();
        for (const [key, value] of Object.entries(res.headers)) {
          if (Array.isArray(value)) {
            for (const item of value) responseHeaders.append(key, item);
          } else if (value !== undefined) {
            responseHeaders.set(key, value);
          }
        }
        resolve(
          new Response(Buffer.concat(chunks), {
            status,
            statusText: res.statusMessage,
            headers: responseHeaders,
          }),
        );
      });
    };
    const req =
      url.protocol === "http:"
        ? httpRequest(url, options, onResponse)
        : httpsRequest(url, options, onResponse);
    req.on("error", reject);
    req.end();
  });
}

const danbooruFetch: typeof fetch = (input, init) => {
  const url = toRequestUrl(input);
  return requestWithLookup(url, init ?? {}, danbooruLookup);
};

export function normalizeBooruRating(value: string): BooruRating | null {
  const normalized = value.trim().toLowerCase();
  if (normalized === "aman" || normalized === "safe") return "aman";
  if (normalized === "moderate") return "moderate";
  if (normalized === "explicit") return "explicit";
  return null;
}

export function parseBooruArgs(raw: string): ParsedBooruArgs | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const match = /^([\s\S]*?)\s+(\S+)$/.exec(trimmed);
  if (!match) return null;

  const rating = normalizeBooruRating(match[2] ?? "");
  if (!rating) return null;

  const tags = (match[1] ?? "")
    .split(",")
    .map((tag) => tag.trim())
    .filter((tag) => tag.length > 0);
  if (tags.length === 0) return null;
  return { tags, rating };
}

export function isBooruRatingAllowed(rating: BooruRating, nsfwEnabled: boolean): boolean {
  return nsfwEnabled || rating === "aman";
}

export function booruRatingTag(source: BooruSource, rating: BooruRating): string {
  if (source === "gelbooru") {
    if (rating === "moderate") return "rating:questionable";
    if (rating === "explicit") return "rating:explicit";
    return "rating:general";
  }
  if (rating === "moderate") return "rating:q";
  if (rating === "explicit") return "rating:e";
  return "rating:g";
}

export function buildBooruQueryTags(tags: string[], rating: BooruRating, source: BooruSource): string {
  return [...tags, booruRatingTag(source, rating)].join(" ");
}

export function isStillImageUrl(url: string, declaredExtension?: string | null): boolean {
  const ext = (declaredExtension ?? "").trim().replace(/^\./, "").toLowerCase();
  if (ext) return STILL_IMAGE_EXTENSIONS.has(ext);
  try {
    const pathname = new URL(url).pathname;
    const match = /\.([A-Za-z0-9]+)$/.exec(pathname);
    return match ? STILL_IMAGE_EXTENSIONS.has((match[1] ?? "").toLowerCase()) : false;
  } catch {
    return /\.(?:jpe?g|png|webp)(?:$|[?#])/i.test(url);
  }
}

function trimmedString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function formatTimestamp(value: unknown): string | undefined {
  const numeric =
    typeof value === "number"
      ? value
      : typeof value === "string" && /^\d{9,13}$/.test(value.trim())
        ? Number(value.trim())
        : null;
  if (numeric !== null && Number.isFinite(numeric)) {
    const ms = numeric > 1_000_000_000_000 ? numeric : numeric * 1000;
    return new Date(ms).toISOString().slice(0, 10);
  }
  const text = trimmedString(value);
  if (!text) return undefined;
  return text.slice(0, 10);
}

function optionalNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return undefined;
}

interface GelbooruRawPost {
  id?: unknown;
  file_url?: unknown;
  sample_url?: unknown;
  owner?: unknown;
  tags?: unknown;
  rating?: unknown;
  created_at?: unknown;
  source?: unknown;
}

function normalizeGelbooruPost(raw: GelbooruRawPost): BooruPost | null {
  const idValue = optionalNumber(raw.id);
  const id = idValue !== undefined ? idValue : trimmedString(raw.id);
  if (id === undefined) return null;

  const imageUrl = trimmedString(raw.file_url) ?? trimmedString(raw.sample_url);
  if (!imageUrl || !isStillImageUrl(imageUrl)) return null;

  const tags = (trimmedString(raw.tags) ?? "").split(/\s+/).filter(Boolean);
  const author = trimmedString(raw.owner);
  const source = trimmedString(raw.source);
  const result: BooruPost = {
    id,
    imageUrl,
    pageUrl: `https://gelbooru.com/index.php?page=post&s=view&id=${encodeURIComponent(String(id))}`,
    tags,
    rating: trimmedString(raw.rating),
    date: formatTimestamp(raw.created_at),
  };
  if (author) result.author = author;
  if (source) result.source = source;
  return result;
}

interface DanbooruRawPost {
  id?: unknown;
  file_url?: unknown;
  large_file_url?: unknown;
  preview_file_url?: unknown;
  file_ext?: unknown;
  created_at?: unknown;
  tag_string?: unknown;
  tag_string_artist?: unknown;
  uploader_name?: unknown;
  rating?: unknown;
  source?: unknown;
  is_deleted?: unknown;
  is_banned?: unknown;
}

function normalizeDanbooruPost(raw: DanbooruRawPost): BooruPost | null {
  if (raw.is_deleted === true || raw.is_banned === true) return null;
  const idValue = optionalNumber(raw.id);
  const id = idValue !== undefined ? idValue : trimmedString(raw.id);
  if (id === undefined) return null;

  const declaredExt = trimmedString(raw.file_ext);
  const imageUrl =
    trimmedString(raw.large_file_url) ?? trimmedString(raw.file_url) ?? trimmedString(raw.preview_file_url);
  if (!imageUrl || !isStillImageUrl(imageUrl, declaredExt)) return null;

  const tags = (trimmedString(raw.tag_string) ?? "").split(/\s+/).filter(Boolean);
  const artistTags = (trimmedString(raw.tag_string_artist) ?? "").split(/\s+/).filter(Boolean);
  const author =
    artistTags[0]?.replaceAll("_", " ") ?? trimmedString(raw.uploader_name);
  const source = trimmedString(raw.source);
  const result: BooruPost = {
    id,
    imageUrl,
    pageUrl: `https://danbooru.donmai.us/posts/${encodeURIComponent(String(id))}`,
    tags,
    rating: trimmedString(raw.rating),
    date: formatTimestamp(raw.created_at),
  };
  if (author) result.author = author;
  if (source) result.source = source;
  return result;
}

function buildGelbooruUrl(tags: string, limit: number): URL {
  const url = new URL("https://gelbooru.com/index.php");
  url.searchParams.set("page", "dapi");
  url.searchParams.set("s", "post");
  url.searchParams.set("q", "index");
  url.searchParams.set("json", "1");
  url.searchParams.set("tags", tags);
  url.searchParams.set("limit", String(limit));

  const apiKey = getGelbooruApiKey();
  const userId = getGelbooruUserId();
  if (apiKey) url.searchParams.set("api_key", apiKey);
  if (userId) url.searchParams.set("user_id", userId);
  return url;
}

export async function probeGelbooru(
  signal: AbortSignal,
  fetchImpl: FetchLike = fetch,
): Promise<number> {
  const url = buildGelbooruUrl(booruRatingTag("gelbooru", "aman"), 1);
  const response = await fetchImpl(url, {
    headers: { Accept: "application/json", "User-Agent": USER_AGENT },
    signal,
  });
  await response.body?.cancel().catch(() => undefined);
  return response.status;
}

export async function searchGelbooru(
  tags: string[],
  rating: BooruRating,
  options: BooruFetchOptions = {},
): Promise<BooruPost[]> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const limit = options.limit ?? DEFAULT_LIMIT;
  const url = buildGelbooruUrl(buildBooruQueryTags(tags, rating, "gelbooru"), limit);

  const response = await fetchImpl(url, {
    headers: { Accept: "application/json", "User-Agent": USER_AGENT },
    signal: AbortSignal.timeout(API_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Pencarian Gelbooru gagal (HTTP ${response.status})`);

  const data = (await response.json()) as { post?: unknown } | unknown[] | null;
  const rawPosts = Array.isArray(data)
    ? data
    : data && typeof data === "object" && "post" in data
      ? data.post
      : null;
  const list = Array.isArray(rawPosts)
    ? rawPosts
    : rawPosts && typeof rawPosts === "object"
      ? [rawPosts]
      : [];
  return list
    .map((item) => (item && typeof item === "object" ? normalizeGelbooruPost(item as GelbooruRawPost) : null))
    .filter((post): post is BooruPost => post !== null)
    .slice(0, limit);
}

function buildDanbooruUrl(tags: string, limit: number): URL {
  const url = new URL("https://danbooru.donmai.us/posts.json");
  url.searchParams.set("tags", tags);
  url.searchParams.set("limit", String(limit));
  return url;
}

function buildDanbooruHeaders(): Record<string, string> {
  const username = getDanbooruUsername();
  const headers: Record<string, string> = {
    Accept: "application/json",
    "User-Agent": danbooruUserAgent(username),
  };
  const apiKey = getDanbooruApiKey();
  if (username && apiKey) {
    headers.Authorization = `Basic ${Buffer.from(`${username}:${apiKey}`, "utf8").toString("base64")}`;
  }
  return headers;
}

export async function probeDanbooru(
  signal: AbortSignal,
  fetchImpl: FetchLike = danbooruFetch,
): Promise<number> {
  const url = buildDanbooruUrl(booruRatingTag("danbooru", "aman"), 1);
  const response = await fetchImpl(url, {
    headers: buildDanbooruHeaders(),
    signal,
  });
  await response.body?.cancel().catch(() => undefined);
  return response.status;
}

export async function searchDanbooru(
  tags: string[],
  rating: BooruRating,
  options: BooruFetchOptions = {},
): Promise<BooruPost[]> {
  const fetchImpl = options.fetchImpl ?? danbooruFetch;
  const limit = options.limit ?? DEFAULT_LIMIT;
  const url = buildDanbooruUrl(buildBooruQueryTags(tags, rating, "danbooru"), limit);

  const response = await fetchImpl(url, {
    headers: buildDanbooruHeaders(),
    signal: AbortSignal.timeout(API_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Pencarian Danbooru gagal (HTTP ${response.status})`);

  const data = (await response.json()) as unknown;
  if (!Array.isArray(data)) return [];
  return data
    .map((item) => (item && typeof item === "object" ? normalizeDanbooruPost(item as DanbooruRawPost) : null))
    .filter((post): post is BooruPost => post !== null)
    .slice(0, limit);
}

export async function downloadBooruImage(imageUrl: string, fetchImpl?: FetchLike): Promise<Buffer> {
  const danbooruImage = isDanbooruUrl(imageUrl);
  const request = fetchImpl ?? (danbooruImage ? danbooruFetch : fetch);
  const response = await request(imageUrl, {
    headers: {
      "User-Agent": danbooruImage ? danbooruUserAgent(getDanbooruUsername()) : USER_AGENT,
    },
    signal: AbortSignal.timeout(API_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Gagal mengunduh gambar booru (HTTP ${response.status})`);
  return Buffer.from(await response.arrayBuffer());
}
