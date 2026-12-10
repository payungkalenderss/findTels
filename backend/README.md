# findTels Backend

Backend API sederhana (Node.js + Express) dengan penyimpanan data JSON untuk aplikasi root repo (`/`).

## Menjalankan

1. Install dependensi (sekali saja):
   ```bash
   cd backend
   npm install
   ```
2. Jalankan server:
   ```bash
   npm start
   ```
3. Buka aplikasi:
   - Frontend: http://localhost:3000
   - Health check API: http://localhost:3000/api/health

Server juga melayani file statis dari folder root repo (`/`). Aset `img-placeholder.svg` dipakai sebagai fallback foto lokal (tanpa ketergantungan layanan placeholder eksternal), dan `/favicon.ico` sengaja dibalas `204` agar tidak menghasilkan 404 di console browser.

## Data
Data disimpan di `backend/data/db.json`:
- `users` (akun)
- `sessions` (token login)
- `items` (laporan barang hilang/dikembalikan, setara `daftarBarang`)
- `notifications` (notifikasi, setara `findTels_notifications`)
- `claims` (klaim barang + percakapan verifikasi antar pengklaim, pelapor, dan admin)

Akun demo bawaan (dibuat otomatis saat server pertama kali dijalankan, password tidak pernah ditimpa):

| Hak akses (`roleKey`) | Username / Email | Password | Keterangan |
| --- | --- | --- | --- |
| `admin` | `admin@findtels.id` | `admin123` | Akses penuh dashboard admin |
| `user` | `user@findtels.id` | `user123` | Hak pengguna biasa (tanpa dashboard admin) |

Kredensial ini juga ditampilkan di halaman `login.html` pada bagian **Login manual / admin â†’ Akun demo & hak akses**, lengkap dengan tombol **Isi otomatis**. Field `roleKey` pada objek user dikirim backend ke frontend supaya penanda hak (Admin/User) konsisten.

## Login Google asli
Halaman `login.html` memakai **Google Identity Services**. Alurnya dibuat tanpa mengetik apa pun:

1. Pengguna mencentang pernyataan persetujuan privasi.
2. Setelah dicentang, **[Google One Tap](https://developers.google.com/identity/gsi/web/guides/features)** otomatis dipanggil (`google.accounts.id.prompt()`), sehingga daftar **akun Google yang sudah aktif di perangkat langsung muncul** â€” pengguna cukup mengetuk akunnya sendiri. Tidak ada email/password yang perlu diketik.
3. Jika jendela akun tertutup atau diblokir browser, tersedia tombol **â€œTampilkan akun Google lagiâ€** dan tombol resmi **â€œContinue with Googleâ€** sebagai cadangan. Keduanya membuka pemilih akun Google, bukan formulir manual.

Backend memverifikasi ID token Google ke `https://oauth2.googleapis.com/tokeninfo` dan memeriksa `aud`, `iss`, `exp`, serta `email_verified`; token tidak dipercaya begitu saja dari browser. Jika pengguna menutup/menolak popup Google, tidak ada token/session yang dibuat dan pengguna tetap di halaman login.

Logo yang dipakai di halaman login: `img/logo-telesandi.png` (logo SMK Telekomunikasi Telesandi Bekasi, latar transparan).

Aktifkan dengan membuat **OAuth client ID** di Google Cloud Console:

1. Buka **Google Cloud Console â†’ APIs & Services â†’ Credentials**.
2. Create Credentials â†’ **OAuth client ID** â†’ **Web application**.
3. Isi **Authorized JavaScript origins** dengan alamat aplikasi, misalnya `http://localhost:3000` (tambahkan juga origin produksi saat sudah online).
4. Salin Client ID, lalu buat file `backend/.env`:
   ```env
   GOOGLE_CLIENT_ID=xxxxxxxx.apps.googleusercontent.com
   ```
   Contoh tersedia di `backend/.env.example`.
5. Jalankan ulang backend. Cek konfigurasi di `http://localhost:3000/api/auth/google/config`.

Jika `GOOGLE_CLIENT_ID` belum diisi, halaman login menampilkan pemberitahuan dan membuka login manual/admin sebagai fallback. Login manual juga tetap mewajibkan centang persetujuan.

## Endpoint utama
- `POST /api/auth/register` - daftar akun `{ name, email, role, password }`
- `POST /api/auth/login` - login `{ email, password }` -> `{ token, user }`
- `GET /api/auth/google/config` - status konfigurasi Google `{ enabled, clientId }`
- `POST /api/auth/google` - login Google `{ credential, consent: true }` -> `{ token, user }`
- `POST /api/auth/logout` - logout (Bearer token)
- `GET /api/auth/me` - data user login
- `PUT /api/auth/me` - update profil `{ name, role, photo }`
- `GET /api/items` - daftar barang (`?status=open|returned&q=...&category=...&includeDeleted=true`)
- `POST /api/items` - buat laporan barang hilang
- `GET /api/items/:id` - detail barang
- `PUT /api/items/:id` - update status/hapus soft (`{ status: "returned"|"open", deleted: true|false }`)
- `DELETE /api/items/:id` - hapus permanen
- `POST /api/items/:id/claim` - ajukan klaim (wajib login, tidak bisa klaim laporan sendiri)
- `GET /api/notifications` - daftar notifikasi (pengunjung tanpa login hanya melihat pengumuman global)
- `GET /api/notifications/unread-count` - jumlah notifikasi belum dibaca untuk badge
- `GET /api/notifications/stream` - Server-Sent Events untuk notifikasi & perubahan jumlah badge secara real time
- `PUT /api/notifications/:id/read` - tandai satu notifikasi dibaca
- `PUT /api/notifications/read-all` - tandai semua dibaca

## Klaim & percakapan
Klaim adalah percakapan dua arah antara **pengklaim** dan **pemilik laporan**. Laporan lama tanpa pemilik ditangani admin. Semua endpoint wajib Bearer token:
- `GET /api/claims` - daftar percakapan milik pengguna (admin melihat semua), lengkap dengan `unread`
- `GET /api/claims/:id` - detail percakapan + seluruh pesan
- `POST /api/claims/:id/messages` - kirim pesan `{ text }` (otomatis membuat notifikasi `claim_message`)
- `PUT /api/claims/:id/read` - tandai percakapan sudah dibaca
- `PUT /api/claims/:id/status` - pemilik laporan/admin memutuskan klaim `{ status: "approved"|"rejected", note }`; status `approved` otomatis menandai barang `returned`

Aturan final alur klaim:
- Klaim hanya bisa diajukan oleh pengguna yang sudah login, terhadap laporan yang masih aktif, dan bukan laporan miliknya sendiri. Satu pengguna hanya boleh punya satu klaim `pending` per barang.
- Pengklaim dan pemilik laporan bisa saling mengirim pesan selama klaim masih `pending`. Pesan baru otomatis membuat notifikasi `claim_message` dan menaikkan `unread` pihak lawan bicara.
- Setelah status `approved`/`rejected`, percakapan ditutup: pesan baru ditolak backend (400) dan composer di `chat.html` dinonaktifkan. Pesan sistem otomatis dicatat di percakapan.
- Pihak yang memutuskan klaim tidak menerima notifikasi untuk aksinya sendiri; pengklaim tetap menerima notifikasi `claim_approved`/`claim_rejected` beserta `claimId`.
- Admin bisa membuka dan membalas semua percakapan, termasuk klaim lama pada laporan tanpa pemilik.

Notifikasi klaim menyertakan `claimId` sehingga saat diklik langsung membuka `chat.html?claim=<id>`. Halaman `chat.html` menampilkan daftar percakapan, badge belum dibaca, serta tombol Setujui/Tolak untuk pemilik laporan. Seluruh perubahan klaim (pengajuan, pesan, baca, keputusan, buka kembali) juga disiarkan sebagai event `claims`, sehingga daftar Percakapan dan badge **Pesan & Klaim** di beranda/sidebar langsung terbarui tanpa reload (polling 4,5 detik tetap sebagai cadangan).

## Notifikasi real time & badge lonceng
`notif-badge.js` membuka koneksi SSE ke `/api/notifications/stream?token=<token>` (token juga tetap bisa dikirim lewat header `Authorization` untuk endpoint lain). Saat **laporan barang baru dikirim lewat form upload**, server langsung membuat notifikasi untuk pelapor **dan semua admin**, lalu mengirim event `items` agar beranda, halaman cari, dan dashboard admin memperbarui daftar tanpa reload. Pengajuan klaim, pesan balasan, persetujuan/penolakan, dan pengumuman admin juga mengirim event `notification` disertai jumlah terbaru. Ikon lonceng di semua halaman yang sudah login menampilkan angka tersebut (contoh: `1`) tanpa perlu reload; saat notifikasi dibaca, angka hilang otomatis. Bila `EventSource` tidak tersedia atau koneksi terputus sebelum pertama kali terhubung, client memakai polling `/api/notifications/unread-count` sebagai fallback.

## Endpoint admin (khusus admin)
Semua endpoint di bawah wajib memakai Bearer token akun admin. Akun demo `admin@findtels.id` otomatis admin; admin juga bisa ditambahkan lewat dashboard.
- `GET /api/admin/stats` - ringkasan jumlah pengguna, laporan, klaim, notifikasi
- `GET /api/admin/users?q=...` - daftar pengguna + statistik laporan
- `PUT /api/admin/users/:id` - ubah `{ name, role, roleKey, isAdmin }` (`roleKey`: `admin` atau `user`)
- `DELETE /api/admin/users/:id` - hapus akun (laporan dipindah ke sampah)
- `GET /api/admin/items?status=&q=&includeDeleted=` - semua laporan
- `DELETE /api/admin/items/:id` - hapus laporan permanen
- `GET /api/admin/claims` - daftar klaim beserta barang & pengklaim
- `PUT /api/admin/claims/:id` - review klaim `{ status: "approved"|"rejected"|"pending", note }`
- `POST /api/admin/broadcast` - kirim pengumuman global `{ title, message }`

Dashboard admin tersedia di `/admin.html` dan juga bisa dibuka dari halaman Profil (panel admin / menu titik tiga).

## Verifikasi foto otomatis (anti laporan palsu)
Halaman `upload.html` memakai `photo-guard.js` untuk menganalisis foto langsung di browser secara real-time:
- resolusi minimum, ukuran file, ketajaman (Laplacian variance), pencahayaan, variasi warna, dan heuristik tangkapan layar/gambar internet;
- foto yang janggal **diblokir** dan tombol kirim dinonaktifkan, disertai peringatan keras;
- foto yang meragukan memunculkan peringatan yang harus dikonfirmasi sebelum laporan dikirim.

Backend juga memvalidasi ulang foto pada `POST /api/items` dan `PUT /api/items/:id`:
- harus data URL gambar yang valid (JPG/PNG/GIF/WebP), maksimal 8 MB, resolusi minimal 200x200;
- foto yang sama tidak boleh dipakai di dua laporan aktif (dicek lewat hash SHA-256);
- metadata `imageHash`, `imageWidth`, `imageHeight`, `imageMime` disimpan pada laporan.

## Catatan integrasi
Frontend memakai helper `api.js` di root repo (objek `TelsApi`) untuk memanggil API di atas dan menyimpan token login (`Authorization: Bearer <token>`). Data utama kini tersimpan di backend, bukan hanya `localStorage`.
