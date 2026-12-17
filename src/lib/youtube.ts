import { readdir, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { getPlayVideoHeight } from "./config.js";
import { exec } from "./exec.js";
import { exceedsUploadLimit, MAX_UPLOAD_BYTES } from "./media.js";
import {
  DOWNLOAD_TIMEOUT_MS,
  extractPlayMeta,
  parseSearchEntries,
  PROBE_TIMEOUT_MS,
  SEARCH_COUNT,
  SEARCH_TIMEOUT_MS,
  type PlayMeta,
  type SearchResult,
} from "./play.js";
import { impersonateArgs, TOOLS, ytDlpCookieArgs } from "./tools.js";
import {
  AUDIO_FORMAT_SELECTOR,
  chooseVideoHeight,
  fallbackVideoHeight,
  videoFormatSelector,
} from "./ytdlp-format.js";

export interface Download {
  path: string;
}

export interface ProbedMedia {
  meta: PlayMeta;
  infoJson: string;
}

export interface DownloadOptions {
  infoJson?: string;
}

export interface VideoDownloadOptions extends DownloadOptions {
  duration?: number;
  maxHeight?: number;
}

const INFO_JSON_NAME = "media.info.json";

// Scans a directory for the file yt-dlp just produced, skipping its side files.
async function findOutput(dir: string): Promise<string | null> {
  const entries = await readdir(dir);
  for (const name of entries) {
    if (name.endsWith(".part") || name.endsWith(".json") || name.endsWith(".ytdl")) continue;
    const full = join(dir, name);
    const info = await stat(full);
    if (info.isFile() && info.size > 0) return full;
  }
  return null;
}

async function clearOutputs(dir: string): Promise<void> {
  const entries = await readdir(dir);
  await Promise.all(entries
    .filter((name) => name.startsWith("media.") && name !== INFO_JSON_NAME)
    .map((name) => rm(join(dir, name), { force: true, recursive: true })));
}

export function mediaDownloadArgs(
  extra: string[],
  outputTemplate: string,
  target: { url: string; infoJsonPath?: string },
): string[] {
  const loadInfo = target.infoJsonPath
    ? ["--load-info-json", target.infoJsonPath]
    : [];
  const source = target.infoJsonPath ? [] : [target.url];
  return [
    "--no-warnings",
    "--no-progress",
    "--no-mtime",
    ...impersonateArgs(),
    ...ytDlpCookieArgs(),
    ...extra,
    ...loadInfo,
    "-o",
    outputTemplate,
    ...source,
  ];
}

async function runYtDlp(
  dir: string,
  target: { url: string; infoJson?: string },
  extra: string[],
): Promise<Download | null> {
  const output = join(dir, "media.%(ext)s");

  if (target.infoJson) {
    const infoPath = join(dir, INFO_JSON_NAME);
    try {
      await writeFile(infoPath, target.infoJson, "utf8");
      const { code } = await exec(
        TOOLS.ytDlp,
        mediaDownloadArgs(extra, output, { url: target.url, infoJsonPath: infoPath }),
        { timeoutMs: DOWNLOAD_TIMEOUT_MS },
      );
      if (code === 0) {
        const path = await findOutput(dir);
        if (path) return { path };
      }
    } catch {
      // Fall through to a fresh metadata extraction below.
    }
    // Format URLs in the info JSON can expire before the user picks a format.
    await clearOutputs(dir);
  }

  try {
    const { code } = await exec(
      TOOLS.ytDlp,
      mediaDownloadArgs(extra, output, { url: target.url }),
      { timeoutMs: DOWNLOAD_TIMEOUT_MS },
    );
    if (code !== 0) return null;
  } catch {
    return null;
  }

  const path = await findOutput(dir);
  return path ? { path } : null;
}

// Runs a YouTube search through yt-dlp and parses the flat playlist into results.
export async function searchYouTube(query: string): Promise<SearchResult[]> {
  try {
    const { code, stdout } = await exec(
      TOOLS.ytDlp,
      [
        "--no-warnings",
        "--no-progress",
        ...impersonateArgs(),
        ...ytDlpCookieArgs(),
        "--dump-single-json",
        "--flat-playlist",
        `ytsearch${SEARCH_COUNT}:${query}`,
      ],
      { timeoutMs: SEARCH_TIMEOUT_MS },
    );
    if (code !== 0) return [];
    return parseSearchEntries(JSON.parse(stdout), SEARCH_COUNT);
  } catch {
    return [];
  }
}

// Reads metadata for a single media URL without downloading it. The raw JSON is
// kept so the download step can reuse the resolved format URLs.
export async function probeInfo(url: string): Promise<ProbedMedia | null> {
  try {
    const { code, stdout } = await exec(
      TOOLS.ytDlp,
      [
        "--no-warnings",
        "--no-progress",
        ...impersonateArgs(),
        ...ytDlpCookieArgs(),
        "--dump-single-json",
        "--no-playlist",
        url,
      ],
      { timeoutMs: PROBE_TIMEOUT_MS },
    );
    if (code !== 0) return null;
    const meta = extractPlayMeta(JSON.parse(stdout));
    return meta ? { meta, infoJson: stdout } : null;
  } catch {
    return null;
  }
}

// Downloads the best audio track and converts it to m4a.
export function downloadAudio(
  dir: string,
  url: string,
  options: DownloadOptions = {},
): Promise<Download | null> {
  return runYtDlp(dir, { url, infoJson: options.infoJson }, [
    "-f",
    AUDIO_FORMAT_SELECTOR,
    "-x",
    "--audio-format",
    "m4a",
    "--audio-quality",
    "0",
  ]);
}

// Downloads video at the tallest quality that fits the upload limit, preferring
// H.264/AAC so WhatsApp does not need a re-encode.
export async function downloadVideo(
  dir: string,
  url: string,
  options: VideoDownloadOptions = {},
): Promise<Download | null> {
  const height = chooseVideoHeight({
    infoJson: options.infoJson,
    preferredHeight: options.maxHeight ?? getPlayVideoHeight(),
    duration: options.duration,
    maxBytes: MAX_UPLOAD_BYTES,
  });
  const first = await runYtDlp(dir, { url, infoJson: options.infoJson }, [
    "-f",
    videoFormatSelector(height),
    "--merge-output-format",
    "mp4",
  ]);
  if (first) {
    const size = (await stat(first.path)).size;
    if (!exceedsUploadLimit(size)) return first;
    await rm(first.path, { force: true });
  }
  await clearOutputs(dir);

  // Sites without per-format sizes can still surprise the estimate, so retry
  // once at a smaller height instead of failing the request.
  return runYtDlp(dir, { url }, [
    "-f",
    videoFormatSelector(fallbackVideoHeight(height)),
    "--merge-output-format",
    "mp4",
  ]);
}
