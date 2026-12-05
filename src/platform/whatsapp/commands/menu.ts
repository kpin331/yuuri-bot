import { normalizeMessageContent } from "@whiskeysockets/baileys";
import { downloadMedia } from "../message.js";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { getAllowedGroups, getCommandPrefix } from "../../../lib/config.js";
import { getDb, isCommandEnabled } from "../../../lib/db.js";
import { runtimeOptions } from "../../../lib/runtime.js";
import { replyTo, sendImage, sendText, withProcessingReaction } from "../reply.js";
import type { CommandContext, WaCommand } from "../types.js";
import { startMessage } from "../../../lib/start-message.js";
import { getXp } from "../../../lib/xp-storage.js";
import { levelForXp } from "../../../lib/xp.js";

const TITLE = "Yuuri Bot V1.2.0✨";
const SUBTITLE = "Daftar perintah yang tersedia";

interface Item {
  name: string;
  label: string;
  ownerOnly?: boolean;
}

interface Section {
  title: string;
  items: Item[];
}

function sections(): Section[] {
  const p = getCommandPrefix();
  return [
    {
      title: "📋 Umum",
      items: [
        { name: "start", label: `${p}start — Sapaan, jumlah command, dan level` },
        { name: "menu", label: `${p}menu — Tampilkan menu ini` },
        { name: "userinfo", label: `${p}userinfo — Tampilkan statistik dan kuota` },
        { name: "d", label: `${p}d — Hapus pesan yang dibalas` },
        { name: "ping", label: "!ping — Cek respons bot (admin grup)" },
        { name: "neoping", label: "!neoping — Cek respons dan sistem (admin grup)" },
        { name: "groupinfo", label: "!groupinfo — Tampilkan info grup (admin grup)" },
        { name: "quota", label: `${p}quota — Lihat kuota dan paket isi ulang minimum, basic, max` },
        { name: "rank", label: `${p}rank — Tampilkan tingkat dan XP di grup ini` },
        { name: "leaderboard", label: `${p}leaderboard — Tampilkan peringkat XP grup ini` },
        { name: "wallet", label: `${p}wallet — Tampilkan saldo virtual dan Point` },
        { name: "cara-pakai", label: `${p}cara-pakai <command> - Cari cara kerja dan cara pakai command` },
      ],
    },
    {
      title: "🎮 Game",
      items: [
        { name: "tebakkata", label: `${p}tebakkata (COMING SOON)` },
        { name: "rpg", label: `${p}rpg - Petualangan taktis (beta)` },
        { name: "monopoly", label: `${p}monopoly (COMING SOON)` },
        { name: "wordle", label: `${p}wordle - Tebak kata 5 huruf` },
        { name: "ulartangga", label: `${p}ulartangga (COMING SOON)` },
      ],
    },
    {
      title: "🏷️ Stiker",
      items: [
        { name: "s", label: `${p}s — Balas gambar atau video untuk membuat stiker` },
        { name: "ss", label: `${p}ss — Buat stiker dengan suara asli video` },
        { name: "smeme", label: `${p}smeme — Ubah gambar atau stiker menjadi meme (atas | bawah)` },
        { name: "toimg", label: `${p}toimg — Balas stiker untuk mengubahnya menjadi PNG` },
        { name: "tovid", label: `${p}tovid — Balas stiker untuk mengubahnya menjadi video MP4` },
        { name: "stickeradd", ownerOnly: true, label: `$stickeradd <nama> | <deskripsi> - Daftarkan stiker ke katalog AI (pemilik)` },
        { name: "stickerremove", ownerOnly: true, label: `$stickerremove <nama> - Hapus stiker dari katalog AI (pemilik)` },
      ],
    },
    {
      title: "🤖 AI & Persona",
      items: [
        { name: "ai", label: `!ai on|off - Aktifkan atau nonaktifkan balasan AI (admin)` },
        { name: "aireset", ownerOnly: true, label: `$aireset global|private - Hapus riwayat percakapan AI (pemilik)` },
        { name: "add-personality", ownerOnly: true, label: `$add-personality <nama> | <instruksi> - Simpan persona dari teks atau file .md (pemilik)` },
        { name: "switch-personality", ownerOnly: true, label: `$switch-personality <nama> - Aktifkan persona dan reset riwayat AI (pemilik)` },
      ],
    },
    {
      title: "🎬 Multimedia",
      items: [
        { name: "play", label: `${p}play — Cari di YouTube lalu kirim audio atau video` },
        { name: "brat", label: `${p}brat <teks> — Buat gambar atau animasi brat` },
        { name: "burik", label: `${p}burik: Kompres foto atau video sampai kualitas 3GP` },
        { name: "qr", label: `${p}qr — Buat QR atau baca QR dari gambar` },
      ],
    },
    {
      title: "🛠️ Alat",
      items: [
        { name: "roll", label: `${p}roll [NdS] — Lempar dadu` },
        { name: "flip", label: `${p}flip — Lempar koin tanpa taruhan` },
        { name: "choose", label: `${p}choose opsi 1 | opsi 2 — Pilih secara acak` },
        { name: "calc", label: `${p}calc <ekspresi> — Hitung aritmetika` },
        { name: "time", label: `${p}time — Lihat tanggal dan waktu` },
        { name: "uuid", label: `${p}uuid — Buat UUID` },
        { name: "hash", label: `${p}hash <teks> — Buat hash SHA-256` },
        { name: "base64", label: `${p}base64 encode|decode <teks>` },
      ],
    },
    {
      title: "🎲 Kasino virtual",
      items: [
        { name: "slot", label: `${p}slot <taruhan> — Main slot virtual` },
        { name: "coin", label: `${p}coin <taruhan> cara|angka — Lempar koin` },
        { name: "roulette", label: `${p}roulette <taruhan> merah|hitam|0-36 — Roulette` },
        { name: "blackjack", label: `${p}blackjack <taruhan> — Mulai; lanjutkan hit atau stand` },
      ],
    },
    {
      title: "💰 Keuangan virtual",
      items: [
        { name: "tukar", label: `${p}tukar [jumlah Point 1-50] - Tukar Point menjadi saldo wallet` },
        { name: "bank", label: `${p}bank [deposit|tarik jumlah] - Kelola saldo bank virtual` },
        { name: "tf", label: `${p}tf <target> <jumlah> - Transfer saldo wallet` },
        { name: "pinjam", label: `${p}pinjam <jumlah> - Pinjaman virtual, bunga 10%` },
        { name: "lunas", label: `${p}lunas - Lunasi semua pinjaman aktif` },
        { name: "addmoney", ownerOnly: true, label: `$addmoney <target> <jumlah> - Tambah saldo wallet (pemilik)` },
      ],
    },
    {
      title: "📥 Pengunduh",
      items: [
        { name: "dl", label: `${p}dl — Unduh media dari tautan yang didukung` },
        { name: "ig", label: `${p}ig — Unduh dari Instagram` },
        { name: "x", label: `${p}x — Unduh dari X (Twitter)` },
        { name: "fb", label: `${p}fb — Unduh dari Facebook` },
        { name: "tt", label: `${p}tt — Unduh dari TikTok` },
      ],
    },
    {
      title: "🖼️ Pencarian Gambar",
      items: [
        { name: "pin", label: `${p}pin — Gambar Pinterest teratas (kata kunci atau tautan)` },
        { name: "pixiv", label: `${p}pixiv — Ilustrasi Pixiv; !pixiv nsfw true|false (pemilik)` },
      ],
    },
    {
      title: "🛡️ Moderasi",
      items: [
        { name: "ban", label: `${p}ban — Blokir pengguna (admin)` },
        { name: "bangroup", label: `${p}bangroup — Blokir dan hapus pesan di grup (admin)` },
        { name: "unban", label: `${p}unban — Buka blokir pengguna (admin)` },
      ],
    },
  ];
}

export function buildMenu(): string {
  const lines = [`*${TITLE}*`, `_${SUBTITLE}_`];
  for (const [index, section] of sections().entries()) {
    lines.push("", ...(index > 0 ? ["================"] : []), `<${section.title}>`);
    for (const item of section.items) {
      // Informational only. Real enforcement happens in the router.
      lines.push(`- ${isCommandEnabled(item.name) ? item.label : `${item.label} (NONAKTIF)`}`);
    }
  }
  lines.push(
    "",
    "================",
    "<⚙️ Sistem>",
    `- ${getCommandPrefix()}picheader — Kirim atau balas foto untuk mengganti gambar menu (pemilik)`,
    "- $purge - Hapus file media di folder Media (khusus pemilik)",
    "- $sys — Tampilkan info sistem (khusus pemilik)",
    "- $ts-test - Jalankan semua tes, kirim output dan durasinya (khusus pemilik)",
    "- $SHELL -E pause|resume|SetQuota <angka>|secret - Kontrol bot, kuota, dan foto secret (khusus pemilik)",
    "- $bc <pesan> - Siarkan ke grup ALLOWED_GROUPS (khusus pemilik, chat pribadi)",
    "- POWERSHELL: {perintah} - Jalankan di sesi baru (khusus pemilik)",
    "- #git - Tinjau perubahan, lalu commit dan push (khusus pemilik)",
    "- !<perintah> on|off — Aktifkan atau nonaktifkan perintah (admin)",
    "- $toggle <perintah> on|off — Ubah status command (khusus pemilik)",
  );
  return lines.join("\n");
}

async function showMenu({ message, role }: CommandContext, starting: boolean): Promise<void> {
    const reply = replyTo(message);
    const count = sections().flatMap((section) => section.items).filter((item) => !item.ownerOnly && !item.label.includes("COMING SOON") && isCommandEnabled(item.name)).length;
    const caption = starting
      ? startMessage(message.name || "teman", count, levelForXp(await getXp("whatsapp", message.chatId, message.userId)))
      : buildMenu();

    if (!starting && role === "owner" && runtimeOptions().changelog) {
      try {
        const changelog = (await readFile(resolve(process.cwd(), "CHANGELOG.txt"), "utf8")).trim();
        const targets = getAllowedGroups().filter((jid) => !jid.startsWith("-"));
        for (const jid of targets) {
          try {
            await message.sock.sendMessage(jid, { text: changelog });
          } catch {
            // Continue sending to the remaining allowlisted groups.
          }
        }
      } catch (error) {
        console.error("Gagal membaca CHANGELOG.txt:", error);
      }
    }

    if (!starting) {
      const photo = getDb()?.prepare("SELECT value FROM bot_settings WHERE name='wa_menu_header'").get()?.value;
      if (photo instanceof Uint8Array) {
        await sendImage(reply, Buffer.from(photo), caption);
        return;
      }
    }
    try {
      const self = message.sock.user?.id;
      const url = self ? await message.sock.profilePictureUrl(self, "image") : undefined;
      if (url) {
        const response = await fetch(url);
        if (response.ok) {
          await sendImage(reply, Buffer.from(await response.arrayBuffer()), caption);
          return;
        }
      }
    } catch (error) {
      console.error("Gagal mengambil foto profil untuk menu WhatsApp:", error);
    }

    await sendText(reply, caption);
}

export const picHeaderCommand: WaCommand = {
  name: "picheader",
  ownerOnly: true,
  free: true,
  run: async ({ message }) => {
    const reply = replyTo(message);
    const source = normalizeMessageContent(message.message.message)?.imageMessage ? message.message : message.quoted;
    if (!source || !normalizeMessageContent(source.message)?.imageMessage) {
      await sendText(reply, `Kirim atau balas foto dengan ${getCommandPrefix()}picheader.`);
      return;
    }
    await withProcessingReaction(message, async () => {
      const db = getDb();
      if (!db) throw new Error("Penyimpanan belum siap.");
      const photo = await downloadMedia(source, message.sock);
      if (!photo.length) throw new Error("Foto kosong.");
      db.prepare("INSERT INTO bot_settings(name,value) VALUES('wa_menu_header',?) ON CONFLICT(name) DO UPDATE SET value=excluded.value").run(photo);
      await sendText(reply, "Foto menu berhasil diganti.");
    });
  },
};

export const menuCommand: WaCommand = {
  name: "menu",
  aliases: ["help"],
  free: true,
  run: (context) => showMenu(context, false),
};

export const startCommand: WaCommand = {
  name: "start",
  free: true,
  run: (context) => showMenu(context, true),
};
