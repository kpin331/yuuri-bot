import { getCommandPrefix } from "../../../lib/config.js";
import { changeBalance, getWallet, isBalanceFrozen } from "../../../lib/casino-storage.js";
import { grantWaSkin, ownsWaSkin, setEquippedSkinId } from "../../../lib/db.js";
import {
  equippedSkinFor,
  findSkin,
  skinPrice,
  SKINS,
  type SkinDef,
} from "../../../lib/skins.js";
import { resolvePhone } from "../identity.js";
import { renderProfileCard } from "../profile-card.js";
import { fetchProfilePhotoForJids } from "../profile-photo.js";
import { replyTo, sendImage, sendText } from "../reply.js";
import type { IncomingMessage, WaCommand } from "../types.js";

function botName(sock: IncomingMessage["sock"]): string {
  return sock.user?.name?.trim() || sock.user?.notify?.trim() || "YuuriBot";
}

function botIdentity(sock: IncomingMessage["sock"]): string {
  const phone = resolvePhone(sock.user?.id, sock.user?.phoneNumber ?? sock.user?.lid);
  return phone ? `+${phone}` : "tersembunyi (LID)";
}

function statusLabel(skin: SkinDef, userId: string): string {
  const equipped = equippedSkinFor(userId);
  if (skin.id === equipped) return "TERPASANG";
  if (skin.price === 0 || ownsWaSkin(userId, skin.id)) return "DIMILIKI";
  return skinPrice(skin);
}

function skinLine(skin: SkinDef, userId: string, p: string): string {
  return `${p}${skin.name} - ${statusLabel(skin, userId)}`;
}

function skinListText(userId: string, p: string): string {
  const lines = ["*Daftar skin*"];
  for (const skin of SKINS) lines.push(skinLine(skin, userId, p));
  lines.push("", `Beli: ${p}shop skin <nama>`, `Pasang: ${p}skin set <nama>`, `Pratinjau: ${p}skin look <nama>`);
  return lines.join("\n");
}

async function showPreview(message: IncomingMessage, skin: SkinDef): Promise<void> {
  const sock = message.sock;
  const photo = await fetchProfilePhotoForJids(
    sock,
    [sock.user?.id, sock.user?.phoneNumber, sock.user?.lid],
    "pratinjau skin",
  );
  const card = await renderProfileCard({
    name: botName(sock),
    identity: botIdentity(sock),
    role: "Bot",
    quota: "Tidak terbatas",
    stats: null,
    photo,
    skin: skin.id,
  });
  await sendImage(replyTo(message), card, `Pratinjau skin ${skin.name}`, "skin.jpg");
}

async function buySkin(message: IncomingMessage, args: string): Promise<string> {
  const p = getCommandPrefix();
  const skin = findSkin(args);
  if (!skin) return `Skin tidak ditemukan. Lihat daftar dengan ${p}shop skin.`;
  if (skin.price === 0) return `Skin ${skin.name} gratis. Pasang dengan ${p}skin set ${skin.name}.`;
  if (ownsWaSkin(message.userId, skin.id)) {
    return `Skin ${skin.name} sudah kamu miliki. Pasang dengan ${p}skin set ${skin.name}.`;
  }
  if (isBalanceFrozen(message.userId)) return "Saldo wallet dibekukan. Lunasi pinjaman terlebih dahulu.";
  const wallet = getWallet(message.userId);
  if (!wallet || wallet.balance < skin.price) {
    return `⚠️ Saldo tidak cukup. Harga skin ${skin.name} ${skinPrice(skin)}, saldo kamu Rp${(wallet?.balance ?? 0).toLocaleString("id-ID")}.`;
  }
  if (!changeBalance(message.userId, -skin.price)) return "Pembelian gagal diproses.";
  grantWaSkin(message.userId, skin.id);
  setEquippedSkinId(message.userId, skin.id);
  const sisa = getWallet(message.userId)?.balance ?? 0;
  return `Skin ${skin.name} dibeli dan langsung dipasang. Sisa saldo: Rp${sisa.toLocaleString("id-ID")}.`;
}

export const shopCommand: WaCommand = {
  name: "shop",
  free: true,
  run: async ({ message, args }) => {
    const p = getCommandPrefix();
    const reply = replyTo(message);
    const parts = args.trim().split(/\s+/).filter(Boolean);
    const category = parts[0]?.toLowerCase() ?? "";
    if (!category) {
      await sendText(reply, [`*Toko*`, `- ${p}shop skin - Skin profil`, `- ${p}shop skin <nama> - Beli skin`].join("\n"));
      return;
    }
    if (category !== "skin") {
      await sendText(reply, `Kategori tidak ada. Pilih ${p}shop skin.`);
      return;
    }
    if (!parts[1]) {
      await sendText(reply, skinListText(message.userId, p));
      return;
    }
    await sendText(reply, await buySkin(message, parts.slice(1).join(" ")));
  },
};

export const skinCommand: WaCommand = {
  name: "skin",
  free: true,
  run: async ({ message, args }) => {
    const p = getCommandPrefix();
    const reply = replyTo(message);
    const parts = args.trim().split(/\s+/).filter(Boolean);
    const action = (parts[0] ?? "").toLowerCase();
    const rest = parts.slice(1).join(" ");

    if (!action) {
      await sendText(reply, skinListText(message.userId, p));
      return;
    }
    if (action === "owned") {
      const owned = SKINS.filter((skin) => skin.price === 0 || ownsWaSkin(message.userId, skin.id));
      const lines = ["*Skin dimiliki*"];
      for (const skin of owned) lines.push(skinLine(skin, message.userId, p));
      if (!owned.length) lines.push("Belum ada skin.");
      await sendText(reply, lines.join("\n"));
      return;
    }
    if (action === "look") {
      const skin = findSkin(rest);
      if (!skin) {
        await sendText(reply, `Skin tidak ditemukan. Lihat daftar dengan ${p}skin.`);
        return;
      }
      await showPreview(message, skin);
      return;
    }
    if (action === "set") {
      const skin = findSkin(rest);
      if (!skin) {
        await sendText(reply, `Skin tidak ditemukan. Lihat daftar dengan ${p}skin.`);
        return;
      }
      if (skin.price > 0 && !ownsWaSkin(message.userId, skin.id)) {
        await sendText(reply, `Skin ${skin.name} belum dimiliki. Beli dengan ${p}shop skin ${skin.name}.`);
        return;
      }
      setEquippedSkinId(message.userId, skin.id);
      await sendText(reply, `Skin ${skin.name} dipasang.`);
      return;
    }
    await sendText(reply, [
      `Format: ${p}skin look <nama> | ${p}skin set <nama> | ${p}skin owned`,
    ].join("\n"));
  },
};
