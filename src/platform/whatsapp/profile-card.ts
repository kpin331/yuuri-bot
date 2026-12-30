import type { OpentypeFont } from "opentype.js";
import sharp from "sharp";
import { getGreetingCardDesign } from "../../lib/config.js";
import { DEFAULT_SKIN_ID } from "../../lib/skins.js";
import { renderSkinProfileCard } from "./skin-card.js";
import {
  avatarSvg,
  CARD_HEIGHT,
  CARD_WIDTH,
  cleanName,
  drawText,
  loadFont,
  photoDataUrl,
  svgDocument,
  type CardDesign,
} from "./card.js";

export interface ProfileCardStats {
  messages: number;
  activeDays: number;
  commandCount: number;
  topCommand: string | null;
  firstSeen: string;
  lastSeen: string;
}

export interface ProfileCardData {
  name: string | null | undefined;
  identity: string;
  role: string;
  groupId?: string | null;
  quota: string;
  quotaReset?: string | null;
  stats: ProfileCardStats | null;
  photo?: Buffer | null;
  design?: CardDesign;
  skin?: string;
}

interface ProfilePalette {
  ink: string;
  body: string;
  rule: string;
  badgeFill: string;
  badgeInk: string;
  brand: string;
}

interface ProfileFonts {
  name: OpentypeFont;
  label: OpentypeFont;
  value: OpentypeFont;
  brand: OpentypeFont;
}

const LEFT = 72;
const CONTENT_WIDTH = 640;
const COLUMN_WIDTH = 304;

function roleLabel(role: string): string {
  const normalized = role.trim().toLowerCase();
  if (!normalized) return "Anggota";
  return normalized.charAt(0).toUpperCase() + normalized.slice(1);
}

function contentSvg(data: ProfileCardData, palette: ProfilePalette, fonts: ProfileFonts): string {
  const name = cleanName(fonts.name, data.name, "Tanpa nama");
  const parts: string[] = [];

  parts.push(drawText(fonts.brand, "Yuuri Bot", { x: LEFT, y: 82, size: 26, fill: palette.brand }).svg);
  parts.push(drawText(fonts.name, name, {
    x: LEFT - 2,
    y: 160,
    size: 58,
    fill: palette.ink,
    maxWidth: CONTENT_WIDTH,
    minSize: 30,
  }).svg);

  const role = roleLabel(data.role);
  const badge = drawText(fonts.value, role, { x: LEFT + 14, y: 210, size: 22, fill: palette.badgeInk });
  const badgeWidth = Math.max(72, Math.round(badge.width + 28));
  parts.push(`<rect x="${LEFT}" y="184" width="${badgeWidth}" height="38" rx="9" fill="${palette.badgeFill}"/>`);
  parts.push(badge.svg);
  parts.push(drawText(fonts.label, `Nomor: ${data.identity}`, {
    x: LEFT + badgeWidth + 18,
    y: 210,
    size: 24,
    fill: palette.ink,
    maxWidth: CONTENT_WIDTH - badgeWidth - 18,
    minSize: 16,
  }).svg);

  if (data.groupId) {
    parts.push(drawText(fonts.label, `ID grup: ${data.groupId}`, {
      x: LEFT,
      y: 250,
      size: 22,
      fill: palette.body,
      maxWidth: CONTENT_WIDTH,
      minSize: 16,
    }).svg);
  }

  parts.push(`<line x1="${LEFT}" y1="272" x2="${LEFT + CONTENT_WIDTH}" y2="272" stroke="${palette.rule}" stroke-width="2" stroke-linecap="round"/>`);

  const quotaText = data.quotaReset
    ? `Kuota: ${data.quota} (diatur ulang dalam ${data.quotaReset})`
    : `Kuota: ${data.quota}`;
  parts.push(drawText(fonts.value, quotaText, {
    x: LEFT,
    y: 308,
    size: 25,
    fill: palette.ink,
    maxWidth: CONTENT_WIDTH,
    minSize: 17,
  }).svg);
  parts.push(`<line x1="${LEFT}" y1="332" x2="${LEFT + CONTENT_WIDTH}" y2="332" stroke="${palette.rule}" stroke-width="2" stroke-linecap="round"/>`);

  if (!data.stats) {
    parts.push(drawText(fonts.label, "Belum ada data yang tercatat.", {
      x: LEFT,
      y: 390,
      size: 26,
      fill: palette.body,
      maxWidth: CONTENT_WIDTH,
      minSize: 18,
    }).svg);
  } else {
    const rows: Array<[string, string, string, string]> = [
      ["Pesan", String(data.stats.messages), "Hari aktif", String(data.stats.activeDays)],
      [
        "Perintah digunakan",
        String(data.stats.commandCount),
        "Perintah teratas",
        data.stats.topCommand ? `.${data.stats.topCommand}` : "-",
      ],
      [
        "Pertama terlihat",
        data.stats.firstSeen || "-",
        "Terakhir terlihat",
        data.stats.lastSeen || "-",
      ],
    ];
    const columns = [LEFT, LEFT + 336];
    const labelYs = [388, 474, 560];
    const valueYs = [424, 510, 596];
    rows.forEach((row, index) => {
      const labelY = labelYs[index]!;
      const valueY = valueYs[index]!;
      const pairs: Array<[string, string, number]> = [
        [row[0], row[1], columns[0]!],
        [row[2], row[3], columns[1]!],
      ];
      for (const [label, value, x] of pairs) {
        parts.push(drawText(fonts.label, label, {
          x,
          y: labelY,
          size: 22,
          fill: palette.body,
          maxWidth: COLUMN_WIDTH,
          minSize: 16,
        }).svg);
        parts.push(drawText(fonts.value, value, {
          x,
          y: valueY,
          size: 32,
          fill: palette.ink,
          maxWidth: COLUMN_WIDTH,
          minSize: 18,
        }).svg);
      }
    });
  }

  return parts.join("\n");
}

// Design 1: warm paper with a perforated edge and an arch-framed avatar, echoing
// the Undangan greeting card.
function renderUndangan(data: ProfileCardData, href: string | null): string {
  const georgiaBold = loadFont("georgiaBold");
  const segoe = loadFont("segoe");
  const segoeBold = loadFont("segoeBold");
  const palette: ProfilePalette = {
    ink: "#221D17",
    body: "#3C332A",
    rule: "#C8B594",
    badgeFill: "#A63D24",
    badgeInk: "#FFFDF8",
    brand: "#5E4E3B",
  };
  const avatar = avatarSvg({
    font: georgiaBold,
    name: cleanName(georgiaBold, data.name, "Tanpa nama"),
    href,
    cx: 965,
    cy: 350,
    r: 155,
    placeholderFill: "#F7EFDF",
    placeholderInk: "#A63D24",
  });

  const body = `
    <rect width="${CARD_WIDTH}" height="${CARD_HEIGHT}" fill="#F4EAD8"/>
    <line x1="748" y1="84" x2="748" y2="592" stroke="#C8B594" stroke-width="3" stroke-linecap="round" stroke-dasharray="1 15"/>
    <circle cx="748" cy="66" r="4.5" fill="#C8B594"/>
    <circle cx="748" cy="610" r="4.5" fill="#C8B594"/>
    <path d="M782 600 V330 A183 183 0 0 1 1148 330 V600 Z" fill="#E8D2B3"/>
    <g clip-path="url(#avatarClip)">${avatar}</g>
    <circle cx="965" cy="350" r="155" fill="none" stroke="#FFFDF8" stroke-width="10"/>
    <circle cx="965" cy="350" r="161" fill="none" stroke="#221D17" stroke-width="2.5"/>
    ${contentSvg(data, palette, { name: georgiaBold, label: segoe, value: segoeBold, brand: georgiaBold })}
  `;
  const defs = `<clipPath id="avatarClip"><circle cx="965" cy="350" r="155"/></clipPath>`;
  return svgDocument(CARD_WIDTH, CARD_HEIGHT, body, defs);
}

// Design 2: deep pine night with the warm light pool behind the avatar and a
// hanging lantern in the corner, echoing Lampion Malam.
function renderLampion(data: ProfileCardData, href: string | null): string {
  const georgiaBold = loadFont("georgiaBold");
  const georgiaItalic = loadFont("georgiaItalic");
  const segoe = loadFont("segoe");
  const segoeBold = loadFont("segoeBold");
  const palette: ProfilePalette = {
    ink: "#F6EEDC",
    body: "#D7E5DC",
    rule: "#3E7A6A",
    badgeFill: "#F0B45E",
    badgeInk: "#0F2E2A",
    brand: "#F0B45E",
  };
  const avatar = avatarSvg({
    font: georgiaBold,
    name: cleanName(georgiaBold, data.name, "Tanpa nama"),
    href,
    cx: 950,
    cy: 350,
    r: 155,
    placeholderFill: "#1D4A41",
    placeholderInk: "#F0B45E",
  });
  const fireflies = [
    [598, 112, 3], [704, 214, 2.5], [1152, 536, 3],
    [466, 590, 2.5], [904, 118, 2.5], [70, 566, 2],
  ].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#F0B45E" opacity="0.55"/>`).join("");
  const lantern = `
    <g transform="translate(36 0)">
      <circle cx="1082" cy="118" r="86" fill="#F0B45E" opacity="0.10"/>
      <line x1="1082" y1="0" x2="1082" y2="64" stroke="#F0B45E" stroke-width="3"/>
      <rect x="1065" y="62" width="34" height="11" rx="3" fill="#F0B45E"/>
      <rect x="1042" y="73" width="80" height="88" rx="28" fill="#F0B45E"/>
      <path d="M1062 82 V152 M1082 82 V152 M1102 82 V152" stroke="#0F2E2A" stroke-width="2.5" opacity="0.28"/>
      <rect x="1065" y="161" width="34" height="11" rx="3" fill="#F0B45E"/>
      <line x1="1082" y1="172" x2="1082" y2="194" stroke="#F0B45E" stroke-width="3"/>
      <circle cx="1082" cy="199" r="5" fill="#F0B45E"/>
    </g>`;

  const body = `
    <rect width="${CARD_WIDTH}" height="${CARD_HEIGHT}" fill="url(#pool)"/>
    ${fireflies}
    <path d="M0 612 C 180 560, 360 652, 560 612 S 900 562, 1200 620 V675 H0 Z" fill="#0B2421"/>
    <path d="M0 650 C 280 614, 540 670, 820 638 S 1080 624, 1200 652 V675 H0 Z" fill="#08201D"/>
    ${lantern}
    ${contentSvg(data, palette, { name: georgiaBold, label: segoe, value: segoeBold, brand: georgiaItalic })}
    <circle cx="950" cy="350" r="192" fill="none" stroke="#3E7A6A" stroke-width="2.5" stroke-dasharray="2 12" stroke-linecap="round"/>
    <g clip-path="url(#avatarClip)">${avatar}</g>
    <circle cx="950" cy="350" r="155" fill="none" stroke="#F0B45E" stroke-width="7"/>
  `;
  const defs = `<radialGradient id="pool" cx="80%" cy="50%" r="52%"><stop offset="0" stop-color="#2C6154"/><stop offset="1" stop-color="#0F2E2A"/></radialGradient>` +
    `<clipPath id="avatarClip"><circle cx="950" cy="350" r="155"/></clipPath>`;
  return svgDocument(CARD_WIDTH, CARD_HEIGHT, body, defs);
}

// Design 3: the cobalt slab on cream with a marigold halo behind the avatar,
// echoing Sorak Warna.
function renderSorak(data: ProfileCardData, href: string | null): string {
  const arialBlack = loadFont("arialBlack");
  const segoe = loadFont("segoe");
  const segoeBold = loadFont("segoeBold");
  const palette: ProfilePalette = {
    ink: "#FFF4E2",
    body: "#FFE9C9",
    rule: "#FFB84D",
    badgeFill: "#FFB84D",
    badgeInk: "#1E3FB0",
    brand: "#FFB84D",
  };
  const avatar = avatarSvg({
    font: arialBlack,
    name: cleanName(arialBlack, data.name, "Tanpa nama"),
    href,
    cx: 948,
    cy: 350,
    r: 155,
    placeholderFill: "#FFE9C9",
    placeholderInk: "#1E3FB0",
  });

  const body = `
    <rect width="${CARD_WIDTH}" height="${CARD_HEIGHT}" fill="#FFF4E2"/>
    <path d="M0 0 H800 L730 675 H0 Z" fill="#1E3FB0"/>
    ${contentSvg(data, palette, { name: arialBlack, label: segoe, value: segoeBold, brand: segoeBold })}
    <circle cx="964" cy="366" r="166" fill="#FFB84D"/>
    <g clip-path="url(#avatarClip)">${avatar}</g>
    <circle cx="948" cy="350" r="155" fill="none" stroke="#1E3FB0" stroke-width="10"/>
    <path d="M740 604 C 806 584, 864 624, 924 604 S 1044 584, 1116 608" fill="none" stroke="#1E3FB0" stroke-width="6" stroke-linecap="round"/>
    <circle cx="1128" cy="609" r="7" fill="#FFB84D"/>
  `;
  const defs = `<clipPath id="avatarClip"><circle cx="948" cy="350" r="155"/></clipPath>`;
  return svgDocument(CARD_WIDTH, CARD_HEIGHT, body, defs);
}

export async function renderProfileCard(data: ProfileCardData): Promise<Buffer> {
  if (data.skin && data.skin !== DEFAULT_SKIN_ID) {
    return renderSkinProfileCard(data.skin, {
      name: data.name,
      identity: data.identity,
      role: data.role,
      quota: data.quota,
      quotaReset: data.quotaReset,
      stats: data.stats,
      photo: data.photo,
    });
  }
  const design = data.design ?? getGreetingCardDesign();
  const href = await photoDataUrl(data.photo);
  let svg: string;
  if (design === 2) svg = renderLampion(data, href);
  else if (design === 3) svg = renderSorak(data, href);
  else svg = renderUndangan(data, href);
  return sharp(Buffer.from(svg)).jpeg({ quality: 92, chromaSubsampling: "4:4:4" }).toBuffer();
}
