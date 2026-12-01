/* Unit test: utilitas parsing dan setiap aturan SOP dengan dokumen sintetis. */
(function () {
  var U = CAPEX.util;
  function rp(v) { return 'Rp' + Math.round(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }
  function page(no, lines) { return { pageNo: no, lines: lines.map(function (t) { return { text: t, items: [] }; }) }; }
  function rows(items) { return items.map(function (it, i) { return (i + 1) + ' ' + it[0] + ' ' + it[1] + ' ' + it[2] + ' ' + rp(it[3]) + ' ' + rp(it[4] !== undefined ? it[4] : it[1] * it[3]); }); }
  function sum(items) { return items.reduce(function (s, it) { return s + (it[4] !== undefined ? it[4] : it[1] * it[3]); }, 0); }
  function PR(items, code) {
    return page(1, ['PURCHASE REQUISITION (CAPEX)', 'No PR: PR-CPX-26-9001 Tanggal: 01-09-2026 Departemen: Uji', 'Kode CAPEX/Proyek: ' + (code || 'CPX-26-STR-07') + ' - Proyek uji',
      'No Deskripsi Qty Satuan Harga Estimasi Jumlah'].concat(rows(items)).concat(['Total estimasi: ' + rp(sum(items)) + ' (belum termasuk PPN)']));
  }
  function PO(items, o) {
    o = o || {};
    var d = sum(items);
    return page(2, ['PURCHASE ORDER', 'No PO: PO/CPX/09/9001 Tanggal: 05-09-2026', 'Ref PR: PR-CPX-26-9001 Kode CAPEX: ' + (o.code || 'CPX-26-STR-07'), 'Kepada: ' + (o.vendor || 'PT Vendor Uji'),
      'Termin pembayaran: ' + (o.termin || 'Pembayaran 100% setelah BAST'), 'No Deskripsi Qty Satuan Harga Satuan Jumlah'].concat(rows(items))
      .concat(['DPP ' + rp(d), 'PPN 11% ' + rp(Math.round(d * 0.11)), 'TOTAL ' + rp(d + Math.round(d * 0.11))]));
  }
  function PV(no, pageNo, items, o) {
    o = o || {};
    var d = sum(items);
    return page(pageNo, ['PAYMENT VOUCHER', 'No PV: PV/CPX/09/' + no + ' Tanggal: 20-09-2026', 'Dibayarkan kepada: ' + (o.vendor || 'PT Vendor Uji'),
      'Ref PO: PO/CPX/09/9001 Kode CAPEX: ' + (o.code || 'CPX-26-STR-07') + ' Jenis: ' + (o.jenis || 'Pelunasan'), 'No Deskripsi Qty Satuan Harga Satuan Jumlah'].concat(rows(items))
      .concat(['DPP ' + rp(d), 'PPN 11% ' + rp(Math.round(d * 0.11)), 'JUMLAH DIBAYAR ' + rp(d + Math.round(d * 0.11))]));
  }
  function runPack(pages, cfgPatch) {
    var cfg = Object.assign(JSON.parse(JSON.stringify(CAPEX.DEFAULT_CONFIG)), cfgPatch || {});
    var res = CAPEX.engine.run({ extracts: [{ fileName: 'uji.pdf', numPages: pages.length, pages: pages }], daftar: null, master: CAPEX.DEFAULT_MASTER, config: cfg });
    return res.packages[0];
  }
  function rules(pkg) { return pkg.findings.map(function (f) { return f.rule; }).sort().join(','); }

  var GON = 'Fixture gondola besi 120x45x180 cm', LED = 'Lampu panel LED 60x60 cm 40W', JASA = 'Jasa pemasangan racking', RACK = 'Selective racking 3 level beban 1.000 kg/level';

  window.runUnitTests = function () {
    var out = [];
    function t(name, fn) {
      try { var r = fn(); out.push({ name: name, ok: r === true || (r && r.ok), detail: r && r.detail ? r.detail : (r === true ? '' : JSON.stringify(r)) }); }
      catch (e) { out.push({ name: name, ok: false, detail: e.message }); }
    }
    function eq(a, b) { return a === b ? true : { ok: false, detail: 'dapat ' + JSON.stringify(a) + ', harap ' + JSON.stringify(b) }; }

    // FR-0.3 angka
    t('Angka Rp titik ribuan', function () { return eq(U.parseNumber('Rp9.800.000'), 9800000); });
    t('Angka dalam kurung = negatif', function () { return eq(U.parseNumber('(Rp1.080.000)'), -1080000); });
    t('Angka koma desimal', function () { return eq(U.parseNumber('1.234,5'), 1234.5); });
    t('Angka sebagai teks', function () { return eq(U.parseNumber(' 120 '), 120); });
    t('OCR "RP27000000"', function () { return eq(U.parseNumber('RP27000000'), 27000000); });
    // FR-0.2 tanggal
    t('Tanggal ISO', function () { return eq(U.parseDate('2026-09-11').iso, '2026-09-11'); });
    t('Tanggal MM/DD/YYYY tak ambigu', function () { return eq(U.parseDate('09/25/2026').iso, '2026-09-25'); });
    t('Tanggal "12 Sep 2026"', function () { return eq(U.parseDate('12 Sep 2026').iso, '2026-09-12'); });
    t('Tanggal serial Excel 46305', function () { return eq(U.parseDate(46305).iso, '2026-10-10'); });
    t('Tanggal ambigu ditandai, tidak ditebak', function () { var d = U.parseDate('10/12/2026'); return d.ambiguous && d.iso === null ? true : { ok: false, detail: JSON.stringify(d) }; });
    t('Tanggal dokumen DD-MM-YYYY', function () { return eq(U.parseDate('03-10-2026', 'DMY').iso, '2026-10-03'); });
    // FR-0.4 nomor
    t('PR-CPX-26-1001 = PR/CPX/2026/1001', function () { return eq(U.normDocNo('PR-CPX-26-1001'), U.normDocNo('PR/CPX/2026/1001')); });
    t('PO-CPX-10-3102 = PO/CPX/10/3102', function () { return eq(U.normDocNo('PO-CPX-10-3102'), U.normDocNo('PO/CPX/10/3102')); });

    // Aturan
    t('Dokumen identik -> Sesuai', function () {
      var it = [[GON, 10, 'unit', 4250000]];
      var p = runPack([PR(it), PO(it), PV(5001, 3, it)]);
      return eq(p.status + '|' + p.payment, 'Sesuai|Aman diproses');
    });
    t('Harga PO > PR -> temuan', function () { return eq(rules(runPack([PR([[GON, 10, 'unit', 4250000]]), PO([[GON, 10, 'unit', 4590000]])])), 'S1_PRICE'); });
    t('Harga PO < PR -> info penghematan, bukan temuan', function () {
      var p = runPack([PR([[GON, 10, 'unit', 4250000]]), PO([[GON, 10, 'unit', 4000000]])]);
      return p.findings.length === 0 && /penghematan/.test(p.rows[0].infos.join()) ? true : { ok: false, detail: rules(p) };
    });
    t('Harga PO < PR dengan konfigurasi "temuan"', function () { return eq(rules(runPack([PR([[GON, 10, 'unit', 4250000]]), PO([[GON, 10, 'unit', 4000000]])], { lowerPriceIsFinding: true })), 'S1_PRICE_LOWER'); });
    t('Batas pembulatan: selisih tepat Rp1.000 diabaikan', function () { return eq(rules(runPack([PR([[GON, 10, 'unit', 100000]]), PO([[GON, 10, 'unit', 100100]])])), ''); });
    t('Batas pembulatan: selisih Rp1.010 temuan', function () { return eq(rules(runPack([PR([[GON, 10, 'unit', 100000]]), PO([[GON, 10, 'unit', 100101]])])), 'S1_PRICE'); });
    t('Batas pembulatan dari konfigurasi (Rp0)', function () { return eq(rules(runPack([PR([[GON, 10, 'unit', 100000]]), PO([[GON, 10, 'unit', 100100]])], { roundingTolerance: 0 })), 'S1_PRICE'); });
    t('Qty PO > PR -> temuan', function () { return eq(rules(runPack([PR([[GON, 10, 'unit', 4250000]]), PO([[GON, 12, 'unit', 4250000]])])), 'S1_QTY'); });
    t('Item PO tidak ada di PR -> temuan', function () { return eq(rules(runPack([PR([[GON, 10, 'unit', 4250000]]), PO([[GON, 10, 'unit', 4250000], [LED, 4, 'pcs', 685000]])])), 'S1_ITEM'); });
    t('Konversi box -> pcs bukan temuan', function () { return eq(rules(runPack([PR([[LED, 24, 'pcs', 685000]]), PO([[LED, 6, 'box', 2740000]])])), ''); });
    t('Sinonim Deskripsi Setara bukan temuan', function () { return eq(rules(runPack([PR([[LED, 24, 'pcs', 685000]]), PO([['LED panel 600x600 mm 40 watt', 24, 'pcs', 685000]])])), ''); });
    t('Satuan tanpa konversi sah (total sama) -> temuan', function () { return eq(rules(runPack([PR([[GON, 12, 'unit', 4250000]]), PO([[GON, 12, 'set', 4250000]])])), 'S1_UNIT'); });
    t('Qty & harga saling menutupi -> temuan', function () { return eq(rules(runPack([PR([[GON, 10, 'unit', 4500000]]), PO([[GON, 15, 'unit', 3000000]])])), 'S1_OFFSET,S1_QTY'); });
    t('Kode CAPEX PO ≠ PR -> temuan', function () { var it = [[GON, 10, 'unit', 4250000]]; return eq(rules(runPack([PR(it, 'CPX-26-IT-03'), PO(it)])), 'S1_CODE'); });
    t('Kode CAPEX tidak ada di master -> temuan', function () { var it = [[GON, 10, 'unit', 4250000]]; return eq(rules(runPack([PR(it, 'CPX-26-XX-99'), PO(it, { code: 'CPX-26-XX-99' })])), 'S1_CODE_MASTER,S1_CODE_MASTER'); });
    t('Harga PV ≠ PO -> temuan', function () { var it = [[GON, 10, 'unit', 4250000]]; return eq(rules(runPack([PR(it), PO(it), PV(5001, 3, [[GON, 10, 'unit', 4300000]])])), 'S2_PRICE'); });
    t('Vendor PV ≠ PO -> temuan', function () { var it = [[GON, 10, 'unit', 4250000]]; return eq(rules(runPack([PR(it), PO(it), PV(5001, 3, it, { vendor: 'PT Lain' })])), 'S2_VENDOR'); });
    t('Item PV tidak ada di PO -> temuan', function () { var it = [[GON, 10, 'unit', 4250000]]; return eq(rules(runPack([PR(it), PO(it), PV(5001, 3, [[LED, 10, 'pcs', 685000]])])), 'S2_ITEM'); });
    t('Qty kumulatif semua PV > PO -> temuan', function () {
      var it = [[RACK, 18, 'bay', 9800000], [JASA, 120, 'bay', 750000]];
      var pvIt = [[RACK, 11, 'bay', 9800000], [JASA, 72, 'bay', 750000]];
      return eq(rules(runPack([PR(it), PO(it, { termin: 'Pembayaran per BAST bertahap' }), PV(5001, 3, pvIt, { jenis: 'BAST tahap 1' }), PV(5002, 4, pvIt, { jenis: 'BAST tahap 2' })])), 'S2_QTY,S2_QTY');
    });
    t('Bayar sebagian sesuai BAST bertahap bukan temuan', function () {
      var it = [[RACK, 18, 'bay', 9800000]];
      var p = runPack([PR(it), PO(it, { termin: 'Pembayaran per BAST bertahap' }), PV(5001, 3, [[RACK, 9, 'bay', 9800000]], { jenis: 'BAST tahap 1' })]);
      return eq(rules(p) + '|' + p.payment, '|Aman diproses');
    });
    t('Uang muka = termin % x DPP bukan temuan', function () {
      var it = [[GON, 10, 'unit', 4250000]];
      return eq(rules(runPack([PR(it), PO(it, { termin: 'Uang muka 30%, pelunasan 70% setelah BAST' }), PV(5001, 3, [['Uang muka 30% atas PO/CPX/09/9001', 1, 'lot', 12750000]], { jenis: 'Uang muka' })])), '');
    });
    t('Uang muka ≠ termin -> temuan', function () {
      var it = [[GON, 10, 'unit', 4250000]];
      return eq(rules(runPack([PR(it), PO(it, { termin: 'Uang muka 30%, pelunasan 70% setelah BAST' }), PV(5001, 3, [['Uang muka 50% atas PO/CPX/09/9001', 1, 'lot', 21250000]], { jenis: 'Uang muka' })])), 'S2_TERMIN');
    });
    t('Tahap PR-PO saja: kolom PV "-", tanpa kesimpulan bayar', function () {
      var it = [[GON, 10, 'unit', 4250000]];
      var p = runPack([PR(it), PO(it)]);
      var cells = CAPEX.output.laporanRows({ packages: [p] })[0].cells;
      return eq(cells[2] + '|' + cells[6] + '|' + p.payment, '-|-|Belum ada PV');
    });
    t('Nilai tidak terbaca -> Perlu review, tidak ditebak', function () {
      var pg = PO([[GON, 10, 'unit', 4250000]]);
      pg.lines[6].text = '1 ' + GON + ' 10 unit tidak terbaca Rp42.500.000';
      var p = runPack([PR([[GON, 10, 'unit', 4250000]]), pg]);
      return eq(rules(p) + '|' + p.rows[0].status, 'DATA_UNREADABLE|Perlu review');
    });
    t('Laporan memakai 14 kolom Template Validasi', function () { return eq(CAPEX.output.TEMPLATE_COLUMNS.length, 14); });
    return out;
  };
})();
