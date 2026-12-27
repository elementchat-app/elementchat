# ElementChat

Overlay chat live TikTok bertema elemen untuk OBS (versi 31 ke atas). Proyek penggemar, gratis, tidak berafiliasi dengan HoYoverse.

## Isi folder

- `engine/`: dashboard, overlay, dan mesin pembaca TikTok (JavaScript). Kalau mau mengubah tampilan, ubah di `engine/public/`.
- `src-tauri/`: aplikasi desktop (Rust/Tauri): jendela, ikon di dekat jam, update otomatis.
- `.github/workflows/bangun.yml`: membangun installer Windows di GitHub.

## Mencoba tanpa membangun aplikasi

`npm install` (sekali), lalu `npm start` dan buka http://localhost:3000. Tutup dulu aplikasi ElementChat, karena keduanya memakai port yang sama.

## Menyiapkan update otomatis (sekali saja)

1. Buat repo **Public** di GitHub, lalu unggah folder ini (paling gampang lewat GitHub Desktop).
2. Jalankan `npm install`, lalu `npm run siapkan -- namaakun/namarepo`, dan ikuti petunjuk yang muncul untuk menyimpan kuncinya di GitHub.
3. Cadangkan folder `ElementChat-kunci`. Kalau hilang, aplikasi yang sudah terpasang tidak bisa menerima update lagi.

## Merilis versi baru

`npm run rilis -- 0.9.1`. GitHub membangun installer, menaruhnya di Releases, dan aplikasi user menawarkan update waktu dibuka.
Tombol **Run workflow** di tab Actions hanya membangun untuk dites, tidak dikirim ke user.

## Daftar streamer (folder `pusat/`)

Server kecil di Cloudflare Workers. Dipasang sekali:

1. Buat akun di https://dash.cloudflare.com
2. Di terminal: `cd pusat`, `npm install`, lalu `npm run pasang`. Browser terbuka untuk login dan izin.
3. `npm run sandi`, lalu ketik sandi admin (minimal 12 karakter).
4. Alamat yang muncul di langkah 2 (`https://elementchat.....workers.dev`) ditulis di `engine/pusat.json`, lalu rilis versi baru.
5. Halaman persetujuan: alamat itu ditambah `/admin`.

Yang disimpan: nomor acak per aplikasi, dan (hanya kalau user menyalakan "Tampilkan saya") username, nama, foto, elemen, status live, serta jumlah penonton. Alamat IP tidak disimpan. Persetujuan berlaku untuk pasangan akun dan aplikasi, jadi orang lain yang mengetik username yang sama tetap harus disetujui lagi.

## Landing page (folder `situs/`)

React + Vite. Teks, fitur, dan tanya jawab ada di `situs/src/data.js`, bagian lainnya di `situs/src/bagian/`.

- Melihat di PC sambil mengubah: `npm run situs`, lalu buka alamat yang muncul (biasanya http://localhost:5173).
- Memasang: `npm run kirim -- "apa yang diubah"`. Kode terkirim ke GitHub, lalu Cloudflare membangun dan memasangnya sendiri. Perintah ini tidak merilis aplikasi.

Overlay di landing page dan halaman `/demo/` disalin dari `engine/public/` tiap situs dibangun. Nomor versi dan tombol download mengikuti rilis terbaru di GitHub.

Pengaturan di Cloudflare (Workers & Pages, proyek `elementchat-web`): Path `situs`, build command `npm run build`, deploy command `npx wrangler deploy`.
Kalau sudah punya domain: sambungkan di proyek itu (Settings, Domains & Routes), lalu ganti `ALAMAT` di `situs/src/data.js`.

## Data

Pengaturan dan audio ada di `%APPDATA%\id.elementchat.desktop\data`. Kalau ada masalah, cek `log.txt` di folder di atasnya.

## Mengubah tampilan saat sedang live

Link di OBS cukup dipasang sekali: `/overlay.html`. Overlay selalu mengikuti akun yang dikaitkan di dashboard, jadi link tetap sama walau ganti akun (link lama yang memuat `?u=` juga ikut). Ubah tampilan di dashboard, lalu klik **Update di OBS**; overlay yang terbuka berganti sendiri. Chat terakhir tetap ada, dan alert yang sedang tampil diselesaikan dulu.
Tampilan disimpan di `data/config.json`. Folder `data/` jangan dihapus saat memperbarui aplikasi.
Tampilan yang tersimpan mengalahkan parameter di link. Untuk link dengan akun dan tampilan sendiri, tulis lengkap dan tambahkan `&kunci=1`, misalnya `/overlay.html?u=username&style=pyro&kunci=1`.

## Parameter link overlay

| Parameter | Isi | Bawaan |
|---|---|---|
| `u` | username TikTok (tanpa @) | wajib |
| `style` | cryo, pyro, hydro, electro, dendro, anemo, geo | cryo |
| `max` | jumlah pesan yang tampil | 8 |
| `hide` | detik sebelum pesan hilang (0 = tidak hilang) | 0 |
| `side` | left / right | left |
| `scale` | ukuran (0.85, 1, 1.2, 1.4) | 1 |
| `gift`, `join`, `follow`, `share` | isi `0` untuk menyembunyikan | tampil |
| `jt` | teks setelah nama penonton yang masuk | join |
| `demo` | `1` = pesan contoh | - |

## Overlay alert (`/gift.html` dan `/follow.html`)

`/gift.html` hanya gift, `/follow.html` untuk follow, subscribe, share, dan tap tap. Link lama `/alert.html` tetap jalan dan menampilkan dua-duanya, jadi jangan dipasang bersamaan.
Alert tampil satu per satu (antre) dengan animasi Wish dan suara.

| Parameter | Isi | Bawaan |
|---|---|---|
| `min` | gift dengan total koin >= min jadi alert | 10 |
| `r4`, `r5` | batas koin bintang 4 dan bintang 5 | 100, 1000 |
| `dur` | detik per alert | 5 |
| `follow`, `sub`, `like` (tap tap layar) | isi `0` untuk mematikan | aktif |
| `share` | isi `1` untuk menyalakan | mati |
| `sound`, `vol` | suara (0 = mati), volume 0-100 | 1, 60 |
| `atpl` | template alert gift: wish, banner, pop | wish |
| `ftpl` | template follow, subscribe, share, kelipatan tap: lencana, banner, ringkas | lencana |
| `frame`, `fans` | border avatar pemberi gift (sama seperti di chat) | aktif, 10,20 |

Di link chat, `gmax` (diisi otomatis oleh dashboard) membuat gift yang sudah jadi alert tidak tampil dobel di chat.
Kalau suara alert tidak terdengar di OBS, centang **Control audio via OBS** di properti Browser Source lalu atur di Audio Mixer.

## Status di pojok kiri atas overlay

- Kuning **Menyambung**: sedang mencari live.
- Hijau **Tersambung**: chat sudah masuk (hilang sendiri setelah 4 detik).
- Merah **Belum live / Username tidak ditemukan / Diblokir sementara**: server mencoba lagi otomatis (5 dtk, 15 dtk, 30 dtk, lalu tiap 60 dtk).

## Overlay lain

- `/leaderboard.html`: leaderboard tap tap. Parameter `n` (3-10), `judul`, `bg`, `scale`.
- `/viewers.html`: jumlah penonton. Parameter `vt` (pil, kartu, polos), `isi` (now, total), `bg`, `scale`.
- Alert kelipatan tap tap: `tapn` (0 = mati) dan `snd` (nama file audio, pisahkan dengan `|`). Audio yang diunggah lewat dashboard disimpan di `data/sounds/`.
- Font chat: `fn` (nama) dan `ft` (komentar), nama font Google Fonts atau font yang terpasang di PC.

## Simulasi

Panel **Simulasi** ada di bawah pratinjau tiap menu. Kalau "Kirim juga ke OBS" dicentang, event contohnya ikut tampil di overlay yang terbuka di OBS (`POST /api/simulate`, hanya diterima dari komputer yang sama). Tes semua overlay sekaligus ada di menu Pasang di OBS.

