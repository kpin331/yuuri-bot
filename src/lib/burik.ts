import { exec } from "./exec.js";
import { TOOLS } from "./tools.js";

const PHOTO_MAX = 176;
const VIDEO_LOW_WIDTH = 96;
const VIDEO_LOW_HEIGHT = 72;
const VIDEO_WIDTH = 640;
const VIDEO_HEIGHT = 480;
const VIDEO_FPS = 8;
const VIDEO_BITRATE = "15k";
const VIDEO_TIMEOUT_MS = 120_000;
const VIDEO_FILTER = `scale=${VIDEO_LOW_WIDTH}:${VIDEO_LOW_HEIGHT}:flags=bilinear,fps=${VIDEO_FPS},eq=contrast=1.5:saturation=1.8,noise=alls=30:allf=t,scale=${VIDEO_WIDTH}:${VIDEO_HEIGHT}:flags=neighbor`;
const VIDEO_AUDIO_FILTER =
  "highpass=f=400,lowpass=f=2800,acrusher=bits=4:mix=0.8:samples=10,volume=2";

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
    "-profile:v",
    "baseline",
    "-preset",
    "ultrafast",
    "-b:v",
    VIDEO_BITRATE,
    "-maxrate",
    VIDEO_BITRATE,
    "-bufsize",
    VIDEO_BITRATE,
    "-g",
    "300",
    "-bf",
    "0",
    "-x264-params",
    "aq-mode=0:deblock=-6,-6",
    "-pix_fmt",
    "yuv420p",
    "-af",
    VIDEO_AUDIO_FILTER,
    "-ar",
    "8000",
    "-ac",
    "1",
    "-c:a",
    "aac",
    "-b:a",
    "8k",
    "-movflags",
    "+faststart",
    "-f",
    "mp4",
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
