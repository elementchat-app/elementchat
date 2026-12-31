// Semua yang paling sering diubah ada di sini.
export const ALAMAT = 'https://elementchat.my.id'; // ganti kalau sudah punya domain
export const REPO = 'elementchat-app/elementchat';
export const GITHUB = `https://github.com/${REPO}`;
export const UNDUH = `${GITHUB}/releases/latest/download/ElementChat-setup.exe`; // langsung mengunduh versi terbaru
export const DAFTAR = 'https://api.elementchat.my.id/daftar';

// kode, nama, warna terang, warna utama
export const ELEMEN = [
  ['pyro', 'Pyro', '#ffb27a', '#e0482c'],
  ['hydro', 'Hydro', '#7fd4ff', '#1f7fe0'],
  ['anemo', 'Anemo', '#9ff5d9', '#2fb394'],
  ['electro', 'Electro', '#e2b6ff', '#9a4fe0'],
  ['dendro', 'Dendro', '#c4f27a', '#5aa62c'],
  ['cryo', 'Cryo', '#8ff3ff', '#3f78c4'],
  ['geo', 'Geo', '#ffdf8a', '#d09a2c'],
];
export const cariElemen = (k) => ELEMEN.find((e) => e[0] === k) || ELEMEN[5];

// chat contoh di bagian atas: nama, status, isi
export const CHAT = [
  ['Furina', 'viewer', 'halo bang!'],
  ['Zhongli', 'follower', 'gacha Anastasya gak nih'],
  ['Mavuika', 'friend', '!play kaze no uta'],
  ['Anastasya', 'sub', 'primo gua tinggal 160 😭'],
  ['Nahida', 'mod', 'jangan lupa minum ya'],
  ['Furina', 'viewer', 'pity berapa bang?'],
  ['Zhongli', 'follower', 'mantap bang 🔥'],
  ['Mavuika', 'friend', 'bang, tim abyss-nya siapa aja?'],
  ['Anastasya', 'sub', 'akhirnya live juga'],
  ['Nahida', 'mod', 'spill build dong'],
];

export const FITUR = [
  ['Ganti tema pas lagi live', 'Coba dulu di pratinjau dengan chat aslimu. Penonton baru melihatnya setelah kamu klik Update di OBS.'],
  ['Border avatar menurut status', 'Follower, teman, subscriber, moderator, dan fans club masing-masing punya bingkai sendiri.'],
  ['Leaderboard tap tap', 'Lima penonton yang paling rajin tap tap, dihitung langsung selama live.'],
  ['Request lagu', 'Penonton ketik !play judul lagu, lalu judul lengkap dan gambarnya dari YouTube tampil di antrean. Lagi sepi request? Playlist-mu yang jalan. Judul atau penyanyi tertentu bisa di-blacklist.'],
  ['Antrean review akun', 'UID yang dikirim penonton di chat terkumpul sendiri. Tinggal klik salin, dan penonton melihat giliran siapa sekarang.'],
  ['Suara dan font sendiri', 'Pasang audio untuk gift, follow, atau tap tap, dan pilih font dari Google Fonts atau PC-mu.'],
  ['Indonesia dan Inggris', 'Dashboard dan overlay punya pilihan bahasa sendiri-sendiri.'],
  ['Siap sebelum OBS dibuka', 'Bisa menyala sendiri bersama Windows, diam di dekat jam. Kamu tinggal buka OBS dan live.'],
  ['Update sendiri', 'Kalau ada versi baru, aplikasinya memberi tahu. Kamu yang menentukan kapan dipasang.'],
];

export const TANYA = [
  ['Apakah benar-benar gratis?', 'Ya. Tidak ada versi berbayar dan tidak ada iklan.'],
  ['Apakah akun TikTok-ku aman?', 'ElementChat tidak meminta password dan tidak masuk ke akunmu. Yang dibaca hanya chat, gift, dan angka yang memang tampil di live-mu.'],
  ['Data apa yang dikirim aplikasinya?', 'Satu nomor acak, supaya kami tahu berapa aplikasi yang sedang menyala. Itu bisa dimatikan. Username, nama, foto, status live, jumlah penonton, dan elemenmu hanya dikirim kalau kamu menyalakan "Tampilkan saya di daftar ini". Judul lagu yang di-request penonton dicari di YouTube.'],
  ['Bisa untuk YouTube, Mac, atau HP?', 'Belum. Sekarang baru TikTok, dan aplikasinya baru untuk Windows 64-bit.'],
  ['Kenapa chat-nya tiba-tiba berhenti?', 'TikTok tidak menyediakan cara resmi untuk membaca chat live. Kalau mereka mengubah sistemnya, chat bisa berhenti masuk sampai ElementChat diperbarui. Pastikan kamu memakai versi terbaru.'],
  ['Overlay-nya kosong di OBS, kenapa?', 'Cek apakah ElementChat masih menyala di dekat jam, dan OBS-mu versi 31 ke atas. Lalu klik kanan source-nya, pilih Properties, dan klik Refresh cache of current page.'],
];
