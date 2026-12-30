import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import type { OpentypeFont } from "opentype.js";
import sharp from "sharp";
import { getSkin, type SkinDef } from "../../lib/skins.js";
import {
  CARD_HEIGHT,
  CARD_WIDTH,
  cleanName,
  drawText,
  loadFont,
  photoDataUrl,
  svgDocument,
  type FontKey,
} from "./card.js";

export interface SkinProfileStats {
  messages: number;
  activeDays: number;
  commandCount: number;
  topCommand: string | null;
  firstSeen: string;
  lastSeen: string;
}

export interface SkinProfileData {
  name: string | null | undefined;
  identity: string;
  role: string;
  quota: string;
  quotaReset?: string | null;
  stats: SkinProfileStats | null;
  photo?: Buffer | null;
}

interface SkinFonts {
  name: OpentypeFont;
  label: OpentypeFont;
  value: OpentypeFont;
  brand: OpentypeFont;
}

interface Ink {
  ink: string;
  body: string;
  rule: string;
  badgeFill: string;
  badgeInk: string;
  brand: string;
}

function loadSkinFonts(skin: SkinDef): SkinFonts {
  const key = (name: FontKey) => loadFont(name);
  return {
    name: key(skin.fonts.name),
    label: key(skin.fonts.label),
    value: key(skin.fonts.value),
    brand: key(skin.fonts.brand),
  };
}

function roleLabel(role: string): string {
  const normalized = role.trim().toLowerCase();
  if (!normalized) return "Anggota";
  return normalized.charAt(0).toUpperCase() + normalized.slice(1);
}

function statRows(data: SkinProfileData): Array<[string, string]> {
  if (!data.stats) return [];
  return [
    ["Pesan", String(data.stats.messages)],
    ["Hari aktif", String(data.stats.activeDays)],
    ["Perintah", String(data.stats.commandCount)],
    ["Teratas", data.stats.topCommand ? `.${data.stats.topCommand}` : "-"],
    ["Pertama terlihat", data.stats.firstSeen || "-"],
    ["Terakhir terlihat", data.stats.lastSeen || "-"],
  ];
}

function line(x1: number, y1: number, x2: number, y2: number, stroke: string, width = 2): string {
  return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round"/>`;
}

function contentBlock(
  data: SkinProfileData,
  fonts: SkinFonts,
  ink: Ink,
  left: number,
  contentWidth: number,
  dy: number,
): string {
  const parts: string[] = [];
  const d = dy;
  const right = left + contentWidth;
  const name = cleanName(fonts.name, data.name, "Tanpa nama");

  parts.push(drawText(fonts.brand, "Yuuri Bot", { x: left, y: 84 + d, size: 24, fill: ink.brand }).svg);
  parts.push(drawText(fonts.name, name, {
    x: left - 2,
    y: 160 + d,
    size: 56,
    fill: ink.ink,
    maxWidth: contentWidth,
    minSize: 26,
  }).svg);

  const role = roleLabel(data.role);
  const badge = drawText(fonts.value, role, { x: left + 14, y: 210 + d, size: 21, fill: ink.badgeInk });
  const badgeWidth = Math.max(74, Math.round(badge.width + 28));
  parts.push(`<rect x="${left}" y="${184 + d}" width="${badgeWidth}" height="38" rx="9" fill="${ink.badgeFill}"/>`);
  parts.push(badge.svg);
  parts.push(drawText(fonts.label, `Nomor: ${data.identity}`, {
    x: left + badgeWidth + 16,
    y: 210 + d,
    size: 22,
    fill: ink.ink,
    maxWidth: contentWidth - badgeWidth - 16,
    minSize: 14,
  }).svg);

  parts.push(line(left, 272 + d, right, 272 + d, ink.rule));
  const quota = data.quotaReset ? `Kuota: ${data.quota} (${data.quotaReset})` : `Kuota: ${data.quota}`;
  parts.push(drawText(fonts.value, quota, {
    x: left,
    y: 306 + d,
    size: 24,
    fill: ink.ink,
    maxWidth: contentWidth,
    minSize: 15,
  }).svg);
  parts.push(line(left, 332 + d, right, 332 + d, ink.rule));

  const rows = statRows(data);
  if (!rows.length) {
    parts.push(drawText(fonts.label, "Belum ada data yang tercatat.", {
      x: left,
      y: 388 + d,
      size: 24,
      fill: ink.body,
      maxWidth: contentWidth,
      minSize: 16,
    }).svg);
    return parts.join("");
  }

  const gap = 24;
  const colWidth = Math.floor((contentWidth - gap) / 2);
  rows.forEach(([label, value], index) => {
    const column = index % 2;
    const row = Math.floor(index / 2);
    const x = left + column * (colWidth + gap);
    const y = 382 + row * 76 + d;
    parts.push(drawText(fonts.label, label, {
      x,
      y,
      size: 16,
      fill: ink.body,
      maxWidth: colWidth,
      minSize: 12,
    }).svg);
    parts.push(drawText(fonts.value, value, {
      x,
      y: y + 32,
      size: 25,
      fill: ink.ink,
      maxWidth: colWidth,
      minSize: 14,
    }).svg);
  });

  return parts.join("");
}

function avatarImage(href: string | null, fonts: SkinFonts, name: string, cx: number, cy: number, r: number, fill: string, ink: string): string {
  const radius = r;
  if (!href) {
    const initial = cleanName(fonts.name, name, "A").slice(0, 1).toUpperCase();
    return (
      `<circle cx="${cx}" cy="${cy}" r="${radius}" fill="${fill}"/>` +
      drawText(fonts.name, initial, { x: cx, y: cy + radius * 0.36, size: Math.round(radius * 1.08), fill: ink, align: "center" }).svg
    );
  }
  return `<image x="${cx - radius}" y="${cy - radius}" width="${radius * 2}" height="${radius * 2}" preserveAspectRatio="xMidYMid slice" clip-path="url(#avatarClip)" href="${href}"/>` +
    `<clipPath id="avatarClip"><circle cx="${cx}" cy="${cy}" r="${radius}"/></clipPath>`;
}

async function loadAsset(name: string): Promise<string> {
  try {
    const path = fileURLToPath(new URL(`../../../assets/skins/${name}`, import.meta.url));
    const buffer = await readFile(path);
    const mime = name.endsWith(".png") ? "image/png" : "image/jpeg";
    return `data:${mime};base64,${buffer.toString("base64")}`;
  } catch {
    return "";
  }
}

// ---------------------------------------------------------------- default (cream seal)

async function renderDefault(skin: SkinDef, data: SkinProfileData, href: string | null): Promise<string> {
  const fonts = loadSkinFonts(skin);
  const th = skin.theme;
  const ink: Ink = { ink: th.ink, body: th.body, rule: th.rule, badgeFill: th.badgeFill, badgeInk: th.badgeInk, brand: th.brand };
  const cx = 950;
  const cy = 350;
  const r = 150;
  const avatar = avatarImage(href, fonts, data.name ?? "", cx, cy, r, th.badgeFill, th.badgeInk);
  const seals = [[1040, 560], [1068, 560], [1040, 588], [1068, 588]]
    .map(([x, y], i) => `<rect x="${x}" y="${y}" width="18" height="18" fill="${i % 2 === 0 ? th.brand : th.ink}"/>`)
    .join("");
  const body = `
    <rect width="${CARD_WIDTH}" height="${CARD_HEIGHT}" fill="${th.background}"/>
    <circle cx="1090" cy="80" r="230" fill="none" stroke="#E4D3B2" stroke-width="2"/>
    <circle cx="60" cy="660" r="120" fill="none" stroke="#E4D3B2" stroke-width="2"/>
    ${seals}
    ${contentBlock(data, fonts, ink, 72, cx - r - 72 - 40, 0)}
    <circle cx="${cx}" cy="${cy}" r="${r + 48}" fill="none" stroke="${th.brand}" stroke-width="1.5" stroke-dasharray="3 9"/>
    ${avatar}
    <circle cx="${cx}" cy="${cy}" r="${r + 3}" fill="none" stroke="${th.ink}" stroke-width="6"/>
  `;
  return svgDocument(CARD_WIDTH, CARD_HEIGHT, body, "");
}

// ---------------------------------------------------------------- default dark (panel)

async function renderDark(skin: SkinDef, data: SkinProfileData, href: string | null): Promise<string> {
  const fonts = loadSkinFonts(skin);
  const th = skin.theme;
  const ink: Ink = { ink: th.ink, body: th.body, rule: th.rule, badgeFill: th.badgeFill, badgeInk: th.badgeInk, brand: th.brand };
  const cx = 980;
  const cy = 352;
  const r = 142;
  const avatar = avatarImage(href, fonts, data.name ?? "", cx, cy, r, th.badgeFill, th.badgeInk);
  const body = `
    <rect width="${CARD_WIDTH}" height="${CARD_HEIGHT}" fill="${th.background}"/>
    <rect x="40" y="40" width="1120" height="595" rx="22" fill="${th.surface}" stroke="${th.track}" stroke-width="1.5"/>
    <circle cx="1088" cy="84" r="5" fill="${th.ink}"/>
    ${contentBlock(data, fonts, ink, 80, cx - r - 80 - 40, 4)}
    ${avatar}
    <circle cx="${cx}" cy="${cy}" r="${r + 2.5}" fill="none" stroke="${th.ink}" stroke-width="5"/>
  `;
  return svgDocument(CARD_WIDTH, CARD_HEIGHT, body, "");
}

// ---------------------------------------------------------------- vscode

async function renderVscode(skin: SkinDef, data: SkinProfileData, href: string | null): Promise<string> {
  const fonts = loadSkinFonts(skin);
  const th = skin.theme;
  const ink: Ink = { ink: th.ink, body: th.body, rule: th.rule, badgeFill: th.badgeFill, badgeInk: th.badgeInk, brand: th.brand };
  const logoPath = await loadAsset("vscode.png");
  const left = 340;
  const cx = 1030;
  const cy = 366;
  const r = 112;
  const avatar = avatarImage(href, fonts, data.name ?? "", cx, cy, r, th.badgeFill, th.badgeInk);
  const files = ["data.ts", "statistik.ts", "kuota.ts", "aktivitas.ts"]
    .map((f, i) => drawText(fonts.label, f, { x: 88, y: 162 + i * 30, size: 15, fill: th.track === "" ? "#8B8B8B" : th.body }).svg)
    .join("");
  const icon = (path: string, y: number) =>
    `<g transform="translate(20 ${y})" fill="none" stroke="#8B8B8B" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${path}</g>`;
  const defs = `<radialGradient id="bg" cx="70%" cy="40%" r="80%"><stop offset="0" stop-color="#1F1F1F"/><stop offset="1" stop-color="#141414"/></radialGradient>`;
  const body = `
    <rect width="${CARD_WIDTH}" height="${CARD_HEIGHT}" fill="${th.background}"/>
    <rect x="0" y="0" width="64" height="${CARD_HEIGHT}" fill="#252526"/>
    ${logoPath ? `<image x="12" y="14" width="40" height="40" href="${logoPath}"/>` : `<rect x="14" y="16" width="36" height="36" fill="${th.badgeFill}"/>`}
    ${icon('<path d="M6 4 H20 L26 10 V34 H6 Z"/><path d="M20 4 V10 H26"/>', 92)}
    ${icon('<circle cx="13" cy="15" r="7"/><path d="M19 21 L28 30"/>', 146)}
    ${icon('<circle cx="9" cy="8" r="3"/><circle cx="23" cy="10" r="3"/><circle cx="15" cy="27" r="3"/><path d="M11 10 L21 24 M21 12 L11 24"/>', 200)}
    ${icon('<path d="M10 8 L28 20 L10 32 Z"/>', 254)}
    ${icon('<rect x="6" y="6" width="10" height="10"/><rect x="20" y="20" width="10" height="10"/><path d="M16 6 H28 V16 M6 16 V30 H16"/>', 308)}
    <rect x="64" y="0" width="236" height="${CARD_HEIGHT}" fill="#1F1F1F"/>
    ${drawText(fonts.label, "EXPLORER", { x: 84, y: 70, size: 12, fill: "#8B8B8B" }).svg}
    ${drawText(fonts.label, "v PROFIL", { x: 84, y: 104, size: 14, fill: th.ink }).svg}
    <rect x="76" y="114" width="216" height="40" rx="4" fill="#2A2D2E"/>
    ${drawText(fonts.label, "profil.ts", { x: 88, y: 140, size: 15, fill: th.ink }).svg}
    ${files}
    <rect x="300" y="0" width="900" height="44" fill="#252526"/>
    <rect x="300" y="0" width="200" height="44" fill="${th.background}"/>
    <rect x="300" y="0" width="200" height="2" fill="${th.accent}"/>
    ${drawText(fonts.label, "profil.ts", { x: 326, y: 28, size: 15, fill: th.ink }).svg}
    ${drawText(fonts.label, "x", { x: 474, y: 27, size: 14, fill: "#8B8B8B" }).svg}
    ${drawText(fonts.label, "profil.ts - yuuri-bot", { x: 1080, y: 27, size: 14, fill: "#8B8B8B", align: "right" }).svg}
    <rect x="300" y="44" width="900" height="1" fill="#2A2D2E"/>
    ${contentBlock(data, fonts, ink, left, cx - r - left - 40, 18)}
    ${avatar}
    <circle cx="${cx}" cy="${cy}" r="${r + 2.5}" fill="none" stroke="${th.badgeFill}" stroke-width="5"/>
    <rect x="0" y="${CARD_HEIGHT - 28}" width="${CARD_WIDTH}" height="28" fill="${th.badgeFill}"/>
    ${drawText(fonts.label, "Yuuri Bot", { x: 318, y: CARD_HEIGHT - 8, size: 14, fill: "#FFFFFF" }).svg}
    ${drawText(fonts.label, "Profil    UTF-8    TypeScript", { x: 1182, y: CARD_HEIGHT - 8, size: 14, fill: "#FFFFFF", align: "right" }).svg}
  `;
  return svgDocument(CARD_WIDTH, CARD_HEIGHT, body, defs);
}

// ---------------------------------------------------------------- terminal

const BRAILLE_DOTS: Array<[number, number, number]> = [
  [0, 0, 0x01], [0, 1, 0x02], [0, 2, 0x04], [1, 0, 0x08],
  [1, 1, 0x10], [1, 2, 0x20], [0, 3, 0x40], [1, 3, 0x80],
];

async function brailleRows(photo: Buffer | null | undefined, cols: number, rows: number): Promise<string[]> {
  const blank = Array.from({ length: rows }, () => " ".repeat(cols));
  if (!photo || photo.length === 0) return blank;
  try {
    const width = cols * 2;
    const height = rows * 4;
    const raw = await sharp(photo)
      .resize(width, height, { fit: "cover" })
      .greyscale()
      .normalise()
      .raw()
      .toBuffer();
    const out: string[] = [];
    for (let cy = 0; cy < rows; cy += 1) {
      let text = "";
      for (let cx = 0; cx < cols; cx += 1) {
        let bits = 0;
        for (const [dx, dy, bit] of BRAILLE_DOTS) {
          const value = raw[(cy * 4 + dy) * width + (cx * 2 + dx)] ?? 255;
          if (value < 150) bits |= bit;
        }
        text += String.fromCharCode(0x2800 + bits);
      }
      out.push(text);
    }
    return out;
  } catch {
    return blank;
  }
}

async function renderTerminal(skin: SkinDef, data: SkinProfileData, photo: Buffer | null | undefined): Promise<string> {
  const fonts = loadSkinFonts(skin);
  const th = skin.theme;
  const symbol = loadFont("symbol");
  const WIN_X = 50;
  const WIN_Y = 38;
  const WIN_W = CARD_WIDTH - WIN_X * 2;
  const WIN_H = CARD_HEIGHT - WIN_Y * 2;
  const BAR = 42;
  const size = 17;
  const lineHeight = 23;
  const artCols = 40;
  const artRows = 18;

  const art = await brailleRows(photo, artCols, artRows);
  const promptX = WIN_X + 40;
  const promptY = WIN_Y + BAR + 48;
  const artX = promptX;
  const artTop = promptY + 28;
  const cell = symbol.getAdvanceWidth("⣿", size + 1);
  const infoX = Math.round(artX + artCols * cell + 36);
  const infoTop = artTop;

  const rows: string[] = [];
  const labelWidth = 15;
  const pushRow = (label: string, value: string) => rows.push(`${label.padEnd(labelWidth, " ")}: ${value}`);
  pushRow("nama", cleanName(fonts.label, data.name ?? "", "-"));
  pushRow("nomor", data.identity);
  pushRow("peran", roleLabel(data.role));
  pushRow("kuota", data.quota);
  for (const [label, value] of statRows(data)) {
    pushRow(label.toLowerCase().replace(/ /g, "_"), value);
  }

  const info: string[] = ["yuuri@bot", "-".repeat(28), ...rows];
  const infoTexts = info
    .map((lineText, i) =>
      drawText(fonts.label, lineText, {
        x: infoX,
        y: infoTop + i * lineHeight + size,
        size,
        fill: i === 0 ? th.accent : i === 1 ? th.body : th.ink,
      }).svg,
    )
    .join("");

  const artTexts = art
    .map((lineText, i) => (lineText.trim() ? drawText(symbol, lineText, { x: artX, y: artTop + i * lineHeight + size, size: size + 1, fill: th.ink }).svg : ""))
    .join("");

  const promptText = "$ .userinfo";
  const promptAdvance = (() => {
    const bounds = fonts.label.getPath(".".repeat(20), 0, 0, size).getBoundingBox();
    return (bounds.x2 - bounds.x1) / 20;
  })();
  const promptWidth = (() => {
    const bounds = fonts.label.getPath(promptText, 0, 0, size).getBoundingBox();
    return bounds.x2 - bounds.x1;
  })();

  const defs = `
    <filter id="winShadow" x="-20%" y="-20%" width="140%" height="150%">
      <feDropShadow dx="0" dy="18" stdDeviation="22" flood-color="#000000" flood-opacity="0.5"/>
    </filter>
  `;

  const body = `
    <rect width="${CARD_WIDTH}" height="${CARD_HEIGHT}" fill="#EBEBEB"/>
    <rect x="${WIN_X}" y="${WIN_Y}" width="${WIN_W}" height="${WIN_H}" rx="14" fill="#000000" filter="url(#winShadow)"/>
    <rect x="${WIN_X}" y="${WIN_Y}" width="${WIN_W}" height="${BAR}" rx="14" fill="#EBEBEB"/>
    <rect x="${WIN_X}" y="${WIN_Y + BAR - 14}" width="${WIN_W}" height="14" fill="#EBEBEB"/>
    <line x1="${WIN_X}" y1="${WIN_Y + BAR}" x2="${WIN_X + WIN_W}" y2="${WIN_Y + BAR}" stroke="#C9C9C9" stroke-width="1.5"/>
    ${drawText(fonts.label, "profil - zsh - 120x30", { x: CARD_WIDTH / 2, y: WIN_Y + 27, size: 15, fill: "#6E6E6E", align: "center" }).svg}
    <circle cx="${WIN_X + 24}" cy="${WIN_Y + 21}" r="6.5" fill="#FF5F56"/>
    <circle cx="${WIN_X + 46}" cy="${WIN_Y + 21}" r="6.5" fill="#FFBD2E"/>
    <circle cx="${WIN_X + 68}" cy="${WIN_Y + 21}" r="6.5" fill="#27C93F"/>
    ${drawText(fonts.label, promptText, { x: promptX, y: promptY, size, fill: th.accent }).svg}
    <rect x="${Math.round(promptX + promptWidth + 5)}" y="${promptY - 12}" width="${Math.round(promptAdvance)}" height="14" fill="${th.accent}"/>
    ${artTexts}
    ${infoTexts}
  `;
  return svgDocument(CARD_WIDTH, CARD_HEIGHT, body, defs);
}

// ---------------------------------------------------------------- tokyo

async function renderTokyo(skin: SkinDef, data: SkinProfileData, href: string | null): Promise<string> {
  const fonts = loadSkinFonts(skin);
  const th = skin.theme;
  const ink: Ink = { ink: th.ink, body: th.body, rule: th.rule, badgeFill: th.badgeFill, badgeInk: th.badgeInk, brand: th.brand };
  const photo = await loadAsset("tokyo.jpg");
  const cx = 950;
  const cy = 350;
  const r = 142;
  const avatar = avatarImage(href, fonts, data.name ?? "", cx, cy, r, th.badgeFill, th.badgeInk);
  const defs = `<linearGradient id="purple" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1B0C2E" stop-opacity="0.88"/><stop offset="0.6" stop-color="#2A1044" stop-opacity="0.55"/><stop offset="1" stop-color="#3A0F4A" stop-opacity="0.35"/></linearGradient>`;
  const body = `
    ${photo ? `<image x="0" y="0" width="${CARD_WIDTH}" height="${CARD_HEIGHT}" preserveAspectRatio="xMidYMid slice" href="${photo}"/>` : ""}
    <rect width="${CARD_WIDTH}" height="${CARD_HEIGHT}" fill="${photo ? "url(#purple)" : th.background}"/>
    <rect x="40" y="40" width="740" height="595" rx="18" fill="${th.background}" fill-opacity="0.78" stroke="#6A3D9C" stroke-width="1.5"/>
    <rect x="24" y="24" width="1152" height="627" rx="22" fill="none" stroke="${th.badgeFill}" stroke-opacity="0.5" stroke-width="2"/>
    ${contentBlock(data, fonts, ink, 72, cx - r - 72 - 40, 2)}
    ${avatar}
    <circle cx="${cx}" cy="${cy}" r="${r + 5}" fill="none" stroke="${th.brand}" stroke-width="5"/>
    <circle cx="${cx}" cy="${cy}" r="${r + 14}" fill="none" stroke="${th.badgeFill}" stroke-width="2"/>
  `;
  return svgDocument(CARD_WIDTH, CARD_HEIGHT, body, defs);
}

// ---------------------------------------------------------------- windows 7 (aero dark)

async function renderWindows7(skin: SkinDef, data: SkinProfileData, href: string | null): Promise<string> {
  const fonts = loadSkinFonts(skin);
  const th = skin.theme;
  const ink: Ink = { ink: th.ink, body: th.body, rule: th.rule, badgeFill: th.badgeFill, badgeInk: th.badgeInk, brand: th.brand };
  const photo = await loadAsset("win7.jpg");
  const cx = 1000;
  const cy = 345;
  const r = 120;
  const avatar = avatarImage(href, fonts, data.name ?? "", cx, cy, r, th.badgeFill, th.badgeInk);
  const flag = (x: number, y: number, s: number, alpha: number) =>
    `<g opacity="${alpha}"><rect x="${x}" y="${y}" width="${s / 2 - 1}" height="${s / 2 - 1}" fill="#F25022"/><rect x="${x + s / 2 + 1}" y="${y}" width="${s / 2 - 1}" height="${s / 2 - 1}" fill="#7FBA00"/><rect x="${x}" y="${y + s / 2 + 1}" width="${s / 2 - 1}" height="${s / 2 - 1}" fill="#00A4EF"/><rect x="${x + s / 2 + 1}" y="${y + s / 2 + 1}" width="${s / 2 - 1}" height="${s / 2 - 1}" fill="#FFB900"/></g>`;
  const body = `
    ${photo ? `<image x="0" y="0" width="${CARD_WIDTH}" height="${CARD_HEIGHT}" preserveAspectRatio="xMidYMid slice" href="${photo}"/>` : `<rect width="${CARD_WIDTH}" height="${CARD_HEIGHT}" fill="#7FB6E8"/>`}
    <rect width="${CARD_WIDTH}" height="${CARD_HEIGHT}" fill="#040C1E" opacity="0.72"/>
    <rect x="24" y="24" width="1152" height="627" rx="14" fill="none" stroke="#FFFFFF" stroke-opacity="0.35" stroke-width="1.5"/>
    <rect x="44" y="40" width="1112" height="592" rx="12" fill="${th.surface}" opacity="0.58" stroke="#78B4FF" stroke-opacity="0.5" stroke-width="1.5"/>
    ${drawText(fonts.label, "Profil - Yuuri Bot", { x: 68, y: 72, size: 19, fill: th.ink }).svg}
    ${contentBlock(data, fonts, ink, 80, cx - r - 80 - 40, 26)}
    ${avatar}
    <circle cx="${cx}" cy="${cy}" r="${r + 3.5}" fill="none" stroke="#FFFFFF" stroke-width="7"/>
    <rect x="0" y="${CARD_HEIGHT - 39}" width="${CARD_WIDTH}" height="39" fill="#0A1428" opacity="0.65"/>
    <line x1="0" y1="${CARD_HEIGHT - 39}" x2="${CARD_WIDTH}" y2="${CARD_HEIGHT - 39}" stroke="#FFFFFF" stroke-opacity="0.5" stroke-width="1"/>
    <circle cx="30" cy="${CARD_HEIGHT - 20}" r="17" fill="url(#orb)"/>
    ${flag(23, CARD_HEIGHT - 28, 14, 1)}
    ${drawText(fonts.label, "Profil", { x: 58, y: CARD_HEIGHT - 14, size: 15, fill: "#FFFFFF" }).svg}
    ${drawText(fonts.label, "15.04", { x: 1178, y: CARD_HEIGHT - 14, size: 15, fill: "#FFFFFF", align: "right" }).svg}
  `;
  const defs = `<radialGradient id="orb" cx="35%" cy="30%" r="80%"><stop offset="0" stop-color="#9FE0FF"/><stop offset="0.55" stop-color="#2C8FE0"/><stop offset="1" stop-color="#0A4C96"/></radialGradient>`;
  return svgDocument(CARD_WIDTH, CARD_HEIGHT, body, defs);
}

// ---------------------------------------------------------------- windows xp (balloon on Bliss)

async function renderWindowsXp(skin: SkinDef, data: SkinProfileData, href: string | null): Promise<string> {
  const fonts = loadSkinFonts(skin);
  const th = skin.theme;
  const ink: Ink = { ink: th.ink, body: th.body, rule: th.rule, badgeFill: th.badgeFill, badgeInk: th.badgeInk, brand: th.brand };
  const photo = await loadAsset("bliss.png");
  const cx = 1020;
  const cy = 340;
  const r = 150;
  const avatar = avatarImage(href, fonts, data.name ?? "", cx, cy, r, th.badgeFill, th.badgeInk);
  const flag = (x: number, y: number, s: number) =>
    `<g><rect x="${x}" y="${y}" width="${s / 2 - 1}" height="${s / 2 - 1}" fill="#F25022"/><rect x="${x + s / 2 + 1}" y="${y}" width="${s / 2 - 1}" height="${s / 2 - 1}" fill="#7FBA00"/><rect x="${x}" y="${y + s / 2 + 1}" width="${s / 2 - 1}" height="${s / 2 - 1}" fill="#00A4EF"/><rect x="${x + s / 2 + 1}" y="${y + s / 2 + 1}" width="${s / 2 - 1}" height="${s / 2 - 1}" fill="#FFB900"/></g>`;
  const body = `
    ${photo ? `<image x="0" y="0" width="${CARD_WIDTH}" height="${CARD_HEIGHT}" preserveAspectRatio="xMidYMid slice" href="${photo}"/>` : `<rect width="${CARD_WIDTH}" height="${CARD_HEIGHT}" fill="#4E9EDB"/>`}
    <rect x="36" y="44" width="820" height="572" rx="12" fill="${th.surface}" stroke="#8E8C64" stroke-width="2"/>
    <path d="M850 300 L878 316 L850 332 Z" fill="${th.surface}" stroke="#8E8C64" stroke-width="2"/>
    ${contentBlock(data, fonts, ink, 68, cx - r - 68 - 40, 8)}
    ${avatar}
    <circle cx="${cx}" cy="${cy}" r="${r + 3.5}" fill="none" stroke="#FFFFFF" stroke-width="7"/>
    <circle cx="${cx}" cy="${cy}" r="${r + 11}" fill="none" stroke="${th.accent}" stroke-width="2"/>
    <rect x="0" y="${CARD_HEIGHT - 39}" width="${CARD_WIDTH}" height="39" fill="url(#xptask)"/>
    <line x1="0" y1="${CARD_HEIGHT - 39}" x2="${CARD_WIDTH}" y2="${CARD_HEIGHT - 39}" stroke="#FFFFFF" stroke-opacity="0.6" stroke-width="1"/>
    <rect x="4" y="${CARD_HEIGHT - 35}" width="118" height="30" rx="15" fill="url(#xpstart)" stroke="#2C7A28" stroke-width="1"/>
    ${flag(16, CARD_HEIGHT - 27, 14)}
    ${drawText(fonts.value, "mulai", { x: 38, y: CARD_HEIGHT - 14, size: 17, fill: "#FFFFFF" }).svg}
    <rect x="1070" y="${CARD_HEIGHT - 39}" width="130" height="39" fill="#4C9BFF" opacity="0.6"/>
    ${drawText(fonts.label, "15.04", { x: 1184, y: CARD_HEIGHT - 14, size: 14, fill: "#FFFFFF", align: "right" }).svg}
  `;
  const defs = `<linearGradient id="xptask" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3F8CF3"/><stop offset="1" stop-color="#1F5FBF"/></linearGradient>
  <linearGradient id="xpstart" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6FD05F"/><stop offset="1" stop-color="#2F8B2B"/></linearGradient>`;
  return svgDocument(CARD_WIDTH, CARD_HEIGHT, body, defs);
}

// ---------------------------------------------------------------- cobalt (slab with halo)

async function renderCobalt(skin: SkinDef, data: SkinProfileData, href: string | null): Promise<string> {
  const fonts = loadSkinFonts(skin);
  const th = skin.theme;
  const ink: Ink = { ink: th.ink, body: th.body, rule: th.rule, badgeFill: th.badgeFill, badgeInk: th.badgeInk, brand: th.brand };
  const cx = 948;
  const cy = 350;
  const r = 150;
  const avatar = avatarImage(href, fonts, data.name ?? "", cx, cy, r, th.badgeFill, th.badgeInk);
  const body = `
    <rect width="${CARD_WIDTH}" height="${CARD_HEIGHT}" fill="#FFF4E2"/>
    <path d="M0 0 H800 L730 675 H0 Z" fill="${th.surface}"/>
    <circle cx="964" cy="366" r="166" fill="${th.badgeFill}"/>
    <circle cx="${cx}" cy="${cy}" r="${r + 6}" fill="none" stroke="${th.surface}" stroke-width="10"/>
    ${contentBlock(data, fonts, ink, 72, cx - r - 72 - 40, 0)}
    ${avatar}
    <path d="M740 604 C 806 584, 864 624, 924 604 S 1044 584, 1116 608" fill="none" stroke="${th.surface}" stroke-width="6" stroke-linecap="round"/>
    <circle cx="1128" cy="609" r="7" fill="${th.badgeFill}"/>
  `;
  return svgDocument(CARD_WIDTH, CARD_HEIGHT, body, "");
}

export async function renderSkinProfileCard(skinId: string, data: SkinProfileData): Promise<Buffer> {
  const skin = getSkin(skinId);
  const href = await photoDataUrl(data.photo);
  let svg: string;
  switch (skin.id) {
    case "default-dark":
      svg = await renderDark(skin, data, href);
      break;
    case "vscode":
      svg = await renderVscode(skin, data, href);
      break;
    case "terminal":
      svg = await renderTerminal(skin, data, data.photo);
      break;
    case "tokyo":
      svg = await renderTokyo(skin, data, href);
      break;
    case "windows7":
      svg = await renderWindows7(skin, data, href);
      break;
    case "windowsxp":
      svg = await renderWindowsXp(skin, data, href);
      break;
    case "cobalt":
      svg = await renderCobalt(skin, data, href);
      break;
    default:
      svg = await renderDefault(skin, data, href);
      break;
  }
  return sharp(Buffer.from(svg)).jpeg({ quality: 92, chromaSubsampling: "4:4:4" }).toBuffer();
}
