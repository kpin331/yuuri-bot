# Yuuri Bot V1.2.0

Yuuri adalah bot WhatsApp untuk membuat stiker, mengunduh media, bermain, dan mengelola grup.

## Setup awal

1. Pasang Node.js dan npm. Node.js 24 cocok untuk menjalankan proyek dengan modul bawaan `node:sqlite`.
2. Buka terminal di folder proyek yang berisi `package.json`. Untuk fitur stiker dan unduhan, sediakan `ffmpeg`, `ffprobe`, `yt-dlp`, dan `gallery-dl` di PATH. Lokasi alat juga dapat diatur di [.env.example](.env.example) melalui variabel yang bersangkutan di `.env`.
3. Pasang dependensi, lalu buka menu setup.

```sh
npm ci
npm run setup
```

### Tautkan WhatsApp

1. Masukkan nomor WhatsApp pemilik dalam format internasional, misalnya diawali `62` untuk Indonesia. Gunakan angka saja.
2. Jika sesi sudah tersimpan, tekan Enter untuk memakainya kembali. Untuk penautan baru dengan **kode QR**, buka **Perangkat tertaut → Tautkan perangkat** di WhatsApp, lalu pindai QR dari terminal. Untuk **kode penautan**, pilih penautan dengan nomor telepon di WhatsApp dan masukkan kode yang ditampilkan terminal.
3. Tunggu pesan bahwa login selesai. Sesi tersimpan di `auth/` secara bawaan dan digunakan kembali pada startup berikutnya. Simpan folder sesi dan file `.env` secara pribadi.

## Mulai dan hentikan bot

Dari folder proyek, jalankan:

```sh
npm run build
npm start
```

Biarkan terminal terbuka. Kirim `.menu` dari akun lain ke akun WhatsApp yang ditautkan. Tekan **Ctrl+C** di terminal untuk menghentikan bot. Untuk pengembangan, gunakan `npm run dev` agar proses dimuat ulang saat kode berubah. Saat memakai `npm run dev`, bot hanya merespons nomor pemilik; admin dan member lain diabaikan.

| Opsi startup | Kegunaan |
| --- | --- |
| `npm start -- -S` | Menyimpan media di folder `Media` pada direktori kerja. Saat aktif, command hapus pesan membiarkan media yang dikirim bot. |
| `npm start -- -S G:` | Menyimpan media di `G:\Media` pada Windows. |
| `npm start -- --log` | Menulis log bertimestamp ke terminal dan `bot.log`, termasuk ID pengguna/grup yang tersedia serta nama command. |
| `npm start -- -S --log --changelog` | Menggabungkan opsi. Saat pemilik mengirim `.menu`, bot dapat mengirim `CHANGELOG.txt` ke grup WhatsApp di `ALLOWED_GROUPS`. |

Log jaringan mencatat host tujuan, IP hasil DNS, status, durasi, dan ukuran transfer jika tersedia. IP antarmuka lokal merujuk ke mesin bot. WhatsApp tidak memberikan IP pengirim. Log program eksternal mencatat status keluar dan ukuran output tanpa menyimpan argumen mentah.

### Backup basis data

Selama bot berjalan, bot membuat cadangan SQLite ke `D:\DBbackup` setiap 10 sampai 20 menit. Nama file memakai tanggal dan jam, misalnya `bot-2026-12-07_14-30-00.db`. Cadangan memakai snapshot konsisten, jadi aman dibuat saat bot melayani pesan.

Bot menyimpan cadangan tiga hari terakhir dan menghapus file yang lebih tua. Ubah folder dengan `BOT_BACKUP_DIR` dan masa simpan dengan `BOT_BACKUP_RETENTION_DAYS` di `.env`. Cadangan hanya dibuat selama proses bot hidup.

## Cara pakai

Gunakan awalan `.` untuk command di tabel, misalnya `.menu`. Awalan ini bisa diubah lewat `COMMAND_PREFIX`. Command admin dan pemilik ditulis dengan awalannya, misalnya `!pin off` untuk admin atau `$toggle pin off` untuk pemilik. Kirim `.cara-pakai pin` untuk melihat argumen dan contoh; WhatsApp juga menerima `.cara_pakai`.

Menu WhatsApp menampilkan baris donasi di bawah nama bot. Secara bawaan baris itu memakai nomor DANA/GoPay dari `OWNER_NUMBER` dan `OWNER_NUMBERS`; isi `BOT_DONATION` untuk mengganti teksnya. Menu juga menampilkan tautan repositori bot.

Anggota dapat mendaftar dengan `.daftar`. Bot menanyakan gender (`1. Pria`, `2. Wanita`, `3. Custom`), meminta gender khusus jika memilih Custom, lalu meminta umur. Data tersimpan di basis data bot. Jika `REGISTER_ONLY=true`, anggota yang belum mendaftar akan mendapat pesan untuk menjalankan `.daftar` sebelum memakai fitur lain. Pemilik, admin, dan admin grup tetap dapat memakai fitur tanpa mendaftar.

## Daftar command dan fungsinya

### Menu, pengguna, dan grup

| Command | Fungsi |
| --- | --- |
| `menu`, alias `help` | Menampilkan menu. Pesan `help` juga bisa dikirim tanpa awalan. |
| `info` | Menampilkan tentang bot, tautan GitHub, pengguna aktif 30 hari terakhir, total grup, total command dipakai, dan total command di bot. |
| `daftar` | Mendaftarkan nama, umur, dan gender lewat percakapan bertahap. |
| `owner` | Mengirim kontak WhatsApp pemilik bot dari `OWNER_NUMBER` dan `OWNER_NUMBERS`, ditambah K'pin sebagai pemilik asli Yuuri Bot beserta foto profilnya. |
| `jarvis` | Kirim kata ini tanpa awalan untuk mendapat sapaan dan menu. |
| `.cara-pakai` | Menampilkan petunjuk command tertentu. WhatsApp juga menerima `.cara_pakai`. |
| `userinfo` | Menampilkan informasi dan statistik pengguna. |
| `rank` | Menampilkan level dan XP pengguna di grup. |
| `leaderboard` | Menampilkan 10 peringkat XP teratas di grup. Tambahkan `global` untuk menjumlahkan XP dari semua grup. Tetap khusus grup; pemilik dapat memakai `$leaderboard global` di chat pribadi. |
| `quota` | Memeriksa sisa kuota dan membeli paket isi ulang dengan saldo virtual. |
| `d` | Menghapus pesan yang dibalas. Untuk menghapus pesan anggota grup, bot perlu menjadi admin. |

### Stiker, media, dan pencarian

| Command | Fungsi |
| --- | --- |
| `s` | Mengubah gambar atau video menjadi stiker. |
| `.ss` | Membuat stiker bersuara dari video. |
| `smeme` | Menambahkan teks atas atau bawah pada gambar atau stiker. |
| `toimg` | Mengubah stiker menjadi gambar PNG. |
| `.tovid` | Mengubah stiker menjadi MP4, termasuk suara jika tersedia. |
| `burik` | Mengompres foto menjadi JPEG 176 px atau video menjadi 3GP 176x144 8 fps dengan bitrate rendah. |
| `swg` | Mengirim foto atau video ke status WhatsApp bot, menyebut grup ini, dan hanya membagikannya ke anggota grup. |
| `brat` | Membuat gambar atau animasi brat: teks hitam di latar putih, rata kiri-kanan. |
| `play` | Mencari lagu di YouTube Music dan mengirim audio lagu yang dipilih. Tautan lagu yang didukung langsung diunduh audionya. |
| `dl` | Mendeteksi platform dari tautan dan mengunduh medianya. |
| `ig`, `x`, `fb`, `tt` | Mengunduh media dari Instagram, X, Facebook, dan TikTok sesuai nama command. |
| `pin` | Mencari hingga empat gambar Pinterest dari kata kunci atau tautan, lalu menyaring hasil AI. |
| `gelbooru` | Mencari hingga empat gambar diam Gelbooru. Format: `.gelbooru <tag,comma,separated> <aman\|moderate\|explicit>`. |
| `danbooru` | Mencari hingga empat gambar diam Danbooru. Format: `.danbooru <tag,comma,separated> <aman\|moderate\|explicit>`. |
| `pixiv` | Mencari ilustrasi Pixiv non-AI, dengan penyaringan hasil AI. |

`pin`, `pixiv`, `gelbooru`, dan `danbooru` menyaring gambar AI dari metadata gambar, bukan hanya tag. Pixiv juga memakai flag AI resmi. Matikan penyaringan dengan `AI_IMAGE_FILTER=off`. Rincian penyaringan hanya ditulis ke log, bukan ke chat.

`gelbooru` dan `danbooru` hanya mengambil gambar diam (JPG, PNG, atau WebP), maksimal empat gambar per album, dan memakai rating aman secara bawaan. Rating `moderate` atau `explicit` hanya diizinkan saat mode NSFW global aktif. Tag rating yang dikirim ke API adalah `rating:general`, `rating:questionable`, atau `rating:explicit` untuk Gelbooru, serta `rating:g`, `rating:q`, atau `rating:e` untuk Danbooru. Isi `GELBOORU_API_KEY` dan `GELBOORU_USER_ID` untuk Gelbooru. Isi `DANBOORU_USERNAME` dan `DANBOORU_API_KEY` untuk Danbooru; keduanya dipakai sebagai Basic Auth jika lengkap.

### Alat bantu

| Command | Fungsi |
| --- | --- |
| `qr` | Membuat QR dari teks atau membaca QR dari gambar yang dibalas. |
| `roll` | Melempar dadu, misalnya `.roll 2d6`. |
| `flip` | Melempar koin. |
| `choose` | Memilih satu dari beberapa opsi yang dipisahkan tanda `\|`. |
| `calc` | Menghitung ekspresi aritmetika. |
| `time` | Menampilkan tanggal dan waktu. |
| `uuid` | Membuat UUID. |
| `hash` | Menghasilkan hash SHA-256 dari teks. |
| `base64` | Mengodekan atau mendekode teks Base64. |
| `aiask`, alias `ask` | Mengirim pertanyaan langsung ke AI. Memakai 1 kuota per jawaban dan ikut nonaktif saat `!ai off`. |

### Permainan dan saldo virtual

| Command | Fungsi |
| --- | --- |
| `wordle` | Memulai permainan tebak kata lima huruf. |
| `nyerah` | Mengakhiri ronde Wordle, menampilkan jawabannya, dan mencatatnya sebagai kekalahan. |
| `ulartangga`, alias `ular` | Bermain ular tangga lawan bot di papan 1 sampai 100 (Alpha). Menang memberi 20 XP sekali sehari. |
| `rpg` | Membuat karakter, bertualang, bertarung, dan membeli perlengkapan. `rpg bantuan` menampilkan daftar aksi. |
| `slot`, `roulette`, `blackjack` | Menjalankan permainan sesuai namanya dengan saldo virtual bot. Ganti nominal taruhan dengan `all` untuk mempertaruhkan seluruh saldo wallet. |
| `coinflip`, alias `coin` | Menjalankan permainan tebak sisi koin dengan saldo virtual. Taruhan juga bisa diisi `all`. |
| `wallet` | Menampilkan saldo dompet dan Point. |
| `tukar` | Menukar Point menjadi saldo dompet. |
| `bank` | Memeriksa saldo bank, menyetor, atau menarik saldo virtual. Jumlah bisa diisi `semua` atau `all` untuk seluruh saldo. |
| `tf`, alias `transfer` | Mengirim saldo dompet ke pengguna lain. |
| `pinjam` | Mengajukan pinjaman virtual atau membayar sebagian pinjaman. |
| `lunas` | Melunasi seluruh pinjaman aktif. |
| `inv`, alias `investasi` | Memilih broker lalu menginvestasikan saldo virtual sampai jatuh tempo. |
| `status_invest` | Menampilkan status investasi aktif dan mengklaim investasi yang sudah jatuh tempo. |
| `trading` | Trading virtual (COMING SOON). |

Jawaban Wordle diambil dari `kata_wordle_indonesia.txt` di folder bot, satu kata lima huruf per baris. Daftar dibaca sekali saat ronde pertama dimulai lalu disimpan di memori; mulai ulang bot setelah mengubah file. Jika file tidak ada, bot memakai daftar bawaan.

### Survival

| Command | Fungsi |
| --- | --- |
| `me` | Menampilkan kartu kondisi berisi bar dan persentase rasa lapar, rasa haus, darah, kewarasan, dan kecanduan judi. |
| `makan` | Menambah rasa lapar 25% dengan saldo wallet seharga Rp3.000. Tidak ditagih jika rasa lapar sudah 100%. |
| `minum` | Menambah rasa haus 30% dengan saldo wallet seharga Rp2.000. Tidak ditagih jika rasa haus sudah 100%. |
| `istirahat` | Menambah darah 10% dan kewarasan 15% tanpa biaya, dengan jeda 30 menit. |
| `job` | Menampilkan 15 profesi, memulai pekerjaan dengan `.job apply <profesi>` (durasi 1-5 menit, gaji Rp4.000-Rp40.000), dan cek status dengan `.job status`. Kondisi tubuh berkurang saat pekerjaan selesai. Selama bekerja hanya command informasi dan pengunduh yang bisa dipakai. |

Kecanduan judi bertambah 10% setiap putaran kasino yang selesai dengan kemenangan, tidak berubah saat kalah, dan bertambah 20% lagi pada setiap putaran ketiga berturut-turut. Jeda 15 menit atau lebih antarputaran mengatur ulang hitungan beruntun.

### Moderasi dan pengelolaan bot

| Command | Fungsi dan akses |
| --- | --- |
| `!ping`, `!neoping` | Memeriksa respons bot. `!ping` juga menampilkan kondisi prosesor, RAM, penyimpanan laptop dan flashdisk E:, uptime laptop dan bot, memori Node.js, serta kecepatan jaringan. `!neoping` menampilkan ringkasan sistem. Untuk admin grup atau pemilik. |
| `!groupinfo` | Menampilkan identitas dan jumlah anggota grup. Untuk admin grup atau pemilik. |
| `ban`, `unban` | Memblokir pengguna atau membuka blokirnya. Untuk admin atau pemilik. |
| `bangroup` | Memblokir pengguna dan menghapus pesannya di grup selama blokir berlaku. Untuk admin atau pemilik. |
| `!<command> on/off`, `$toggle <command> on/off` | Mengubah status command. Admin dapat memakai bentuk pertama, dan pemilik juga dapat memakai `$toggle`. Contoh: `!pin off`. |
| `!ai on`, `!ai off` | Mengatur balasan AI. Saat aktif dan penyedia AI dikonfigurasi, bot dapat menjawab di chat pribadi atau ketika disebut di grup. |

Command berikut khusus pemilik.

| Command | Fungsi |
| --- | --- |
| `.picheader` | Mengganti gambar menu. Kirim foto dengan caption `.picheader` atau balas foto dengan command ini. |
| `$bc`, alias `$broadcast` | Menyiarkan pesan dari chat pribadi ke grup di `ALLOWED_GROUPS`. |
| `$addmoney` | Menambah saldo virtual pengguna. |
| `$stickeradd`, `$stickerremove` | Menambahkan atau menghapus stiker dari katalog yang dipakai AI. |
| `$aireset` | Menghapus riwayat percakapan AI sesuai cakupan yang dipilih. |
| `$add-personality`, `$switch-personality` | Menyimpan persona AI atau mengaktifkan persona lain. Pergantian persona mereset riwayat AI semua chat. |
| `!ai set gemini\|openrouter` | Mengganti provider AI antara Gemini dan OpenRouter. Pilihan tersimpan di `bot_settings` dan langsung berlaku tanpa restart. Khusus pemilik. |
| `$sys` | Menampilkan informasi sistem host bot. |
| `.status` | Menampilkan perangkat host bot (Windows atau Termux) serta status langsung OpenRouter, Gelbooru, dan Danbooru, ditambah status konfigurasi Pixiv dan Spotify. |
| `.chance` | Mengatur peluang menang semua permainan kasino virtual dari 0 sampai 100 persen. Khusus pemilik. |
| `$nsfw on\|off\|true\|false` | Mengatur mode NSFW global untuk `.pixiv`, `.gelbooru`, dan `.danbooru`. Bawaan nonaktif sehingga hanya rating aman yang diizinkan. Tersimpan di `bot_settings` dan khusus pemilik. |
| `$purge` | Menghapus file media dari folder penyimpanan media bot. |
| `$SHELL` | Mengelola jeda bot (`-E pause`, `-E resume`), sisa kuota (`-E SetQuota`), dan pengiriman foto dari `secrets` setelah verifikasi PIN di chat pribadi (`-E secret`). |
| `POWERSHELL:` | Menjalankan perintah di sesi PowerShell baru pada host Windows. |
| `#git` | Meninjau perubahan repositori, lalu meminta pesan commit sebelum commit dan push ke `origin`. |

## Kompatibilitas

| Lingkungan | Status |
| --- | --- |
| Windows | Jalankan langkah setup dan startup di PowerShell. Jika PowerShell memblokir `npm.ps1`, gunakan `npm.cmd` sebagai pengganti `npm`. |
| Termux (Android) | **Belum diuji.** Proses instalasi dependensi, dukungan `node:sqlite`, alat media, dan penautan WhatsApp belum diverifikasi di Termux. Command `POWERSHELL:` memerlukan host Windows. |
