import YTMusic from "ytmusic-api";
import { SEARCH_COUNT, type SearchResult } from "./play.js";

export const YTMUSIC_TIMEOUT_MS = 30_000;
export const YTMUSIC_RETRIES = 1;
export const YTMUSIC_RETRY_DELAY_MS = 500;
export const YTMUSIC_SEARCH_FAILED_MESSAGE = "Pencarian YouTube Music sedang gagal. Coba lagi nanti.";
export const YTMUSIC_EMPTY_MESSAGE = "Tidak ada lagu yang ditemukan di YouTube Music.";

export interface YtMusicSong {
  videoId: string;
  name: string;
  artist?: { name?: string | null } | null;
  artists?: Array<{ name?: string | null }> | null;
  album?: { name?: string | null } | null;
  duration?: number | null;
  thumbnails?: Array<{ url?: string | null; width?: number | null; height?: number | null }> | null;
}

export interface YtMusicClient {
  searchSongs(query: string, options?: { limit?: number }): Promise<YtMusicSong[]>;
}

let clientPromise: Promise<YtMusicClient> | null = null;

function getClient(): Promise<YtMusicClient> {
  if (!clientPromise) {
    clientPromise = (async () => {
      const client = new YTMusic();
      await client.initialize({
        GL: "ID",
        HL: "id",
        timeout: YTMUSIC_TIMEOUT_MS,
        retry: { retries: YTMUSIC_RETRIES, delay: YTMUSIC_RETRY_DELAY_MS },
      });
      return client;
    })().catch((error) => {
      clientPromise = null;
      throw error;
    });
  }
  return clientPromise;
}

function youtubeWatchUrl(videoId: string): string {
  return `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
}

function artistOf(song: YtMusicSong): string | undefined {
  const primary = song.artist?.name?.trim();
  if (primary) return primary;
  const names = (song.artists ?? [])
    .map((artist) => artist?.name?.trim())
    .filter((name): name is string => Boolean(name));
  return names.length > 0 ? names.join(", ") : undefined;
}

function thumbnailOf(song: YtMusicSong): string | undefined {
  let best: { url: string; area: number } | undefined;
  for (const thumb of song.thumbnails ?? []) {
    const url = thumb?.url?.trim();
    if (!url || !/^https?:\/\//i.test(url)) continue;
    const area = Math.max(0, Number(thumb.width) || 0) * Math.max(0, Number(thumb.height) || 0);
    if (!best || area > best.area) best = { url, area };
  }
  return best?.url;
}

// Maps song-only YouTube Music results to the shared search list format.
export function mapYtMusicSongs(songs: YtMusicSong[], count: number = SEARCH_COUNT): SearchResult[] {
  const results: SearchResult[] = [];
  if (!Number.isFinite(count) || count <= 0) return results;
  const seen = new Set<string>();
  for (const song of Array.isArray(songs) ? songs : []) {
    if (!song || typeof song !== "object") continue;
    const videoId = typeof song.videoId === "string" ? song.videoId.trim() : "";
    if (!videoId || seen.has(videoId)) continue;
    seen.add(videoId);
    const title = (typeof song.name === "string" ? song.name.trim() : "") || videoId;
    const duration =
      typeof song.duration === "number" && Number.isFinite(song.duration) && song.duration >= 0
        ? Math.floor(song.duration)
        : undefined;
    const uploader = artistOf(song);
    const album = typeof song.album?.name === "string" ? song.album.name.trim() : "";
    const thumbnail = thumbnailOf(song);
    results.push({
      index: results.length + 1,
      id: videoId,
      title,
      url: youtubeWatchUrl(videoId),
      ...(duration !== undefined ? { duration } : {}),
      ...(uploader ? { uploader } : {}),
      ...(album ? { album } : {}),
      ...(thumbnail ? { thumbnail } : {}),
    });
    if (results.length >= count) break;
  }
  return results;
}

// Searches the Songs tab of YouTube Music. Throws when the service itself
// fails so callers can tell an outage apart from an empty result list.
export async function searchYouTubeMusic(
  query: string,
  client?: YtMusicClient,
): Promise<SearchResult[]> {
  const active = client ?? await getClient();
  const songs = await active.searchSongs(query, { limit: SEARCH_COUNT });
  return mapYtMusicSongs(Array.isArray(songs) ? songs : [], SEARCH_COUNT);
}
