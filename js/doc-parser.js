/* Parser halaman PR / PO / PV dari hasil ekstraksi PDF (teks + posisi, atau OCR). */
window.CAPEX = window.CAPEX || {};

(function (C) {
  'use strict';
  var U = C.util;

  var LABELS = ['No PR', 'No PO', 'No PV', 'Tanggal', 'Departemen', 'Kode CAPEX/Proyek', 'Kode CAPEX', 'Ref PR', 'Ref PO',
    'Kepada', 'Termin pembayaran', 'Dibayarkan kepada', 'Jenis', 'Disetujui'];
  var LABEL_RE = new RegExp('(' + LABELS.slice().sort(function (a, b) { return b.length - a.length; })
    .map(function (l) { return l.replace(/[\/]/g, '\\/').replace(/ /g, '\\s*'); }).join('|') + ')\\s*:', 'gi');
  var KNOWN_UNITS = ['meter persegi', 'unit', 'units', 'pcs', 'bay', 'm2', 'set', 'box', 'lot', 'ls', 'paket', 'buah', 'meter', 'm', 'lusin', 'roll', 'kg'];
  var MONEY_RE = /\(?\s*R[pP]\.?\s?[\d.,]+\s*\)?|\(?\b\d{1,3}(?:\.\d{3})+(?:,\d+)?\)?|\b\d{4,}\b/g;
  var FOOTER_RE = /^(DPP|PPN|PPh|TOTAL|JUMLAH DIBAYAR|Total estimasi|Subtotal|Sub total|Grand total)\b/i;

  function canonLabel(l) {
    var k = l.replace(/\s+/g, ' ').trim().toLowerCase();
    for (var i = 0; i < LABELS.length; i++) if (LABELS[i].toLowerCase() === k) return LABELS[i];
    return l;
  }
  function cleanOcr(s) { return String(s || '').replace(/[|\[\]{}]/g, ' ').replace(/\s+/g, ' ').trim(); }

  function classify(lines) {
    var head = lines.slice(0, 4).map(function (l) { return l.text.toUpperCase(); }).join(' ');
    if (/REQUISITION/.test(head)) return 'PR';
    if (/VOUCHER/.test(head)) return 'PV';
    if (/PURCHASE\s*ORDER/.test(head)) return 'PO';
    return null;
  }

  /* Ambil "Label: nilai" dari satu baris; nilai berhenti di label berikutnya. */
  function readFields(line, out, lowConf) {
    var text = cleanOcr(line.text);
    var m, hits = [];
    LABEL_RE.lastIndex = 0;
    while ((m = LABEL_RE.exec(text))) hits.push({ label: canonLabel(m[1]), start: m.index, end: m.index + m[0].length });
    hits.forEach(function (h, i) {
      var val = text.slice(h.end, i + 1 < hits.length ? hits[i + 1].start : text.length).trim();
      if (!(h.label in out)) {
        out[h.label] = val;
        if (lowConf && lowConf.length && lowConf.some(function (w) { return w && val.indexOf(cleanOcr(w)) >= 0 && cleanOcr(w).length > 1; })) {
          out['__low__' + h.label] = true;
        }
      }
    });
  }

  /* Baris tabel via pita kolom dari posisi x header (lapisan teks PDF). */
  function parseRowByColumns(line, cols) {
    var cells = { no: [], desc: [], qty: [], unit: [], price: [], amount: [] };
    line.items.forEach(function (it) {
      var cx = it.x + Math.max(0, it.w) / 2;
      var key = 'no';
      for (var i = 0; i < cols.length; i++) if (cx >= cols[i].x - 3) key = cols[i].key;
      // teks yang dimulai sebelum kolom berikutnya tapi lebar: pakai posisi awal
      cells[key].push(it.str.trim());
    });
    var r = {};
    Object.keys(cells).forEach(function (k) { r[k] = cells[k].join(' ').replace(/\s+/g, ' ').trim(); });
    if (!r.desc || r.qty === '' || r.unit === '') return null;
    return r;
  }

  /* Baris tabel via pola teks (OCR / cadangan). */
  function parseRowByText(text) {
    var t = cleanOcr(text);
    var unitAlt = KNOWN_UNITS.map(function (u) { return u.replace(/ /g, '\\s+'); }).join('|');
    var re = new RegExp('^(\\d{1,3})?\\s*(.+?)\\s+(\\d+(?:[.,]\\d+)?)\\s*\\]?\\s+(' + unitAlt + ')(?![\\/\\w.,])\\s*\\]?\\s*(.*)$', 'i');
    var m = t.match(re);
    if (!m) return null;
    var money = (m[5].match(MONEY_RE) || []).map(function (s) { return s.trim(); });
    return {
      no: m[1] || '', desc: m[2].trim(), qty: m[3], unit: m[4],
      price: money.length >= 2 ? money[money.length - 2] : (money.length === 1 ? '' : ''),
      amount: money.length >= 1 ? money[money.length - 1] : ''
    };
  }

  function lastMoney(text) {
    var all = cleanOcr(text).match(MONEY_RE);
    return all && all.length ? all[all.length - 1] : null;
  }

  function isLow(lowConf, str) {
    if (!lowConf || !lowConf.length || !str) return false;
    var s = cleanOcr(str);
    return lowConf.some(function (w) {
      var c = cleanOcr(w);
      return c && (c === s || (c.length > 1 && (s.indexOf(c) >= 0 || c.indexOf(s) >= 0)));
    });
  }

  /* Parse satu halaman. Mengembalikan dokumen atau { type:null } untuk halaman tak dikenal. */
  function parsePage(fileName, page) {
    var lines = page.lines || [];
    var doc = {
      type: classify(lines), file: fileName, page: page.pageNo, ocr: !!page.ocr, ocrConf: page.ocrConf,
      fields: {}, lines: [], totals: {}, issues: [], unreadable: []
    };
    if (page.ocrError) doc.issues.push('OCR gagal: ' + page.ocrError);
    if (!doc.type) { doc.issues.push('Jenis dokumen tidak dikenali di halaman ini'); return doc; }

    var headerIdx = -1;
    for (var i = 0; i < lines.length; i++) {
      var t = cleanOcr(lines[i].text);
      if (/Deskripsi/i.test(t) && /Qty/i.test(t) && /Jumlah/i.test(t)) { headerIdx = i; break; }
      readFields(lines[i], doc.fields, lines[i].lowConfWords);
    }
    // Kolom dari header (lapisan teks)
    var cols = null;
    if (headerIdx >= 0 && !page.ocr) {
      var map = { 'no': 'no', 'deskripsi': 'desc', 'qty': 'qty', 'satuan': 'unit', 'harga': 'price', 'jumlah': 'amount' };
      cols = [];
      lines[headerIdx].items.forEach(function (it) {
        var w = it.str.trim().toLowerCase().split(/\s+/)[0];
        if (map[w] && !cols.some(function (c) { return c.key === map[w]; })) cols.push({ key: map[w], x: it.x });
      });
      cols.sort(function (a, b) { return a.x - b.x; });
      if (cols.length < 5) cols = null;
    }

    var rowNo = 0;
    for (var j = headerIdx + 1; headerIdx >= 0 && j < lines.length; j++) {
      var ln = lines[j];
      var txt = cleanOcr(ln.text);
      if (!txt) continue; // FR-0.7 baris kosong
      if (FOOTER_RE.test(txt)) {
        var label = txt.match(FOOTER_RE)[1].toLowerCase();
        var mv = lastMoney(txt);
        var key = label === 'dpp' ? 'dpp' : label === 'ppn' ? 'ppn' : label === 'pph' ? 'pph23'
          : label === 'total estimasi' ? 'totalEstimasi' : label === 'jumlah dibayar' ? 'jumlahDibayar'
            : /sub/.test(label) ? 'subtotal' : 'total';
        if (!(key in doc.totals)) {
          var low = isLow(ln.lowConfWords, mv);
          doc.totals[key] = low ? null : U.parseNumber(mv);
          var fieldName = { dpp: 'DPP', ppn: 'PPN', pph23: 'PPh 23', totalEstimasi: 'Total estimasi', jumlahDibayar: 'Jumlah dibayar', subtotal: 'Subtotal', total: 'TOTAL' }[key];
          if (low || doc.totals[key] === null) doc.unreadable.push({ field: fieldName, raw: mv, reason: low ? 'OCR tidak yakin' : 'tidak ada angka' });
        }
        continue;
      }
      if (/^(Diajukan|Disiapkan|Dokumen fiktif|Disetujui|TTD)/i.test(txt)) break;
      var r = (cols && parseRowByColumns(ln, cols)) || parseRowByText(txt);
      if (!r) {
        if (/^\d{1,3}\s/.test(txt) || /Rp/i.test(txt)) doc.issues.push('Baris tabel tidak bisa diurai: "' + txt + '"');
        continue;
      }
      rowNo++;
      var item = { rowNo: rowNo, no: r.no || String(rowNo), desc: r.desc, unit: r.unit, raw: txt, unreadable: {} };
      [['qty', r.qty], ['price', r.price], ['amount', r.amount]].forEach(function (p) {
        var low = page.ocr && isLow(ln.lowConfWords, p[1]);
        var v = low ? null : U.parseNumber(p[1]);
        item[p[0]] = v;
        if (v === null) item.unreadable[p[0]] = low ? 'OCR tidak yakin ("' + p[1] + '")' : (p[1] ? 'tidak bisa dibaca ("' + p[1] + '")' : 'kosong');
      });
      if (page.ocr && isLow(ln.lowConfWords, r.unit)) item.unreadable.unit = 'OCR tidak yakin ("' + r.unit + '")';
      if (page.ocr) {
        // Angka hasil OCR hanya dipakai bila qty x harga = jumlah; selain itu dianggap tidak terbaca (FR-G.4)
        var nums = ['qty', 'price', 'amount'];
        var allRead = nums.every(function (k) { return item[k] !== null; });
        var ok = allRead && Math.abs(item.qty * item.price - item.amount) < 1;
        if (!ok) {
          nums.forEach(function (k) {
            if (item[k] === null) return;
            if (allRead || k === 'amount') {
              item.unreadable[k] = 'hasil OCR "' + r[k] + '" tidak bisa diverifikasi dengan qty x harga';
              item[k] = null;
            }
          });
        }
      }
      if (page.ocr && r.desc && ln.lowConfWords && ln.lowConfWords.some(function (w) { return cleanOcr(w).length > 2 && r.desc.indexOf(cleanOcr(w)) >= 0; })) {
        item.descLowConf = true;
      }
      doc.lines.push(item);
    }
    if (headerIdx < 0) doc.issues.push('Header tabel item tidak ditemukan');

    // Field header ke properti dokumen
    var f = doc.fields;
    var noKey = 'No ' + doc.type;
    doc.no = f[noKey] || null;
    doc.noLow = !!f['__low__' + noKey];
    doc.date = f['Tanggal'] ? U.parseDate(f['Tanggal'].split(/\s/)[0], 'DMY') : null;
    var kode = f['Kode CAPEX/Proyek'] || f['Kode CAPEX'] || '';
    var km = kode.match(/^([A-Z0-9]+(?:-[A-Z0-9]+)+)\s*(?:-\s*(.*))?$/i);
    doc.capexCode = km ? km[1].toUpperCase() : (kode || null);
    doc.capexLow = !!(f['__low__Kode CAPEX/Proyek'] || f['__low__Kode CAPEX']);
    doc.projectName = km && km[2] ? km[2].trim() : null;
    doc.dept = f['Departemen'] || null;
    doc.refPR = f['Ref PR'] || null;
    doc.refPO = f['Ref PO'] || null;
    doc.vendor = f['Kepada'] || f['Dibayarkan kepada'] || null;
    doc.vendorLow = !!(f['__low__Kepada'] || f['__low__Dibayarkan kepada']);
    doc.termin = f['Termin pembayaran'] || null;
    doc.jenis = f['Jenis'] || null;
    if (doc.termin) {
      var dp = doc.termin.match(/(?:uang muka|down\s*payment|DP)\s*(\d+(?:[.,]\d+)?)\s*%/i) || doc.termin.match(/(\d+(?:[.,]\d+)?)\s*%\s*(?:uang muka|DP)/i);
      doc.terminDp = dp ? U.parseNumber(dp[1]) : 0;
      doc.terminStaged = /bertahap|tahap|termin\s*\d/i.test(doc.termin);
    }
    if (doc.type === 'PV') {
      var jn = (doc.jenis || '').toLowerCase();
      doc.jenisType = /uang muka|down payment|\bdp\b/.test(jn) ? 'dp' : /pelunasan|final/.test(jn) ? 'pelunasan' : /bast|tahap|termin|progres/.test(jn) ? 'staged' : (jn ? 'lain' : null);
    }
    doc.noNorm = U.normDocNo(doc.no);
    if (doc.type === 'PR' && doc.totals.totalEstimasi !== undefined && doc.totals.dpp === undefined) doc.totals.dpp = doc.totals.totalEstimasi;
    ['no', 'vendor', 'capexCode'].forEach(function (k) {
      var low = k === 'no' ? doc.noLow : k === 'vendor' ? doc.vendorLow : doc.capexLow;
      if (low) doc.unreadable.push({ field: k === 'no' ? 'No ' + doc.type : k === 'vendor' ? 'Vendor' : 'Kode CAPEX', raw: doc[k], reason: 'OCR tidak yakin' });
    });
    return doc;
  }

  C.docParser = { parsePage: parsePage, parseRowByText: parseRowByText, KNOWN_UNITS: KNOWN_UNITS };
})(window.CAPEX);
