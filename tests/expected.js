/* Kunci jawaban paket uji K02, disusun manual dari isi PDF sesuai SOP (bukan dari keluaran aplikasi).
 * required: aturan yang WAJIB muncul untuk PO itu (count = jumlah minimum temuan aturan tsb).
 * allowed : aturan tambahan yang boleh muncul (mis. data tidak terbaca di halaman scan).
 * Aturan lain yang muncul dihitung sebagai positif palsu. */
window.EXPECTED = {
  S1: {
    'PO/CPX/08/3101': { status: 'Sesuai', payment: 'Belum ada PV', required: {} , why: 'PR = PO' },
    'PO/CPX/08/3102': { status: 'Perlu review', payment: 'Tahan pembayaran', required: { S1_PRICE: 1 }, why: 'Racking Rp9.800.000 -> Rp10.584.000' },
    'PO/CPX/08/3103': { status: 'Perlu review', payment: 'Tahan pembayaran', required: { S1_QTY: 1 }, why: 'AC 2 PK 24 -> 28 unit' },
    'PO/CPX/08/3104': { status: 'Sesuai', payment: 'Belum ada PV', required: {}, why: 'Sinonim printer + harga jasa lebih rendah (info penghematan)' }
  },
  S2: {
    'PO/CPX/09/3101': { status: 'Sesuai', payment: 'Aman diproses', required: {}, why: 'PR = PO = PV' },
    'PO/CPX/09/3102': { status: 'Perlu review', payment: 'Tahan pembayaran', required: { S1_QTY: 1, S1_OFFSET: 1 }, why: '18 -> 27 unit, harga turun, total sama' },
    'PO/CPX/09/3103': { status: 'Perlu review', payment: 'Tahan pembayaran', required: { S1_UNIT: 1 }, why: 'AC 2 PK: unit -> set tanpa konversi' },
    'PO/CPX/09/3104': { status: 'Sesuai', payment: 'Aman diproses', required: {}, why: 'Uang muka 30% x DPP tepat' },
    'PO/CPX/09/3105': { status: 'Perlu review', payment: 'Tahan pembayaran', required: { S2_ITEM: 1 }, why: 'PV bayar AC non-inverter, PO inverter' },
    'PO/CPX/09/3106': { status: 'Perlu review', payment: 'Tahan pembayaran', required: { S2_PRICE: 1 }, why: 'Display 75" Rp68jt -> Rp71,4jt di PV; kursi set = 6 unit sah' }
  },
  S3: {
    'PO/CPX/10/3101': { status: 'Sesuai', payment: 'Aman diproses', required: {}, why: 'Ref PR format slash + sinonim AC di PV' },
    'PO/CPX/10/3102': { status: 'Perlu review', payment: 'Tahan pembayaran', required: { S2_QTY: 2 }, why: '2 PV BAST: 22 vs 18 bay, 144 vs 120 bay' },
    'PO/CPX/10/3103': { status: 'Perlu review', payment: 'Tahan pembayaran', required: { S2_TERMIN: 1 }, why: 'Uang muka 50% padahal termin 30%' },
    'PO/CPX/10/3104': { status: 'Perlu review', payment: 'Tahan pembayaran', required: { S2_VENDOR: 1 }, why: 'PV ke PT Graha Interior Nusa, PO PT Fixture Kreasi Utama' },
    'PO/CPX/10/3105': { status: 'Perlu review', payment: 'Tahan pembayaran', required: { S1_CODE: 1 }, why: 'PR CPX-26-IT-03, PO CPX-26-STR-07' },
    'PO/CPX/10/3106': { status: 'Perlu review', payment: 'Tahan pembayaran', required: { S1_QTY: 1, S1_OFFSET: 1 }, why: '18 -> 27 bay saling menutupi; jasa PV Rp400 = pembulatan' },
    'PO/CPX/10/3107': { status: 'Perlu review', payment: 'Tahan pembayaran', required: { S2_ITEM: 1 }, allowed: ['DATA_UNREADABLE', 'DATA_CALC'], why: 'Halaman PV scan; jasa survei & desain dibayar, PO jasa instalasi' }
  },
  S5: {
    'PO/CPX/11/3101': { status: 'Sesuai', payment: 'Aman diproses', required: {}, why: 'Semua sama' },
    'PO/CPX/11/3102': { status: 'Perlu review', payment: 'Tahan pembayaran', required: { S1_PRICE: 1 }, why: 'Gondola Rp4.250.000 -> Rp4.590.000' },
    'PO/CPX/11/3103': { status: 'Perlu review', payment: 'Tahan pembayaran', required: { S2_ITEM: 1 }, why: 'PV bayar racking 2 level, PO 3 level' },
    'PO/CPX/11/3104': { status: 'Perlu review', payment: 'Tahan pembayaran', required: { S1_UNIT: 1 }, why: 'AC 2 PK: unit -> set tanpa konversi' },
    'PO/CPX/11/3105': { status: 'Sesuai', payment: 'Aman diproses', required: {}, why: 'Uang muka 30% x DPP tepat' }
  }
};
