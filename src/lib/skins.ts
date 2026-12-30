import type { FontKey } from "../platform/whatsapp/card.js";
import { getEquippedSkinId } from "./db.js";

export interface SkinTheme {
  /** Base fill of the profile card layout. */
  background: string;
  /** Base fill of the RPG and survival cards. */
  surface: string;
  ink: string;
  body: string;
  rule: string;
  badgeFill: string;
  badgeInk: string;
  brand: string;
  accent: string;
  track: string;
}

export interface SkinFonts {
  name: FontKey;
  label: FontKey;
  value: FontKey;
  brand: FontKey;
}

export interface SkinDef {
  id: string;
  name: string;
  price: number;
  aliases: string[];
  theme: SkinTheme;
  fonts: SkinFonts;
}

export const DEFAULT_SKIN_ID = "default";

const DEFAULT_FONTS: SkinFonts = {
  name: "segoeBold",
  label: "segoe",
  value: "segoeBold",
  brand: "segoeBold",
};

export const SKINS: SkinDef[] = [
  {
    id: "default",
    name: "default",
    price: 0,
    aliases: [],
    fonts: { name: "georgiaBold", label: "segoe", value: "segoeBold", brand: "georgiaItalic" },
    theme: {
      background: "#FAF0DD",
      surface: "#FAF0DD",
      ink: "#143B34",
      body: "#4C625B",
      rule: "#B98A32",
      badgeFill: "#143B34",
      badgeInk: "#FAF0DD",
      brand: "#B98A32",
      accent: "#B98A32",
      track: "#E4D5BC",
    },
  },
  {
    id: "default-dark",
    name: "default dark",
    price: 0,
    aliases: ["dark", "default-dark"],
    fonts: DEFAULT_FONTS,
    theme: {
      background: "#101216",
      surface: "#16191E",
      ink: "#F1F2F4",
      body: "#98A0AA",
      rule: "#2C3138",
      badgeFill: "#F1F2F4",
      badgeInk: "#101216",
      brand: "#F1F2F4",
      accent: "#F1F2F4",
      track: "#262B33",
    },
  },
  {
    id: "vscode",
    name: "vscode",
    price: 500_000,
    aliases: ["vs code", "vs-code", "code"],
    fonts: { name: "consolaBold", label: "consola", value: "consolaBold", brand: "segoeBold" },
    theme: {
      background: "#181818",
      surface: "#181818",
      ink: "#CCCCCC",
      body: "#8FB8D8",
      rule: "#2A2D2E",
      badgeFill: "#0078D4",
      badgeInk: "#FFFFFF",
      brand: "#4FC1FF",
      accent: "#0078D4",
      track: "#2A2D2E",
    },
  },
  {
    id: "terminal",
    name: "terminal",
    price: 750_000,
    aliases: ["tty", "console"],
    fonts: { name: "consolaBold", label: "consola", value: "consolaBold", brand: "consolaBold" },
    theme: {
      background: "#000000",
      surface: "#000000",
      ink: "#F2F2F2",
      body: "#8A8A8A",
      rule: "#1E6B3C",
      badgeFill: "#143D22",
      badgeInk: "#4DFF88",
      brand: "#4AF626",
      accent: "#4AF626",
      track: "#1E6B3C",
    },
  },
  {
    id: "tokyo",
    name: "tokyo",
    price: 1_500_000,
    aliases: ["tokyo night"],
    fonts: DEFAULT_FONTS,
    theme: {
      background: "#1A0B2E",
      surface: "#1A0B2E",
      ink: "#E9E6FF",
      body: "#B7B0D9",
      rule: "#4A3A7A",
      badgeFill: "#FF4D8D",
      badgeInk: "#1A0B2E",
      brand: "#73DACA",
      accent: "#73DACA",
      track: "#4A3A7A",
    },
  },
  {
    id: "windows7",
    name: "windows 7",
    price: 5_000_000,
    aliases: ["win7", "win 7", "w7"],
    fonts: DEFAULT_FONTS,
    theme: {
      background: "#0F203A",
      surface: "#0F203A",
      ink: "#EAF3FF",
      body: "#A9C7E8",
      rule: "#3C5A82",
      badgeFill: "#4CC2FF",
      badgeInk: "#052036",
      brand: "#4CC2FF",
      accent: "#4CC2FF",
      track: "#3C5A82",
    },
  },
  {
    id: "windowsxp",
    name: "windows xp",
    price: 10_000_000,
    aliases: ["winxp", "win xp", "xp", "windowsxp"],
    fonts: { name: "tahomaBold", label: "tahoma", value: "tahomaBold", brand: "tahomaBold" },
    theme: {
      background: "#FFFFE1",
      surface: "#FFFFE1",
      ink: "#003399",
      body: "#333333",
      rule: "#B8B49A",
      badgeFill: "#0054E3",
      badgeInk: "#FFFFFF",
      brand: "#0054E3",
      accent: "#0054E3",
      track: "#D8D4B8",
    },
  },
  {
    id: "cobalt",
    name: "cobalt",
    price: 2_500_000,
    aliases: ["blue"],
    fonts: { name: "arialBlack", label: "segoe", value: "segoeBold", brand: "segoeBold" },
    theme: {
      background: "#1E3FB0",
      surface: "#1E3FB0",
      ink: "#FFF4E2",
      body: "#FFE9C9",
      rule: "#FFB84D",
      badgeFill: "#FFB84D",
      badgeInk: "#1E3FB0",
      brand: "#FFB84D",
      accent: "#FFB84D",
      track: "#2C53C4",
    },
  },
];

function key(value: string): string {
  return value.trim().toLowerCase().replace(/[\s_-]+/g, "");
}

export function findSkin(raw: string): SkinDef | undefined {
  const wanted = key(raw);
  if (!wanted) return undefined;
  return SKINS.find(
    (skin) => key(skin.id) === wanted || key(skin.name) === wanted || skin.aliases.some((alias) => key(alias) === wanted),
  );
}

export function getSkin(id: string): SkinDef {
  return SKINS.find((skin) => skin.id === id) ?? SKINS[0]!;
}

export function skinPrice(skin: SkinDef): string {
  return skin.price === 0 ? "Gratis" : `Rp${skin.price.toLocaleString("id-ID")}`;
}

export function listSkinIds(): string[] {
  return SKINS.map((skin) => skin.id);
}

export function isKnownSkin(id: string): boolean {
  return SKINS.some((skin) => skin.id === id);
}

export function equippedSkinFor(userId: string): string {
  const id = getEquippedSkinId(userId);
  return id && isKnownSkin(id) ? id : DEFAULT_SKIN_ID;
}
