import { logCommandError } from "../../lib/command-error.js";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { sendVideo, type ReplyTarget } from "./reply.js";

export const EASTER_EGG_AMOUNT = 5_000;
const VIDEO_PATH = fileURLToPath(new URL("../../../assets/easter-egg-5000.mp4", import.meta.url));

let cachedVideo: Buffer | null = null;

async function loadVideo(): Promise<Buffer> {
  if (cachedVideo) return cachedVideo;
  const video = await readFile(VIDEO_PATH);
  cachedVideo = video;
  return video;
}

export function isEasterEggAmount(amount: number | null | undefined): boolean {
  return amount === EASTER_EGG_AMOUNT;
}

export async function maybeSendEasterEgg(
  target: ReplyTarget,
  amount: number | null | undefined,
): Promise<void> {
  if (!isEasterEggAmount(amount)) return;
  try {
    const video = await loadVideo();
    await sendVideo(target, video, undefined, "easter-egg-5000.mp4");
  } catch (error) {
    logCommandError("whatsapp easter egg", error);
  }
}
