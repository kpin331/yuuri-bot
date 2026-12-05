import { exec } from "./exec.js";
import { TOOLS } from "./tools.js";

const PHOTO_MAX = 176;
const VIDEO_WIDTH = 176;
const VIDEO_HEIGHT = 144;
const VIDEO_FPS = 10;
const VIDEO_BITRATE = "64k";
const VIDEO_TIMEOUT_MS = 120_000;

export function burikPhotoArgs(input: string, output: string): string[] {
  return [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    "-i",
    input,
    "-vf",
    `scale=${PHOTO_MAX}:${PHOTO_MAX}:force_original_aspect_ratio=decrease:flags=area,format=yuvj420p`,
    "-frames:v",
    "1",
    "-q:v",
    "18",
    "-map_metadata",
    "-1",
    "-an",
    output,
  ];
}

export function burikVideoArgs(
  input: string,
  output: string,
  audioCodec: "amr" | "aac" = "amr",
): string[] {
  const audio = audioCodec === "amr"
    ? ["-c:a", "libopencore_amrnb", "-ar", "8000", "-ac", "1", "-b:a", "4.75k"]
    : ["-c:a", "aac", "-ar", "8000", "-ac", "1", "-b:a", "24k"];

  return [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    "-i",
    input,
    "-map",
    "0:v:0",
    "-map",
    "0:a:0?",
    "-vf",
    `scale=${VIDEO_WIDTH}:${VIDEO_HEIGHT}:force_original_aspect_ratio=decrease:flags=area,pad=${VIDEO_WIDTH}:${VIDEO_HEIGHT}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,fps=${VIDEO_FPS}`,
    "-c:v",
    "h263",
    "-b:v",
    VIDEO_BITRATE,
    "-g",
    "20",
    // H.263 has no -preset; zero motion search is its fastest setting.
    "-motion_est",
    "zero",
    "-pix_fmt",
    "yuv420p",
    ...audio,
    "-f",
    "3gp",
    output,
  ];
}

async function run(args: string[], timeoutMs?: number): Promise<{ code: number; stderr: string }> {
  const options = timeoutMs ? { timeoutMs } : {};
  return exec(TOOLS.ffmpeg, args, options);
}

export async function burikPhoto(input: string, output: string): Promise<void> {
  const { code, stderr } = await run(burikPhotoArgs(input, output));
  if (code !== 0) {
    throw new Error(`Gagal mengompres foto dengan ffmpeg: ${stderr.trim() || "ffmpeg gagal"}`);
  }
}

export async function burikVideo(input: string, output: string): Promise<void> {
  const first = await run(burikVideoArgs(input, output), VIDEO_TIMEOUT_MS);
  if (first.code === 0) return;

  if (/unknown encoder|encoder.*not found/i.test(first.stderr)) {
    const fallback = await run(burikVideoArgs(input, output, "aac"), VIDEO_TIMEOUT_MS);
    if (fallback.code === 0) return;
    throw new Error(`Gagal mengompres video dengan ffmpeg: ${fallback.stderr.trim() || "ffmpeg gagal"}`);
  }

  throw new Error(`Gagal mengompres video dengan ffmpeg: ${first.stderr.trim() || "ffmpeg gagal"}`);
}
