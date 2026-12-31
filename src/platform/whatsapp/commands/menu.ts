import { normalizeMessageContent } from "@whiskeysockets/baileys";
import { downloadMedia } from "../message.js";
import { logCommandError } from "../../../lib/command-error.js";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { getAllowedGroups, getCommandPrefix, getDonationInfo } from "../../../lib/config.js";
import { getDb, isCommandEnabled } from "../../../lib/db.js";
import { runtimeOptions } from "../../../lib/runtime.js";
import { replyTo, sendImage, sendText, withProcessingReaction } from "../reply.js";
import type { Role } from "../../../core/access.js";
import type { CommandContext, WaCommand } from "../types.js";
import { greetingForTime } from "../../../lib/start-message.js";
import { BOT_NAME, BOT_VERSION, REPOSITORY_URL } from "../../../lib/bot-info.js";

const TITLE = `${BOT_NAME} V${BOT_VERSION}✨`;
const SUBTITLE = "Daftar perintah yang tersedia";

interface Item {
  name: string | null;
  label: string;
}

interface MenuSection {
  slug: string;
  icon: string;
  title: string;
  items: Item[];
  ownerOnly?: boolean;
}

function sections(p: string): MenuSection[] {
  return [
    {
      slug: "umum",
      icon: "📋",
      title: "Umum",
      items: [
        { name: "menu", label: `${p}menu — Tampilkan menu ini` },
        { name: "info", label: `${p}info — Info dan statistik bot` },
        { name: "daftar", label: `${p}daftar — Daftar nama, umur, dan gender` },
        { name: "owner", label: `${p}owner - Kirim kontak pemilik bot` },
        { name: "userinfo", label: `${p}userinfo — Tampilkan statistik dan kuota` },
        { name: "d", label: `${p}d — Hapus pesan yang dibalas` },
        { name: "ping", label: "!ping - Cek respons dan kondisi laptop (admin grup)" },
        { name: "neoping", label: "!neoping — Cek respons dan sistem (admin grup)" },
        { name: "groupinfo", label: "!groupinfo — Tampilkan info grup (admin grup)" },
        { name: "quota", label: `${p}quota — Lihat kuota dan paket isi ulang minimum, basic, max` },
        { name: "rank", label: `${p}rank — Tampilkan tingkat dan XP di grup ini` },
        { name: "leaderboard", label: `${p}leaderboard [global] - Peringkat XP grup ini atau semua grup` },
        { name: "wallet", label: `${p}wallet — Tampilkan saldo virtual dan Point` },
        { name: "cara-pakai", label: `${p}cara-pakai <command> - Cari cara kerja dan cara pakai command` },
      ],
    },
    {
      slug: "game",
      icon: "🎮",
      title: "Game",
      items: [
        { name: "tebakkata", label: `${p}tebakkata (COMING SOON)` },
        { name: "rpg", label: `${p}rpg - Petualangan taktis (beta)` },
        { name: "monopoly", label: `${p}monopoly (COMING SOON)` },
        { name: "wordle", label: `${p}wordle - Tebak kata 5 huruf` },
        { name: "nyerah", label: `${p}nyerah - Menyerah dan lihat jawaban Wordle` },
        { name: "ulartangga", label: `${p}ulartangga (Alpha) - Ular tangga lawan bot (alias ${p}ular)` },
      ],
    },
    {
      slug: "stiker",
      icon: "🏷️",
      title: "Stiker",
      items: [
        { name: "s", label: `${p}s — Balas gambar atau video untuk membuat stiker` },
        { name: "ss", label: `${p}ss — Buat stiker dengan suara asli video` },
        { name: "smeme", label: `${p}smeme — Ubah gambar atau stiker menjadi meme (atas | bawah)` },
        { name: "toimg", label: `${p}toimg — Balas stiker untuk mengubahnya menjadi PNG` },
        { name: "tovid", label: `${p}tovid — Balas stiker untuk mengubahnya menjadi video MP4 beserta audionya` },
      ],
    },
    {
      slug: "ai",
      icon: "🤖",
      title: "AI & Persona",
      items: [
        { name: "aiask", label: `${p}aiask <pertanyaan> - Tanya AI langsung` },
        { name: "ai", label: `!ai on|off - Aktifkan atau nonaktifkan balasan AI (admin)` },
        { name: "ai", label: `!ai set gemini|openrouter - Ganti provider AI (pemilik)` },
      ],
    },
    {
      slug: "multimedia",
      icon: "🎬",
      title: "Multimedia",
      items: [
        { name: "play", label: `${p}play - Cari lagu di YouTube Music lalu kirim audio` },
        { name: "brat", label: `${p}brat <teks> — Buat gambar atau animasi brat` },
        { name: "burik", label: `${p}burik (JPEG 176 px atau 3GP 176×144 8 fps)` },
        { name: "swg", label: `${p}swg <keterangan> - Kirim foto atau video ke status dan sebut grup ini` },
        { name: "qr", label: `${p}qr — Buat QR atau baca QR dari gambar` },
      ],
    },
    {
      slug: "alat",
      icon: "🛠️",
      title: "Alat",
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
      slug: "kasino",
      icon: "🎲",
      title: "Kasino virtual",
      items: [
        { name: "slot", label: `${p}slot <taruhan|all> — Main slot virtual` },
        { name: "coin", label: `${p}coin <taruhan|all> cara|angka — Lempar koin` },
        { name: "roulette", label: `${p}roulette <taruhan|all> merah|hitam|0-36 — Roulette` },
        { name: "blackjack", label: `${p}blackjack <taruhan|all> — Mulai; lanjutkan hit atau stand` },
      ],
    },
    {
      slug: "keuangan",
      icon: "💰",
      title: "Keuangan virtual",
      items: [
        { name: "tukar", label: `${p}tukar [jumlah Point 1-50] - Tukar Point menjadi saldo wallet` },
        { name: "bank", label: `${p}bank [deposit|tarik jumlah] - Kelola saldo bank virtual` },
        { name: "tf", label: `${p}tf <target> <jumlah> - Transfer saldo wallet` },
        { name: "pinjam", label: `${p}pinjam <jumlah> - Pinjaman virtual, bunga 10%` },
        { name: "lunas", label: `${p}lunas - Lunasi semua pinjaman aktif` },
        { name: "inv", label: `${p}inv, alias ${p}investasi - Pilih broker lalu investasi saldo virtual` },
        { name: "trading", label: `${p}trading — Trading virtual (COMING SOON)` },
      ],
    },
    {
      slug: "shop",
      icon: "🛍️",
      title: "Toko",
      items: [
        { name: "shop", label: `${p}shop - Tampilkan kategori toko` },
        { name: "shop", label: `${p}shop skin - Daftar harga skin dan status` },
        { name: "shop", label: `${p}shop skin <nama> - Beli skin dengan saldo wallet` },
        { name: "skin", label: `${p}skin - Daftar semua skin` },
        { name: "skin", label: `${p}skin look <nama> - Pratinjau skin` },
        { name: "skin", label: `${p}skin set <nama> - Pasang skin` },
        { name: "skin", label: `${p}skin owned - Skin yang sudah dimiliki` },
      ],
    },
    {
      slug: "survival",
      icon: "❤️",
      title: "Survival",
      items: [
        { name: "me", label: `${p}me - Lihat kondisi harian dan persentasenya` },
        { name: "makan", label: `${p}makan - Pulihkan rasa lapar 25% (Rp3.000)` },
        { name: "minum", label: `${p}minum - Pulihkan rasa haus 30% (Rp2.000)` },
        { name: "istirahat", label: `${p}istirahat - Pulihkan darah 10% dan kewarasan 15% (jeda 30 menit)` },
        { name: "job", label: `${p}job list|apply|status - Pilih profesi, mulai bekerja, dan cek status` },
      ],
    },
    {
      slug: "pengunduh",
      icon: "📥",
      title: "Pengunduh",
      items: [
        { name: "dl", label: `${p}dl — Unduh media dari tautan yang didukung` },
        { name: "ig", label: `${p}ig — Unduh dari Instagram` },
        { name: "x", label: `${p}x — Unduh dari X (Twitter)` },
        { name: "fb", label: `${p}fb — Unduh dari Facebook` },
        { name: "tt", label: `${p}tt — Unduh dari TikTok` },
      ],
    },
    {
      slug: "gambar",
      icon: "🖼️",
      title: "Pencarian Gambar",
      items: [
        { name: "pin", label: `${p}pin — Gambar Pinterest teratas (kata kunci atau tautan)` },
        { name: "gelbooru", label: `${p}gelbooru <tag,comma,separated> <aman|moderate|explicit>` },
        { name: "danbooru", label: `${p}danbooru <tag,comma,separated> <aman|moderate|explicit>` },
        { name: "pixiv", label: `${p}pixiv — Ilustrasi Pixiv; NSFW mengikuti pengaturan global $nsfw` },
      ],
    },
    {
      slug: "moderasi",
      icon: "🛡️",
      title: "Moderasi",
      items: [
        { name: "ban", label: `${p}ban — Blokir pengguna (admin)` },
        { name: "bangroup", label: `${p}bangroup — Blokir dan hapus pesan di grup (admin)` },
        { name: "unban", label: `${p}unban — Buka blokir pengguna (admin)` },
      ],
    },
    {
      slug: "sistem",
      icon: "⚙️",
      title: "Sistem",
      items: [
        { name: null, label: `${p}!<perintah> on|off — Aktifkan atau nonaktifkan perintah (admin)` },
      ],
    },
    {
      slug: "owner",
      icon: "👑",
      title: "Owner",
      ownerOnly: true,
      items: ownerItems(p),
    },
  ];
}

function ownerItems(p: string): Item[] {
  return [
    { name: "stickeradd", label: `$stickeradd <nama> | <deskripsi> - Daftarkan stiker ke katalog AI (pemilik)` },
    { name: "stickerremove", label: `$stickerremove <nama> - Hapus stiker dari katalog AI (pemilik)` },
    { name: "aireset", label: `$aireset global|private - Hapus riwayat percakapan AI (pemilik)` },
    { name: "add-personality", label: `$add-personality <nama> | <instruksi> - Simpan persona dari teks atau file .md (pemilik)` },
    { name: "switch-personality", label: `$switch-personality <nama> - Aktifkan persona dan reset riwayat AI (pemilik)` },
    { name: "addmoney", label: `$addmoney <target> <jumlah> - Tambah saldo wallet (pemilik)` },
    { name: "nsfw", label: "$nsfw on|off|true|false - Atur mode NSFW global (pemilik)" },
    { name: "picheader", label: `${p}picheader — Kirim atau balas foto untuk mengganti gambar menu (pemilik)` },
    { name: "ts-test", label: "$ts-test - Jalankan semua tes, kirim output dan durasinya (khusus pemilik)" },
    { name: "sys", label: "$sys — Tampilkan info sistem (khusus pemilik)" },
    { name: "status", label: `${p}status - Cek perangkat host dan status layanan API (khusus pemilik)` },
    { name: "purge", label: "$purge - Hapus file media di folder Media (khusus pemilik)" },
    { name: "chance", label: `${p}chance <0-100> - Atur peluang menang judi (khusus pemilik)` },
    { name: "broadcast", label: "$bc <pesan> - Siarkan ke grup ALLOWED_GROUPS (khusus pemilik, chat pribadi)" },
    { name: "shell", label: "$SHELL -E pause|resume|SetQuota <angka>|secret - Kontrol bot, kuota, dan foto secret (khusus pemilik)" },
    { name: "powershell", label: "POWERSHELL: {perintah} - Jalankan di sesi baru (khusus pemilik)" },
    { name: "git", label: "#git - Tinjau perubahan, lalu commit dan push (khusus pemilik)" },
    { name: "toggle", label: "$toggle <perintah> on|off — Ubah status command (khusus pemilik)" },
    { name: null, label: "RED ZONE" },
    { name: "resetall", label: "$resetall confirm - Hapus semua data bot dan mulai dari nol (khusus pemilik)" },
    { name: "resetmoney", label: "$resetmoney confirm - Nolkan semua saldo user (khusus pemilik)" },
    { name: "forgetuser", label: "$forgetuser <nomor|balasan> confirm - Hapus semua data satu user (khusus pemilik)" },
  ];
}

function menuHeader(name: string): string[] {
  const lines = [`*${TITLE}*`];
  const donation = getDonationInfo();
  if (donation) lines.push(donation);
  lines.push(
    `YuuriBot adalah bot open-source. Bisa dikunjungi di ${REPOSITORY_URL}`,
    `Selamat ${greetingForTime()}, ${name}!`,
    `_${SUBTITLE}_`,
  );
  return lines;
}

export function buildMenu(name = "teman", role: Role = "member", category: string | null = null): string {
  const p = getCommandPrefix();
  const lines = menuHeader(name);
  const available = sections(p).filter((section) => !section.ownerOnly || role === "owner");
  const requested = category?.trim().toLowerCase() || "";
  const selected = requested ? available.find((section) => section.slug === requested) : undefined;

  if (!selected) {
    lines.push("");
    for (const section of available) {
      lines.push(`(${section.icon}) ${p}menu ${section.slug}`);
    }
    return lines.join("\n");
  }

  lines.push("", "================", `<${selected.icon} ${selected.title}>`);
  for (const item of selected.items) {
    const disabled = item.name !== null && !isCommandEnabled(item.name);
    lines.push(`- ${disabled ? `${item.label} (NONAKTIF)` : item.label}`);
  }
  return lines.join("\n");
}

async function showMenu({ message, args, role }: CommandContext): Promise<void> {
  const reply = replyTo(message);
  const caption = buildMenu(message.name || "teman", role, args);

  if (role === "owner" && runtimeOptions().changelog) {
    try {
      const changelog = (await readFile(resolve(process.cwd(), "CHANGELOG.txt"), "utf8")).trim();
      const targets = getAllowedGroups().filter((jid) => !jid.startsWith("-"));
      for (const jid of targets) {
        try {
          await message.sock.sendMessage(jid, { text: changelog });
        } catch (error) {
          logCommandError("whatsapp .menu", error);
          // Continue sending to the remaining allowlisted groups.
        }
      }
    } catch (error) {
      logCommandError("whatsapp .menu", error);
    }
  }

  const photo = getDb()?.prepare("SELECT value FROM bot_settings WHERE name='wa_menu_header'").get()?.value;
  if (photo instanceof Uint8Array) {
    await sendImage(reply, Buffer.from(photo), caption);
    return;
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
    logCommandError("whatsapp .menu", error);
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
  run: showMenu,
};
