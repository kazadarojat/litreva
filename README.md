<img width="1672" height="941" alt="image" src="https://github.com/user-attachments/assets/fd1dfee4-1b66-4521-98c8-473d31c34c0c" />

# Menggunakan Litreva

[Buka Litreva di GitHub Pages](https://kazadarojat.github.io/litreva/). Edisi web memakai antarmuka yang sama dengan aplikasi lokal. Proyek, rancangan, dan draf disimpan di browser. Cadangan JSON atau Markdown tanpa lampiran PDF dapat dipindahkan antar edisi.

## Menjalankan Litreva lengkap

Unduh source melalui **Code → Download ZIP** di GitHub dan ekstrak, atau jalankan `git clone https://github.com/kazadarojat/litreva.git`. GitHub Pages menyediakan alat menulis lokal di browser. Jalankan server Python untuk pencarian ilmiah, pengelolaan PDF, integrasi AI, dan login ORCID.

Jalankan `python build-pages.py` setelah mengubah frontend di `static/` atau penyimpanan browser di `pages/browser-api.js`, lalu commit hasilnya di `docs/`.

Vercel menerbitkan folder `docs/` yang sama melalui `vercel.json`. Atur Root Directory proyek Vercel ke root repo. Untuk melihat Overview proyek lokal di edisi web, ekspor cadangan proyek tanpa lampiran PDF dari Overview lalu impor di Home edisi web.

Klik dua kali **Mulai Litreva.cmd** pada Windows. Aplikasi membuka **http://127.0.0.1:8765** di browser. Pada komputer ini peluncur menggunakan Python bawaan Codex. Di komputer Windows lain, siapkan Python 3.11+ dengan perintah python tersedia; peluncur memasang dependensi ke .venv lokal bila diperlukan. Pada macOS/Linux, instal requirements.txt dalam virtual environment Python lalu jalankan `python server.py --open`.

## Review pertama

1. Di **Home**, buka proyek dari daftar atau pilih **Proyek baru**. Setelah proyek dibuka, **Overview** menampilkan progres dan milestone proyek itu. Saat kembali ke **Home**, proyek aktif tetap terlihat di sidebar agar kamu bisa melanjutkannya.
2. Di **Pencarian ilmiah**, masukkan pertanyaan, kueri, judul atau DOI. Pilih Crossref, OpenAlex, PubMed melalui Europe PMC, Europe PMC, atau Semantic Scholar. Filter tahun dan abstrak, lalu pilih beberapa hasil untuk disimpan. Respons dan galat setiap sumber tampil terpisah. Bila penyedia meminta kredensial, atur OPENALEX_API_KEY atau SEMANTIC_SCHOLAR_API_KEY pada proses server. Di **Pustaka**, Anda juga dapat mengimpor PDF, RIS, BibTeX dan DOI. Untuk OCR otomatis pada PDF hasil pindai, pasang pdftoppm dan Tesseract di PATH. Bahasa OCR default adalah eng, dapat diubah lewat LITREVA_OCR_LANG.
3. Pilih **Sumber bukti** untuk bahan penelitian. Gunakan **Contoh penulisan** untuk referensi gaya. Impor PDF lengkap ketika metadata indeks belum memuat abstrak.
4. Buka **Matriks bukti**, sesuaikan kolom dan pilih **Ekstrak temuan**. Klik sebuah sel untuk memeriksa kutipan, halaman dan nilai ekstraksi. **Buka PDF asli** menampilkan dokumen dari penyimpanan lokal.
5. Gunakan **Sintesis & klaim** untuk membandingkan hasil, menulis ringkasan tematik, memberi alasan penilaian, dan memasukkan ringkasan yang disetujui ke manuskrip.
6. Di **Manuskrip**, pilih **Usulkan draf**, periksa hasilnya, lalu terima. Gunakan **Revisi bagian** untuk mengubah satu bagian. Simpan suntingan dan pilih **Ekspor Word**. Matriks dapat diekspor ke CSV. Pustaka mendukung ekspor RIS dan BibTeX.

## Model dan pengaturan proyek

Di **Home → Pengaturan ruang kerja → Tampilan aplikasi**, pilih tema, warna aksen, font, ukuran teks, kepadatan, dan lebar area kerja. Pilihan langsung terlihat dan disimpan di browser. **Pulihkan bawaan** mengembalikan pengaturan awal. Font lokal mengikuti ketersediaan font di perangkat.

Di **Home**, **Pilih alat proyek** memungkinkan Anda menentukan proyek lalu menyesuaikan menu proyek tersebut. Pengaturan model tersedia di **Home → Penyedia AI**. Mode lokal mengekstrak potongan teks dan menyusun draf berbasis aturan. Untuk generasi model bahasa, masukkan URL API kompatibel Chat Completions, model dan kunci bila diperlukan. Pengaturan lewat layar ini berada dalam memori selama server hidup. Anda dapat memakai endpoint HTTPS penyedia atau endpoint model yang berjalan pada localhost. Setiap tindakan yang mengirim teks meminta persetujuan. Tombol **LR** menyediakan pengaturan proyek dan akun.

## Proyek dari satu prompt

Tulis pertanyaan di composer **Home**, lalu klik **Kirim prompt**. **Preferensi** mengatur jenis manuskrip, bahasa, target, dan basis data. **Lampirkan** mendukung hingga enam PDF, RIS, atau BibTeX dengan total 24 MB. Lampiran masuk ke pustaka saat proyek dibuat. Untuk memakai lampiran saja, kosongkan pilihan basis data. Di balasan Litreva, ubah nama, pertanyaan, kerangka, atau kueri sebelum menyimpan. Target tersedia dari rancangan saja hingga draf review naratif. Lengkapi PDF sebelum mengandalkan klaim yang baru didukung abstrak untuk pengiriman naskah.

Untuk **Full paper dengan AI untuk pengajuan jurnal**, aktifkan penyedia AI, beri persetujuan pengiriman materi, dan isi jurnal tujuan bila sudah dipilih. Litreva menyusun draf dari kutipan yang dapat ditelusuri. Periksa klaim, kecukupan bukti, dan aturan di **Jurnal tujuan** sebelum mengirimkan naskah.

**Systematic review**, **Scoping review**, dan **Meta-analisis** menyimpan rancangan protokol serta kandidat pustaka. Draf menunggu seleksi teks lengkap dan ekstraksi bukti. Systematic review dan meta-analisis juga memerlukan appraisal. Naskah meta-analisis mengambil angka dari analisis yang sudah disimpan. Untuk artikel empiris, penulis menyediakan data dan hasil analisisnya sendiri.

Untuk **Paket metadata PROSPERO**, pilih systematic review atau meta-analisis berbasis systematic review. Lengkapi data registrasi di **Overview**, pantau jumlah bidang yang sudah terisi, dan periksa kelayakan melalui portal PROSPERO. **Overview** juga menyediakan kerangka **PICO, PECO, atau PEO** dan tombol ekspor **Markdown** serta **JSON**.

Untuk **Scopus**, masukkan API key Elsevier dan token institusi bila diperlukan di **Home → Pengaturan ruang kerja → API Scopus**, lalu centang **Scopus** di pencarian ilmiah atau preferensi prompt. Kunci yang dimasukkan melalui UI berlaku untuk akun aktif selama proses server berjalan. Untuk konfigurasi server saat peluncuran gunakan `SCOPUS_API_KEY` dan, bila diperlukan, `SCOPUS_INST_TOKEN`. Elsevier menentukan tingkat akses berdasarkan hak yang diberikan ke kunci dan institusi.

Untuk konfigurasi tetap, tetapkan variabel lingkungan LITREVA_AI_URL, LITREVA_AI_MODEL, dan bila perlu LITREVA_AI_KEY pada proses server sebelum menjalankan peluncur. Jangan simpan kunci di folder proyek atau di naskah. Dalam mode tim konfigurasi penyedia dilakukan melalui lingkungan server.

## Pemeriksaan dan analisis

- **Overview** menampilkan grafik cakupan tiap tahap, milestone proyek, dan status per artikel. Contoh penulisan tidak masuk penghitungan.
- **Seleksi studi** menyimpan protokol dan keputusan. Untuk dua reviewer dengan identitas akun terpisah, aktifkan mode tim pada perangkat lokal. Pemilik awal memperoleh akses ke proyek yang ada. Reviewer kedua membuat akun lalu ditambahkan melalui **Anggota proyek**. Lembar seleksi tim menyembunyikan suara pertama sampai keduanya memilih. Pemilik menyelesaikan konflik dengan alasan.
- **Diagram PRISMA** menyajikan jumlah dari keputusan seleksi, termasuk keputusan tertunda, laporan tidak ditemukan, dan alasan eksklusi. Isi sendiri jumlah rekaman yang dihapus sebelum seleksi berdasarkan catatan yang telah diperiksa. Tambahkan ID studi yang sama pada beberapa laporan satu studi. Ekspor diagram SVG serta data JSON, dan ekspor log strategi dari **Pencarian ilmiah → Riwayat pencarian** untuk membantu pelaporan PRISMA-S.
- **Critical appraisal** menyimpan versi instrumen, hasil yang dinilai, domain, keputusan, alasan, dan kutipan. Formulir merujuk pedoman resmi RoB 2, ROBINS-I, CASP, dan JBI.
- **AI Critical Appraisal** mengusulkan penilaian per domain untuk ROBINS-I, RoB 2, JBI potong lintang analitik, CASP kualitatif, dan CASP kohort. Hubungkan model, unggah artikel berteks lengkap, beri nama luaran, lalu periksa kutipan dan sahkan sendiri. Usulan merujuk domain pilihan dan menyertakan panduan resmi untuk keputusan reviewer.
- **Meta-analisis** menghitung efek gabungan dan heterogenitas dari satu ukuran efek serta SE per studi. Pilih efek tetap atau efek acak DerSimonian–Laird. Hasil mencakup forest plot, funnel plot, sensitivitas leave-one-out, grafik pengaruh dan heterogenitas, forest plot kumulatif sesuai urutan masukan, serta forest plot subkelompok bila tersedia. Gunakan skala log untuk OR, RR, dan HR. Diagram dapat diunduh sebagai SVG dan hasil numerik sebagai JSON.
- **Bibliometrik** menghitung jaringan dari data pustaka. Peta sitasi, co-citation dan bibliographic coupling memerlukan data daftar referensi. Impor DOI rujukan yang belum tersedia sebelum menafsirkan hasilnya.
- **Kemiripan teks** membandingkan naskah dengan korpus proyek dan memberi rincian kecocokan. Hasil bergantung pada korpus dan filter. Repositori komersial Turnitin memerlukan kerja sama tersendiri.
- **Indikasi AI** memakai layanan dan profil validasi bahasa milik institusi bila dikonfigurasi. Kontrak endpoint dan konfigurasi LITREVA_DETECTOR_URL, LITREVA_DETECTOR_PROFILE serta token opsional tercantum di awal detector.py. Bila belum ada penyedia, aplikasi tetap menyediakan riwayat kontribusi AI aktual tanpa mengeluarkan skor detektor.
- **Jurnal tujuan** menguji naskah terhadap panduan dan aturan yang dicatat pengguna, termasuk struktur serta batas kata.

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

### Alur yang diminta dari SciSpace

| Alur | Litreva saat ini | Celah |
|---|---|---|
| Home dan templat riset | Composer chat, lampiran, preferensi, pintasan jenis proyek, dan balasan rancangan yang bisa diedit. | Riwayat percakapan riset terpisah, asisten suara, serta katalog agen umum. |
| Chat PDF dan literature review | Tanya Artikel dengan kutipan, pencarian lintas indeks, matriks bukti, screening, PRISMA, dan meta-analisis. | Percakapan lanjutan yang menyimpan konteks, pencarian semantik menyeluruh, dan ekstraksi tabel/gambar dengan tata letak asli. |
| AI Writer | Draf dari bukti, revisi per bagian, serta asisten untuk merapikan bahasa, parafrase, meringkas, dan menerjemahkan potongan. Aksi AI membutuhkan model yang dikonfigurasi. | Autocomplete, generator sitasi multigaya, dan pemeriksaan naskah otomatis dengan paket jurnal. |
| Keluaran riset | **Manuskrip → Ekspor lain** mendukung PPTX dan berkas sumber LaTeX untuk manuskrip serta poster. **Visualisasi data** membuat diagram batang dari dua kolom CSV/TSV. | Kompilasi LaTeX ke PDF di dalam aplikasi, tata letak poster lanjutan, pengubahan paper menjadi podcast, dan galeri diagram umum. |
| Konektor | Pencarian dari penyedia ilmiah yang tersedia. Pustaka Zotero dan Mendeley dapat diimpor lewat RIS/BibTeX. | Sinkronisasi akun Zotero/Mendeley dan akses langsung Google Scholar. |

Tema bawaan memakai Manrope, logo buku Litreva, dan skala jarak berbasis 8 px. Warna utamanya memakai deep teal `#047A6B`, primary teal `#10B981`, mint `#34D399`, light mint `#D1FAE5`, charcoal `#1F2937`, dan off-white `#F8FAFC`. Manrope, Poppins, DM Sans, Inter, Open Sans, dan Source Sans 3 disajikan dari folder lokal. Lisensi SIL Open Font License ada bersama berkas font.

### Perbandingan aplikasi riset lain

| Acuan alur kerja | Cakupan Litreva saat ini | Celah |
|---|---|---|
| Publish or Perish | Total sitasi, rata-rata, h-index, g-index, cakupan sumber, tren jumlah publikasi, dan ekspor CSV. Scopus tersedia dengan kredensial Elsevier. | Profil penulis lintas indeks, indikator khusus tambahan, dan konektor Google Scholar serta Web of Science. |
| Mendeley dan Zotero | Koleksi, tag, catatan, anotasi PDF per halaman, impor RIS/BibTeX, dan ekspor RIS/BibTeX/CSL-JSON. | Sinkronisasi akun, pengaya Word untuk sitasi langsung, serta pemformatan APA 7 penuh di editor. |
| Rayyan | Screening dua tahap, penilai independen dalam mode akun, konflik, alasan, dan peninjauan duplikat dengan judul yang sama. | Prioritas otomatis screening, pencocokan judul mendekati, dan pemberian tugas kepada tim lintas perangkat. |
| Elicit dan AnswerThis | Tanya Artikel, kutipan terverifikasi untuk AI, matriks pertanyaan bebas, ekstraksi, sintesis, dan audit klaim. Mode lokal mengambil kutipan relevan. | Penilaian otomatis relevansi untuk pencarian besar dan penyusunan jawaban lintas studi dalam satu sesi percakapan. |
| Semantic Scholar | Penyedia pencarian, metadata, serta asal hitungan sitasi jika diberikan penyedia. | Kendali kuota, akses data lanjutan, dan sinkronisasi akun penyedia. |
| ResearchRabbit dan Connected Papers | Artikel awal berdasarkan DOI/ID OpenAlex, referensi ke belakang, pengutip ke depan, karya serupa, dan penyimpanan hasil. | Graf interaktif yang berekspansi dari setiap simpul, notifikasi karya baru, dan mode prior/derivative dihitung dari seluruh jaringan. |
| Covidence | Protokol, screening, konflik, appraisal, ekstraksi, dan diagram PRISMA. | Ekstraksi ganda dengan rekonsiliasi per sel, prakiraan beban penilai, dan integrasi tim lintas perangkat. |
| VOSviewer | Lima jenis jaringan, bobot fraksional untuk istilah dan penulis, overlay tahun, frekuensi simpul, komponen terhubung, serta ekspor SVG/JSON. | Algoritme analisis komunitas VOS, peta kepadatan spasial, dan ekspor berkas VOSviewer. |
