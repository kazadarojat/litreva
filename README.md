<img width="1672" height="941" alt="image" src="https://github.com/user-attachments/assets/fd1dfee4-1b66-4521-98c8-473d31c34c0c" />

# Menggunakan Litreva

[Buka Litreva di GitHub Pages](https://kazadarojat.github.io/litreva/). Edisi web memakai antarmuka yang sama dengan aplikasi lokal. Proyek, rancangan, dan draf disimpan di browser. Cadangan JSON atau Markdown tanpa lampiran PDF dapat dipindahkan antar edisi.

## Menjalankan Litreva lengkap

### Aplikasi Windows

Ekstrak paket **Litreva Desktop Windows x64**, lalu buka `Litreva.exe`. Paket menyertakan Python, antarmuka, dan pustaka pengolah dokumen. Litreva membuka jendela aplikasi dengan Microsoft Edge atau Google Chrome dan menjalankan layanan lokal secara otomatis. Menutup jendela aplikasi menghentikan layanan. Jika Edge atau Chrome tidak ditemukan, Litreva membuka browser bawaan dan menyediakan tombol untuk menghentikan layanan.

Aplikasi baru menyimpan proyek di `%LOCALAPPDATA%\Litreva\data`. Untuk memakai ruang kerja lama pada komputer yang sama, jalankan `Litreva.exe --data-dir "C:\path\ke\data"` dengan folder yang berisi `workspace.sqlite`, atau tempatkan `Litreva.ini` di samping executable dengan isi berikut.

```ini
[workspace]
data_directory=C:\path\ke\data
```

Untuk memakai browser pada alamat tetap, gunakan pintasan manual **Litreva di Browser**. Skrip `start-browser.ps1` membuka `http://127.0.0.1:8765` setelah menjalankan executable bernama `LitrevaBrowser.exe` yang ditempatkan di folder yang sama.

Penyedia AI, Scopus, dan login ORCID memerlukan kredensial layanan masing-masing. Login ORCID di aplikasi Windows dapat menggunakan callback HTTPS `127.0.0.1` yang terdaftar dan sertifikat yang dibuat oleh `start-orcid.ps1`.

Untuk membangun ulang di Windows, instal dependensi `python -m pip install -r requirements.txt pyinstaller` pada lingkungan build, lalu jalankan `pwsh -File build-windows.ps1`. Python diperlukan saat membangun paket.

### Menjalankan dari source

Unduh source melalui **Code → Download ZIP** di GitHub dan ekstrak, atau jalankan `git clone https://github.com/kazadarojat/litreva.git`. GitHub Pages menyediakan alat menulis lokal di browser. Jalankan server Python untuk pencarian ilmiah, pengelolaan PDF, integrasi AI, dan login ORCID.

Jalankan `python build-pages.py` setelah mengubah frontend di `static/` atau penyimpanan browser di `pages/browser-api.js`, lalu commit hasilnya di `docs/`.

Vercel menerbitkan folder `docs/` yang sama melalui `vercel.json`. Atur Root Directory proyek Vercel ke root repo. Untuk melihat Overview proyek lokal di edisi web, ekspor cadangan proyek tanpa lampiran PDF dari Overview lalu impor di Home edisi web.

Klik dua kali **Mulai Litreva.cmd** pada Windows. Aplikasi membuka **http://127.0.0.1:8765** di browser. Siapkan Python 3.11+; peluncur membuat .venv lokal dan memasang dependensi bila diperlukan. Login ORCID lewat `start-orcid.ps1` memerlukan PowerShell 7 dan .venv tersebut. Pada macOS/Linux, instal requirements.txt dalam virtual environment Python lalu jalankan `python server.py --open`.

## Review pertama

1. Di **Home**, buka proyek dari daftar atau pilih **Proyek baru**. Setelah proyek dibuka, **Overview** menampilkan progres dan milestone proyek itu. Saat kembali ke **Home**, proyek aktif tetap terlihat di sidebar agar kamu bisa melanjutkannya.
2. Di **Pencarian ilmiah**, masukkan pertanyaan, kueri, judul atau DOI. Pilih Crossref, OpenAlex, PubMed melalui Europe PMC, Europe PMC, atau Semantic Scholar. Filter tahun dan abstrak, lalu pilih beberapa hasil untuk disimpan. Respons dan galat setiap sumber tampil terpisah. Bila penyedia meminta kredensial, atur OPENALEX_API_KEY atau SEMANTIC_SCHOLAR_API_KEY pada proses server. Di **Pustaka**, Anda juga dapat mengimpor PDF, RIS, BibTeX dan DOI. Untuk OCR otomatis pada PDF hasil pindai, pasang pdftoppm dan Tesseract di PATH. Bahasa OCR default adalah eng, dapat diubah lewat LITREVA_OCR_LANG.
3. Pilih **Sumber bukti** untuk bahan penelitian. Gunakan **Contoh penulisan** untuk referensi gaya. Impor PDF lengkap ketika metadata indeks belum memuat abstrak.
4. Buka **Matriks bukti**, sesuaikan kolom dan pilih **Ekstrak temuan**. Klik sebuah sel untuk memeriksa kutipan, halaman dan nilai ekstraksi. **Buka PDF asli** menampilkan dokumen dari penyimpanan lokal.
5. Gunakan **Sintesis & klaim** untuk membandingkan hasil, menulis ringkasan tematik, memberi alasan penilaian, dan memasukkan ringkasan yang disetujui ke manuskrip.
6. Di **Manuskrip**, pilih **Usulkan draf**, periksa hasilnya, lalu terima. Gunakan **Revisi bagian** untuk mengubah satu bagian. Simpan suntingan dan pilih **Ekspor Word**. Matriks dapat diekspor ke CSV. Pustaka mendukung ekspor RIS dan BibTeX.

## Model dan pengaturan proyek

Di **Home → Pengaturan ruang kerja → Tampilan aplikasi**, pilih tema, warna aksen, font, ukuran teks, kepadatan, dan lebar area kerja. Pilihan langsung terlihat dan disimpan di browser. **Pulihkan bawaan** mengembalikan pengaturan awal. Font lokal mengikuti ketersediaan font di perangkat.

Di **Home**, **Pilih alat proyek** memungkinkan Anda menentukan proyek lalu menyesuaikan menu proyek tersebut. Pengaturan model tersedia di **Home → Penyedia AI**. Mode lokal mengekstrak potongan teks dan menyusun draf berbasis aturan. Untuk generasi model bahasa, masukkan URL API kompatibel Chat Completions, model dan kunci bila diperlukan. Pengaturan sesi berada dalam memori selama server hidup; di Windows, opsi simpan dan preset menyimpan konfigurasi serta kunci terenkripsi untuk akun Windows aktif. Anda dapat memakai endpoint HTTPS penyedia atau endpoint model yang berjalan pada localhost. Setiap tindakan yang mengirim teks meminta persetujuan. Tombol **LR** menyediakan pengaturan proyek dan akun.

## Proyek dari satu prompt

Tulis pertanyaan di composer **Home**, lalu klik **Kirim prompt**. **Preferensi** mengatur jenis manuskrip, bahasa, target, dan basis data. **Lampirkan** mendukung hingga enam PDF, RIS, atau BibTeX dengan total 24 MB. Lampiran masuk ke pustaka saat proyek dibuat. Untuk memakai lampiran saja, kosongkan pilihan basis data. Di balasan Litreva, ubah nama, pertanyaan, kerangka, atau kueri sebelum menyimpan. Target tersedia dari rancangan saja hingga draf review naratif. Lengkapi PDF sebelum mengandalkan klaim yang baru didukung abstrak untuk pengiriman naskah.

Untuk **Full paper dengan AI untuk pengajuan jurnal**, aktifkan penyedia AI, beri persetujuan pengiriman materi, dan isi jurnal tujuan bila sudah dipilih. Litreva menyusun draf dari kutipan yang dapat ditelusuri. Periksa klaim, kecukupan bukti, dan aturan di **Jurnal tujuan** sebelum mengirimkan naskah.

**Systematic review**, **Scoping review**, dan **Meta-analisis** menyimpan rancangan protokol serta kandidat pustaka. Draf menunggu seleksi teks lengkap dan ekstraksi bukti. Systematic review dan meta-analisis juga memerlukan appraisal. Naskah meta-analisis mengambil angka dari analisis yang sudah disimpan.

**Alur otomatis systematic review** di Overview menyimpan kemajuan setiap tahap. PDF terbuka diambil dari PMC Cloud, Europe PMC, dan lokasi terbuka OpenAlex; DOI dan isi PDF diperiksa sebelum dipakai. Unpaywall dapat diaktifkan melalui `LITREVA_UNPAYWALL_EMAIL` dengan alamat email kontak yang valid. Unduhan hanya diizinkan dari host HTTPS tepercaya; salinan lain dapat diunggah manual. Saat PDF tidak ditemukan atau pengambilan gagal, laporan ditandai otomatis dengan centang **Perlu unggah PDF manual (otomatis)** di Pustaka. Gunakan tombol **Unggah PDF** pada laporan tersebut untuk memasang berkas secara manual; Litreva memeriksa teks dan DOI PDF lalu menghapus tanda tersebut. Gangguan koneksi dan blokir sumber menghentikan alur, bukan otomatis dihitung sebagai laporan tidak diperoleh. Pilihan **Tandai tidak diperoleh** hanya berlaku setelah pencarian selesai tanpa salinan. Nol studi menghasilkan **laporan seleksi**, bukan fullpaper atau hasil meta-analisis. Ketidakpastian judul/abstrak tetap diteruskan ke teks lengkap agar studi tidak salah dieksklusi. Untuk artikel empiris, penulis menyediakan data dan hasil analisisnya sendiri.

Untuk **Paket metadata PROSPERO**, pilih systematic review atau meta-analisis berbasis systematic review. Lengkapi data registrasi di **Overview**, pantau jumlah bidang yang sudah terisi, dan periksa kelayakan melalui portal PROSPERO. **Overview** juga menyediakan kerangka **PICO, PECO, atau PEO** dan tombol ekspor **Markdown** serta **JSON**.

Untuk **Scopus**, masukkan API key Elsevier dan token institusi bila diperlukan di **Home → Pengaturan ruang kerja → API Scopus**, lalu centang **Scopus** di pencarian ilmiah atau preferensi prompt. Kunci yang dimasukkan melalui UI berlaku untuk akun aktif selama proses server berjalan. Untuk konfigurasi server saat peluncuran gunakan `SCOPUS_API_KEY` dan, bila diperlukan, `SCOPUS_INST_TOKEN`. Elsevier menentukan tingkat akses berdasarkan hak yang diberikan ke kunci dan institusi.

Untuk konfigurasi tetap, tetapkan variabel lingkungan LITREVA_AI_URL, LITREVA_AI_MODEL, dan bila perlu LITREVA_AI_KEY pada proses server sebelum menjalankan peluncur. Jangan simpan kunci di folder proyek atau di naskah. Dalam mode tim konfigurasi penyedia dilakukan melalui lingkungan server.

## Pemeriksaan dan analisis

- **Pencarian ilmiah** menyimpan kueri khusus, halaman berikutnya, serta log sukses dan galat per basis data. Muat ulang proyek untuk melanjutkan, atau ulangi hanya sumber yang gagal. Saat penyedia membatasi kuota, Litreva menunggu sesuai tanda waktu yang diterima. **Periksa duplikat** memberi kandidat berdasarkan judul persis atau mirip. Keputusan akhir tetap diperiksa pengguna.
- **Matriks bukti** menyimpan status ekstraksi per sel. Pilih **Lanjutkan atau ulangi sel yang gagal** untuk membuka antrean yang tersisa. PDF dengan tabel teks berlabel dapat menghasilkan cuplikan tata letak untuk kutipan. Impor ulang PDF lama untuk mendapatkan cuplikan. Dalam mode tim, buka sel dan pilih **Rekonsiliasi reviewer** untuk mencatat dua penilaian dan mengesahkan nilai akhir.
- **Pustaka** memakai tata letak tiga panel: navigasi cepat (semua, favorit, status baca, perlu PDF manual, tanpa teks PDF, referensi bertanda integritas), daftar dengan pencarian dan filter lanjutan, serta inspektur detail. Referensi dapat diberi favorit, rating 1–5, label warna, status baca (otomatis menjadi sedang dibaca saat PDF dibuka), koleksi hierarkis berwarna, tag berwarna, catatan anak, anotasi PDF (validasi halaman dan kutipan persis, warna, tag, salin kutipan, unduh JSON), relasi dua arah, serta tindakan massal untuk koleksi, tag, favorit, status baca, dan hapus. Panel **Penggunaan** menautkan referensi ke sitasi naskah, klaim bukti, sel matriks, keputusan seleksi, koleksi, tag, dan tanda integritas. Pencarian dapat disimpan dan dimuat ulang.
- **Sitasi dan bibliografi** tersedia di Pustaka dan Fullpaper dengan gaya Litreva bawaan, APA 7, Vancouver, Harvard, dan IEEE. Pratinjau sitasi dalam teks dan daftar pustaka memakai mesin yang sama dengan ekspor Word/PDF, termasuk akhiran tahun `2024a`/`2024b` saat penulis dan tahun berulang, urutan nomor sesuai urutan referensi dipilih, serta ekspor BibTeX, RIS, dan CSL-JSON. Endpoint `/api/library/cite` bersifat baca saja dan memerlukan referensi yang valid di proyek.
- **Manuskrip** menampilkan status peninjauan per bagian. Gunakan **Sisipkan sitasi dari pustaka** untuk menautkan rujukan, atau **Ekspor Word dengan gaya sitasi** untuk menerapkan format APA atau Vancouver pada artikel jurnal. Periksa kelengkapan metadata dan persyaratan jurnal. **Jurnal tujuan** menyimpan checklist penulis serta versi teks yang diperiksa.
- **Fullpaper** adalah editor artikel bergaya Word/Google Docs (judul, penulis, afiliasi, kata kunci, lalu blok judul bagian, paragraf, kutipan, dan daftar) yang ditulis pada satu permukaan kontinu sehingga paragraf mengalir tanpa kotak atau jarak antarbagian. Seleksi, pemformatan, hapus format, tempel multibaris, dan baris baru Shift+Enter bekerja lintas blok seperti di pengolah kata. Semua tulisan disimpan ke `p.draft` yang sama dengan Manuskrip, riwayat, ekspor, dan agen penulisan. Kerangka perintah bergaya WordCraft menyediakan menu File/Edit/Tampilan/Sisipkan/Format/AI/Alat, toolbar format (tebal, miring, garis bawah, coret, superskrip, subskrip, stabilo, gaya paragraf termasuk kutipan blok, daftar berpoin/bernomor dengan indentasi bertingkat, perataan teks, spasi baris, jenis huruf, zoom), panel perintah dengan pencarian (Ctrl+Shift+P), serta pintasan papan ketik. Tersedia urungkan/ulangi, cari & ganti dengan sorotan, mode fokus, layar penuh yang menutup sidebar aplikasi dan panel sekitar (Esc untuk keluar), tombol tutup pada **Tab dokumen** dan **panel samping**, tab dokumen (kerangka, kesiapan naskah, riwayat, pintasan), sisip sitasi `[@id]` dari pustaka melalui dialog multi-pilih berurutan dengan filter koleksi/tag/status baca dan pratinjau gaya, sisip kutipan dari anotasi pustaka sebagai blok kutipan bertaut sitasi, pratinjau daftar pustaka (sitasi naskah, sumber bukti, atau seluruh pustaka) yang dapat disalin/diunduh, tulis bagian dengan AI, sunting/parafrase/ringkas/terjemahkan blok terpilih, periksa klaim AI, impor naskah, cetak (Ctrl+P), serta ekspor Word/PDF dengan format tebal, miring, garis bawah, coret, superskrip, subskrip, stabilo, kutipan, daftar bertingkat, dan perataan tetap dipertahankan. Mode tim dengan akses reviewer bersifat baca saja. Perubahan teks menandai klaim yang hilang sebagai basi dan memicu simpan otomatis berurutan.
- **Konsistensi data saat menulis**: panel **Konsistensi data** di Fullpaper memeriksa naskah terhadap data proyek tanpa mengubah revisi. Temuan mencakup bagian kerangka yang belum ada, klaim yang teksnya berubah atau sumbernya dieksklusi/ditandai, sitasi `[@id]` yang tidak ditemukan, sitasi bernomor yang tidak ada di daftar pustaka, ketidakcocokan DOI referensi, campuran gaya sitasi, estimasi meta-analisis yang belum muncul di Hasil, deklarasi penulis yang kosong, studi disertakan yang ditandai, serta bagian tulisan Agentic yang buktinya sudah berubah. Setiap temuan menyediakan tombol tindakan; AI selalu menampilkan pratinjau dan meminta persetujuan sebelum mengganti teks.

- **Overview** menampilkan grafik cakupan tiap tahap, milestone proyek, dan status per artikel. Contoh penulisan tidak masuk penghitungan.
- **Seleksi studi** menyimpan protokol dan keputusan. Untuk dua reviewer dengan identitas akun terpisah, aktifkan mode tim pada perangkat lokal. Pemilik awal memperoleh akses ke proyek yang ada. Reviewer kedua membuat akun lalu ditambahkan melalui **Anggota proyek**. Lembar seleksi tim menyembunyikan suara pertama sampai keduanya memilih. Pemilik menyelesaikan konflik dengan alasan.
- **Diagram PRISMA** menyajikan jumlah dari keputusan seleksi, termasuk keputusan tertunda, laporan tidak ditemukan, dan alasan eksklusi. Isi sendiri jumlah rekaman yang dihapus sebelum seleksi berdasarkan catatan yang telah diperiksa. Tambahkan ID studi yang sama pada beberapa laporan satu studi. Ekspor diagram SVG serta data JSON, dan ekspor log strategi dari **Pencarian ilmiah → Riwayat pencarian** untuk membantu pelaporan PRISMA-S.
- **Critical appraisal** menyimpan versi instrumen, hasil yang dinilai, domain, keputusan, alasan, dan kutipan. Formulir merujuk pedoman resmi RoB 2, ROBINS-I, CASP, dan JBI.
- **AI Critical Appraisal** mengusulkan penilaian per domain untuk ROBINS-I, RoB 2, JBI potong lintang analitik, CASP kualitatif, dan CASP kohort. Hubungkan model, unggah artikel berteks lengkap, beri nama luaran, lalu periksa kutipan dan sahkan sendiri. Usulan merujuk domain pilihan dan menyertakan panduan resmi untuk keputusan reviewer.
- **Meta-analisis** menghitung efek gabungan dan heterogenitas dari satu ukuran efek serta SE per studi. Pilih efek tetap atau efek acak DerSimonian–Laird. Gunakan **Isi dari Matriks Bukti** untuk mengambil kolom efek dan SE dengan kutipan. Hasil mencakup forest plot, funnel plot, sensitivitas leave-one-out, grafik pengaruh dan heterogenitas, forest plot kumulatif sesuai urutan masukan, serta forest plot subkelompok bila tersedia. Gunakan skala log untuk OR, RR, dan HR. Diagram dapat diunduh sebagai SVG dan hasil numerik serta jejak sel sebagai JSON.
- **Bibliometrik** menghitung jaringan dari data pustaka. Peta sitasi, co-citation dan bibliographic coupling memerlukan data daftar referensi. Impor DOI rujukan yang belum tersedia sebelum menafsirkan hasilnya.
- **Kemiripan teks** membandingkan naskah dengan korpus proyek dan memberi rincian kecocokan. Hasil bergantung pada korpus dan filter. Repositori komersial Turnitin memerlukan kerja sama tersendiri.
- **Indikasi AI** memakai layanan dan profil validasi bahasa milik institusi bila dikonfigurasi. Kontrak endpoint dan konfigurasi LITREVA_DETECTOR_URL, LITREVA_DETECTOR_PROFILE serta token opsional tercantum di awal detector.py. Bila belum ada penyedia, aplikasi tetap menyediakan riwayat kontribusi AI aktual tanpa mengeluarkan skor detektor.
- **Jurnal tujuan** menguji naskah terhadap panduan dan aturan yang dicatat pengguna, termasuk struktur serta batas kata.

## Sebelum submit

Panel **Kesiapan submit** di halaman Manuskrip berisi:

- **Periksa kesiapan**: deklarasi kosong, studi yang belum disitasi, klaim lemah, batas kata jurnal, PRISMA, dan lainnya.
- **Unduh paket submit (.zip)**: naskah Word dan LaTeX, title page, cover letter, highlights, checklist PRISMA 2020, dan berkas suplemen. Ganti setiap tanda `[TO BE COMPLETED]`.
- **Profil jurnal**, **GRADE**, **catatan penelusuran manual**, **telaah oleh AI**, dan **daftar review serupa**.

Semua hasil AI adalah draf. Penulis tetap memeriksa angka, kutipan, dan penilaian.

## Mutu review, integritas, dan living review

Menu **Mutu & pembaruan review** menggabungkan pemeriksaan tambahan untuk review sistematis, scoping, dan meta-analisis.

- **Cohen's kappa**: hitung otomatis kesepakatan Reviewer A dan B per tahap seleksi, atau pakai **Kalkulator Cohen's kappa manual** dengan matriks NxN (2–6 kategori) maupun daftar pasangan keputusan. Hasil menampilkan kesepakatan teramati, kesepakatan harapan, kappa, perkiraan CI 95% Wald, PABAK, interpretasi, dan matriks keputusan. CI bersifat perkiraan; kappa memerlukan penilaian independen dan sebaran kategori yang memadai. Nilai yang tidak terdefinisi (misalnya semua keputusan sama) dilaporkan apa adanya, bukan sebagai nol.
- **Metrik kuantitatif**: alur seleksi, inclusion rate, exclusion rate, number needed to read (NNR), alasan eksklusi teks lengkap, status pengambilan PDF, persentase sel ekstraksi terisi, dan cakupan critical appraisal. Angka dihitung dari keputusan yang tersimpan; rekaman yang belum diputuskan tetap dihitung sebagai tertunda.
- **Penjaga integritas referensi**: periksa DOI ke Crossref dan OpenAlex untuk tanda retraksi, penarikan, expression of concern, koreksi, atau catatan keprihatinan. Hasil disimpan di proyek dan dipakai ulang. Gangguan jaringan atau respons kosong tidak pernah dianggap aman. Rekaman dengan tanda serius tidak dapat diekstraksi atau dipakai dalam sintesis, dan kesiapan submit memberi peringatan atau blokir. Tanda dari metadata dapat terlambat atau tidak lengkap, jadi tetap periksa laman artikel sebelum mengutip.
- **Pemeriksaan kebaruan (overlap check)**: bandingkan topik proyek dengan review sistematis, scoping, meta-analisis, dan umbrella review yang sudah terbit. Hasil memuat kemiripan, kata kunci bersama, serta tautan ke PROSPERO dan Cochrane Library. Pemeriksaan ini bukan pengganti pencarian manual di registri dan tidak menjamin kebaruan.
- **Pembaruan living review**: jalankan ulang pencarian tersimpan dari cutoff baru. Rekaman yang sudah ada dicocokkan dengan pustaka, rekaman baru ditambahkan, sedangkan keputusan seleksi, sel ekstraksi, appraisal, dan klaim pada rekaman lama dipertahankan. Litreva menambahkan catatan pembaruan, memperbarui angka PRISMA dan kappa, serta mencatat peristiwa di riwayat protokol. Proses ini memerlukan koneksi ke sumber pencarian; kegagalan per sumber dilaporkan dan sumber lain tetap dijalankan.
- **Bundel audit (.zip)**: satu arsip berisi protokol dan riwayatnya, strategi dan riwayat pencarian, keputusan duplikat, seleksi, ekstraksi beserta kutipan, appraisal, spesifikasi analisis, PRISMA, metrik, kappa, integritas, rekaman RIS, README, dan `manifest.json` berisi SHA-256 setiap berkas. Arsip tidak menyertakan berkas PDF asli, jadi periksa kembali isi sebelum membagikannya.

## Penyimpanan dan pengoperasian

Basis data SQLite berada di folder data di samping server.py. Basis data memuat proyek, PDF asli, bukti, revisi, dan akun lokal bila diaktifkan. Untuk cadangan lengkap, hentikan proses server sebelum menyalin folder data. Pengguna dapat menentukan lokasi berbeda melalui LITREVA_DATA. Simpan cadangan di lokasi privat.

Di **Home → Kelola**, pemilik dapat mengekspor proyek sebagai JSON atau Markdown. Keduanya dapat diimpor melalui **Home → Impor proyek**, termasuk data proyek dan PDF asli yang tersimpan, hingga batas 96 MB. Impor membuat proyek baru. Markdown biasa tanpa blok cadangan diimpor sebagai naskah awal. Akun, izin anggota, dan pemungutan suara reviewer yang disimpan terpisah berada pada instalasi asal. Gunakan **Kelola → Hapus proyek** untuk memindahkannya ke **Sampah Proyek**, lalu **Pulihkan** untuk mengembalikan proyek ke daftar.

Server mendengarkan di alamat loopback perangkat. Pada perangkat bersama, aktifkan akun tim sebelum mengimpor data privat. Penyebaran lintas perangkat membutuhkan konfigurasi hosting, HTTPS, kebijakan penyimpanan dan pengujian operasional tersendiri.

## Masuk dan profil ORCID

1. Aktifkan akun tim melalui menu **LR** jika ruang kerja masih memakai mode lokal tanpa akun.
2. Buat kredensial Public API di ORCID Developer Tools dan daftarkan callback lengkap yang berakhir dengan `/api/orcid/callback`. ORCID produksi memerlukan HTTPS. Untuk localhost, jalankan proxy HTTPS lokal dengan sertifikat yang dipercaya browser dan teruskan ke `http://127.0.0.1:8765`. Buka Litreva melalui alamat HTTPS yang sama dengan callback. Untuk pengujian saja, ORCID Sandbox mendukung callback HTTP loopback dan memakai akun sandbox.
3. Tetapkan variabel lingkungan `LITREVA_ORCID_CLIENT_ID`, `LITREVA_ORCID_CLIENT_SECRET`, dan `LITREVA_ORCID_REDIRECT_URI` pada proses server. Untuk Sandbox, tetapkan juga `LITREVA_ORCID_SANDBOX=1`. Jalankan ulang server.
4. Untuk menjaga akses proyek yang sudah ada, masuk dengan akun Litreva saat ini terlebih dahulu, lalu pilih **LR → Profil → Hubungkan ORCID**. Sesudah dihubungkan, pilih **Masuk dengan ORCID** pada dialog login. Login ORCID pertama tanpa akun tertaut akan membuat akun terpisah.

Profil menampilkan nama, email publik yang tersedia, Scopus ID yang tercantum, kata kunci, negara atau wilayah, pekerjaan, dan karya dari rekaman publik ORCID. Data disinkronkan saat pengguna masuk melalui ORCID atau memilih **Sinkronkan profil dari ORCID**. Database lokal menyimpan ringkasan profil dan hubungan akun. Token akses ORCID dipakai saat sinkronisasi dan tidak disimpan.

## Cakupan alat riset di localhost

### Pengembangan alur SciSpace, Elicit, dan VOSviewer

- **Litreva Advice** adalah mode chat konsultasi proyek dengan peran **Pembimbing**, **Rekan sejawat**, atau **Editor jurnal**. Percakapan tersimpan per proyek (hingga 40 giliran), dapat diekspor sebagai JSON, dan membutuhkan **Penyedia AI**. Pertanyaan, riwayat percakapan, dan ringkasan proyek dikirim ke penyedia AI saat tombol kirim ditekan, dengan persetujuan otomatis tanpa centang manual. Konteks ke model dibatasi pada ringkasan proyek, temuan kesiapan, hingga 8 giliran terakhir, dan naskah maksimal 30.000 karakter; PDF lengkap, studi yang dikecualikan, dan artikel contoh tidak dikirim. Advice tidak mengubah naskah, matriks, atau keputusan seleksi, dan balasannya merupakan simulasi AI, bukan penilaian resmi pembimbing atau keputusan editor.
- **Tanya artikel** menyimpan hingga 20 giliran per proyek. Pertanyaan untuk kumpulan artikel yang sama dapat membawa empat pertanyaan terakhir sebagai konteks. Jawaban lintas artikel dari AI menyertakan nomor kutipan yang membuka cuplikan sumber. **Ekspor riwayat tanya artikel** mengunduh sesi sebagai JSON.
- **Asisten screening AI** menilai hingga 12 artikel terhadap hingga 12 syarat inklusi, pada judul dan abstrak atau teks lengkap. Usulan mencatat alasan, kutipan, dan halaman jika tersedia. Reviewer menyimpan keputusan resmi melalui Seleksi Studi.
- **Ekspor laporan bukti** di Sintesis & klaim menyertakan riwayat pencarian dan nilai matriks yang mempunyai kutipan sumber. Proyek systematic review, scoping review, dan meta-analisis menggunakan studi dengan keputusan inklusi teks lengkap.
- **Bibliometrik** menyediakan klaster berbobot, overlay tahun, kepadatan spasial, dan fokus lingkungan satu simpul. Impor dan ekspor `map`/`network` mengikuti struktur TSV VOSviewer. Ekspor jaringan menggabungkan bobot dua arah, sedangkan tampilan sitasi langsung Litreva tetap mempertahankan arah. Posisi dan kelompok yang dihitung Litreva dapat berbeda dari hasil algoritme VOSviewer.

Alur yang masih memerlukan pengembangan mencakup pencarian semantik skala besar, ekstraksi langsung dari gambar atau formula PDF, ekstensi browser dan aplikasi seluler, katalog agen dan templat, serta backend kolaborasi cloud. Layanan korpus ilmiah dan pemeriksaan yang berlisensi memerlukan akses masing-masing.

### Alur yang diminta dari SciSpace

**Pencarian semantik pustaka.** Buka **Pencarian ilmiah → Cari semantik di pustaka**. Model embedding membuat indeks dari judul dan abstrak proyek dalam kelompok 32 artikel. Litreva menyimpan indeks di SQLite lokal dan hanya memproses ulang metadata yang berubah. Hasil diurutkan menurut kemiripan kosinus. Atur model embedding dan endpoint kompatibel di **Home → Penyedia AI**. Dalam mode tim, administrator mengatur `LITREVA_AI_URL`, `LITREVA_EMBED_MODEL` dan kredensial penyedia melalui lingkungan server. Persetujuan pengiriman tetap diminta.

**Bukti gambar dan formula.** Buka sel di **Matriks bukti → Ekstraksi gambar atau formula**. Unggah PNG/JPEG dari halaman PDF yang dirujuk, lalu periksa dan sahkan transkripsi. Model vision opsional melalui **Penyedia AI** atau `LITREVA_VISION_MODEL` pada server tim. Bukti menyimpan cuplikan dan nomor halaman. Ekstraksi otomatis seluruh PDF masih belum tersedia.

**Klip artikel.** Ekstrak paket ekstensi, buka `chrome://extensions` atau `edge://extensions`, aktifkan **Developer mode**, lalu pilih **Load unpacked** dan arahkan ke folder yang berisi `manifest.json`. Jalankan **Litreva di Browser**, buka laman artikel, lalu klik ikon ekstensi untuk meninjau dan mengimpor metadata ke proyek.

**Normalisasi bibliometrik.** Peta jaringan menyediakan bobot asli, association strength, cosine, dan resolusi klaster per proyek. Pengaturan peta berlaku pada visualisasi, sedangkan ekspor bobot mentah tetap tersedia.

| Alur | Litreva saat ini | Celah |
|---|---|---|
| Home dan templat riset | Composer chat, lampiran, preferensi, pintasan jenis proyek, dan balasan rancangan yang bisa diedit. | Riwayat percakapan riset terpisah, asisten suara, serta katalog agen umum. |
| Chat PDF dan literature review | Tanya Artikel dengan kutipan, pencarian lintas indeks, pencarian semantik pustaka, matriks bukti dengan transkripsi cuplikan visual, screening, PRISMA, dan meta-analisis. | Indeks semantik global serta deteksi figur dan formula dari seluruh PDF. |
| AI Writer | Draf dari bukti, revisi per bagian, editor **Fullpaper** langsung pada naskah, sisip sitasi multigaya APA/Vancouver/Harvard/IEEE dengan disambiguasi penulis-tahun dan pratinjau daftar pustaka, serta asisten untuk merapikan bahasa, parafrase, meringkas, dan menerjemahkan potongan. Aksi AI membutuhkan model yang dikonfigurasi dan menampilkan pratinjau. | Autocomplete dan pemeriksaan naskah otomatis dengan paket jurnal. |
| Keluaran riset | **Manuskrip → Ekspor lain** mendukung PPTX dan berkas sumber LaTeX untuk manuskrip serta poster. **Visualisasi data** membuat diagram batang dari dua kolom CSV/TSV. | Kompilasi LaTeX ke PDF di dalam aplikasi, tata letak poster lanjutan, pengubahan paper menjadi podcast, dan galeri diagram umum. |
| Konektor | Pencarian dari penyedia ilmiah yang tersedia. Pustaka Zotero dan Mendeley dapat diimpor lewat RIS/BibTeX. | Sinkronisasi akun Zotero/Mendeley dan akses langsung Google Scholar. |

Tema bawaan memakai Manrope, logo buku Litreva, dan skala jarak berbasis 8 px. Warna utamanya memakai deep teal `#047A6B`, primary teal `#10B981`, mint `#34D399`, light mint `#D1FAE5`, charcoal `#1F2937`, dan off-white `#F8FAFC`. Manrope, Poppins, DM Sans, Inter, Open Sans, dan Source Sans 3 disajikan dari folder lokal. Lisensi SIL Open Font License ada bersama berkas font.

### Perbandingan aplikasi riset lain

**PlagCheck.** Buka **Litreva di Browser**, lalu **Tes Plagiasi → Jalankan PlagCheck**. Pemeriksaan berjalan melalui API Litreva dan memakai mesin PlagCheck di proses internal tanpa port tambahan. Mode cepat memakai korpus lokal. Mode semantik memakai endpoint, kredensial, dan model embedding yang sama dengan pencarian semantik Litreva. Mode ini meminta persetujuan pengiriman teks naskah dan cuplikan korpus ke penyedia yang dikonfigurasi. Pemuatan korpus dan pembuatan indeks pertama membutuhkan waktu. Ekspor hasil tersedia dalam JSON dan PDF melalui dialog cetak. Instalasi pengembangan dapat menentukan `LITREVA_PLAGCHECK_ROOT` ke folder upstream berisi `core`, `corpus`, dan dependensi Python di `.windows-deps`. Instalasi Windows dapat menetapkan runtime melalui `python-runtime.txt` pada folder tersebut atau `LITREVA_PLAGCHECK_PYTHON`. [Repositori PlagCheck](https://github.com/Poeroro/plagcheck)

- **Web of Science** memakai Clarivate Starter API. Masukkan kunci di **Home → API Web of Science**, lalu pilih sumber di **Pencarian ilmiah**. Kata kunci standar mencari judul. Kueri khusus seperti `AU=(Smith J)` atau `DO=(10.1234/example)` dapat dimasukkan pada bagian strategi basis data. Hitungan sitasi memakai Web of Science Core Collection. Starter API menyediakan metadata, sehingga filter *Hanya dengan abstrak* dapat menyembunyikan hasilnya. [Clarivate Starter API](https://developer.clarivate.com/apis/wos-starter)
- **Google Scholar** dibuka dalam tab baru menggunakan kueri dan rentang tahun yang diisi di Litreva. Simpan hasil pilihan dengan ekstensi klip atau ekspor BibTeX dari Scholar lalu impor ke Pustaka. [Google Scholar Search Help](https://scholar.google.com/intl/en-US/scholar/help.html)
- **Zotero / Mendeley** tersedia di **Pustaka → Impor Zotero atau Mendeley**. Gunakan ID pengguna numerik dan API key baca untuk Zotero, atau access token OAuth pengguna yang masih berlaku untuk Mendeley. Tinjau dan pilih metadata per halaman. Kredensial dipakai untuk permintaan API dan dikosongkan ketika dialog ditutup. Integrasi ini mengimpor metadata secara manual dan satu arah. Lampiran, perubahan, dan penghapusan di penyedia tidak disinkronkan. [Zotero Web API](https://www.zotero.org/support/dev/web_api/v3/basics) · [Mendeley OAuth](https://dev.mendeley.com/reference/topics/authorization_overview.html)
- **Prioritas seleksi tim** memakai pasangan dokumen yang sudah memiliki keputusan tim final. Dibutuhkan minimal satu keputusan final sertakan dan satu keluarkan pada tahap yang dipilih. Ballot tunggal dan konflik tidak dipakai untuk pelatihan urutan.

Di **Metrik sitasi**, pilih satu indeks, lalu saring judul, penulis, jurnal, DOI, atau tahun. Metrik AWCR dan AW-index memakai artikel dengan tahun valid dan menghitung usia sebagai selisih tahun ditambah satu. Ekspor CSV menyertakan ambang rata-rata sitasi tahunan. [Definisi metrik Publish or Perish](https://harzing.com/resources/publish-or-perish/manual/using/query-results/metrics?source=pop_8.9.4538.8589)

Di **Pustaka**, impor seluruh folder PDF yang dipilih atau saring isi PDF yang sudah diekstrak. Simpan kriteria filter dan pilih kembali dari daftar; pencarian tersimpan menyimpan kueri, cakupan, filter, dan urutan. Kandidat duplikat mencakup DOI identik dan kemiripan judul, dengan konfirmasi reviewer. [Pencarian tersimpan Zotero](https://www.zotero.org/support/searching#saved_searches) · [Panduan Mendeley](https://desktop-download.mendeley.com/download/Getting_Started_Guide.pdf)

Di **Seleksi studi** mode lokal, urutkan antrean berdasarkan istilah dari keputusan Reviewer A atau B pada tahap yang sama. Skor memakai keputusan reviewer yang sedang dipilih. Keputusan publikasi tetap manual. Tombol **Cetak laporan seleksi** membuka dialog cetak browser dengan opsi PDF. [Panduan prioritas Rayyan](https://help.rayyan.ai/hc/en-us/articles/45819983751569-How-to-Use-Ratings-and-Relevance-Ranking-in-Rayyan)

| Acuan alur kerja | Cakupan Litreva saat ini | Celah |
|---|---|---|
| Publish or Perish | Metrik sitasi per indeks, AWCR, AW-index, ambang tahunan, filter dan ekspor CSV. Pencarian Web of Science Starter dan pembukaan Google Scholar dari kueri aktif. | Profil penulis lintas indeks, metrik individual lanjutan, dan agregasi hasil Google Scholar otomatis. |
| Mendeley dan Zotero | Koleksi hierarkis berwarna, tag berwarna, catatan anak, anotasi PDF dengan validasi kutipan, relasi dua arah, favorit/rating/status baca, pencarian dan filter lanjutan, pencarian tersimpan, tindakan massal, impor folder PDF, pencarian isi PDF, pertukaran data bibliografi, impor metadata satu arah melalui API, serta sitasi APA/Vancouver/Harvard/IEEE, BibTeX/RIS/CSL-JSON, dan integrasi Fullpaper. | Sinkronisasi dua arah, pemantauan folder otomatis, pengaya Word, dan mesin gaya CSL kustom. |
| Rayyan | Seleksi dua tahap, penilai independen, konflik, alasan, kandidat duplikat, prioritas berbasis reviewer lokal atau konsensus tim, dan cetak laporan lokal. | Penugasan lintas perangkat, penyorotan PICO otomatis, dan aplikasi seluler luring. |
| Elicit dan AnswerThis | Tanya Artikel dan sintesis lintas studi, usulan screening per kriteria, matriks bukti, pencarian semantik per proyek, pemeriksaan transkripsi figur oleh reviewer, dan laporan Markdown. | Indeks semantik global dan deteksi figur dari seluruh PDF. |
| Semantic Scholar | Penyedia pencarian, metadata, serta asal hitungan sitasi jika diberikan penyedia. | Kendali kuota, akses data lanjutan, dan sinkronisasi akun penyedia. |
| ResearchRabbit dan Connected Papers | Artikel awal berdasarkan DOI/ID OpenAlex, referensi ke belakang, pengutip ke depan, karya serupa, dan penyimpanan hasil. | Graf interaktif yang berekspansi dari setiap simpul, notifikasi karya baru, dan mode prior/derivative dihitung dari seluruh jaringan. |
| Covidence | Protokol, screening, konflik, appraisal, ekstraksi, dan diagram PRISMA. | Ekstraksi ganda dengan rekonsiliasi per sel, prakiraan beban penilai, dan integrasi tim lintas perangkat. |
| VOSviewer | Lima jenis jaringan, bobot fraksional, overlay tahun, kepadatan spasial, normalisasi association strength atau cosine, resolusi klaster per proyek, ekspor SVG/JSON, dan impor-ekspor map/network TSV. | Implementasi metode layout VOS dan impor langsung format bibliografi khusus VOSviewer. |
