/* Konfigurasi aturan dan master data default.
 * Aturan (pembulatan, termin, harga lebih rendah) adalah asumsi latihan menurut SOP,
 * sehingga disimpan sebagai konfigurasi, bukan di-hardcode (FR-G.5). */
window.CAPEX = window.CAPEX || {};

CAPEX.DEFAULT_CONFIG = {
  version: 'rules-2026.12.01',
  sopVersion: 'K02_Konteks_SOP_CAPEX (Sesi 2, 2026)',
  roundingTolerance: 1000,         // FR-G.1 selisih pembulatan per baris yang diabaikan (Rp)
  ppnRate: 0.11,
  pph23Rate: 0.02,
  lowerPriceIsFinding: false,      // harga PO < PR: false = info penghematan (SOP)
  pvUnderpayWithoutTerminIsFinding: false, // open question PRD: PV bayar < PO tanpa termin/BAST
  vendorPrVsPoIsFinding: false,    // open question PRD: SOP tidak mengatur
  followUpWorkingDays: 3,          // tenggat tindak lanjut di draft email
  recipients: {
    procurement: 'procurement.capex@mds-fiktif.co.id',
    ap: 'ap.capex@mds-fiktif.co.id',
    cc: 'Budget & Reporting Section Head'
  }
};

/* Master default disalin dari K02_Konteks_Master_dan_Template.xlsx (data fiktif). */
CAPEX.DEFAULT_MASTER = {
  version: 'K02_Konteks_Master_dan_Template.xlsx (bawaan)',
  proyek: [
    ['CPX-26-STR-07', 'Renovasi Matahari Kelapa Gading'],
    ['CPX-26-STR-11', 'Pembukaan Matahari Bekasi Timur'],
    ['CPX-26-IT-03', 'Penggantian POS 20 toko'],
    ['CPX-26-DC-02', 'Racking gudang DC Cikarang'],
    ['CPX-26-STR-15', 'Upgrade AC Matahari Malang Town Square'],
    ['CPX-26-HO-01', 'Renovasi ruang rapat Head Office']
  ].map(function (r) { return { kode: r[0], nama: r[1] }; }),
  katalog: [
    ['Fixture gondola besi 120x45x180 cm', 'unit', 'Barang'],
    ['Lampu panel LED 60x60 cm 40W', 'pcs', 'Barang'],
    ['Jasa pemasangan plafon gypsum', 'm2', 'Jasa'],
    ['Fitting room modular 1,2x1,2 m', 'unit', 'Barang'],
    ['Counter kasir HPL 2 station', 'unit', 'Barang'],
    ['Jasa instalasi fixture toko', 'unit', 'Jasa'],
    ['Mesin POS all-in-one 15 inch', 'unit', 'Barang'],
    ['Printer struk thermal 80 mm', 'unit', 'Barang'],
    ['Barcode scanner 2D wireless', 'unit', 'Barang'],
    ['Jasa setup dan konfigurasi POS', 'unit', 'Jasa'],
    ['Selective racking 3 level beban 1.000 kg/level', 'bay', 'Barang'],
    ['Jasa pemasangan racking', 'bay', 'Jasa'],
    ['AC split duct 10 PK inverter', 'unit', 'Barang'],
    ['AC split 2 PK inverter', 'unit', 'Barang'],
    ['Jasa instalasi AC', 'unit', 'Jasa'],
    ['Meja rapat 12 orang veneer', 'unit', 'Barang'],
    ['Kursi rapat ergonomis mesh', 'unit', 'Barang'],
    ['Interactive display 75 inch', 'unit', 'Barang'],
    ['AC split 2 PK non-inverter', 'unit', 'Barang'],
    ['Jasa perawatan dan cuci AC', 'unit', 'Jasa'],
    ['Printer struk thermal 58 mm', 'unit', 'Barang'],
    ['Interactive display 65 inch', 'unit', 'Barang'],
    ['Jasa survei dan desain fixture', 'unit', 'Jasa'],
    ['Selective racking 2 level beban 1.000 kg/level', 'bay', 'Barang']
  ].map(function (r) { return { deskripsi: r[0], satuan: r[1], jenis: r[2] }; }),
  setara: [
    ['Air conditioner split 2PK inverter', 'AC split 2 PK inverter'],
    ['Thermal receipt printer 80mm', 'Printer struk thermal 80 mm'],
    ['LED panel 600x600 mm 40 watt', 'Lampu panel LED 60x60 cm 40W'],
    ['Kursi meeting mesh ergonomic', 'Kursi rapat ergonomis mesh'],
    ['Rak selective 3 tingkat kap. 1 ton/level', 'Selective racking 3 level beban 1.000 kg/level'],
    ['Instalasi unit AC (jasa)', 'Jasa instalasi AC']
  ].map(function (r) { return { dokumen: r[0], standar: r[1] }; }),
  konversi: [
    ['Lampu panel LED 60x60 cm 40W', 'box', 4, 'pcs'],
    ['Kursi rapat ergonomis mesh', 'set', 6, 'unit'],
    ['Jasa pemasangan plafon gypsum', 'meter persegi', 1, 'm2']
  ].map(function (r) { return { deskripsi: r[0], satuanDok: r[1], isi: r[2], satuanStd: r[3] }; })
};

/* Klausul SOP yang dirujuk setiap temuan (traceability). */
CAPEX.SOP = {
  STD: 'SOP Langkah standardisasi',
  T1: 'SOP Tahap 1 - PR vs PO',
  T2: 'SOP Tahap 2 - PO vs PV',
  R_ITEM: 'SOP Aturan temuan #1 (item tidak ada / berbeda)',
  R_QTY: 'SOP Aturan temuan #2 (qty melebihi)',
  R_PRICE_PO: 'SOP Aturan temuan #3 (harga satuan PO > PR)',
  R_PRICE_PV: 'SOP Aturan temuan #4 (harga satuan PV ≠ PO)',
  R_UNIT: 'SOP Aturan temuan #5 (satuan tanpa konversi sah)',
  R_OFFSET: 'SOP Aturan temuan #6 (qty & harga saling menutupi)',
  R_CODE: 'SOP Aturan temuan #7 (kode CAPEX / vendor)',
  R_TERMIN: 'SOP Aturan temuan #8 (uang muka = % termin dari DPP PO)',
  R_ROUND: 'SOP Aturan temuan #9 (pembulatan ≤ Rp1.000 diabaikan)',
  R_DPP: 'SOP Aturan temuan #10 (bandingkan DPP)',
  DATA: 'PRD FR-0 / FR-G.4 (data tidak lengkap atau tidak terbaca)'
};
