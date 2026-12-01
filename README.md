# Validasi CAPEX PR → PO → PV

Aplikasi browser (tanpa instalasi) yang mengimplementasikan `PRD_CAPEX_PR-PO-PV_Validation.docx`:
membaca paket PDF CAPEX + Daftar Dokumen, merapikan data terhadap master, menjalankan Langkah 0 – Tahap 3,
lalu menghasilkan Ringkasan, Laporan validasi (14 kolom Template Validasi, ekspor .xlsx), Catatan data,
dan draft email yang menunggu persetujuan Budget & Reporting Section Head.

Semua data fiktif pelatihan (K02). Dokumen diproses di browser; tidak ada yang diunggah ke server.

## Menjalankan

```powershell
powershell -ExecutionPolicy Bypass -File serve.ps1
```

Buka http://localhost:8080/ di Edge atau Chrome. Server ini hanya menyajikan file folder ini di localhost.
`index.html` juga bisa dibuka langsung (klik ganda), tetapi pemantauan folder dan tombol paket uji hanya
berfungsi lewat `serve.ps1`. Butuh internet untuk memuat pdf.js, SheetJS, dan tesseract.js dari CDN
(model OCR ±10 MB diunduh sekali saat ada halaman scan).

## Cara pakai (operator FP&A)

1. **Validasi** – tarik semua PDF paket (`*_Paket_PO-*.pdf`) dan file Daftar Dokumen (.xlsx) ke kotak unggah,
   lalu klik *Jalankan validasi*. File master (.xlsx bernama `*Master*`/`*Konteks*`) boleh ikut; akan dipakai dan disimpan.
   Alternatif: *Pilih folder & pantau* – validasi otomatis saat file baru muncul di folder (simulasi mailbox CAPEX).
2. **Hasil** – Ringkasan, keputusan per PO (*Aman diproses* / *Tahan pembayaran* / *Belum ada PV*), Laporan validasi,
   Rekonsiliasi Tahap 3, dan Catatan data. Nilai tidak terbaca bisa dikoreksi (*Koreksi*) setelah dicek di PDF asli;
   koreksi dicatat di run log.
3. **Persetujuan** – draft email per PO per penerima (Procurement untuk PR vs PO, AP/vendor untuk PO vs PV, cc Section Head).
   Approver bisa mengedit, menolak, atau *Setujui & kirim* (membuka aplikasi email lewat mailto / unduh .eml).
   Tidak ada yang terkirim tanpa klik approver.
4. **Run log** – waktu, operator, pemicu, file, hasil, durasi, versi aturan & master, koreksi manual. Ekspor CSV/JSON untuk audit.
5. **Pengaturan** – batas pembulatan, PPN, PPh 23, perlakuan harga lebih rendah, kurang bayar, tenggat, alamat email,
   unggah master. Setiap perubahan aturan mendapat versi baru dan tercatat.

## Aturan yang dijalankan

| Tahap | Aturan | Hasil |
|---|---|---|
| 0 | Inventaris Daftar ↔ halaman PDF, tanggal campur (ambigu ditandai), angka Indonesia, normalisasi nomor (`PR-CPX-26-1001` = `PR/CPX/2026/1001`), Deskripsi Setara, Konversi Satuan, baris kosong/total, hitung ulang qty × harga & total, OCR halaman scan | Catatan data; nilai tidak terbaca → Perlu review |
| 1 PR vs PO | Item tidak ada di PR, qty naik, harga naik, kode CAPEX beda / tidak di master, qty & harga saling menutupi, satuan tanpa konversi | Temuan (harga turun = info penghematan) |
| 2 PO vs PV | Item tidak ada di PO, qty kumulatif semua PV > PO, harga beda, vendor beda, kode CAPEX beda, uang muka ≠ termin % × DPP PO | Temuan (bayar bertahap sesuai BAST = bukan temuan) |
| 3 | Rekonsiliasi per item standar: qty & nilai di PR, PO, PV kumulatif, selisih | Status Sesuai / Perlu review; PO dengan temuan → tahan pembayaran |

Selisih ≤ Rp1.000 per baris diabaikan; hanya DPP yang dibandingkan. Nilai hasil OCR hanya dipakai bila
qty × harga = jumlah; selain itu ditandai "tidak terbaca" (tidak pernah ditebak).

## Tes

Buka http://localhost:8080/tests/tests.html (`?runs=3` untuk uji konsistensi, `?ocr=0` untuk melewati OCR).

- 38 unit test: parsing angka/tanggal/nomor, setiap aturan SOP, batas pembulatan, konfigurasi.
- Integrasi pada paket S1, S2, S3, S5 (22 PO) terhadap kunci jawaban `tests/expected.js`, yang disusun manual dari isi PDF.
  Hasil saat dibuat: recall 100% (18/18 temuan), 0 positif palsu, status PO 22/22 benar, identik pada 3 kali jalan.

## Struktur

```
index.html            UI (tab Validasi, Hasil, Persetujuan, Run log, Pengaturan)
css/app.css           Tampilan (terang/gelap, responsif)
js/config.js          Aturan default + master bawaan (dari K02_Konteks_Master_dan_Template.xlsx)
js/parse-utils.js     Angka, tanggal, nomor dokumen
js/pdf-extract.js     pdf.js + OCR tesseract.js
js/doc-parser.js      Parser halaman PR/PO/PV
js/daftar.js          Baca Daftar Dokumen & Master (.xlsx)
js/normalize.js       Deskripsi standar, konversi satuan, hitung ulang
js/validate.js        Mesin aturan Langkah 0 – Tahap 3
js/output.js          Ringkasan, laporan, draft email, ekspor .xlsx
js/pipeline.js        Alur satu kali jalan
js/store.js           Run log, antrean persetujuan, konfigurasi (localStorage)
js/watch.js           Pemantauan folder
serve.ps1             Server statis localhost
testdata/             Paket uji K02 (fiktif)
tests/                Unit test, kunci jawaban, runner integrasi
```

## Keterbatasan & pertanyaan terbuka (dari PRD)

- Run log, antrean, dan konfigurasi tersimpan di **browser ini saja** (localStorage). Untuk audit, ekspor run log
  secara berkala; lokasi penyimpanan resmi masih pertanyaan terbuka IT/Finance.
- "Kirim" memakai mailto / .eml – email dikirim dari aplikasi email approver, bukan oleh aplikasi ini.
- Parser disetel untuk format dokumen K02 (template PR/PO/PV yang sama). Format vendor lain perlu penyesuaian `doc-parser.js`.
- Menunggu konfirmasi Finance MDS: persentase termin, batas Rp1.000, harga PO lebih rendah, PV kurang bayar tanpa termin
  (tersedia sebagai opsi di Pengaturan); Procurement: vendor PR vs PO (template PR tidak memuat vendor);
  IT: pemicu produksi (mailbox, folder jaringan, atau ekspor ERP).
