import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import opentype, { type OpentypeFont } from "opentype.js";
import sharp from "sharp";

export type CardDesign = 1 | 2 | 3;

export const CARD_WIDTH = 1200;
export const CARD_HEIGHT = 675;

export type FontKey =
  | "georgiaBold"
  | "georgiaItalic"
  | "segoe"
  | "segoeBold"
  | "arialBlack"
  | "consola"
  | "consolaBold"
  | "tahoma"
  | "tahomaBold"
  | "symbol";

const WINDIR = process.env.WINDIR ?? process.env.SystemRoot ?? "C:\\Windows";

// System fonts first, then common macOS and Debian paths so the bot also works
// outside Windows.
const FONT_CANDIDATES: Record<FontKey, string[]> = {
  georgiaBold: [
    join(WINDIR, "Fonts", "georgiab.ttf"),
    "/System/Library/Fonts/Supplemental/Georgia Bold.ttf",
    "/Library/Fonts/Georgia Bold.ttf",
    "/usr/share/fonts/truetype/msttcorefonts/Georgia_Bold.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf",
  ],
  georgiaItalic: [
    join(WINDIR, "Fonts", "georgiai.ttf"),
    "/System/Library/Fonts/Supplemental/Georgia Italic.ttf",
    "/Library/Fonts/Georgia Italic.ttf",
    "/usr/share/fonts/truetype/msttcorefonts/Georgia_Italic.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Italic.ttf",
  ],
  segoe: [
    join(WINDIR, "Fonts", "segoeui.ttf"),
    "/System/Library/Fonts/Supplemental/Arial.ttf",
    "/Library/Fonts/Arial.ttf",
    "/usr/share/fonts/truetype/msttcorefonts/Arial.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
  ],
  segoeBold: [
    join(WINDIR, "Fonts", "segoeuib.ttf"),
    "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
    "/Library/Fonts/Arial Bold.ttf",
    "/usr/share/fonts/truetype/msttcorefonts/Arial_Bold.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
  ],
  arialBlack: [
    join(WINDIR, "Fonts", "ariblk.ttf"),
    "/System/Library/Fonts/Supplemental/Arial Black.ttf",
    "/Library/Fonts/Arial Black.ttf",
    "/usr/share/fonts/truetype/msttcorefonts/Arial_Black.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
  ],
  consola: [
    join(WINDIR, "Fonts", "consola.ttf"),
    "/System/Library/Fonts/Supplemental/Courier New.ttf",
    "/Library/Fonts/Courier New.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf",
  ],
  consolaBold: [
    join(WINDIR, "Fonts", "consolab.ttf"),
    "/System/Library/Fonts/Supplemental/Courier New Bold.ttf",
    "/Library/Fonts/Courier New Bold.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf",
  ],
  tahoma: [
    join(WINDIR, "Fonts", "tahoma.ttf"),
    "/System/Library/Fonts/Supplemental/Verdana.ttf",
    "/Library/Fonts/Verdana.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
  ],
  tahomaBold: [
    join(WINDIR, "Fonts", "tahomabd.ttf"),
    "/System/Library/Fonts/Supplemental/Verdana Bold.ttf",
    "/Library/Fonts/Verdana Bold.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
  ],
  symbol: [
    join(WINDIR, "Fonts", "seguisym.ttf"),
    "/System/Library/Fonts/Apple Symbols.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
  ],
};

const fontCache = new Map<FontKey, OpentypeFont>();

export function loadFont(key: FontKey): OpentypeFont {
  const cached = fontCache.get(key);
  if (cached) return cached;
  const path = FONT_CANDIDATES[key].find((candidate) => existsSync(candidate));
  if (!path) throw new Error(`Font sistem untuk kartu tidak ditemukan (${key}).`);
  const buffer = readFileSync(path);
  const font = opentype.parse(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength));
  fontCache.set(key, font);
  return font;
}

export interface DrawTextOptions {
  x: number;
  y: number;
  size: number;
  fill: string;
  align?: "left" | "center" | "right";
  maxWidth?: number;
  minSize?: number;
}

export interface DrawnText {
  svg: string;
  width: number;
  size: number;
}

function pathWidth(font: OpentypeFont, value: string, size: number): number {
  const bounds = font.getPath(value, 0, 0, size).getBoundingBox();
  return bounds.x2 - bounds.x1;
}

function fitText(
  font: OpentypeFont,
  value: string,
  size: number,
  minSize: number,
  maxWidth: number,
): { text: string; size: number } {
  let fitted = value;
  let current = size;
  if (maxWidth <= 0) return { text: fitted, size: current };

  while (current > minSize && pathWidth(font, fitted, current) > maxWidth) current -= 1;
  if (pathWidth(font, fitted, current) <= maxWidth) return { text: fitted, size: current };

  const ellipsis = font.charToGlyph("…").index !== 0 ? "…" : "...";
  const chars = Array.from(fitted);
  while (chars.length > 1 && pathWidth(font, `${chars.join("")}${ellipsis}`, current) > maxWidth) {
    chars.pop();
    while (chars.length > 1 && chars[chars.length - 1] === " ") chars.pop();
  }
  return { text: `${chars.join("")}${ellipsis}`, size: current };
}

export function drawText(font: OpentypeFont, value: string, options: DrawTextOptions): DrawnText {
  const maxWidth = options.maxWidth ?? 0;
  const minSize = options.minSize ?? Math.min(options.size, 24);
  const fitted = fitText(font, value, options.size, minSize, maxWidth);
  const measured = font.getPath(fitted.text, 0, 0, fitted.size);
  const bounds = measured.getBoundingBox();
  const width = bounds.x2 - bounds.x1;
  const align = options.align ?? "left";
  let left = options.x;
  if (align === "center") left -= width / 2;
  else if (align === "right") left -= width;
  const dx = left - bounds.x1;
  const svg = `<path d="${font.getPath(fitted.text, dx, options.y, fitted.size).toPathData(2)}" fill="${options.fill}"/>`;
  return { svg, width, size: fitted.size };
}

export function cleanName(
  font: OpentypeFont,
  raw: string | null | undefined,
  fallback = "Anggota",
): string {
  const normalized = (raw ?? "").normalize("NFKC").replace(/\s+/g, " ").trim();
  const kept = Array.from(normalized)
    .filter((char) => char === " " || font.charToGlyph(char).index !== 0)
    .join("")
    .replace(/\s+/g, " ")
    .trim();
  return kept || fallback;
}

export function initialOf(font: OpentypeFont, name: string): string {
  const first = Array.from(name)[0] ?? "A";
  const upper = first.toUpperCase();
  return font.charToGlyph(upper).index !== 0 ? upper : first;
}

const PHOTO_SIZE = 420;

export async function photoDataUrl(photo: Buffer | null | undefined, size = PHOTO_SIZE): Promise<string | null> {
  if (!photo || photo.length === 0) return null;
  try {
    const resized = await sharp(photo)
      .rotate()
      .resize(size, size, { fit: "cover" })
      .flatten({ background: "#FFFFFF" })
      .png()
      .toBuffer();
    return `data:image/png;base64,${resized.toString("base64")}`;
  } catch {
    return null;
  }
}

export interface AvatarOptions {
  font: OpentypeFont;
  name: string;
  href: string | null;
  cx: number;
  cy: number;
  r: number;
  placeholderFill: string;
  placeholderInk: string;
}

export function avatarSvg(options: AvatarOptions): string {
  const { font, name, href, cx, cy, r } = options;
  const diameter = r * 2;
  if (href) {
    return `<image x="${cx - r}" y="${cy - r}" width="${diameter}" height="${diameter}" preserveAspectRatio="xMidYMid slice" href="${href}"/>`;
  }
  const initial = initialOf(font, name);
  return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${options.placeholderFill}"/>` +
    drawText(font, initial, {
      x: cx,
      y: cy + r * 0.36,
      size: Math.round(r * 1.08),
      fill: options.placeholderInk,
      align: "center",
      maxWidth: r * 1.5,
      minSize: 32,
    }).svg;
}

export function svgDocument(width: number, height: number, body: string, defs: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><defs>${defs}</defs>${body}</svg>`;
}
