export const AUDIO_FORMAT_SELECTOR = "ba[ext=m4a][acodec^=mp4a]/ba[acodec^=mp4a]/ba";
export const DEFAULT_VIDEO_HEIGHT = 720;

// Picks MP4/H.264 video plus AAC audio when the site offers them, because
// WhatsApp plays that pair without a re-encode.
export function videoFormatSelector(maxHeight: number | null): string {
  if (maxHeight === null || !Number.isFinite(maxHeight) || maxHeight <= 0) {
    return [
      "bv*[vcodec^=avc1][ext=mp4]+ba[acodec^=mp4a]",
      "bv*[vcodec^=avc1]+ba[acodec^=mp4a]",
      "bv*+ba/b",
    ].join("/");
  }
  const cap = `[height<=${Math.floor(maxHeight)}]`;
  return [
    `bv*${cap}[vcodec^=avc1][ext=mp4]+ba[acodec^=mp4a]`,
    `bv*${cap}[vcodec^=avc1]+ba[acodec^=mp4a]`,
    `bv*${cap}+ba`,
    `b${cap}[ext=mp4]`,
    `b${cap}`,
    "bv*+ba/b",
  ].join("/");
}

export function fallbackVideoHeight(height: number): number {
  if (height > 480) return 480;
  if (height > 360) return 360;
  if (height > 240) return 240;
  return 144;
}

interface FormatInfo {
  height: number | null;
  vcodec: string | null;
  acodec: string | null;
  ext: string | null;
  filesize: number | null;
  filesizeApprox: number | null;
  tbr: number | null;
  abr: number | null;
}

export interface VideoHeightOptions {
  infoJson?: string;
  preferredHeight: number;
  duration?: number;
  maxBytes: number;
}

const FALLBACK_TIERS: Array<{ height: number; bitrate: number }> = [
  { height: 1080, bitrate: 4_500_000 },
  { height: 720, bitrate: 2_500_000 },
  { height: 480, bitrate: 1_200_000 },
  { height: 360, bitrate: 700_000 },
  { height: 240, bitrate: 400_000 },
  { height: 144, bitrate: 200_000 },
];

function positiveNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

function parseFormat(value: unknown): FormatInfo | null {
  const raw = asRecord(value);
  if (!raw) return null;
  return {
    height: positiveNumber(raw.height),
    vcodec: nonEmptyString(raw.vcodec),
    acodec: nonEmptyString(raw.acodec),
    ext: nonEmptyString(raw.ext),
    filesize: positiveNumber(raw.filesize),
    filesizeApprox: positiveNumber(raw.filesize_approx),
    tbr: positiveNumber(raw.tbr),
    abr: positiveNumber(raw.abr),
  };
}

function parseInfo(infoJson: string | undefined): { duration: number | null; formats: FormatInfo[] } {
  if (!infoJson) return { duration: null, formats: [] };
  try {
    const root = asRecord(JSON.parse(infoJson));
    if (!root) return { duration: null, formats: [] };
    const list = Array.isArray(root.formats) ? root.formats : [];
    const formats = list
      .map(parseFormat)
      .filter((format): format is FormatInfo => format !== null);
    return { duration: positiveNumber(root.duration), formats };
  } catch {
    return { duration: null, formats: [] };
  }
}

function estimateBytes(format: FormatInfo, duration: number | null, audio: boolean): number | null {
  const direct = format.filesize ?? format.filesizeApprox;
  if (direct !== null) return direct;
  const bitrate = (audio ? format.abr : null) ?? format.tbr;
  if (bitrate === null || duration === null) return null;
  return Math.round((bitrate * 1000 * duration) / 8);
}

function isVideoOnly(format: FormatInfo): boolean {
  return format.vcodec !== null && format.vcodec !== "none" && (format.acodec === null || format.acodec === "none");
}

function isAudioOnly(format: FormatInfo): boolean {
  return (format.vcodec === null || format.vcodec === "none") && format.acodec !== null && format.acodec !== "none";
}

function isProgressive(format: FormatInfo): boolean {
  return format.vcodec !== null && format.vcodec !== "none" && format.acodec !== null && format.acodec !== "none";
}

function byHeightThenBitrate(a: FormatInfo, b: FormatInfo): number {
  return (b.height ?? 0) - (a.height ?? 0) || (b.tbr ?? 0) - (a.tbr ?? 0);
}

function byBitrate(a: FormatInfo, b: FormatInfo): number {
  return (b.abr ?? b.tbr ?? 0) - (a.abr ?? a.tbr ?? 0);
}

function pickFirst<T>(groups: T[][]): T[] | null {
  for (const group of groups) {
    if (group.length > 0) return group;
  }
  return null;
}

// Approximates the format videoFormatSelector would choose at a height cap and
// returns its estimated size, or null when the metadata is not enough to tell.
function estimateComboBytes(formats: FormatInfo[], duration: number | null, cap: number): number | null {
  const withinCap = (format: FormatInfo) => format.height !== null && format.height <= cap;

  const videos = formats.filter((format) => isVideoOnly(format) && withinCap(format));
  const h264Mp4 = videos.filter((format) => format.vcodec?.startsWith("avc1") && format.ext === "mp4");
  const h264 = videos.filter((format) => format.vcodec?.startsWith("avc1"));
  const video = pickFirst([h264Mp4, h264, videos])?.sort(byHeightThenBitrate)[0];

  if (video) {
    const audioFormats = formats.filter(isAudioOnly);
    const m4a = audioFormats.filter((format) => format.ext === "m4a" && format.acodec?.startsWith("mp4a"));
    const aac = audioFormats.filter((format) => format.acodec?.startsWith("mp4a"));
    const audio = pickFirst([m4a, aac, audioFormats])?.sort(byBitrate)[0];
    const videoBytes = estimateBytes(video, duration, false);
    const audioBytes = audio ? estimateBytes(audio, duration, true) : 0;
    if (videoBytes !== null && audioBytes !== null) return videoBytes + audioBytes;
  }

  const progressive = formats.filter((format) => isProgressive(format) && withinCap(format));
  const mp4 = progressive.filter((format) => format.ext === "mp4");
  const direct = pickFirst([mp4, progressive])?.sort(byHeightThenBitrate)[0];
  return direct ? estimateBytes(direct, duration, false) : null;
}

function heightFromTiers(preferredHeight: number, duration: number | null, budget: number): number | null {
  if (duration === null) return null;
  const tiers = FALLBACK_TIERS.filter((tier) => tier.height <= preferredHeight);
  if (tiers.length === 0) return null;
  for (const tier of tiers) {
    if ((tier.bitrate * duration) / 8 <= budget) return tier.height;
  }
  return tiers[tiers.length - 1]!.height;
}

// Chooses the tallest resolution that is estimated to fit the upload limit so
// the download does not have to be thrown away and fetched again at 480p.
export function chooseVideoHeight(options: VideoHeightOptions): number {
  const preferred = Math.max(1, Math.floor(options.preferredHeight));
  const parsed = parseInfo(options.infoJson);
  const duration = parsed.duration ?? positiveNumber(options.duration);
  const budget = Math.max(1, options.maxBytes) * 0.9;

  if (parsed.formats.length > 0) {
    const heights = new Set<number>([preferred]);
    for (const format of parsed.formats) {
      if (format.height !== null && format.height > 0 && format.height < preferred) heights.add(format.height);
    }
    const candidates = [...heights].sort((a, b) => b - a);
    for (const cap of candidates) {
      const estimate = estimateComboBytes(parsed.formats, duration, cap);
      if (estimate === null) return preferred;
      if (estimate <= budget) return cap;
    }
    return candidates[candidates.length - 1]!;
  }

  return heightFromTiers(preferred, duration, budget) ?? preferred;
}
