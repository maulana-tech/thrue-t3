- **Jalur masuk:** Try it without a T3N wallet, akun email sementara inboxes.com (`thrueqa20261223b@getmule.com`)

## Ringkasan

Pembuatan akun via email berhasil sesudah perbaikan Privy. Email sementara diterima, kode verifikasi masuk, dan aplikasi terbuka sebagai akun trial dengan DID `did:t3n:ff60be…9410`. Banner trial menyatakan Thrue-T3 membayar panggilan melalui agent-nya sendiri, dan data belum berada di bawah akun pengguna sendiri sampai pindah ke wallet T3N.

Dari 15 area yang diuji: 9 lolos, 3 lolos dengan bug, 2 sebagian, 1 terkunci sebagai batas jalur trial.

## Hasil per fitur

| Fitur         | Status                           | Catatan                                                                                                                                                                                                                                                                                                                           |
| ------------- | -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Overview      | Lolos dengan bug                 | Awalnya 0 nilai teredaksi, 0 menunggu, 0 temuan. Sesudah semua pengujian tampil 3 / 0 / 2, padahal total nilai tersembunyi 13 (bug B1). Tidak ada panel izin dan tidak ada angka kredit atau saldo di mana pun.                                                                                                                   |
| Chat          | Lolos dengan bug                 | Jenis General menyembunyikan email, IBAN, dan telepon sebagai `[EMAIL_1]`, `[IBAN_1]`, `[PHONE_1]`; nominal EUR 5,000 tidak disembunyikan. Jenis Invoice ikut menyembunyikan nominal sebagai `[AMOUNT_3]`. Jawaban model memulihkan nilai asli persis, audit id dan durasi tampil. Bug B2 dan B3.                                 |
| Quick task    | Lolos                            | Template Summarise menyembunyikan IBAN, email, dan telepon; nominal dipertahankan sesuai desain; nama "Sari Contoh" tidak disembunyikan; nilai dipulihkan di jawaban.                                                                                                                                                             |
| Documents     | Lolos dengan bug UX              | Dokumen contoh "QA sample note 2026-12-23" (208 byte) tersimpan tersegel. "Ask about it in chat" mengisi teks dokumen penuh ke kotak chat; model menjawab benar kata sandi contoh, email kontak, dan tanggal perpanjangan, dengan email dan telepon tersembunyi di perjalanan. Bug B3.                                            |
| Hidden words  | Lolos                            | Kata "PT Contoh Maju" ditambahkan, kedua varian huruf teredaksi sebagai `[NAME_1]` dan `[NAME_2]`, tersimpan sebagai versi 1. Di Chat tersembunyi sebagai `[CUSTOM_1]` dan dipulihkan di jawaban.                                                                                                                                 |
| Scan code     | Sebagian gagal                   | Tidak ada contoh bawaan di build ini, hanya tab paste dan repository. Kode buatan dengan kunci `sk-example` fiktif, email, dan kata tersembunyi menghasilkan 2 temuan: API key (Critical, baris 2) dan Custom term (Medium, baris 4). Email di baris 3 dan pola pembayaran tidak terflag meski pilihan Everything aktif (bug B4). |
| Payments      | Lolos                            | Keputusan saja, tidak ada uang bergerak. Sebelum ada aturan, pembayaran 5 USDC ditolak dengan pesan "Denied. There is no policy yet, so every payment is refused." Sesudah aturan v1, 5 USDC otomatis diizinkan, 50 USDC masuk antrean lalu disetujui, 60 USDC masuk antrean lalu ditolak lewat dialog konfirmasi.                |
| Payroll       | Sebagian                         | CSV 3 orang pertama ditolak: wallet tidak ada di allowlist dan `0x111…` ditandai masuk daftar sanksi. Sesudah wallet fiktif dimasukkan allowlist (aturan v2), run Januari 2027 berstatus Cleared, 3 orang, 9,00 USDC, 0 terbayar. Tombol Pay menggantung (bug B6).                                                                |
| Scheduled     | Lolos dengan bug UX              | Jadwal "QA test schedule" 5,00 USDC bulanan dibuat, dijeda, lalu dihapus dengan konfirmasi. Bug B9.                                                                                                                                                                                                                               |
| Invoices      | Lolos dengan bug                 | Invoice INV-202612-001 sebesar 12,50 USDC dibuat dengan pihak fiktif. Tautan publik https://thrue-seven.vercel.app/l/d0ad3cfdad menampilkan invoice yang benar di Base Sepolia testnet dengan alur hubungkan wallet untuk pembayar. Tidak dibayar. Bug B7.                                                                        |
| Payment links | Lolos dengan bug                 | Tautan 3,25 USDC yang bisa dipakai ulang dibuat di https://thrue-seven.vercel.app/l/92d4499825, halaman pembayar publik tampil benar di Base Sepolia. Tidak dibayar. Bug B7.                                                                                                                                                      |
| Payment rules | Lolos dengan bug                 | Aturan v1 dibuat, v2 menambah 3 wallet, perubahan batas tanya 10 ke 11 tersimpan sebagai v3, dikembalikan 11 ke 10 tersimpan sebagai v4. Ubah dan kembalikan sama-sama bertahan. Keadaan awal tanpa aturan tidak bisa dipulihkan karena tidak ada pilihan hapus aturan. Bug B5 dan B8.                                            |
| Identity      | Lolos                            | Profil fiktif tersimpan. Tautan bukti https://thrue-seven.vercel.app/id/051afb588d3d2cfd terbuka publik dengan keterangan "This proof is genuine", hanya klaim yang dinyatakan, berlaku sampai 23 Desember 2027, audit id tampil.                                                                                                 |
| Agents        | Terkunci                         | Batas jalur email, bukan bug. Pesan persis: "Locked. Authorising an agent needs your own wallet, so you can see and revoke exactly what you signed. This trial signs with Thrue's agent, so it cannot grant permissions for you." Tombol otorisasi nonaktif.                                                                      |
| Activity      | Privasi lolos, kelengkapan gagal | Baris hanya menampilkan waktu, aksi, hasil, dan jumlah temuan, tanpa teks pesan atau nilai. Namun simpan dokumen, hidden words, aturan, pembuatan invoice, tautan pembayaran, dan profil identitas tidak punya baris. Payroll hanya tampil sebagai "Payment request Allowed/Denied" yang generik. Bug B10.                        |

## Daftar bug

### B1. Penghitung Overview salah

Sesudah lima panggilan peredaksi dengan total 13 nilai tersembunyi, "VALUES REDACTED" hanya menampilkan 3, tampaknya hanya menghitung chat pertama. Penghitung temuan scan (2) dan menunggu (0) benar.

### B2. Positif palsu dan penomoran placeholder di Chat jenis Invoice

Pesan tanpa nomor telepon menyembunyikan `[PHONE_2]`. Penomoran placeholder juga berlanjut antar pesan dalam percakapan yang sama, misalnya `[IBAN_3]` dan `[EMAIL_3]`, bukan mulai ulang per pesan.

### B3. Kotak chat tidak kosong sesudah kirim

Sesudah pertanyaan dokumen dikirim, kotak chat masih menyimpan teks templat dokumen secara penuh.

### B4. Scan melewatkan temuan

Alamat email dan pola pembayaran tidak terflag pada pilihan "Everything / Personal data and secrets".

### B5. Tempel daftar allowlist rusak

Petunjuknya menyatakan menempel daftar menambah setiap baris, tetapi menempel empat baris menghasilkan satu entri menyatu: `cloud-hostingsari-contohbudi-contohdewi-contoh`. Menambah satu per satu bekerja.

### B6. Payroll Pay menggantung

Mengklik Pay menampilkan "Confirm the payment in your wallet…" selamanya tanpa prompt wallet apa pun, dan semua tombol Pay menjadi nonaktif. Hanya reload yang memulihkan; run tetap Cleared dengan 0 terbayar.

### B7. Daftar tidak segar sesudah buat

Sesudah pesan "Payment link created.", halaman masih menampilkan "OPEN LINKS 0 / No links yet" sampai reload. Dialog invoice juga tetap terbuka di atas daftar "0 invoices" yang basi sampai dialog ditutup.

### B8. Kepala Payment rules basi sesudah simpan

Toast menyatakan "Saved as version 3.", sementara kepala halaman masih membaca "Active policy Version 2 · Unsaved changes" sampai penyuntingan berikutnya.

### B9. Jadwal jauh tidak terlihat

Jadwal yang mulai Desember 2027 tidak terlihat pada rentang bawaan Desember 2026 dan tidak ditemukan pencarian, sampai tombol "Later" diklik 12 kali.

### B10. Label Activity mentah dan tidak konsisten

Label seperti `schedule_set` dan `schedule_delete` tampil dengan pil merah "Created" dan "Updated". Payroll tidak bisa dibedakan dari pembayaran tunggal.

### B11. Allowlist payroll hanya memeriksa wallet

Nama orang tidak diperiksa, padahal petunjuk aturannya menyebut nama penerima atau alamat wallet. Alamat dummy `0x111…1111` juga diperlakukan sebagai masuk daftar sanksi, yang akan mengejutkan penguji yang memakai alamat contoh.

## Jalur email tanpa wallet dibanding mode sample

Jalur email adalah akun sungguhan yang tersimpan. Dokumen, hidden words, versi aturan, run payroll, jadwal, invoice, tautan, dan bukti identitas tersimpan dan bertahan sesudah reload. Ada wallet tertanam Privy untuk menerima, dan halaman pembayar berjalan di Base Sepolia testnet.

Batasnya: trial dibayar agent Thrue sendiri, otorisasi Agents terkunci, Payroll Pay tidak bisa diselesaikan (B6), dan banner mengingatkan data belum di bawah akun pengguna sendiri sampai pindah ke wallet T3N.

Mode sample tidak menyimpan apa pun dan hanya cocok untuk mencoba redaksi. Semua yang bertahan dalam pengujian ini membutuhkan akun email.

## Data uji yang tertinggal di akun

- Satu dokumen contoh tersegel
- Satu hidden word "PT Contoh Maju"
- Aturan pembayaran versi 4, tanya di atas 10 USDC
- Payroll Januari 2027 berstatus Cleared, 0 terbayar
- Invoice INV-202612-001 dan tautan pembayaran 3,25 USDC, keduanya belum dibayar
- Profil identitas fiktif beserta tautan buktinya
- Jadwal uji sudah dijeda lalu dihapus

## Rekomendasi urutan perbaikan

1. B6, Payroll Pay menggantung, karena memblokir alur pembayaran gaji sepenuhnya.
2. B5, tempel allowlist, karena petunjuk antarmukanya menjanjikan perilaku yang tidak terjadi.
3. B1 dan B4, penghitung redaksi dan temuan scan yang terlewat, karena menyentuh janji utama produk.
4. B7 dan B8, daftar dan kepala halaman yang basi, karena membuat pengguna mengira aksinya gagal.
5. Sisanya, B2, B3, B9, B10, dan B11, sebagai perbaikan pengalaman dan kejelasan.
