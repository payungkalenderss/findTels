# findTels — Lost & Found SMK Telesandi

Aplikasi web **barang hilang & ditemukan** untuk lingkungan SMK Telekomunikasi Telesandi Bekasi.
Pengguna dapat melaporkan barang hilang, mencari barang temuan, mengajukan klaim, dan berkomunikasi
dengan pelapor. Admin mengelola laporan, pengguna, klaim, dan pengumuman lewat dashboard.

Dibuat sebagai proyek PKK: frontend tanpa framework (HTML/CSS/JS) + backend Node.js/Express dengan
penyimpanan JSON.

## Fitur

- **Autentikasi**: registrasi, login manual, dan login Google (Google Identity Services).
- **Laporan barang**: unggah laporan hilang/temuan lengkap dengan foto, kategori, dan lokasi.
- **Pencarian & filter** berdasarkan kata kunci, kategori, dan status.
- **Klaim barang** dengan percakapan dua arah antara pengklaim dan pelapor.
- **Notifikasi real time** (Server-Sent Events) + badge lonceng dan notifikasi browser.
- **Dashboard admin**: statistik, kelola pengguna, laporan, klaim, ekspor CSV, dan pengumuman.
- **Sampah/soft delete**, profil pengguna, mode gelap, dan validasi foto otomatis di browser.

## Struktur repo

```
.
├── index.html, *.html        # Halaman frontend (splash, login, home, cari, upload, chat, admin, ...)
├── *.css, *.js               # Gaya dan logika frontend (api.js, auth.js, ui.js, photo-guard.js, ...)
├── img/                      # Aset gambar
└── backend/
    ├── server.js             # API Express + penyajian file statis frontend
    ├── package.json
    └── .env.example          # Contoh konfigurasi (GOOGLE_CLIENT_ID)
```

## Menjalankan

1. Pasang dependensi backend (sekali saja):
   ```bash
   cd backend
   npm install
   ```
2. Jalankan server:
   ```bash
   npm start
   ```
3. Buka <http://localhost:3000>.

Backend sekaligus melayani file frontend, jadi tidak perlu server statis terpisah.

Data disimpan di `backend/data/db.json` (dibuat otomatis saat pertama kali dijalankan, tidak
di-commit ke repo).

### Akun demo

| Hak akses | Email | Password |
| --- | --- | --- |
| Admin | `admin@findtels.id` | `admin123` |
| User | `user@findtels.id` | `user123` |

### Login Google (opsional)

Salin `backend/.env.example` menjadi `backend/.env`, lalu isi `GOOGLE_CLIENT_ID` dari Google Cloud
Console (OAuth client tipe *Web application*, origin `http://localhost:3000`). Tanpa konfigurasi ini
aplikasi tetap berjalan dengan login manual.

## Teknologi

- Frontend: HTML, CSS, JavaScript (vanilla), Font Awesome, Google Fonts
- Backend: Node.js, Express, CORS
- Penyimpanan: berkas JSON lokal
