import { exec } from "./exec.js";
import { TOOLS } from "./tools.js";

const PHOTO_MAX = 176;
const VIDEO_WIDTH = 176;
const VIDEO_HEIGHT = 144;
const VIDEO_FPS = 8;
const VIDEO_BITRATE = "35k";
const VIDEO_MAXRATE = "45k";
const VIDEO_BUFSIZE = "70k";
const VIDEO_GOP = "16";
const VIDEO_AUDIO_BITRATE = "16k";
const VIDEO_AUDIO_RATE = "11025";
const VIDEO_TIMEOUT_MS = 120_000;
const VIDEO_FILTER = `fps=${VIDEO_FPS},scale=${VIDEO_WIDTH}:${VIDEO_HEIGHT}:flags=neighbor,noise=alls=35:allf=t+u,eq=contrast=1.4:saturation=0.55:brightness=-0.04`;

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

export function burikVideoArgs(input: string, output: string): string[] {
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
    VIDEO_FILTER,
    "-c:v",
    "libx264",
    "-preset",
    "ultrafast",
    "-profile:v",
    "baseline",
    "-pix_fmt",
    "yuv420p",
    "-b:v",
    VIDEO_BITRATE,
    "-maxrate",
    VIDEO_MAXRATE,
    "-bufsize",
    VIDEO_BUFSIZE,
    "-g",
    VIDEO_GOP,
    "-c:a",
    "aac",
    "-b:a",
    VIDEO_AUDIO_BITRATE,
    "-ar",
    VIDEO_AUDIO_RATE,
    "-ac",
    "1",
    "-movflags",
    "+faststart",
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
  const { code, stderr } = await run(burikVideoArgs(input, output), VIDEO_TIMEOUT_MS);
  if (code !== 0) {
    throw new Error(`Gagal mengompres video dengan ffmpeg: ${stderr.trim() || "ffmpeg gagal"}`);
  }
}
