# Yuuri Bot V1.2.0

Yuuri adalah bot Telegram dan WhatsApp untuk membuat stiker, mengunduh media, bermain, dan mengelola grup. Kedua platform berjalan dalam satu proses Node.js. Telegram diperlukan saat startup. WhatsApp bisa ditautkan saat setup atau ditambahkan kemudian.

## Daftar command dan fungsinya

Untuk nama tanpa awalan di tabel, gunakan `/` di Telegram dan `.` di WhatsApp. Contohnya, kirim `/menu` atau `.menu`. Awalan WhatsApp bisa diubah lewat `COMMAND_PREFIX`. Command khusus admin dan pemilik ditulis dengan awalannya. Untuk melihat argumen dan contoh, kirim `/cara_pakai pin` di Telegram atau `.cara-pakai pin` di WhatsApp.

### Menu, pengguna, dan grup

| Command | Fungsi |
| --- | --- |
| `start` | Menyapa pengguna dan menampilkan level serta jumlah command di menu. |
| `menu`, alias `help` | Menampilkan menu. Pesan `help` juga bisa dikirim tanpa awalan. |
| `jarvis` | Kirim kata ini tanpa awalan untuk mendapat sapaan dan menu. |
| `/cara_pakai` · `.cara-pakai` | Menampilkan petunjuk command tertentu. WhatsApp juga menerima `.cara_pakai`. |
| `userinfo` | Menampilkan informasi dan statistik pengguna. |
| `rank` | Menampilkan level dan XP pengguna di grup. |
| `leaderboard` | Menampilkan peringkat XP grup. |
| `quota` | Memeriksa sisa kuota dan membeli paket isi ulang dengan saldo virtual. |
| `d` | Menghapus pesan yang dibalas. Untuk menghapus pesan anggota grup, bot perlu menjadi admin. |

### Stiker, media, dan pencarian

| Command | Fungsi |
| --- | --- |
| `s` | Mengubah gambar atau video menjadi stiker. |
| `.ss` | Membuat stiker bersuara dari video. Khusus WhatsApp. |
| `smeme` | Menambahkan teks atas atau bawah pada gambar atau stiker. |
| `toimg` | Mengubah stiker menjadi gambar PNG. |
| `.tovid` | Mengubah stiker menjadi video MP4. Khusus WhatsApp. |
| `brat` | Membuat gambar atau animasi brat dari teks. |
| `play` | Mencari lagu atau video di YouTube dan mengirim hasilnya sebagai audio atau video. |
| `dl` | Mendeteksi platform dari tautan dan mengunduh medianya. |
| `ig`, `x`, `fb`, `tt` | Mengunduh media dari Instagram, X, Facebook, dan TikTok sesuai nama command. |
| `pin` | Mencari gambar Pinterest dari kata kunci atau tautan. |
| `pixiv` | Mencari ilustrasi Pixiv. |

### Alat bantu

| Command | Fungsi |
| --- | --- |
| `qr` | Membuat QR dari teks atau membaca QR dari gambar yang dibalas. |
| `roll` | Melempar dadu, misalnya `/roll 2d6`. |
| `flip` | Melempar koin. |
| `choose` | Memilih satu dari beberapa opsi yang dipisahkan tanda `\|`. |
| `calc` | Menghitung ekspresi aritmetika. |
| `time` | Menampilkan tanggal dan waktu. |
| `uuid` | Membuat UUID. |
| `hash` | Menghasilkan hash SHA-256 dari teks. |
| `base64` | Mengodekan atau mendekode teks Base64. |

### Permainan dan saldo virtual

| Command | Fungsi |
| --- | --- |
| `wordle` | Memulai permainan tebak kata lima huruf. |
| `rpg` | Membuat karakter, bertualang, bertarung, dan membeli perlengkapan. |
| `slot`, `roulette`, `blackjack` | Menjalankan permainan sesuai namanya dengan saldo virtual bot. |
| `coinflip`, alias `coin` | Menjalankan permainan tebak sisi koin dengan saldo virtual. |
| `wallet` | Menampilkan saldo dompet dan Point. |
| `tukar` | Menukar Point menjadi saldo dompet. |
| `bank` | Memeriksa saldo bank, menyetor, atau menarik saldo virtual. |
| `tf`, alias `transfer` | Mengirim saldo dompet ke pengguna lain. |
| `pinjam` | Mengajukan pinjaman virtual atau membayar sebagian pinjaman. |
| `lunas` | Melunasi seluruh pinjaman aktif. |

### Moderasi dan pengelolaan bot

| Command | Fungsi dan akses |
| --- | --- |
| `!ping`, `!neoping` | Memeriksa respons bot. `!neoping` juga menampilkan informasi sistem. Untuk admin grup atau pemilik. |
| `!groupinfo` | Menampilkan identitas dan jumlah anggota grup. Untuk admin grup atau pemilik. |
| `ban`, `unban` | Memblokir pengguna atau membuka blokirnya. Untuk admin atau pemilik. |
| `bangroup` | Memblokir pengguna dan menghapus pesannya di grup selama blokir berlaku. Untuk admin atau pemilik. |
| `!<command> on/off`, `$toggle <command> on/off` | Mengubah status command. Admin dapat memakai bentuk pertama, dan pemilik juga dapat memakai `$toggle`. Contoh: `!pin off`. |
| `!ai on`, `!ai off` | Mengatur balasan AI. Saat aktif dan penyedia AI dikonfigurasi, bot dapat menjawab di chat pribadi atau ketika disebut di grup. |

Command berikut khusus pemilik.

| Command | Fungsi |
| --- | --- |
| `$bc`, alias `$broadcast` | Menyiarkan pesan dari chat pribadi ke grup di `ALLOWED_GROUPS`. |
| `$addmoney` | Menambah saldo virtual pengguna. |
| `$stickeradd`, `$stickerremove` | Menambahkan atau menghapus stiker dari katalog yang dipakai AI. |
| `$aireset` | Menghapus riwayat percakapan AI sesuai cakupan yang dipilih. |
| `$add-personality`, `$switch-personality` | Menyimpan persona AI atau mengaktifkan persona lain. Pergantian persona mereset riwayat AI semua chat. |
| `/database` | Menjelajahi tabel, menyaring data, dan mengekspor Excel. Khusus Telegram. |
| `/quota-reset` | Mereset kuota harian semua pengguna. Khusus Telegram. |
| `$sys` | Menampilkan informasi sistem host bot. |
| `$purge` | Menghapus file media dari folder penyimpanan media bot. |
| `$SHELL` | Mengelola jeda bot (`-E pause`, `-E resume`), sisa kuota (`-E SetQuota`), dan pengiriman foto dari `secrets` setelah verifikasi PIN di chat pribadi (`-E secret`). |
| `POWERSHELL:` | Menjalankan perintah di sesi PowerShell baru pada host Windows. |
| `#git` | Meninjau perubahan repositori, lalu meminta pesan commit sebelum commit dan push ke `origin`. |

## Setup awal

1. Pasang Node.js dan npm. Node.js 24 cocok untuk menjalankan proyek dengan modul bawaan `node:sqlite`.
2. Buka terminal di folder proyek yang berisi `package.json`. Untuk fitur stiker dan unduhan, sediakan `ffmpeg`, `ffprobe`, `yt-dlp`, dan `gallery-dl` di PATH. Lokasi alat juga dapat diatur di [.env.example](.env.example) melalui variabel yang bersangkutan di `.env`.
3. Pasang dependensi, lalu buka menu setup.

```sh
npm ci
npm run setup
```

Pilih **1) Telegram** untuk bot Telegram saja atau **3) Keduanya** untuk menyambungkan Telegram dan WhatsApp. Jika Telegram sudah dikonfigurasi, pilih **2) WhatsApp** untuk menautkan WhatsApp. Setup menyimpan konfigurasi di `.env`.

### Sambungkan Telegram

1. Di Telegram, buka **@BotFather**, kirim `/newbot`, lalu ikuti petunjuk untuk mendapatkan token bot.
2. Masukkan token saat setup meminta `BOT_TOKEN`. Untuk `OWNER_ID`, masukkan ID numerik akun Telegram milikmu. Kamu bisa melihat ID itu melalui **@userinfobot**.
3. Pilih siapa yang boleh menggunakan bot saat setup menanyakan `EVERYONE`. Pilih **tidak** jika akses ingin dibatasi ke pemilik dan admin.

### Tautkan WhatsApp (opsional)

1. Masukkan nomor WhatsApp pemilik dalam format internasional, misalnya diawali `62` untuk Indonesia. Gunakan angka saja.
2. Untuk **kode QR**, buka **Perangkat tertaut → Tautkan perangkat** di WhatsApp, lalu pindai QR dari terminal. Untuk **kode penautan**, pilih penautan dengan nomor telepon di WhatsApp dan masukkan kode yang ditampilkan terminal.
3. Tunggu pesan bahwa login selesai. Sesi tersimpan di `auth/` secara bawaan dan digunakan kembali pada startup berikutnya. Simpan folder sesi dan token di `.env` secara pribadi.

## Mulai dan hentikan bot

Dari folder proyek, jalankan:

```sh
npm run build
npm start
```

Biarkan terminal terbuka. Kirim `/start` ke bot Telegram atau `.start` dari akun lain ke akun WhatsApp yang ditautkan. Tekan **Ctrl+C** di terminal untuk menghentikan bot. Untuk pengembangan, gunakan `npm run dev` agar proses dimuat ulang saat kode berubah.

| Opsi startup | Kegunaan |
| --- | --- |
| `npm start -- -S` | Menyimpan media di folder `Media` pada direktori kerja. Saat aktif, command hapus pesan membiarkan media yang dikirim bot. |
| `npm start -- -S G:` | Menyimpan media di `G:\Media` pada Windows. |
| `npm start -- --log` | Menulis log bertimestamp ke terminal dan `bot.log`, termasuk ID pengguna/grup yang tersedia serta nama command. |
| `npm start -- -S --log --changelog` | Menggabungkan opsi. Saat pemilik mengirim `.menu`, bot dapat mengirim `CHANGELOG.txt` ke grup WhatsApp di `ALLOWED_GROUPS`. |

Log jaringan mencatat host tujuan, IP hasil DNS, status, durasi, dan ukuran transfer jika tersedia. IP antarmuka lokal merujuk ke mesin bot. Telegram dan WhatsApp tidak memberikan IP pengirim. Log program eksternal mencatat status keluar dan ukuran output tanpa menyimpan argumen mentah.

## Kompatibilitas

| Lingkungan | Status |
| --- | --- |
| Windows | Jalankan langkah setup dan startup di PowerShell. Jika PowerShell memblokir `npm.ps1`, gunakan `npm.cmd` sebagai pengganti `npm`. |
| Termux (Android) | **Belum diuji.** Proses instalasi dependensi, dukungan `node:sqlite`, alat media, dan penautan WhatsApp belum diverifikasi di Termux. Command `POWERSHELL:` memerlukan host Windows. |
