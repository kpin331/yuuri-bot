import sharp from "sharp";
import { getGreetingCardDesign } from "../../lib/config.js";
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

export type GroupCardKind = "welcome" | "goodbye";
export type GroupCardDesign = CardDesign;

export const GROUP_CARD_WIDTH = CARD_WIDTH;
export const GROUP_CARD_HEIGHT = CARD_HEIGHT;

export interface GroupCardOptions {
  kind: GroupCardKind;
  name: string | null | undefined;
  photo?: Buffer | null;
  design?: GroupCardDesign;
}

function copyFor(kind: GroupCardKind) {
  return kind === "welcome"
    ? {
        greeting: "Selamat datang",
        greetingWithComma: "Selamat datang,",
        subline: "Semoga kamu betah disini ^^",
        face: "^^",
      }
    : {
        greeting: "Bye-bye",
        greetingWithComma: "Bye-bye,",
        subline: "Semoga harimu menyenangkan diluar sana :)",
        face: ":)",
      };
}

// Design 1: a warm invitation card with a perforated edge and an arch-framed
// photo; the greeting is italic serif so it reads like a personal note.
function renderUndangan(kind: GroupCardKind, rawName: string, href: string | null): string {
  const copy = copyFor(kind);
  const georgiaBold = loadFont("georgiaBold");
  const georgiaItalic = loadFont("georgiaItalic");
  const segoe = loadFont("segoe");
  const segoeBold = loadFont("segoeBold");
  const name = cleanName(georgiaBold, rawName);

  const colors = {
    paper: "#F4EAD8",
    ink: "#221D17",
    body: "#3C332A",
    accent: "#A63D24",
    panel: "#E8D2B3",
    perforation: "#C8B594",
    ring: "#FFFDF8",
    brand: "#5E4E3B",
  };

  const greeting = drawText(georgiaItalic, copy.greetingWithComma, {
    x: 96, y: 242, size: 46, fill: colors.accent, maxWidth: 540,
  });
  const nameText = drawText(georgiaBold, name, {
    x: 92, y: 344, size: 108, fill: colors.ink, maxWidth: 560, minSize: 44,
  });
  const subline = drawText(segoe, copy.subline, {
    x: 96, y: 448, size: 32, fill: colors.body, maxWidth: 560, minSize: 22,
  });
  const brand = drawText(georgiaBold, "Yuuri Bot", { x: 96, y: 602, size: 24, fill: colors.brand });
  const waveWidth = Math.max(220, Math.min(520, nameText.width * 0.72));
  const waveY = 382;
  const wave = `<path d="M96 ${waveY} C ${96 + waveWidth * 0.16} ${waveY - 10}, ${96 + waveWidth * 0.3} ${waveY + 9}, ${96 + waveWidth * 0.5} ${waveY} S ${96 + waveWidth * 0.82} ${waveY - 9}, ${96 + waveWidth} ${waveY - 3}" fill="none" stroke="${colors.accent}" stroke-width="6" stroke-linecap="round"/>`;
  const seal = `<circle cx="1136" cy="148" r="41" fill="${colors.accent}"/>` +
    drawText(segoeBold, copy.face, { x: 1136, y: 160, size: 30, fill: colors.paper, align: "center" }).svg;
  const perforation = `<line x1="734" y1="86" x2="734" y2="592" stroke="${colors.perforation}" stroke-width="3" stroke-linecap="round" stroke-dasharray="1 15"/>` +
    `<circle cx="734" cy="70" r="4" fill="${colors.perforation}"/><circle cx="734" cy="608" r="4" fill="${colors.perforation}"/>`;
  const avatar = avatarSvg({
    font: georgiaBold,
    name,
    href,
    cx: 965,
    cy: 340,
    r: 162,
    placeholderFill: "#F7EFDF",
    placeholderInk: colors.accent,
  });

  const body = `
    <rect width="${GROUP_CARD_WIDTH}" height="${GROUP_CARD_HEIGHT}" fill="${colors.paper}"/>
    ${greeting.svg}
    ${nameText.svg}
    ${wave}
    ${subline.svg}
    ${brand.svg}
    ${perforation}
    <path d="M778 575 V320 A187 187 0 0 1 1152 320 V575 Z" fill="${colors.panel}"/>
    <g clip-path="url(#avatarClip)">${avatar}</g>
    <circle cx="965" cy="340" r="162" fill="none" stroke="${colors.ring}" stroke-width="10"/>
    <circle cx="965" cy="340" r="168" fill="none" stroke="${colors.ink}" stroke-width="2.5"/>
    ${seal}
  `;
  const defs = `<clipPath id="avatarClip"><circle cx="965" cy="340" r="162"/></clipPath>`;
  return svgDocument(GROUP_CARD_WIDTH, GROUP_CARD_HEIGHT, body, defs);
}

// Design 2: a deep pine night with one warm light pool behind the photo and a
// small hanging lantern, so the member's face is the focal point.
function renderLampion(kind: GroupCardKind, rawName: string, href: string | null): string {
  const copy = copyFor(kind);
  const georgiaBold = loadFont("georgiaBold");
  const georgiaItalic = loadFont("georgiaItalic");
  const segoe = loadFont("segoe");
  const segoeBold = loadFont("segoeBold");
  const name = cleanName(georgiaBold, rawName);

  const colors = {
    bgDeep: "#0F2E2A",
    glow: "#2C6154",
    cream: "#F6EEDC",
    softCream: "#D7E5DC",
    amber: "#F0B45E",
    ringDots: "#3E7A6A",
    hillFar: "#0B2421",
    hillNear: "#08201D",
  };

  const greeting = drawText(segoeBold, copy.greeting, {
    x: 562, y: 238, size: 40, fill: colors.amber, maxWidth: 540,
  });
  const nameText = drawText(georgiaBold, name, {
    x: 556, y: 352, size: 102, fill: colors.cream, maxWidth: 570, minSize: 44,
  });
  const subline = drawText(segoe, copy.subline, {
    x: 562, y: 452, size: 32, fill: colors.softCream, maxWidth: 560, minSize: 22,
  });
  const brand = drawText(georgiaItalic, "Yuuri Bot", { x: 562, y: 602, size: 26, fill: colors.amber });
  const avatar = avatarSvg({
    font: georgiaBold,
    name,
    href,
    cx: 300,
    cy: 337,
    r: 175,
    placeholderFill: "#1D4A41",
    placeholderInk: colors.amber,
  });

  const lantern = `
    <g>
      <circle cx="1082" cy="118" r="86" fill="${colors.amber}" opacity="0.10"/>
      <line x1="1082" y1="0" x2="1082" y2="64" stroke="${colors.amber}" stroke-width="3"/>
      <rect x="1065" y="62" width="34" height="11" rx="3" fill="${colors.amber}"/>
      <rect x="1042" y="73" width="80" height="88" rx="28" fill="${colors.amber}"/>
      <path d="M1062 82 V152 M1082 82 V152 M1102 82 V152" stroke="${colors.bgDeep}" stroke-width="2.5" opacity="0.28"/>
      <rect x="1065" y="161" width="34" height="11" rx="3" fill="${colors.amber}"/>
      <line x1="1082" y1="172" x2="1082" y2="194" stroke="${colors.amber}" stroke-width="3"/>
      <circle cx="1082" cy="199" r="5" fill="${colors.amber}"/>
    </g>`;

  const fireflies = [
    [486, 128, 3], [702, 92, 2.5], [932, 86, 3], [1180, 260, 2.5], [506, 528, 2.5],
    [1168, 484, 3], [58, 110, 2.5], [420, 600, 2],
  ].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${colors.amber}" opacity="0.55"/>`).join("");

  const body = `
    <rect width="${GROUP_CARD_WIDTH}" height="${GROUP_CARD_HEIGHT}" fill="url(#pool)"/>
    ${fireflies}
    <path d="M0 612 C 180 560, 360 652, 560 612 S 900 562, 1200 620 V675 H0 Z" fill="${colors.hillFar}"/>
    <path d="M0 650 C 280 614, 540 670, 820 638 S 1080 624, 1200 652 V675 H0 Z" fill="${colors.hillNear}"/>
    ${lantern}
    <circle cx="300" cy="337" r="214" fill="none" stroke="${colors.ringDots}" stroke-width="2.5" stroke-dasharray="2 12" stroke-linecap="round"/>
    <g clip-path="url(#avatarClip)">${avatar}</g>
    <circle cx="300" cy="337" r="175" fill="none" stroke="${colors.amber}" stroke-width="7"/>
    ${greeting.svg}
    ${nameText.svg}
    <rect x="562" y="386" width="86" height="5" rx="2.5" fill="${colors.amber}"/>
    ${subline.svg}
    ${brand.svg}
  `;
  const defs = `<radialGradient id="pool" cx="25%" cy="50%" r="52%"><stop offset="0" stop-color="${colors.glow}"/><stop offset="1" stop-color="${colors.bgDeep}"/></radialGradient>` +
    `<clipPath id="avatarClip"><circle cx="300" cy="337" r="175"/></clipPath>`;
  return svgDocument(GROUP_CARD_WIDTH, GROUP_CARD_HEIGHT, body, defs);
}

// Design 3: a bold cobalt slab on cream with an oversized emoticon motif, the
// loudest of the three options for groups that like bright cards.
function renderSorak(kind: GroupCardKind, rawName: string, href: string | null): string {
  const copy = copyFor(kind);
  const arialBlack = loadFont("arialBlack");
  const segoe = loadFont("segoe");
  const segoeBold = loadFont("segoeBold");
  const name = cleanName(arialBlack, rawName);

  const colors = {
    cream: "#FFF4E2",
    cobalt: "#1E3FB0",
    marigold: "#FFB84D",
    softCream: "#FFE9C9",
  };

  const motif = drawText(arialBlack, copy.face, { x: 82, y: 172, size: 88, fill: colors.marigold });
  const greeting = drawText(segoeBold, copy.greeting, {
    x: 86, y: 250, size: 42, fill: colors.cream, maxWidth: 540,
  });
  const nameText = drawText(arialBlack, name, {
    x: 80, y: 358, size: 96, fill: colors.cream, maxWidth: 540, minSize: 40,
  });
  const subline = drawText(segoe, copy.subline, {
    x: 86, y: 432, size: 31, fill: colors.softCream, maxWidth: 540, minSize: 22,
  });
  const brand = drawText(segoeBold, "Yuuri Bot", { x: 86, y: 604, size: 24, fill: colors.marigold });
  const avatar = avatarSvg({
    font: arialBlack,
    name,
    href,
    cx: 925,
    cy: 330,
    r: 168,
    placeholderFill: colors.softCream,
    placeholderInk: colors.cobalt,
  });

  const body = `
    <rect width="${GROUP_CARD_WIDTH}" height="${GROUP_CARD_HEIGHT}" fill="${colors.cream}"/>
    <path d="M0 0 H760 L652 675 H0 Z" fill="${colors.cobalt}"/>
    ${motif.svg}
    ${greeting.svg}
    ${nameText.svg}
    ${subline.svg}
    ${brand.svg}
    <circle cx="952" cy="352" r="176" fill="${colors.marigold}"/>
    <g clip-path="url(#avatarClip)">${avatar}</g>
    <circle cx="925" cy="330" r="175" fill="none" stroke="${colors.cobalt}" stroke-width="11"/>
    <path d="M760 604 C 820 584, 880 624, 940 604 S 1058 584, 1134 608" fill="none" stroke="${colors.cobalt}" stroke-width="6" stroke-linecap="round"/>
    <circle cx="1146" cy="609" r="7" fill="${colors.marigold}"/>
  `;
  const defs = `<clipPath id="avatarClip"><circle cx="925" cy="330" r="168"/></clipPath>`;
  return svgDocument(GROUP_CARD_WIDTH, GROUP_CARD_HEIGHT, body, defs);
}

export async function renderGroupCard(options: GroupCardOptions): Promise<Buffer> {
  const design = options.design ?? getGreetingCardDesign();
  const href = await photoDataUrl(options.photo);
  const name = options.name ?? "";
  let svg: string;
  if (design === 2) svg = renderLampion(options.kind, name, href);
  else if (design === 3) svg = renderSorak(options.kind, name, href);
  else svg = renderUndangan(options.kind, name, href);
  return sharp(Buffer.from(svg)).jpeg({ quality: 92, chromaSubsampling: "4:4:4" }).toBuffer();
}
