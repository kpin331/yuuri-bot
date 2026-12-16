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

export async function searchGelbooru(
  tags: string[],
  rating: BooruRating,
  options: BooruFetchOptions = {},
): Promise<BooruPost[]> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const limit = options.limit ?? DEFAULT_LIMIT;
  const url = new URL("https://gelbooru.com/index.php");
  url.searchParams.set("page", "dapi");
  url.searchParams.set("s", "post");
  url.searchParams.set("q", "index");
  url.searchParams.set("json", "1");
  url.searchParams.set("tags", buildBooruQueryTags(tags, rating, "gelbooru"));
  url.searchParams.set("limit", String(limit));

  const apiKey = getGelbooruApiKey();
  const userId = getGelbooruUserId();
  if (apiKey) url.searchParams.set("api_key", apiKey);
  if (userId) url.searchParams.set("user_id", userId);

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

export async function searchDanbooru(
  tags: string[],
  rating: BooruRating,
  options: BooruFetchOptions = {},
): Promise<BooruPost[]> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const limit = options.limit ?? DEFAULT_LIMIT;
  const url = new URL("https://danbooru.donmai.us/posts.json");
  url.searchParams.set("tags", buildBooruQueryTags(tags, rating, "danbooru"));
  url.searchParams.set("limit", String(limit));

  const headers: Record<string, string> = {
    Accept: "application/json",
    "User-Agent": USER_AGENT,
  };
  const username = getDanbooruUsername();
  const apiKey = getDanbooruApiKey();
  if (username && apiKey) {
    headers.Authorization = `Basic ${Buffer.from(`${username}:${apiKey}`, "utf8").toString("base64")}`;
  }

  const response = await fetchImpl(url, {
    headers,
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

export async function downloadBooruImage(imageUrl: string, fetchImpl: FetchLike = fetch): Promise<Buffer> {
  const response = await fetchImpl(imageUrl, {
    headers: { "User-Agent": USER_AGENT },
    signal: AbortSignal.timeout(API_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Gagal mengunduh gambar booru (HTTP ${response.status})`);
  return Buffer.from(await response.arrayBuffer());
}
