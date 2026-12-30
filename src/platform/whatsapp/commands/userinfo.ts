import { getQuota } from "../../../core/access.js";
import { formatWait } from "../../../core/time.js";
import { logCommandError } from "../../../lib/command-error.js";
import { getWaStats } from "../../../lib/db.js";
import { equippedSkinFor } from "../../../lib/skins.js";
import { escapeWhatsApp } from "../../../lib/text.js";
import { renderProfileCard, type ProfileCardStats } from "../profile-card.js";
import { fetchProfilePhoto } from "../profile-photo.js";
import { replyTo, sendImage, sendText } from "../reply.js";
import type { WaCommand } from "../types.js";

function formatDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export const userinfoCommand: WaCommand = {
  name: "userinfo",
  free: true,
  run: async ({ message, role }) => {
    const roleName = role === "owner" ? "pemilik" : role === "admin" ? "admin" : "anggota";
    const identity = message.phone ? `+${message.phone}` : "tersembunyi (LID)";
    const lines = ["*Profil*", `Nama: ${escapeWhatsApp(message.name ?? "tidak diketahui")}`];
    lines.push(`Nomor: ${identity}`);
    lines.push(`Peran: ${roleName}`);
    // The group id is what goes into ALLOWED_GROUPS when GROUP_ONLY is on.
    if (message.isGroup) lines.push(`ID grup: ${message.chatId}`);

    const quota = getQuota("whatsapp", message.userId, role, message.name);
    const quotaReset = quota.unlimited ? null : formatWait(quota.resetInSeconds);
    const quotaText = quota.unlimited
      ? "Tidak terbatas"
      : `Sisa ${quota.quotaLeft} / ${quota.total}${quotaReset ? ` (diatur ulang dalam ${quotaReset})` : ""}`;
    lines.push("", "*Kuota*");
    lines.push(quotaText);

    lines.push("", "*Aktivitas*");
    const rawStats = getWaStats(message.userId);
    let stats: ProfileCardStats | null = null;
    if (!rawStats) {
      lines.push("Belum ada data yang tercatat.");
    } else {
      stats = {
        messages: rawStats.messages,
        activeDays: rawStats.activeDays,
        commandCount: rawStats.commandCount,
        topCommand: rawStats.topCommand,
        firstSeen: formatDate(rawStats.firstSeen),
        lastSeen: formatDate(rawStats.lastSeen),
      };
      lines.push(`Pesan: ${stats.messages}`);
      lines.push(`Hari aktif: ${stats.activeDays}`);
      lines.push(`Perintah digunakan: ${stats.commandCount}`);
      lines.push(`Perintah teratas: ${stats.topCommand ? `.${stats.topCommand}` : "-"}`);
      lines.push(`Pertama terlihat: ${stats.firstSeen}`);
      lines.push(`Terakhir terlihat: ${stats.lastSeen}`);
    }

    const detail = lines.join("\n");
    const displayName = message.name?.trim() || "Tanpa nama";
    const target = replyTo(message);
    const photo = await fetchProfilePhoto(message, "profil userinfo");
    try {
      const card = await renderProfileCard({
        name: message.name,
        identity,
        role: roleName,
        groupId: message.isGroup ? message.chatId : null,
        quota: quotaText,
        quotaReset,
        stats,
        photo,
        skin: equippedSkinFor(message.userId),
      });
      await sendImage(target, card, `📃 ${displayName}`, "profil.jpg");
      return;
    } catch (error) {
      logCommandError("whatsapp kartu profil userinfo", error);
    }

    await sendText(target, detail);
  },
};
