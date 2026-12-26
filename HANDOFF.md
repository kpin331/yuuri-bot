# HANDOFF

Catatan untuk sesi agent berikutnya. Baca ini dulu sebelum mengubah kode.

## Status repo saat ini

- Branch: `main`
- Commit terakhir: `585a2b1 feat(wa): accept shorthand rupiah amounts and bank semua`
- Typecheck, build, dan seluruh tes (`npm test`) lolos.
- `.env` (tidak ikut git): `EVERYONE=false`, `GREETING_CARD_DESIGN=3`.

## Fitur yang sudah selesai

1. Kartu sambutan dan perpisahan anggota grup.
   - File: `src/platform/whatsapp/group-card.ts`, `src/platform/whatsapp/group-participants.ts`.
   - Tiga desain: `1` Kartu Undangan, `2` Lampion Malam, `3` Sorak Warna. Bawaan `3` lewat `GREETING_CARD_DESIGN`.
   - Caption persis:
     - datang: `selamat datang,@<token>! semoga kamu betah disini ^^`
     - pulang: `bye-bye @<token>, semoga harimu menyenangkan diluar sana :)`
2. Pesan mulai Wordle menampilkan `Ketik .nyerah untuk lihat jawaban.`
3. Nominal singkatan Rupiah di kasino dan bank: `100K`, `100rb`, `100 ribu`, `1,5jt`, `2 juta`, `2M`, `1T`, dan seterusnya.
   - Parser: `parseMoneyAmount` di `src/lib/economy.ts`.
   - Dipakai di `src/lib/casino.ts` dan `src/platform/whatsapp/commands/economy.ts`.
4. `.bank deposit semua` dan `.bank tarik semua` mentransfer seluruh saldo sumber.

## Rencana berikutnya (belum dikerjakan): kartu profil untuk `.userinfo`

Tujuan: `.userinfo` mengirim kartu gambar profil/info pengguna seperti ID card, bukan sekadar foto profil dengan caption teks. Ini BUKAN kartu sambutan/perpisahan.

Kondisi sekarang: `src/platform/whatsapp/commands/userinfo.ts` menyusun teks laporan (`*Profil*`, `*Kuota*`, `*Aktivitas*`), lalu mencoba mengirim foto profil dengan caption teks itu. Jika foto tidak ada, jatuh ke teks biasa.

Rencana implementasi:

1. Pisahkan helper gambar yang bisa dipakai ulang dari `group-card.ts` menjadi modul bersama, misalnya `src/platform/whatsapp/card.ts`:
   - `loadFont`, `drawText`, `fitText`, `cleanName`, `initialOf`, `photoDataUrl`, `avatarSvg`, `svgDocument`.
   - `group-card.ts` mengimpor helper tersebut tanpa mengubah perilakunya.
2. Buat `src/platform/whatsapp/profile-card.ts` dengan fungsi `renderProfileCard(data)`:
   - Data: `name`, `phone` atau LID, `role` (pemilik/admin/anggota), `group` (opsional), `quota` (teks), `stats` (pesan, hari aktif, jumlah perintah, perintah teratas, pertama dan terakhir terlihat), `photo` (Buffer atau null).
   - Tidak ada angka yang dikarang. Jika data tidak ada, tampilkan `-` atau `Belum ada data`.
   - Gaya ikut desain terpilih (bawaan Sorak Warna: krem `#FFF4E2`, kobalt `#1E3FB0`, marigold `#FFB84D`), dengan foto bulat atau avatar inisial.
   - Keluaran JPEG 1200x675 lewat sharp, sama seperti `renderGroupCard`.
3. Ubah `src/platform/whatsapp/commands/userinfo.ts`:
   - Kumpulkan data laporan, panggil `renderProfileCard`.
   - Kirim gambar dengan caption pendek atau teks laporan. Pertahankan fallback ke teks murni jika render atau unggah gagal.
   - Jangan panggil fetch foto dua kali. Ambil foto sekali, teruskan Buffer ke renderer.
4. Perbarui tes `tests/wa-userinfo.test.ts`:
   - Kasus ada foto: gambar JPEG 1200x675 terkirim, caption tetap memuat `*Profil*`.
   - Kasus foto tidak ada: tetap mengirim kartu dengan avatar inisial atau fallback teks.
   - Tambah `tests/profile-card.test.ts` untuk render akun dengan data lengkap dan data kosong.
5. Jalankan `npm run typecheck`, `npm test`, `npm run build`. Commit dan push mengikuti aturan `AGENTS.md`.

## Kesepakatan kerja

- Ikuti `AGENTS.md`: baca kode dulu, rencanakan, verifikasi, commit dan push.
- Mode antislop: `during` (preferensi global). Tanpa em dash, kontras WCAG AA, tanpa buzzword.
- Jangan pernah menulis rahasia ke laporan atau commit. `.env` tetap gitignored.
- Perintah verifikasi:
  - `npm run typecheck`
  - `npm test`
  - `npm run build`
- Tes fokus:

  ```
  node --import tsx --test tests/wa-userinfo.test.ts tests/group-card.test.ts tests/group-participants.test.ts
  ```

## Jebakan yang sudah ketemu

- `opentype.js` di ESM harus diimpor default: `import opentype from "opentype.js"`. Named import `parse` gagal.
- `parseMoneyAmount` hanya menganggap koma sebagai desimal jika ada satuan. Tanpa satuan, `100.000` adalah ribuan.
- `transferBank` menolak nominal di bawah `MIN_TRANSACTION` (Rp1.000). `semua` mengikuti batas yang sama.
- Dedupe kartu grup memakai kunci `grup:jenis:ids` selama 10 detik.
- Test file memakai Node test runner dengan `node --import tsx --test`.
