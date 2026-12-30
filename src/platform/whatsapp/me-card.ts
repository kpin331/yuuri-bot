import sharp from "sharp";
import type { SurvivalStats } from "../../lib/survival.js";
import { DEFAULT_SKIN_ID, getSkin, type SkinTheme } from "../../lib/skins.js";
import { CARD_HEIGHT, CARD_WIDTH, cleanName, drawText, loadFont, svgDocument, type FontKey } from "./card.js";

export interface MeCardData {
  name: string | null | undefined;
  stats: SurvivalStats;
  skin?: string;
}

const LEFT = 72;
const CONTENT_WIDTH = CARD_WIDTH - LEFT * 2;
const BAR_HEIGHT = 18;

const ROWS: Array<{ key: keyof SurvivalStats; label: string; color: string }> = [
  { key: "hunger", label: "Rasa lapar", color: "#C8742C" },
  { key: "thirst", label: "Rasa haus", color: "#2E7A8C" },
  { key: "blood", label: "Darah", color: "#A63D24" },
  { key: "sanity", label: "Kewarasan", color: "#5E7B4E" },
  { key: "addiction", label: "Kecanduan judi", color: "#5B4B8A" },
];

const PLAIN_THEME: SkinTheme = {
  background: "#F4EAD8",
  surface: "#F4EAD8",
  ink: "#221D17",
  body: "#3C332A",
  rule: "#C8B594",
  badgeFill: "#A63D24",
  badgeInk: "#FFFDF8",
  brand: "#A63D24",
  accent: "#A63D24",
  track: "#E4D5BC",
};

const PLAIN_FONTS: Record<string, FontKey> = {
  name: "georgiaBold",
  label: "segoe",
  value: "segoeBold",
  brand: "segoeBold",
};

export async function renderMeCard(data: MeCardData): Promise<Buffer> {
  const useSkin = Boolean(data.skin && data.skin !== DEFAULT_SKIN_ID);
  const skin = useSkin ? getSkin(data.skin as string) : null;
  const theme = skin?.theme ?? PLAIN_THEME;
  const fontKeys: Record<string, FontKey> = skin ? { ...skin.fonts } : PLAIN_FONTS;
  const nameFont = loadFont(fontKeys.name!);
  const labelFont = loadFont(fontKeys.label!);
  const valueFont = loadFont(fontKeys.value!);
  const brandFont = loadFont(fontKeys.brand!);
  const name = cleanName(nameFont, data.name, "Tanpa nama");
  const parts: string[] = [];

  parts.push(`<rect width="${CARD_WIDTH}" height="${CARD_HEIGHT}" fill="${theme.background}"/>`);
  parts.push(drawText(brandFont, "Yuuri Bot", { x: LEFT, y: 58, size: 22, fill: theme.brand }).svg);
  parts.push(drawText(labelFont, "Kartu kondisi", {
    x: LEFT + CONTENT_WIDTH,
    y: 58,
    size: 20,
    fill: theme.body,
    align: "right",
  }).svg);
  parts.push(drawText(nameFont, name, {
    x: LEFT - 2,
    y: 132,
    size: 52,
    fill: theme.ink,
    maxWidth: CONTENT_WIDTH,
    minSize: 28,
  }).svg);
  parts.push(`<line x1="${LEFT}" y1="164" x2="${LEFT + CONTENT_WIDTH}" y2="164" stroke="${theme.rule}" stroke-width="2" stroke-linecap="round"/>`);

  ROWS.forEach((row, index) => {
    const labelY = 224 + index * 88;
    const value = Math.max(0, Math.min(100, Math.round(data.stats[row.key])));
    parts.push(drawText(labelFont, row.label, { x: LEFT, y: labelY, size: 26, fill: theme.body }).svg);
    parts.push(drawText(valueFont, `${value}%`, {
      x: LEFT + CONTENT_WIDTH,
      y: labelY,
      size: 26,
      fill: theme.ink,
      align: "right",
    }).svg);
    const barY = labelY + 14;
    parts.push(`<rect x="${LEFT}" y="${barY}" width="${CONTENT_WIDTH}" height="${BAR_HEIGHT}" rx="9" fill="${theme.track}"/>`);
    if (value > 0) {
      const fillWidth = Math.max(2, Math.round((CONTENT_WIDTH * value) / 100));
      const radius = Math.min(9, fillWidth / 2);
      parts.push(`<rect x="${LEFT}" y="${barY}" width="${fillWidth}" height="${BAR_HEIGHT}" rx="${radius}" fill="${useSkin ? theme.accent : row.color}"/>`);
    }
  });

  const svg = svgDocument(CARD_WIDTH, CARD_HEIGHT, parts.join("\n"), "");
  return sharp(Buffer.from(svg)).jpeg({ quality: 92, chromaSubsampling: "4:4:4" }).toBuffer();
}
