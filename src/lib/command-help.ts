interface HelpEntry {
  name: string;
  aliases?: string[];
  whatsapp: string[];
  description: string;
  example?: string;
}

const CASINO_RULES = "Taruhan minimal Rp100, tanpa batas maksimum selain saldo wallet. Nominal boleh disingkat, misalnya 100K, 100rb, 1,5jt, 2M, atau 1T. Tulis all untuk mempertaruhkan seluruh saldo wallet. Setiap aksi valid memakai 3 kuota.";
const ENTRIES: HelpEntry[] = [
  { name: "rpg", whatsapp: ["{{p}}rpg", "{{p}}rpg buat <class>", "{{p}}rpg mulai [easy|normal|hard]", "{{p}}rpg toko", "{{p}}rpg beli potion [jumlah]|senjata|armor", "{{p}}rpg bantuan"], description: "RPG taktis (beta). Class: warrior, mage, rogue, ranger, cleric. Difficulty default normal, terkunci selama petualangan. Aksi: serang [nomor], skill [nomor], bertahan, potion, kabur. Skill memakai 8 mana; bertahan memulihkan 4 mana. Kalah/kabur kehilangan separuh loot perjalanan. Toko hanya di kota: beli potion Rp2.500 per botol (cadangan maksimal 10, jumlah bisa ditulis sekaligus), atau beli senjata/armor Rp10.000 kali tingkat berikutnya serta 2 material kali tingkat berikutnya. Pembelian memakai saldo kasino; upgrade senjata/armor tanpa kata beli memakai gold RPG. Hadiah petualangan dan quest tetap gold RPG, tidak dapat ditukar menjadi saldo kasino. Cadangan potion dipakai setelah bekal gratis habis. Progres per akun dan platform tersimpan.", example: "{{p}}rpg beli potion 10" },
  { name: "menu", aliases: ["help"], whatsapp: ["{{p}}menu", "{{p}}help", "help"], description: "Menampilkan semua command." },
  { name: "info", whatsapp: ["{{p}}info"], description: "Menampilkan tentang bot, tautan GitHub, jumlah pengguna aktif 30 hari terakhir, total grup, total command yang dipakai, dan total command di bot." },
  { name: "daftar", whatsapp: ["{{p}}daftar"], description: "Mendaftarkan nama, umur, dan gender lewat percakapan bertahap: pilih 1 Pria, 2 Wanita, atau 3 Custom, lalu masukkan umur. Jika REGISTER_ONLY aktif, anggota harus mendaftar sebelum memakai fitur lain.", example: "{{p}}daftar" },
  { name: "owner", whatsapp: ["{{p}}owner"], description: "Mengirim kontak WhatsApp pemilik bot dari OWNER_NUMBER dan OWNER_NUMBERS, ditambah K'pin sebagai pemilik asli Yuuri Bot beserta foto profilnya." },
  { name: "userinfo", whatsapp: ["{{p}}userinfo"], description: "Menampilkan profil, kuota, dan aktivitas pengguna. Tanpa argumen menampilkan profilmu.", example: "{{p}}userinfo @nama" },
  { name: "d", whatsapp: ["{{p}}d (balas pesan)"], description: "Menghapus pesan yang dibalas. Di grup, bot harus menjadi admin untuk menghapus pesan anggota." },
  { name: "ping", whatsapp: ["!ping"], description: "Menampilkan waktu respons, kondisi prosesor, RAM, penyimpanan, uptime laptop dan bot, memori Node.js, serta kecepatan jaringan. Hanya admin grup atau pemilik bot." },
  { name: "neoping", whatsapp: ["!neoping"], description: "Menampilkan waktu respons dan status sistem. Hanya admin grup atau pemilik bot." },
  { name: "groupinfo", whatsapp: ["!groupinfo"], description: "Menampilkan nama, ID, jumlah anggota, dan deskripsi grup. Hanya untuk grup, admin grup, atau pemilik bot." },
  { name: "quota", whatsapp: ["{{p}}quota", "{{p}}quota minimum|basic|max"], description: "Isi ulang kuota: minimum menambah 25% limit, basic 50%, max mengisi sampai penuh. Persentase dibulatkan ke atas dan tambahan dibatasi sisa ruang kuota. Harga Rp100 per kuota yang benar-benar ditambahkan, minimum Rp500 dan maksimum Rp50.000 per pembelian. Limit termasuk bonus yang sudah dimiliki; pembelian tidak menaikkan limit. Kuota penuh tidak dikenai biaya. Berlaku pada platform tempat dibeli.", example: "{{p}}quota basic" },
  { name: "rank", whatsapp: ["{{p}}rank (grup)", "$rank (pemilik, chat pribadi)"], description: "Menampilkan tingkat dan XP-mu di grup. Pemilik dapat memakai bentuk khusus di chat pribadi." },
  { name: "leaderboard", whatsapp: ["{{p}}leaderboard (grup)", "{{p}}leaderboard global (grup)", "$leaderboard (pemilik, chat pribadi)", "$leaderboard global (pemilik, chat pribadi)"], description: "Menampilkan 10 peringkat XP teratas di grup ini. Tambahkan global untuk menjumlahkan XP dari semua grup dan menghitung level dari totalnya. Pemilik dapat memakai bentuk khusus di chat pribadi." },
  { name: "wallet", whatsapp: ["{{p}}wallet"], description: "Menampilkan saldo kasino virtual dan Point." },
  { name: "tukar", whatsapp: ["{{p}}tukar", "{{p}}tukar <jumlah Point 1-50>"], description: "Menampilkan paket penukaran Point ke saldo wallet. Setiap Point bernilai Rp10.000; maksimal 50 Point atau Rp500.000 per transaksi.", example: "{{p}}tukar 5" },
  { name: "bank", whatsapp: ["{{p}}bank", "{{p}}bank deposit <jumlah|semua|all>", "{{p}}bank tarik <jumlah|semua|all>"], description: "Menampilkan saldo bank virtual, menyetor saldo wallet, atau menarik saldo bank. Jumlah memakai Rupiah bulat atau singkatan (misalnya 100K, 1,5jt), minimum Rp1.000 dan tanpa batas maksimum. Tulis semua atau all untuk menyetor atau menarik seluruh saldo.", example: "{{p}}bank deposit 100000" },
  { name: "tf", aliases: ["transfer"], whatsapp: ["{{p}}tf <@mention|nama|ID> <jumlah>", "{{p}}tf <jumlah> (balas pesan target)"], description: "Mentransfer saldo wallet ke pengguna lain. Minimum Rp1.000 dan maksimum Rp3.000.000 per transaksi.", example: "{{p}}tf 50000" },
  { name: "pinjam", whatsapp: ["{{p}}pinjam <jumlah>", "{{p}}pinjam bayar <jumlah>"], description: "Meminjam saldo virtual dengan bunga flat 10%. Maksimal Rp500.000 per pinjaman dan 5 pinjaman aktif; jatuh tempo acak 20–40 menit, lalu saldo dibekukan sampai pinjaman jatuh tempo dilunasi.", example: "{{p}}pinjam 100000" },
  { name: "lunas", whatsapp: ["{{p}}lunas"], description: "Melunasi seluruh pinjaman aktif di platform ini sekaligus. Membutuhkan saldo wallet yang cukup; untuk membayar sebagian, gunakan pinjam bayar <jumlah>." },
  { name: "me", whatsapp: ["{{p}}me"], description: "Menampilkan kartu kondisi berisi bar dan persentase rasa lapar, rasa haus, darah, kewarasan, dan kecanduan judi." },
  { name: "makan", whatsapp: ["{{p}}makan"], description: "Membeli makanan memakai saldo wallet untuk menambah rasa lapar 25%, maksimal 100%. Harga Rp3.000 dan tidak ditagih jika rasa lapar sudah penuh." },
  { name: "minum", whatsapp: ["{{p}}minum"], description: "Membeli minuman memakai saldo wallet untuk menambah rasa haus 30%, maksimal 100%. Harga Rp2.000 dan tidak ditagih jika rasa haus sudah penuh." },
  { name: "istirahat", whatsapp: ["{{p}}istirahat"], description: "Beristirahat tanpa biaya untuk menambah darah 10% dan kewarasan 15%, maksimal 100%. Istirahat berikutnya tersedia setelah jeda 30 menit." },
  { name: "job", whatsapp: ["{{p}}job", "{{p}}job list", "{{p}}job apply <profesi>", "{{p}}job status"], description: "Menampilkan 15 profesi, memulai pekerjaan berdurasi 1 sampai 5 menit, dan melihat sisa waktu kerja. Gaji Rp4.000 sampai Rp40.000 dibayarkan saat pekerjaan selesai, lalu kondisi tubuh berkurang sesuai beban profesi. Selama bekerja hanya command informasi dan pengunduh yang dapat dipakai.", example: "{{p}}job apply kurir" },
  { name: "inv", aliases: ["investasi"], whatsapp: ["{{p}}inv", "{{p}}inv <nomor atau nama broker>"], description: "Memilih broker investasi virtual (AmanPay 5%, AmanPro 10%, MazMax 20% per 24 jam), lalu memasukkan jumlah Rp1.000 sampai Rp3.000.000. Saldo wallet dipotong saat investasi dibuat. Laba dikreditkan ke saldo wallet saat status diperiksa atau investasi baru dimulai setelah jatuh tempo.", example: "{{p}}inv 1" },
  { name: "status_invest", whatsapp: ["{{p}}status_invest"], description: "Menampilkan status investasi aktif dan mengklaim laba investasi yang sudah jatuh tempo ke saldo wallet." },
  { name: "addmoney", whatsapp: ["$addmoney <@mention|nama|ID> <jumlah>", "$addmoney <jumlah> (balas pesan target)"], description: "Menambahkan saldo wallet ke pengguna. Khusus pemilik bot. Minimum Rp1.000 dan maksimum Rp3.000.000 per transaksi.", example: "$addmoney 50000" },
  { name: "s", whatsapp: ["{{p}}s (balas atau lampirkan gambar/video)"], description: "Mengubah gambar atau video menjadi stiker." },
  { name: "ss", whatsapp: ["{{p}}ss (balas atau lampirkan video)"], description: "Membuat satu stiker bersuara sepanjang video. Gambar diregangkan menjadi persegi 512 × 512." },
  { name: "stickeradd", whatsapp: ["$stickeradd <nama> | <deskripsi> (balas stiker)"], description: "Mendaftarkan stiker ke katalog internal YuuriBot agar AI mengenali artinya dan dapat mengirimkannya sebagai balasan. Khusus pemilik bot.", example: "$stickeradd malu | Yuuri tersipu dan pura-pura kesal" },
  { name: "stickerremove", whatsapp: ["$stickerremove <nama>"], description: "Menghapus stiker bernama itu dari katalog internal YuuriBot. Khusus pemilik bot." },
  { name: "aireset", whatsapp: ["$aireset global", "$aireset private"], description: "Menghapus seluruh riwayat percakapan AI, atau hanya riwayat pribadi di platform ini. Khusus pemilik bot." },
  { name: "ai", whatsapp: ["!ai on", "!ai off", "!ai set gemini|openrouter"], description: "Mengaktifkan atau menonaktifkan balasan AI untuk teks, gambar, dan stiker di WhatsApp. Perintah !ai set mengganti provider AI antara Gemini dan OpenRouter, tersimpan di basis data, dan khusus pemilik bot. Hanya admin dan pemilik bot yang dapat memakai !ai on|off." },
  { name: "aiask", aliases: ["ask"], whatsapp: ["{{p}}aiask <pertanyaan>"], description: "Mengirim pertanyaan langsung ke AI tanpa menunggu balasan otomatis. Memakai 1 kuota per jawaban dan ikut nonaktif saat !ai off.", example: "{{p}}aiask apa itu closure?" },
  { name: "add-personality", whatsapp: ["$add-personality <nama> | <instruksi>", "$add-personality <nama> (balas file .md)"], description: "Menyimpan persona baru dari instruksi atau file Markdown. Khusus pemilik bot." },
  { name: "switch-personality", whatsapp: ["$switch-personality <nama>"], description: "Mengaktifkan persona dan mereset riwayat AI untuk semua chat. Khusus pemilik bot." },
  { name: "smeme", whatsapp: ["{{p}}smeme <teks bawah>", "{{p}}smeme <teks atas> | <teks bawah>"], description: "Balas atau lampirkan gambar/stiker. Tanpa pemisah |, teks masuk di bawah; dengan |, teks dibagi atas dan bawah.", example: "{{p}}smeme HELLO | WORLD" },
  { name: "toimg", whatsapp: ["{{p}}toimg (balas stiker)"], description: "Mengubah stiker yang dibalas menjadi gambar PNG dan mengirimkannya sebagai gambar." },
  { name: "picheader", whatsapp: ["{{p}}picheader (kirim atau balas foto)"], description: "Mengganti foto di bagian atas menu. Khusus pemilik bot." },
  { name: "tovid", whatsapp: ["{{p}}tovid (balas stiker)"], description: "Mengubah stiker yang dibalas menjadi video MP4 beserta audionya jika tersedia." },
  { name: "burik", whatsapp: ["{{p}}burik (balas atau lampirkan foto/video)"], description: "Mengompres foto menjadi JPEG 176 px atau video menjadi 3GP 176×144 8 fps dengan bitrate rendah." },
  { name: "swg", whatsapp: ["{{p}}swg <keterangan> (balas atau lampirkan foto/video)"], description: "Mengirim foto atau video ke status WhatsApp bot dan menyebut grup ini. Status hanya dibagikan ke anggota grup. Keterangan opsional.", example: "{{p}}swg rapat jam 8" },
  { name: "qr", whatsapp: ["{{p}}qr <teks atau tautan>", "{{p}}qr (balas gambar QR)"], description: "Membuat gambar kode QR dari teks/tautan, atau membaca isi QR dari gambar yang dibalas.", example: "{{p}}qr https://example.com" },
  { name: "play", whatsapp: ["{{p}}play <judul lagu atau tautan>"], description: "Mencari lagu di YouTube Music, menampilkan daftar hasil, lalu mengirim audio lagu yang dipilih. Balas dengan angka hasil, atau kirim tautan lagu yang didukung untuk langsung mengunduh audionya.", example: "{{p}}play lagu favorit" },
  { name: "brat", whatsapp: ["{{p}}brat <teks>", "1", "2"], description: "Membuat teks bergaya brat: lowercase, latar putih, teks hitam rata kiri-kanan, dan blur. Bot menanyakan static atau animated; balas 1 untuk PNG atau 2 untuk MP4 loop.", example: "{{p}}brat halo dunia" },
  { name: "wordle", whatsapp: ["{{p}}wordle"], description: "Memulai atau melanjutkan ronde tebak kata lima huruf. Kirim tebakan sebagai pesan biasa; tersedia enam kesempatan. Kemenangan memberi 25 XP sekali sehari." },
  { name: "nyerah", whatsapp: ["{{p}}nyerah"], description: "Mengakhiri ronde Wordle yang sedang berjalan, menampilkan jawabannya, dan mencatatnya sebagai kekalahan. Tanpa hadiah XP." },
  { name: "ulartangga", aliases: ["ular"], whatsapp: ["{{p}}ulartangga", "{{p}}ulartangga lempar", "{{p}}ulartangga nyerah", "{{p}}ulartangga bantuan"], description: "Memulai ular tangga lawan bot di papan 1 sampai 100 (Alpha, masih mungkin ada bug). Dadu harus pas 100; tangga menaikkan pion dan ular menurunkannya. Kemenangan memberi 20 XP sekali sehari.", example: "{{p}}ular lempar" },
  { name: "roll", whatsapp: ["{{p}}roll [NdS]"], description: "Melempar 1-10 dadu dengan 2-1.000 sisi. Tanpa argumen, melempar satu dadu enam sisi.", example: "{{p}}roll 2d20" },
  { name: "flip", whatsapp: ["{{p}}flip"], description: "Melempar koin virtual tanpa taruhan.", example: "{{p}}flip" },
  { name: "choose", whatsapp: ["{{p}}choose <opsi 1> | <opsi 2> | ..."], description: "Memilih satu opsi secara acak dari 2-20 pilihan; setiap opsi maksimal 120 karakter.", example: "{{p}}choose teh | kopi" },
  { name: "calc", whatsapp: ["{{p}}calc <ekspresi>"], description: "Menghitung aritmetika dengan +, -, *, /, %, ^, dan tanda kurung. Tidak menjalankan kode.", example: "{{p}}calc (12 + 8) * 3" },
  { name: "time", whatsapp: ["{{p}}time"], description: "Menampilkan tanggal dan waktu sesuai zona TIMEZONE yang dikonfigurasi.", example: "{{p}}time" },
  { name: "uuid", whatsapp: ["{{p}}uuid"], description: "Membuat UUID acak.", example: "{{p}}uuid" },
  { name: "hash", whatsapp: ["{{p}}hash <teks>"], description: "Menghasilkan hash SHA-256 dari teks, maksimal 10.000 karakter.", example: "{{p}}hash Yuuri" },
  { name: "base64", whatsapp: ["{{p}}base64 encode|decode <teks>"], description: "Mengubah teks ke atau dari Base64, dengan batas data 2.900 byte. Hasil decode harus berupa UTF-8.", example: "{{p}}base64 encode halo" },
  { name: "slot", whatsapp: ["{{p}}slot <taruhan|all>"], description: `Memainkan slot memakai saldo virtual. ${CASINO_RULES}`, example: "{{p}}slot 1000" },
  { name: "coinflip", aliases: ["coin"], whatsapp: ["{{p}}coinflip <taruhan|all> cara|angka", "{{p}}coin <taruhan|all> cara|angka"], description: `Memilih sisi koin dan bertaruh dengan saldo virtual. ${CASINO_RULES}`, example: "{{p}}coinflip 1000 cara" },
  { name: "roulette", whatsapp: ["{{p}}roulette <taruhan|all> merah|hitam|0-36"], description: `Bertaruh pada warna atau angka roulette dengan saldo virtual. Peluang berlaku untuk pilihan warna maupun angka. ${CASINO_RULES}`, example: "{{p}}roulette 1000 merah" },
  { name: "blackjack", whatsapp: ["{{p}}blackjack <taruhan|all>", "{{p}}blackjack hit|stand"], description: `Mulai permainan dengan taruhan, lalu kirim hit atau stand sampai selesai. Hasil akhir diundi sekali, bukan ditentukan nilai kartu; tidak ada hasil seri. ${CASINO_RULES}`, example: "{{p}}blackjack 1000, lalu {{p}}blackjack hit" },
  { name: "chance", whatsapp: ["{{p}}chance", "{{p}}chance <0-100>"], description: "Menampilkan atau mengubah peluang menang semua permainan kasino virtual. Nilai 0 sampai 100 persen, bawaan 50. Khusus pemilik bot.", example: "{{p}}chance 45" },
  { name: "nsfw", whatsapp: ["$nsfw on|off|true|false"], description: "Mengatur mode NSFW global untuk .pixiv, .gelbooru, dan .danbooru. Bawaan nonaktif sehingga hanya rating aman yang diizinkan. Khusus pemilik bot.", example: "$nsfw on" },
  { name: "dl", whatsapp: ["{{p}}dl <tautan> atau balas pesan berisi tautan"], description: "Mengunduh media dari tautan yang didukung.", example: "{{p}}dl https://example.com/video" },
  { name: "ig", whatsapp: ["{{p}}ig <tautan Instagram>"], description: "Mengunduh media dari Instagram.", example: "{{p}}ig https://www.instagram.com/p/..." },
  { name: "x", whatsapp: ["{{p}}x <tautan X>"], description: "Mengunduh media dari X.", example: "{{p}}x https://x.com/..." },
  { name: "fb", whatsapp: ["{{p}}fb <tautan Facebook>"], description: "Mengunduh media dari Facebook.", example: "{{p}}fb https://www.facebook.com/..." },
  { name: "tt", whatsapp: ["{{p}}tt <tautan TikTok>"], description: "Mengunduh video dari TikTok.", example: "{{p}}tt https://www.tiktok.com/@user/video/..." },
  { name: "pin", whatsapp: ["{{p}}pin <kata kunci atau tautan Pinterest>"], description: "Mencari hingga empat gambar Pinterest teratas dan mengirimkannya sebagai album.", example: "{{p}}pin kucing" },
  { name: "gelbooru", whatsapp: ["{{p}}gelbooru <tag,comma,separated> <aman|moderate|explicit>"], description: "Mencari hingga empat gambar diam dari Gelbooru dengan tag dipisahkan koma dan rating yang dipilih. Rating moderate atau explicit memerlukan mode NSFW global aktif lewat $nsfw on. Memakai GELBOORU_API_KEY dan GELBOORU_USER_ID jika diisi.", example: "{{p}}gelbooru cat,blue_sky aman" },
  { name: "danbooru", whatsapp: ["{{p}}danbooru <tag,comma,separated> <aman|moderate|explicit>"], description: "Mencari hingga empat gambar diam dari Danbooru dengan tag dipisahkan koma dan rating yang dipilih. Rating moderate atau explicit memerlukan mode NSFW global aktif lewat $nsfw on. Memakai DANBOORU_USERNAME dan DANBOORU_API_KEY sebagai Basic Auth jika keduanya diisi.", example: "{{p}}danbooru cat,blue_sky aman" },
  { name: "pixiv", whatsapp: ["{{p}}pixiv <kata kunci>"], description: "Mencari ilustrasi Pixiv non-AI dengan penyaringan hasil AI. Mode NSFW mengikuti pengaturan global yang diatur pemilik lewat $nsfw. Memerlukan PIXIV_REFRESH_TOKEN.", example: "{{p}}pixiv landscape" },
  { name: "ban", whatsapp: ["{{p}}ban <nomor> [-d<hari>|-h<jam>|<detik>] (atau balas pesan)"], description: "Memblokir pengguna selama durasi yang dipilih. Durasi bawaan 3 hari; hanya admin atau pemilik.", example: "{{p}}ban 6281234567890 -d7" },
  { name: "bangroup", whatsapp: ["{{p}}bangroup <nomor> [-d<hari>|-h<jam>|<detik>] (atau balas pesan)"], description: "Memblokir pengguna selama durasi yang dipilih dan menghapus pesannya di semua grup. Durasi bawaan 3 hari; hanya admin atau pemilik.", example: "{{p}}bangroup 6281234567890 -d7" },
  { name: "unban", whatsapp: ["{{p}}unban <nomor> (atau balas pesan)"], description: "Membuka blokir pengguna. Hanya admin atau pemilik.", example: "{{p}}unban 6281234567890" },
  { name: "sys", whatsapp: ["$sys"], description: "Menampilkan laporan sistem. Khusus pemilik bot." },
  { name: "status", whatsapp: ["{{p}}status"], description: "Menampilkan perangkat host bot (Windows atau Termux) serta status langsung OpenRouter, Gelbooru, dan Danbooru, ditambah status konfigurasi Pixiv dan Spotify. Khusus pemilik bot.", example: "{{p}}status" },
  { name: "ts-test", whatsapp: ["{{p}}ts-test", "$ts-test"], description: "Menjalankan seluruh tes dan mengirim output serta durasinya. Khusus pemilik bot." },
  { name: "purge", whatsapp: ["$purge"], description: "Menghapus semua file media biasa yang tersimpan langsung di folder Media. Folder dan subfolder tetap ada. Khusus pemilik bot." },
  { name: "toggle", whatsapp: ["!<command> on|off", "$toggle <command> on|off (pemilik)"], description: "Mengaktifkan atau menonaktifkan command. Admin memakai !; pemilik dapat memakai $toggle." , example: "!pin off" },
  { name: "POWERSHELL", aliases: ["powershell"], whatsapp: ["POWERSHELL: {perintah}"], description: "Menjalankan perintah pada sesi PowerShell baru, lalu mengirim hasilnya. Khusus pemilik bot.", example: "POWERSHELL: {Get-Date}" },
  { name: "#git", whatsapp: ["#git"], description: "Meninjau perubahan repo, lalu meminta pesan commit sebelum membuat commit dan push. Khusus pemilik; dapat dipakai di chat mana pun." },
  { name: "bc", aliases: ["broadcast"], whatsapp: ["$bc <pesan>", "$bc (balas pesanmu)"], description: "Mengirim pesan atau meneruskan pesan balasan ke grup yang tercantum di ALLOWED_GROUPS. Khusus pemilik dan hanya di chat pribadi." },
  { name: "$SHELL", aliases: ["shell"], whatsapp: ["$SHELL -E pause|resume|secret", "$SHELL -E SetQuota <angka>"], description: "Perintah pemilik untuk jeda bot, kuota, dan foto secret. Secret meminta PIN tambahan.", example: "$SHELL -E pause" },
  { name: "cara-pakai", aliases: ["cara_pakai", "help"], whatsapp: ["{{p}}cara-pakai <command>"], description: "Menampilkan cara kerja dan format pemakaian command lain.", example: "{{p}}cara_pakai pin" },
  { name: "jarvis", whatsapp: ["kirim pesan: jarvis"], description: "Membalas sapaan dan menampilkan menu jika pesan hanya berisi jarvis." },
];

const BY_NAME = new Map<string, HelpEntry>();
for (const entry of ENTRIES) {
  BY_NAME.set(entry.name.toLowerCase(), entry);
  for (const alias of entry.aliases ?? []) BY_NAME.set(alias.toLowerCase(), entry);
}

function commandHelpNames(): string[] {
  return ENTRIES.map((entry) => entry.name);
}

export function formatCommandHelp(
  input: string,
  commandPrefix = ".",
): string {
  const target = input.trim().split(/\s+/, 1)[0] ?? "";
  const name = target.replace(/^[/.$!]+/, "").replace(/@[A-Za-z0-9_]+$/, "").toLowerCase();
  if (!name) {
    const usage = `${commandPrefix}cara-pakai <command>`;
    const examples = commandHelpNames().join(", ");
    return `Cara pakai: ${usage}\nCommand yang tersedia: ${examples}`;
  }

  const entry = BY_NAME.get(name);
  if (!entry) return `Cara pakai command "${name}" belum tersedia.`;
  const usages = entry.whatsapp.map((usage) => usage.replaceAll("{{p}}", commandPrefix));
  const lines = [
    `Command: ${entry.name}`,
    `Cara pakai: ${usages[0]}`,
    ...usages.slice(1).map((usage) => `Cara lain: ${usage}`),
    `Cara kerja: ${entry.description}`,
  ];
  if (entry.example) lines.push(`Contoh: ${entry.example.replaceAll("{{p}}", commandPrefix)}`);
  if (["fb", "ig", "dl"].includes(entry.name)) {
    lines.push(`Video Facebook/Instagram: maksimal 720p, atau 1080p dengan -hd. Contoh: ${commandPrefix}${entry.name} -hd <tautan>. Bisa juga membalas tautan. Resolusi sumber tidak diperbesar.`);
  }
  return lines.join("\n");
}
