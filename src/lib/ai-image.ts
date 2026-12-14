import { inflateSync } from "node:zlib";
import { getAiImageFilterModel, isAiImageFilterEnabled } from "./config.js";

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const CACHE_MAX = 500;
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const VISION_TIMEOUT_MS = 12_000;

const VISION_PROMPT = `Periksa apakah gambar ini dihasilkan oleh AI generatif, seperti Stable Diffusion, Midjourney, DALL-E, NovelAI, atau ComfyUI, atau dibuat manusia.
Tanda yang perlu diperhatikan: anatomi tangan dan wajah, tekstur kulit dan rambut, simetri, pencahayaan, latar, detail aksesori, serta gaya ilustrasi yang khas model gambar AI.
Jawab hanya dengan JSON: {"verdict":"ai|human|uncertain","reason":"alasan singkat"}.
Gunakan "human" untuk foto asli, lukisan, atau ilustrasi buatan manusia. Gunakan "uncertain" hanya jika bukti tidak cukup.`;

type FetchLike = typeof fetch;
type ProviderName = "Gemini" | "Nemotron";
type Verdict = "ai" | "human" | "uncertain";

export interface AiImageClassification {
  verdict: Verdict;
  provider: ProviderName;
  reason: string | null;
}

export interface AiImageMetadata {
  flagged: boolean;
  signals: string[];
}

export interface AiImageCheckInput<T> {
  key: string;
  buffer: Buffer;
  mimeType?: string;
  value: T;
}

export interface KeptAiImage<T> {
  value: T;
  metadata: AiImageMetadata;
  classification: AiImageClassification | null;
  degraded: boolean;
}

export interface AiImageFilterResult<T> {
  kept: KeptAiImage<T>[];
  rejectedMetadata: number;
  rejectedVision: number;
  degraded: boolean;
}

export interface AiImageFilterOptions {
  limit?: number;
  concurrency?: number;
  fetchImpl?: FetchLike;
}

const classificationCache = new Map<string, { expires: number; value: AiImageClassification }>();

function readCache(key: string): AiImageClassification | null {
  const entry = classificationCache.get(key);
  if (!entry) return null;
  if (entry.expires <= Date.now()) {
    classificationCache.delete(key);
    return null;
  }
  return entry.value;
}

function writeCache(key: string, value: AiImageClassification): void {
  if (classificationCache.size >= CACHE_MAX) {
    const oldest = classificationCache.keys().next().value;
    if (oldest !== undefined) classificationCache.delete(oldest);
  }
  classificationCache.set(key, { expires: Date.now() + CACHE_TTL_MS, value });
}

export function clearAiImageCache(): void {
  classificationCache.clear();
}

function parseClassification(raw: string, provider: ProviderName): AiImageClassification {
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  let record: Record<string, unknown> | null = null;

  try {
    const parsed = JSON.parse(cleaned) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      record = parsed as Record<string, unknown>;
    }
  } catch {
    const match = /\{[\s\S]*\}/.exec(cleaned);
    if (match) {
      try {
        const parsed = JSON.parse(match[0]) as unknown;
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          record = parsed as Record<string, unknown>;
        }
      } catch {
        // The provider answered outside the requested JSON shape.
      }
    }
  }

  const verdict = record?.verdict;
  if (verdict !== "ai" && verdict !== "human" && verdict !== "uncertain") {
    throw new Error("Jawaban filter AI tidak valid.");
  }
  const reason = typeof record?.reason === "string" ? record.reason.trim().slice(0, 240) : null;
  return { verdict, provider, reason: reason || null };
}

async function classifyWithGemini(
  apiKey: string,
  buffer: Buffer,
  mimeType: string,
  fetchImpl: FetchLike,
): Promise<AiImageClassification> {
  const model = process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";
  const response = await fetchImpl(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        contents: [{
          role: "user",
          parts: [
            { text: VISION_PROMPT },
            { inlineData: { mimeType, data: buffer.toString("base64") } },
          ],
        }],
        generationConfig: {
          maxOutputTokens: 160,
          responseMimeType: "application/json",
          responseSchema: {
            type: "OBJECT",
            properties: {
              verdict: { type: "STRING", enum: ["ai", "human", "uncertain"] },
              reason: { type: "STRING" },
            },
            required: ["verdict", "reason"],
            propertyOrdering: ["verdict", "reason"],
          },
        },
      }),
      signal: AbortSignal.timeout(VISION_TIMEOUT_MS),
    },
  );
  if (!response.ok) throw new Error(`Gemini HTTP ${response.status}`);

  const data = await response.json() as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
  };
  // Some Gemini models prepend thought parts; only the answer belongs to the JSON.
  const text = data.candidates?.[0]?.content?.parts
    ?.filter((part) => part.thought !== true)
    .map((part) => part.text ?? "")
    .join("") ?? "";
  return parseClassification(text, "Gemini");
}

async function classifyWithOpenRouter(
  apiKey: string,
  buffer: Buffer,
  mimeType: string,
  fetchImpl: FetchLike,
): Promise<AiImageClassification> {
  const response = await fetchImpl("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: getAiImageFilterModel(),
      messages: [
        { role: "system", content: "Kamu memeriksa apakah sebuah gambar dibuat AI. Jawab hanya dengan JSON." },
        {
          role: "user",
          content: [
            { type: "text", text: VISION_PROMPT },
            {
              type: "image_url",
              image_url: { url: `data:${mimeType};base64,${buffer.toString("base64")}` },
            },
          ],
        },
      ],
      max_tokens: 160,
      temperature: 0,
    }),
    signal: AbortSignal.timeout(VISION_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`OpenRouter HTTP ${response.status}`);

  const data = await response.json() as {
    choices?: Array<{ message?: { content?: unknown } }>;
  };
  const content = data.choices?.[0]?.message?.content;
  const text = typeof content === "string"
    ? content
    : Array.isArray(content)
      ? content
        .map((part) => part && typeof part === "object" && typeof (part as { text?: unknown }).text === "string"
          ? (part as { text: string }).text
          : "")
        .join("")
      : "";
  return parseClassification(text, "Nemotron");
}

export async function classifyAiImage(
  buffer: Buffer,
  mimeType: string = sniffImageMime(buffer),
  fetchImpl: FetchLike = fetch,
): Promise<AiImageClassification | null> {
  if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) return null;

  // Gemini first, then the free OpenRouter vision model.
  const geminiKey = process.env.GEMINI_API?.trim();
  if (geminiKey) {
    try {
      return await classifyWithGemini(geminiKey, buffer, mimeType, fetchImpl);
    } catch {
      // Fall through to OpenRouter.
    }
  }

  const openRouterKey = process.env.OPENROUTER_API?.trim();
  if (openRouterKey) {
    try {
      return await classifyWithOpenRouter(openRouterKey, buffer, mimeType, fetchImpl);
    } catch {
      // Both providers are unavailable.
    }
  }

  return null;
}

export async function classifyAiImageWithCache(
  key: string,
  buffer: Buffer,
  mimeType: string = sniffImageMime(buffer),
  fetchImpl: FetchLike = fetch,
): Promise<AiImageClassification | null> {
  const cached = readCache(key);
  if (cached) return cached;
  const result = await classifyAiImage(buffer, mimeType, fetchImpl);
  if (result) writeCache(key, result);
  return result;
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

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  work: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = Math.min(concurrency, items.length);
  await Promise.all(Array.from({ length: workers }, async () => {
    while (true) {
      const index = next;
      next += 1;
      if (index >= items.length) return;
      results[index] = await work(items[index]!);
    }
  }));
  return results;
}

export async function filterAiImageCandidates<T>(
  inputs: AiImageCheckInput<T>[],
  options: AiImageFilterOptions = {},
): Promise<AiImageFilterResult<T>> {
  const limit = Math.max(0, Math.floor(options.limit ?? 4));
  const concurrency = Math.max(1, Math.min(Math.floor(options.concurrency ?? 2), 4));

  if (!isAiImageFilterEnabled() || limit === 0) {
    return {
      kept: inputs.slice(0, limit).map((input) => ({
        value: input.value,
        metadata: { flagged: false, signals: [] },
        classification: null,
        degraded: false,
      })),
      rejectedMetadata: 0,
      rejectedVision: 0,
      degraded: false,
    };
  }

  const checked = await mapWithConcurrency(inputs, concurrency, async (input) => {
    try {
      const metadata = detectAiImageMetadata(input.buffer);
      if (metadata.flagged) {
        return { input, metadata, classification: null, status: "metadata" as const, degraded: false };
      }

      const classification = await classifyAiImageWithCache(
        input.key,
        input.buffer,
        input.mimeType ?? sniffImageMime(input.buffer),
        options.fetchImpl,
      );
      if (!classification) {
        return { input, metadata, classification: null, status: "kept" as const, degraded: true };
      }
      if (classification.verdict === "ai") {
        return { input, metadata, classification, status: "vision" as const, degraded: false };
      }
      return { input, metadata, classification, status: "kept" as const, degraded: false };
    } catch {
      return {
        input,
        metadata: { flagged: false, signals: [] },
        classification: null,
        status: "kept" as const,
        degraded: true,
      };
    }
  });

  let rejectedMetadata = 0;
  let rejectedVision = 0;
  let degraded = false;
  const kept: KeptAiImage<T>[] = [];

  for (const result of checked) {
    if (result.status === "metadata") {
      rejectedMetadata += 1;
      continue;
    }
    if (result.status === "vision") {
      rejectedVision += 1;
      continue;
    }
    if (kept.length < limit) {
      if (result.degraded) degraded = true;
      kept.push({
        value: result.input.value,
        metadata: result.metadata,
        classification: result.classification,
        degraded: result.degraded,
      });
    }
  }

  return { kept, rejectedMetadata, rejectedVision, degraded };
}
