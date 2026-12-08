import { copyFile, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { PNG } from "pngjs";
import { exec } from "./exec.js";
import { TOOLS } from "./tools.js";

export const BRAT_PROMPT = "static or animated?";
export const BRAT_SESSION_TTL_MS = 2 * 60 * 1000;
export const BRAT_MAX_LINES = 4;
export const BRAT_LINE_LENGTH = 14;
export const BRAT_FONT_FILE = "ARIAL.TTF";

const RENDER_TIMEOUT_MS = 60_000;
const CANVAS_SIZE = 640;
const CANVAS_MARGIN = Math.round(CANVAS_SIZE * 0.04);
const CONTENT_WIDTH = CANVAS_SIZE - CANVAS_MARGIN * 2;
const VERTICAL_STRETCH = 1.15;
// The frame is stretched at the end, so divide here to keep the leading the
// text had before the stretch.
const LINE_HEIGHT_RATIO = 1.2 / VERTICAL_STRETCH;
const MEASURE_ROW_RATIO = 1.5;
const BLUR_SIGMA = 2;
const BACKGROUND = "0xFFFFFF";

export type BratFormat = "static" | "animated";

export interface BratSession {
  key: string;
  chatId: string;
  userId: string;
  text: string;
  createdAt: number;
}

export class BratSessionStore {
  private readonly sessions = new Map<string, BratSession>();

  constructor(
    private readonly ttlMs: number = BRAT_SESSION_TTL_MS,
    private readonly now: () => number = Date.now,
  ) {}

  private key(chatId: string, userId: string): string {
    return `${chatId}:${userId}`;
  }

  create(input: { chatId: string; userId: string; text: string }): BratSession {
    const session: BratSession = {
      key: this.key(input.chatId, input.userId),
      chatId: input.chatId,
      userId: input.userId,
      text: input.text,
      createdAt: this.now(),
    };
    this.sessions.set(session.key, session);
    return session;
  }

  get(chatId: string, userId: string): BratSession | null {
    const key = this.key(chatId, userId);
    const session = this.sessions.get(key);
    if (!session) return null;
    if (this.now() - session.createdAt >= this.ttlMs) {
      this.sessions.delete(key);
      return null;
    }
    return session;
  }

  delete(chatId: string, userId: string): void {
    this.sessions.delete(this.key(chatId, userId));
  }
}

export function normalizeBratText(value: string): string | null {
  const text = value.trim().replace(/\s+/g, " ").toLocaleLowerCase("id-ID");
  return wrapBratText(text) ? text : null;
}

export function parseBratChoice(value: string): BratFormat | null {
  const answer = value.trim().toLocaleLowerCase("id-ID");
  if (answer === "static" || answer === "1") return "static";
  if (answer === "animated" || answer === "2") return "animated";
  return null;
}

export function wrapBratText(text: string): string[] | null {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return null;

  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    if (word.length > BRAT_LINE_LENGTH) return null;
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length > BRAT_LINE_LENGTH) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return lines.length <= BRAT_MAX_LINES ? lines : null;
}

export function bratFontSize(lines: string[]): number {
  const longest = Math.max(...lines.map((line) => line.length));
  return Math.min(100, Math.max(36, Math.floor((CANVAS_SIZE * 0.84) / (longest * 0.5))));
}

// Spreads words across one line so the first word starts at the left margin
// and the last word ends at the right margin. Widths come from the same font
// and size used for the final render, so the gaps stay even for any word mix.
export function shouldJustifyBratLine(index: number, lineCount: number): boolean {
  return index >= 0 && index < lineCount - 1;
}

export function justifyWordPositions(
  widths: number[],
  margin: number,
  contentWidth: number,
): number[] {
  if (widths.length === 0) return [];
  if (widths.length === 1) return [margin];
  const total = widths.reduce((sum, width) => sum + width, 0);
  const gap = Math.max(0, (contentWidth - total) / (widths.length - 1));
  const positions: number[] = [];
  let x = margin;
  for (const width of widths) {
    positions.push(Math.round(x));
    x += width + gap;
  }
  return positions;
}

export interface RenderBratOptions {
  text: string;
  format: BratFormat;
  workDir: string;
  fontPath?: string;
}

// Measures each word's ink width with one extra ffmpeg pass. Measuring at the
// real render size keeps the justification even for mixed glyph widths.
async function measureWordWidths(
  words: string[],
  fontSize: number,
  workDir: string,
): Promise<number[]> {
  const rowHeight = Math.ceil(fontSize * MEASURE_ROW_RATIO);
  const filters: string[] = [];
  for (let index = 0; index < words.length; index += 1) {
    const file = `measure-${index}.txt`;
    await writeFile(join(workDir, file), words[index]!, "utf8");
    filters.push(
      [
        `drawtext=fontfile=${BRAT_FONT_FILE}`,
        `textfile=${file}`,
        "fontcolor=black",
        `fontsize=${fontSize}`,
        "x=0",
        `y=${index * rowHeight}`,
      ].join(":"),
    );
  }

  await runFfmpeg(
    [
      "-hide_banner",
      "-loglevel", "error",
      "-f", "lavfi",
      "-i", `color=c=white:s=${CANVAS_SIZE * 2}x${rowHeight * words.length}:d=1`,
      "-vf", filters.join(","),
      "-frames:v", "1",
      "-y", "measure.png",
    ],
    workDir,
  );

  const png = PNG.sync.read(await readFile(join(workDir, "measure.png")));
  return words.map((word, index) => {
    const ink = measureInkWidth(png, index * rowHeight, rowHeight);
    return ink > 0 ? ink : Math.ceil(word.length * fontSize * 0.5);
  });
}

function measureInkWidth(png: PNG, top: number, height: number): number {
  let minX = png.width;
  let maxX = -1;
  const bottom = Math.min(top + height, png.height);
  for (let y = top; y < bottom; y += 1) {
    for (let x = 0; x < png.width; x += 1) {
      const offset = (y * png.width + x) * 4;
      if (
        png.data[offset]! < 128
        && png.data[offset + 1]! < 128
        && png.data[offset + 2]! < 128
      ) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
      }
    }
  }
  return maxX >= minX ? maxX - minX + 1 : 0;
}

// Renders into a caller-owned temp directory. The font is copied next to the
// text files so ffmpeg never has to parse a Windows path with a drive colon.
export async function renderBrat(options: RenderBratOptions): Promise<string> {
  const lines = wrapBratText(options.text);
  if (!lines) throw new Error("Teks brat tidak valid.");

  const fontPath = options.fontPath
    ?? process.env.BRAT_FONT_PATH
    ?? join(process.env.WINDIR ?? "C:\\Windows", "Fonts", BRAT_FONT_FILE);
  await copyFile(fontPath, join(options.workDir, BRAT_FONT_FILE));

  const fontSize = bratFontSize(lines);
  const lineWords = lines.map((line) => line.split(" "));
  const widths = await measureWordWidths(lineWords.flat(), fontSize, options.workDir);

  let wordIndex = 0;
  const linePositions = lineWords.map((words) => {
    const lineWidths = widths.slice(wordIndex, wordIndex + words.length);
    wordIndex += words.length;
    return justifyWordPositions(lineWidths, CANVAS_MARGIN, CONTENT_WIDTH);
  });

  const lineHeight = Math.round(fontSize * LINE_HEIGHT_RATIO);
  const blockTop = Math.round(
    (CANVAS_SIZE - ((lines.length - 1) * lineHeight + fontSize)) / 2,
  );
  const filters: string[] = [];
  for (let lineIndex = 0; lineIndex < lineWords.length; lineIndex += 1) {
    const y = blockTop + lineIndex * lineHeight;
    const motionX = options.format === "animated" ? "+14*sin(2*PI*t/2)" : "";
    const motionY = options.format === "animated" ? "+12*cos(2*PI*t/2)" : "";
    if (!shouldJustifyBratLine(lineIndex, lineWords.length)) {
      const file = `line-${lineIndex}.txt`;
      await writeFile(join(options.workDir, file), lines[lineIndex]!, "utf8");
      filters.push(
        [
          `drawtext=fontfile=${BRAT_FONT_FILE}`,
          `textfile=${file}`,
          "fontcolor=black",
          `fontsize=${fontSize}`,
          `x=${CANVAS_MARGIN}${motionX}`,
          `y=${y}${motionY}`,
        ].join(":"),
      );
      continue;
    }
    const words = lineWords[lineIndex]!;
    for (let index = 0; index < words.length; index += 1) {
      const file = `word-${lineIndex}-${index}.txt`;
      await writeFile(join(options.workDir, file), words[index]!, "utf8");
      const x = linePositions[lineIndex]![index]!;
      filters.push(
        [
          `drawtext=fontfile=${BRAT_FONT_FILE}`,
          `textfile=${file}`,
          "fontcolor=black",
          `fontsize=${fontSize}`,
          `x=${x}${motionX}`,
          `y=${y}${motionY}`,
        ].join(":"),
      );
    }
  }

  const stretchedHeight = Math.round(CANVAS_SIZE * VERTICAL_STRETCH);
  const filterChain = [
    filters.join(","),
    `scale=${CANVAS_SIZE}:${stretchedHeight}:flags=lanczos`,
    `crop=${CANVAS_SIZE}:${CANVAS_SIZE}`,
    `gblur=sigma=${BLUR_SIGMA}`,
  ].join(",");
  const outputName = options.format === "static" ? "brat.png" : "brat.mp4";
  const input = [
    "-hide_banner",
    "-loglevel", "error",
    "-f", "lavfi",
    "-i", `color=c=${BACKGROUND}:s=${CANVAS_SIZE}x${CANVAS_SIZE}:r=15:d=2`,
    "-vf", filterChain,
  ];
  const args = options.format === "static"
    ? [...input, "-frames:v", "1", "-y", outputName]
    : [
        ...input,
        "-t", "2",
        "-an",
        "-c:v", "libx264",
        "-pix_fmt", "yuv420p",
        "-movflags", "+faststart",
        "-y",
        outputName,
      ];

  await runFfmpeg(args, options.workDir);
  return join(options.workDir, outputName);
}

async function runFfmpeg(args: string[], cwd: string): Promise<void> {
  const result = await exec(TOOLS.ffmpeg, args, {
    cwd,
    timeoutMs: RENDER_TIMEOUT_MS,
    maxOutputBytes: 256 * 1024,
  });
  if (result.code !== 0) {
    const detail = result.stderr.trim().split("\n").slice(-8).join(" ").trim();
    throw new Error(`ffmpeg gagal dengan kode ${result.code}${detail ? `: ${detail}` : "."}`);
  }
}
