/* Standardisasi deskripsi & satuan (FR-0.5, 0.6) dan pengecekan aritmetika (FR-0.8). */
window.CAPEX = window.CAPEX || {};

(function (C) {
  'use strict';
  var U = C.util;

  function key(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, ''); }
  var UNIT_ALIAS = { units: 'unit', pc: 'pcs', piece: 'pcs', pieces: 'pcs', 'm²': 'm2', sqm: 'm2' };
  function unitKey(u) { var k = U.normUnit(u); return UNIT_ALIAS[k] || k; }

  function buildIndex(master) {
    var idx = { katalog: {}, setara: {}, konversi: {}, proyek: {}, master: master };
    master.katalog.forEach(function (k) { idx.katalog[key(k.deskripsi)] = k; });
    master.setara.forEach(function (s) { idx.setara[key(s.dokumen)] = s.standar; });
    master.konversi.forEach(function (k) { idx.konversi[key(k.deskripsi) + '|' + unitKey(k.satuanDok)] = k; });
    master.proyek.forEach(function (p) { idx.proyek[String(p.kode).toUpperCase()] = p; });
    return idx;
  }

  /* Normalisasi satu baris item dokumen. */
  function normLine(line, idx) {
    var n = { src: line, rawDesc: line.desc, rawUnit: line.unit };
    var dp = String(line.desc || '').match(/uang muka|down\s*payment|\bDP\b/i);
    if (dp) {
      n.isDp = true;
      var pct = String(line.desc).match(/(\d+(?:[.,]\d+)?)\s*%/);
      n.dpPct = pct ? U.parseNumber(pct[1]) : null;
      n.key = '__DP__'; n.std = 'Uang muka (termin)'; n.amount = line.amount;
      return n;
    }
    var k = key(line.desc);
    var kat = idx.katalog[k];
    if (kat) n.mappedVia = 'katalog';
    else if (idx.setara[k]) { kat = idx.katalog[key(idx.setara[k])] || { deskripsi: idx.setara[k], satuan: null, jenis: null }; n.mappedVia = 'Deskripsi Setara'; }
    if (kat) { n.std = kat.deskripsi; n.key = key(kat.deskripsi); n.unitStd = kat.satuan; n.jenis = kat.jenis; }
    else { n.std = line.desc; n.key = '?' + k; n.unitStd = null; n.unmapped = true; n.jenis = /^jasa\b/i.test(line.desc || '') ? 'Jasa' : null; }

    var uk = unitKey(line.unit);
    n.unitKey = uk;
    if (line.unreadable && line.unreadable.unit) { n.unitValid = false; n.unitUnreadable = true; }
    else if (n.unitStd && uk === unitKey(n.unitStd)) { n.factor = 1; n.unitValid = true; }
    else if (n.unitStd && idx.konversi[n.key + '|' + uk] && unitKey(idx.konversi[n.key + '|' + uk].satuanStd) === unitKey(n.unitStd)) {
      n.factor = idx.konversi[n.key + '|' + uk].isi; n.unitValid = true; n.converted = true;
    } else if (!n.unitStd) { n.factor = 1; n.unitValid = false; n.unitUnknownStd = true; }
    else { n.unitValid = false; }

    n.qty = line.qty; n.price = line.price; n.amount = line.amount;
    if (n.unitValid) {
      n.qtyStd = line.qty === null ? null : line.qty * n.factor;
      n.priceStd = line.price === null ? null : line.price / n.factor;
      n.unitOut = n.unitStd;
    } else {
      n.qtyStd = line.qty; n.priceStd = line.price; n.unitOut = line.unit;
    }
    return n;
  }

  function normDoc(doc, idx) {
    doc.nlines = doc.lines.map(function (l) { return normLine(l, idx); });
    return doc;
  }

  /* Hitung ulang qty x harga dan total dokumen (FR-0.8). */
  function arithmetic(doc, cfg) {
    var out = [];
    var sum = 0, sumOk = true, jasa = 0;
    doc.nlines.forEach(function (n) {
      var l = n.src;
      if (l.amount === null) sumOk = false; else sum += l.amount;
      if (n.jenis === 'Jasa' && l.amount !== null) jasa += l.amount;
      if (l.qty !== null && l.price !== null && l.amount !== null) {
        var calc = l.qty * l.price;
        var d = l.amount - calc;
        if (Math.abs(d) >= 0.5) out.push({ doc: doc, rowNo: l.rowNo, line: n, field: 'Jumlah baris', written: l.amount, computed: calc, diff: d });
      }
    });
    var t = doc.totals;
    var dppField = doc.type === 'PR' ? 'Total estimasi' : 'DPP';
    var dpp = doc.type === 'PR' ? t.totalEstimasi : t.dpp;
    if (sumOk && dpp !== undefined && dpp !== null && Math.abs(dpp - sum) >= 0.5)
      out.push({ doc: doc, field: dppField, written: dpp, computed: sum, diff: dpp - sum });
    if (doc.type !== 'PR' && t.ppn != null && t.dpp != null) {
      var ppn = Math.round(t.dpp * cfg.ppnRate);
      if (Math.abs(t.ppn - ppn) > 1) out.push({ doc: doc, field: 'PPN', written: t.ppn, computed: ppn, diff: t.ppn - ppn });
    }
    if (doc.type === 'PO' && t.total != null && t.dpp != null && t.ppn != null && Math.abs(t.total - (t.dpp + t.ppn)) >= 0.5)
      out.push({ doc: doc, field: 'TOTAL', written: t.total, computed: t.dpp + t.ppn, diff: t.total - (t.dpp + t.ppn) });
    if (doc.type === 'PV') {
      var pph = t.pph23 != null ? Math.abs(t.pph23) : 0;
      if (t.pph23 != null && sumOk && jasa > 0) {
        var pphCalc = Math.round(jasa * cfg.pph23Rate);
        if (Math.abs(pph - pphCalc) > 1) out.push({ doc: doc, field: 'PPh 23', written: pph, computed: pphCalc, diff: pph - pphCalc });
      }
      if (t.jumlahDibayar != null && t.dpp != null && t.ppn != null) {
        var jd = t.dpp + t.ppn - pph;
        if (Math.abs(t.jumlahDibayar - jd) >= 0.5) out.push({ doc: doc, field: 'Jumlah dibayar', written: t.jumlahDibayar, computed: jd, diff: t.jumlahDibayar - jd });
      }
    }
    return out;
  }

  C.normalize = { buildIndex: buildIndex, normDoc: normDoc, normLine: normLine, arithmetic: arithmetic, key: key, unitKey: unitKey };
})(window.CAPEX);
