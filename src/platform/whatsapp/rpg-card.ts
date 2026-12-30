import type { OpentypeFont } from "opentype.js";
import sharp from "sharp";
import { getGreetingCardDesign } from "../../lib/config.js";
import { CLASSES, type RpgSnapshot } from "../../lib/rpg.js";
import { DEFAULT_SKIN_ID, getSkin } from "../../lib/skins.js";
import {
  CARD_HEIGHT,
  CARD_WIDTH,
  cleanName,
  drawText,
  loadFont,
  svgDocument,
  type CardDesign,
} from "./card.js";

export interface RpgCardData {
  name: string | null | undefined;
  prefix: string;
  snapshot: RpgSnapshot;
  design?: CardDesign;
  skin?: string;
}

interface CardPalette {
  ink: string;
  body: string;
  section: string;
  badgeFill: string;
  badgeInk: string;
  track: string;
  bar: string;
  footer: string;
  footerRule: string;
}

interface CardFonts {
  brand: OpentypeFont;
  name: OpentypeFont;
  label: OpentypeFont;
  value: OpentypeFont;
}

const LEFT = 72;
const RIGHT = 1128;
const CONTENT_WIDTH = RIGHT - LEFT;
const COLUMN_GAP = 48;
const COLUMN_WIDTH = (CONTENT_WIDTH - COLUMN_GAP) / 2;
const RIGHT_X = LEFT + COLUMN_WIDTH + COLUMN_GAP;
const SUB_GAP = 48;
const SUB_WIDTH = (COLUMN_WIDTH - SUB_GAP) / 2;
const NAME_Y = 130;
const BADGE_Y = 160;
const BADGE_HEIGHT = 38;
const SECTION_Y = 262;
const FOOTER_RULE_Y = 604;
const FOOTER_TEXT_Y = 640;

function roleLabel(role: RpgSnapshot["role"]): string {
  return role.charAt(0).toUpperCase() + role.slice(1);
}

function progressBar(
  x: number,
  y: number,
  width: number,
  height: number,
  value: number,
  max: number,
  fill: string,
  track: string,
): string {
  const parts = [`<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${height / 2}" fill="${track}"/>`];
  const ratio = Math.max(0, Math.min(1, value / Math.max(1, max)));
  if (ratio > 0) {
    const fillWidth = Math.max(2, Math.round(width * ratio));
    const radius = Math.min(height / 2, fillWidth / 2);
    parts.push(`<rect x="${x}" y="${y}" width="${fillWidth}" height="${height}" rx="${radius}" fill="${fill}"/>`);
  }
  return parts.join("");
}

function contextLabel(): string {
  return "Kartu petualang";
}

interface HeaderOptions {
  name: string | null | undefined;
  snapshot: RpgSnapshot;
  palette: CardPalette;
  fonts: CardFonts;
  brandFill: string;
  contextFill: string;
  nameFill: string;
  levelFill: string;
  rightLimit: number;
  nameMaxWidth: number;
}

function headerSvg(options: HeaderOptions): string {
  const { palette, fonts, snapshot } = options;
  const displayName = cleanName(fonts.name, options.name, "Tanpa nama");
  const badgeText = drawText(fonts.value, roleLabel(snapshot.role), {
    x: LEFT + 14,
    y: BADGE_Y + 26,
    size: 22,
    fill: palette.badgeInk,
  });
  const badgeWidth = Math.max(92, Math.round(badgeText.width + 28));
  const levelText = snapshot.maxLevel
    ? `Level ${snapshot.level} (MAX) · XP ${snapshot.xp}`
    : `Level ${snapshot.level} · XP ${snapshot.xp} (${snapshot.xpIntoLevel}/100)`;
  const levelX = LEFT + badgeWidth + 18;
  return [
    drawText(fonts.brand, "Yuuri Bot", { x: LEFT, y: 56, size: 24, fill: options.brandFill }).svg,
    drawText(fonts.label, contextLabel(), {
      x: options.rightLimit,
      y: 56,
      size: 20,
      fill: options.contextFill,
      align: "right",
    }).svg,
    drawText(fonts.name, displayName, {
      x: LEFT - 2,
      y: NAME_Y,
      size: 52,
      fill: options.nameFill,
      maxWidth: options.nameMaxWidth,
      minSize: 28,
    }).svg,
    `<rect x="${LEFT}" y="${BADGE_Y}" width="${badgeWidth}" height="${BADGE_HEIGHT}" rx="9" fill="${palette.badgeFill}"/>`,
    badgeText.svg,
    drawText(fonts.value, levelText, {
      x: levelX,
      y: BADGE_Y + 26,
      size: 22,
      fill: options.levelFill,
      maxWidth: Math.max(120, options.rightLimit - levelX),
      minSize: 15,
    }).svg,
  ].join("\n");
}

function footerSvg(options: {
  prefix: string;
  palette: CardPalette;
  fonts: CardFonts;
  wave?: boolean;
}): string {
  const { prefix, palette, fonts } = options;
  const hint = `Mulai: ${prefix}rpg mulai [easy|normal|hard] · Toko: ${prefix}rpg toko · Bantuan: ${prefix}rpg bantuan`;
  const rule = options.wave
    ? `<path d="M72 606 C 190 598, 286 614, 404 606 S 622 598, 760 606 S 984 616, 1104 605" fill="none" stroke="${palette.footerRule}" stroke-width="4" stroke-linecap="round"/>` +
      `<circle cx="${RIGHT}" cy="605" r="6" fill="${palette.badgeFill}"/>`
    : `<line x1="${LEFT}" y1="${FOOTER_RULE_Y}" x2="${RIGHT}" y2="${FOOTER_RULE_Y}" stroke="${palette.footerRule}" stroke-width="2" stroke-linecap="round"/>`;
  return [
    rule,
    drawText(fonts.label, hint, {
      x: LEFT,
      y: FOOTER_TEXT_Y,
      size: 20,
      fill: palette.footer,
      maxWidth: CONTENT_WIDTH,
      minSize: 14,
    }).svg,
  ].join("\n");
}

function sectionTitle(fonts: CardFonts, text: string, x: number, palette: CardPalette): string {
  return drawText(fonts.value, text, { x, y: SECTION_Y, size: 20, fill: palette.section }).svg;
}

function townContent(snapshot: RpgSnapshot, palette: CardPalette, fonts: CardFonts): string {
  const parts: string[] = [
    sectionTitle(fonts, "Status", LEFT, palette),
    sectionTitle(fonts, "Perlengkapan", RIGHT_X, palette),
  ];
  const bars = [
    { label: "HP", text: `${snapshot.maxHp}/${snapshot.maxHp}`, value: snapshot.maxHp, max: snapshot.maxHp },
    { label: "Mana", text: `${snapshot.maxMana}/${snapshot.maxMana}`, value: snapshot.maxMana, max: snapshot.maxMana },
    {
      label: "XP",
      text: snapshot.maxLevel ? "MAX" : `${snapshot.xpIntoLevel}/100`,
      value: snapshot.maxLevel ? 100 : snapshot.xpIntoLevel,
      max: 100,
    },
  ];
  bars.forEach((row, index) => {
    const y = 310 + index * 88;
    parts.push(drawText(fonts.label, row.label, { x: LEFT, y, size: 24, fill: palette.body }).svg);
    parts.push(drawText(fonts.value, row.text, { x: LEFT + COLUMN_WIDTH, y, size: 24, fill: palette.ink, align: "right" }).svg);
    parts.push(progressBar(LEFT, y + 14, COLUMN_WIDTH, 18, row.value, row.max, palette.bar, palette.track));
  });

  const quest = snapshot.questClaimed
    ? "Quest: selesai, hadiah sudah diklaim"
    : snapshot.questDone
      ? "Quest: selesai, hadiah siap diklaim"
      : "Quest: kalahkan Kepala Goblin";
  parts.push(drawText(fonts.label, quest, {
    x: LEFT,
    y: 556,
    size: 21,
    fill: palette.body,
    maxWidth: COLUMN_WIDTH,
    minSize: 15,
  }).svg);
  parts.push(drawText(fonts.label, `Skill ${CLASSES[snapshot.role].skill}`, {
    x: LEFT,
    y: 584,
    size: 19,
    fill: palette.body,
    maxWidth: COLUMN_WIDTH,
    minSize: 14,
  }).svg);

  const stats: Array<[string, string]> = [
    ["Serangan", String(snapshot.attack)],
    ["Pertahanan", String(snapshot.defense)],
    ["Senjata", `+${snapshot.weapon}`],
    ["Armor", `+${snapshot.armor}`],
    ["Gold", String(snapshot.gold)],
    ["Material", String(snapshot.materials)],
    ["Potion cadangan", String(snapshot.storedPotions)],
    ["Menang", String(snapshot.wins)],
  ];
  stats.forEach(([label, value], index) => {
    const column = index % 2;
    const row = Math.floor(index / 2);
    const x = RIGHT_X + column * (SUB_WIDTH + SUB_GAP);
    const labelY = 302 + row * 76;
    parts.push(drawText(fonts.label, label, {
      x,
      y: labelY,
      size: 20,
      fill: palette.body,
      maxWidth: SUB_WIDTH,
      minSize: 15,
    }).svg);
    parts.push(drawText(fonts.value, value, {
      x,
      y: labelY + 34,
      size: 30,
      fill: palette.ink,
      maxWidth: SUB_WIDTH,
      minSize: 17,
    }).svg);
  });
  return parts.join("\n");
}

function renderUndangan(data: RpgCardData): string {
  const georgiaBold = loadFont("georgiaBold");
  const segoe = loadFont("segoe");
  const segoeBold = loadFont("segoeBold");
  const palette: CardPalette = {
    ink: "#221D17",
    body: "#3C332A",
    section: "#A63D24",
    badgeFill: "#A63D24",
    badgeInk: "#FFFDF8",
    track: "#E4D5BC",
    bar: "#A63D24",
    footer: "#3C332A",
    footerRule: "#C8B594",
  };
  const fonts: CardFonts = { brand: georgiaBold, name: georgiaBold, label: segoe, value: segoeBold };
  const header = headerSvg({
    name: data.name,
    snapshot: data.snapshot,
    palette,
    fonts,
    brandFill: "#A63D24",
    contextFill: "#3C332A",
    nameFill: "#221D17",
    levelFill: "#221D17",
    rightLimit: RIGHT,
    nameMaxWidth: CONTENT_WIDTH,
  });
  const content = townContent(data.snapshot, palette, fonts);
  const footer = footerSvg({ prefix: data.prefix, palette, fonts });
  const body = `
    <rect width="${CARD_WIDTH}" height="${CARD_HEIGHT}" fill="#F4EAD8"/>
    <line x1="1152" y1="44" x2="1152" y2="631" stroke="#C8B594" stroke-width="3" stroke-linecap="round" stroke-dasharray="1 15"/>
    <circle cx="1152" cy="30" r="4.5" fill="#C8B594"/>
    <circle cx="1152" cy="645" r="4.5" fill="#C8B594"/>
    <line x1="${LEFT}" y1="220" x2="${RIGHT}" y2="220" stroke="#C8B594" stroke-width="2" stroke-linecap="round"/>
    ${header}
    ${content}
    ${footer}
  `;
  return svgDocument(CARD_WIDTH, CARD_HEIGHT, body, "");
}

function renderLampion(data: RpgCardData): string {
  const georgiaBold = loadFont("georgiaBold");
  const georgiaItalic = loadFont("georgiaItalic");
  const segoe = loadFont("segoe");
  const segoeBold = loadFont("segoeBold");
  const palette: CardPalette = {
    ink: "#F6EEDC",
    body: "#D7E5DC",
    section: "#F0B45E",
    badgeFill: "#F0B45E",
    badgeInk: "#0F2E2A",
    track: "#1D4A41",
    bar: "#F0B45E",
    footer: "#D7E5DC",
    footerRule: "#3E7A6A",
  };
  const fonts: CardFonts = { brand: georgiaItalic, name: georgiaBold, label: segoe, value: segoeBold };
  const headerLimit = 1010;
  const header = headerSvg({
    name: data.name,
    snapshot: data.snapshot,
    palette,
    fonts,
    brandFill: "#F0B45E",
    contextFill: "#D7E5DC",
    nameFill: "#F6EEDC",
    levelFill: "#F6EEDC",
    rightLimit: headerLimit,
    nameMaxWidth: headerLimit - LEFT,
  });
  const content = townContent(data.snapshot, palette, fonts);
  const footer = footerSvg({ prefix: data.prefix, palette, fonts });
  const fireflies = [
    [610, 48, 2.5], [1170, 300, 3], [26, 360, 2.5], [1160, 494, 2.5], [28, 552, 2],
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
    <rect width="${CARD_WIDTH}" height="${CARD_HEIGHT}" fill="url(#rpgPool)"/>
    ${fireflies}
    <path d="M0 612 C 180 560, 360 652, 560 612 S 900 562, 1200 620 V675 H0 Z" fill="#0B2421"/>
    <path d="M0 650 C 280 614, 540 670, 820 638 S 1080 624, 1200 652 V675 H0 Z" fill="#08201D"/>
    ${lantern}
    <line x1="${LEFT}" y1="220" x2="${RIGHT}" y2="220" stroke="#3E7A6A" stroke-width="2" stroke-linecap="round"/>
    ${header}
    ${content}
    ${footer}
  `;
  const defs = `<radialGradient id="rpgPool" cx="32%" cy="38%" r="64%"><stop offset="0" stop-color="#2C6154"/><stop offset="1" stop-color="#0F2E2A"/></radialGradient>`;
  return svgDocument(CARD_WIDTH, CARD_HEIGHT, body, defs);
}

function renderSorak(data: RpgCardData): string {
  const arialBlack = loadFont("arialBlack");
  const segoe = loadFont("segoe");
  const segoeBold = loadFont("segoeBold");
  const palette: CardPalette = {
    ink: "#1E3FB0",
    body: "#3C332A",
    section: "#1E3FB0",
    badgeFill: "#FFB84D",
    badgeInk: "#1E3FB0",
    track: "#FFE9C9",
    bar: "#1E3FB0",
    footer: "#1E3FB0",
    footerRule: "#1E3FB0",
  };
  const fonts: CardFonts = { brand: segoeBold, name: arialBlack, label: segoe, value: segoeBold };
  const header = headerSvg({
    name: data.name,
    snapshot: data.snapshot,
    palette,
    fonts,
    brandFill: "#FFB84D",
    contextFill: "#FFE9C9",
    nameFill: "#FFF4E2",
    levelFill: "#FFF4E2",
    rightLimit: RIGHT,
    nameMaxWidth: CONTENT_WIDTH,
  });
  const content = townContent(data.snapshot, palette, fonts);
  const footer = footerSvg({ prefix: data.prefix, palette, fonts, wave: true });
  const body = `
    <rect width="${CARD_WIDTH}" height="${CARD_HEIGHT}" fill="#FFF4E2"/>
    <path d="M0 0 H1200 V190 L0 214 Z" fill="#1E3FB0"/>
    <path d="M0 214 L1200 190" fill="none" stroke="#FFB84D" stroke-width="5"/>
    ${header}
    ${content}
    ${footer}
  `;
  return svgDocument(CARD_WIDTH, CARD_HEIGHT, body, "");
}

function renderSkin(data: RpgCardData): string {
  const skin = getSkin(data.skin ?? DEFAULT_SKIN_ID);
  const th = skin.theme;
  const fonts: CardFonts = {
    brand: loadFont(skin.fonts.brand),
    name: loadFont(skin.fonts.name),
    label: loadFont(skin.fonts.label),
    value: loadFont(skin.fonts.value),
  };
  const palette: CardPalette = {
    ink: th.ink,
    body: th.body,
    section: th.brand,
    badgeFill: th.badgeFill,
    badgeInk: th.badgeInk,
    track: th.track,
    bar: th.accent,
    footer: th.body,
    footerRule: th.rule,
  };
  const header = headerSvg({
    name: data.name,
    snapshot: data.snapshot,
    palette,
    fonts,
    brandFill: th.brand,
    contextFill: th.body,
    nameFill: th.ink,
    levelFill: th.ink,
    rightLimit: RIGHT,
    nameMaxWidth: CONTENT_WIDTH,
  });
  const content = townContent(data.snapshot, palette, fonts);
  const footer = footerSvg({ prefix: data.prefix, palette, fonts });
  const body = `
    <rect width="${CARD_WIDTH}" height="${CARD_HEIGHT}" fill="${th.surface}"/>
    <line x1="${LEFT}" y1="220" x2="${RIGHT}" y2="220" stroke="${th.rule}" stroke-width="2" stroke-linecap="round"/>
    ${header}
    ${content}
    ${footer}
  `;
  return svgDocument(CARD_WIDTH, CARD_HEIGHT, body, "");
}

export async function renderRpgCard(data: RpgCardData): Promise<Buffer> {
  const design = data.design ?? getGreetingCardDesign();
  const svg = data.skin && data.skin !== DEFAULT_SKIN_ID
    ? renderSkin(data)
    : design === 2 ? renderLampion(data) : design === 3 ? renderSorak(data) : renderUndangan(data);
  return sharp(Buffer.from(svg)).jpeg({ quality: 92, chromaSubsampling: "4:4:4" }).toBuffer();
}
