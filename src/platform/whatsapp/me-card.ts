import sharp from "sharp";
import type { SurvivalStats } from "../../lib/survival.js";
import { CARD_HEIGHT, CARD_WIDTH, cleanName, drawText, loadFont, svgDocument } from "./card.js";

export interface MeCardData {
  name: string | null | undefined;
  stats: SurvivalStats;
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

export async function renderMeCard(data: MeCardData): Promise<Buffer> {
  const georgiaBold = loadFont("georgiaBold");
  const segoe = loadFont("segoe");
  const segoeBold = loadFont("segoeBold");
  const name = cleanName(georgiaBold, data.name, "Tanpa nama");
  const parts: string[] = [];

  parts.push(`<rect width="${CARD_WIDTH}" height="${CARD_HEIGHT}" fill="#F4EAD8"/>`);
  parts.push(drawText(segoeBold, "Yuuri Bot", { x: LEFT, y: 58, size: 22, fill: "#A63D24" }).svg);
  parts.push(drawText(segoe, "Kartu kondisi", {
    x: LEFT + CONTENT_WIDTH,
    y: 58,
    size: 20,
    fill: "#5E4E3B",
    align: "right",
  }).svg);
  parts.push(drawText(georgiaBold, name, {
    x: LEFT - 2,
    y: 132,
    size: 52,
    fill: "#221D17",
    maxWidth: CONTENT_WIDTH,
    minSize: 28,
  }).svg);
  parts.push(`<line x1="${LEFT}" y1="164" x2="${LEFT + CONTENT_WIDTH}" y2="164" stroke="#C8B594" stroke-width="2" stroke-linecap="round"/>`);

  ROWS.forEach((row, index) => {
    const labelY = 224 + index * 88;
    const value = Math.max(0, Math.min(100, Math.round(data.stats[row.key])));
    parts.push(drawText(segoe, row.label, { x: LEFT, y: labelY, size: 26, fill: "#3C332A" }).svg);
    parts.push(drawText(segoeBold, `${value}%`, {
      x: LEFT + CONTENT_WIDTH,
      y: labelY,
      size: 26,
      fill: "#221D17",
      align: "right",
    }).svg);
    const barY = labelY + 14;
    parts.push(`<rect x="${LEFT}" y="${barY}" width="${CONTENT_WIDTH}" height="${BAR_HEIGHT}" rx="9" fill="#E4D5BC"/>`);
    if (value > 0) {
      const fillWidth = Math.max(2, Math.round((CONTENT_WIDTH * value) / 100));
      const radius = Math.min(9, fillWidth / 2);
      parts.push(`<rect x="${LEFT}" y="${barY}" width="${fillWidth}" height="${BAR_HEIGHT}" rx="${radius}" fill="${row.color}"/>`);
    }
  });

  const svg = svgDocument(CARD_WIDTH, CARD_HEIGHT, parts.join("\n"), "");
  return sharp(Buffer.from(svg)).jpeg({ quality: 92, chromaSubsampling: "4:4:4" }).toBuffer();
}
