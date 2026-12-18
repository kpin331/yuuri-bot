import { inflateSync } from "node:zlib";
import { isAiImageFilterEnabled } from "./config.js";

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export interface AiImageMetadata {
  flagged: boolean;
  signals: string[];
}

export interface AiImageCheckInput<T> {
  buffer: Buffer;
  value: T;
}

export interface KeptAiImage<T> {
  value: T;
  metadata: AiImageMetadata;
}

export interface AiImageFilterResult<T> {
  kept: KeptAiImage<T>[];
  rejectedMetadata: number;
}

export interface AiImageFilterOptions {
  limit?: number;
}

export function sniffImageMime(buffer: Buffer): string {
  if (isPng(buffer)) return "image/png";
  if (isJpeg(buffer)) return "image/jpeg";
  if (buffer.length >= 12 && buffer.toString("latin1", 0, 4) === "RIFF" && buffer.toString("latin1", 8, 12) === "WEBP") {
    return "image/webp";
  }
  if (buffer.length >= 3 && buffer.toString("latin1", 0, 3) === "GIF") return "image/gif";
  return "image/jpeg";
}

function isPng(buffer: Buffer): boolean {
  return buffer.length >= PNG_SIGNATURE.length && buffer.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE);
}

function isJpeg(buffer: Buffer): boolean {
  return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
}

function inspectStrongSignatures(text: string, signals: Set<string>): void {
  const lower = text.toLowerCase();
  const signatures: Array<[string, string]> = [
    ["trainedalgorithmicmedia", "C2PA trainedAlgorithmicMedia"],
    ["stable diffusion", "Stable Diffusion"],
    ["stable-diffusion", "Stable Diffusion"],
    ["comfyui", "ComfyUI"],
    ["novelai", "NovelAI"],
    ["midjourney", "Midjourney"],
    ["dall-e", "DALL-E"],
    ["dall·e", "DALL-E"],
    ["adobe firefly", "Adobe Firefly"],
    ["automatic1111", "AUTOMATIC1111"],
    ["invokeai", "InvokeAI"],
    ["dreamstudio", "DreamStudio"],
    ["leonardo.ai", "Leonardo AI"],
  ];
  for (const [needle, label] of signatures) {
    if (lower.includes(needle)) signals.add(label);
  }
}

function inspectMetadataText(text: string, signals: Set<string>): void {
  inspectStrongSignatures(text, signals);
  const lower = text.toLowerCase();
  const parameters = lower.includes("steps:") || lower.includes("\"steps\"");
  const negative = lower.includes("negative prompt:") || lower.includes("negative_prompt");
  const sampler = lower.includes("sampler:");
  const cfgScale = lower.includes("cfg scale:");
  const seed = lower.includes("seed:");
  // AUTOMATIC1111 and similar tools write several fields together. A negative
  // prompt plus any generation field is also distinctive on its own.
  if ((parameters && sampler && cfgScale && seed) || (negative && parameters) || (negative && seed)) {
    signals.add("Stable Diffusion parameters");
  }
  if (lower.includes("class_type") && (lower.includes("ksampler") || lower.includes("checkpointloadersimple"))) {
    signals.add("ComfyUI workflow");
  }
}

function readPngCompressedText(data: Buffer): string | null {
  const keywordEnd = data.indexOf(0);
  if (keywordEnd < 0 || keywordEnd + 2 >= data.length) return null;
  if (data[keywordEnd + 1] !== 0) return null;
  try {
    return inflateSync(data.subarray(keywordEnd + 2)).toString("latin1");
  } catch {
    return null;
  }
}

function readPngInternationalText(data: Buffer): string | null {
  const keywordEnd = data.indexOf(0);
  if (keywordEnd < 0 || keywordEnd + 3 > data.length) return null;
  const compressionFlag = data[keywordEnd + 1];
  const compressionMethod = data[keywordEnd + 2];

  let offset = keywordEnd + 3;
  const languageEnd = data.indexOf(0, offset);
  if (languageEnd < 0) return null;
  offset = languageEnd + 1;
  const translatedEnd = data.indexOf(0, offset);
  if (translatedEnd < 0) return null;
  offset = translatedEnd + 1;

  const text = data.subarray(offset);
  if (compressionFlag !== 1) return text.toString("utf8");
  if (compressionMethod !== 0) return null;
  try {
    return inflateSync(text).toString("utf8");
  } catch {
    return null;
  }
}

function scanPng(buffer: Buffer, signals: Set<string>): void {
  let offset = PNG_SIGNATURE.length;
  while (offset + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString("latin1", offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > buffer.length) break;
    const data = buffer.subarray(dataStart, dataEnd);

    if (type === "tEXt") {
      inspectMetadataText(data.toString("latin1"), signals);
    } else if (type === "zTXt") {
      const text = readPngCompressedText(data);
      if (text) inspectMetadataText(text, signals);
    } else if (type === "iTXt") {
      const text = readPngInternationalText(data);
      if (text) inspectMetadataText(text, signals);
    } else if (type === "eXIf" || type === "caBX") {
      inspectMetadataText(data.toString("latin1"), signals);
    }

    offset = dataEnd + 4;
  }
}

function scanJpeg(buffer: Buffer, signals: Set<string>): void {
  let offset = 2;
  while (offset + 1 < buffer.length) {
    if (buffer[offset] !== 0xff) {
      offset += 1;
      continue;
    }

    let markerOffset = offset + 1;
    while (markerOffset < buffer.length && buffer[markerOffset] === 0xff) markerOffset += 1;
    if (markerOffset >= buffer.length) break;
    const marker = buffer[markerOffset]!;

    if (marker === 0xd9 || marker === 0xda) break;
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset = markerOffset + 1;
      continue;
    }

    const lengthOffset = markerOffset + 1;
    if (lengthOffset + 2 > buffer.length) break;
    const length = buffer.readUInt16BE(lengthOffset);
    if (length < 2) break;
    const segmentEnd = lengthOffset + length;
    if (segmentEnd > buffer.length) break;

    if ([0xe1, 0xe2, 0xeb, 0xed, 0xfe].includes(marker)) {
      inspectMetadataText(buffer.subarray(lengthOffset + 2, segmentEnd).toString("latin1"), signals);
    }
    offset = segmentEnd;
  }
}

function scanWebp(buffer: Buffer, signals: Set<string>): void {
  let offset = 12;
  while (offset + 8 <= buffer.length) {
    const fourcc = buffer.toString("latin1", offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    const dataStart = offset + 8;
    const dataEnd = dataStart + size;
    if (dataEnd > buffer.length) break;

    if (fourcc === "EXIF" || fourcc === "XMP " || fourcc === "ICCP") {
      inspectMetadataText(buffer.subarray(dataStart, dataEnd).toString("latin1"), signals);
    }
    offset = dataEnd + (size % 2);
  }
}

export function detectAiImageMetadata(buffer: Buffer): AiImageMetadata {
  const signals = new Set<string>();
  try {
    if (isPng(buffer)) scanPng(buffer, signals);
    else if (isJpeg(buffer)) scanJpeg(buffer, signals);
    else if (buffer.length >= 12 && buffer.toString("latin1", 0, 4) === "RIFF" && buffer.toString("latin1", 8, 12) === "WEBP") {
      scanWebp(buffer, signals);
    }
    inspectStrongSignatures(buffer.subarray(0, Math.min(buffer.length, 4 * 1024 * 1024)).toString("latin1"), signals);
  } catch {
    // A broken metadata block must not block an otherwise usable image.
  }
  return { flagged: signals.size > 0, signals: [...signals].slice(0, 4) };
}

export async function filterAiImageCandidates<T>(
  inputs: AiImageCheckInput<T>[],
  options: AiImageFilterOptions = {},
): Promise<AiImageFilterResult<T>> {
  const limit = Math.max(0, Math.floor(options.limit ?? 4));

  if (!isAiImageFilterEnabled() || limit === 0) {
    return {
      kept: inputs.slice(0, limit).map((input) => ({
        value: input.value,
        metadata: { flagged: false, signals: [] },
      })),
      rejectedMetadata: 0,
    };
  }

  let rejectedMetadata = 0;
  const kept: KeptAiImage<T>[] = [];

  for (const input of inputs) {
    const metadata = detectAiImageMetadata(input.buffer);
    if (metadata.flagged) {
      rejectedMetadata += 1;
      continue;
    }
    if (kept.length < limit) {
      kept.push({ value: input.value, metadata });
    }
  }

  return { kept, rejectedMetadata };
}
