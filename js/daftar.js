/* Membaca Daftar Dokumen (.xlsx) dan Master (.xlsx) dengan SheetJS. */
window.CAPEX = window.CAPEX || {};

(function (C) {
  'use strict';
  var U = C.util;

  async function readWorkbook(file) {
    if (!window.XLSX) throw new Error('SheetJS belum dimuat (perlu koneksi internet ke cdnjs).');
    var buf = await file.arrayBuffer();
    return XLSX.read(new Uint8Array(buf), { type: 'array', cellDates: false });
  }
  function sheetRows(wb, name) {
    var sn = wb.SheetNames.find(function (n) { return n.trim().toLowerCase() === name.toLowerCase(); });
    if (!sn) return null;
    return XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, raw: true, defval: '' });
  }
  function findCol(header, patterns) {
    for (var i = 0; i < header.length; i++) {
      var h = String(header[i]).toLowerCase();
      if (patterns.some(function (p) { return p.test(h); })) return i;
    }
    return -1;
  }

  /* Daftar Dokumen -> { rows:[...], notes:[...] } */
  async function readDaftar(file) {
    var wb = await readWorkbook(file);
    var rows = sheetRows(wb, 'Daftar Dokumen');
    var notes = [];
    if (!rows) {
      // cadangan: sheet pertama yang punya kolom "Nomor"
      for (var s = 0; s < wb.SheetNames.length && !rows; s++) {
        var r = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[s]], { header: 1, raw: true, defval: '' });
        if (r.length && r[0].some(function (h) { return /nomor/i.test(h); })) { rows = r; notes.push('Sheet "Daftar Dokumen" tidak ada; dipakai sheet "' + wb.SheetNames[s] + '".'); }
      }
    }
    if (!rows || !rows.length) return { rows: [], notes: ['Daftar Dokumen tidak berisi data yang bisa dibaca.'], file: file.name };
    var h = rows[0];
    var ci = {
      tanggal: findCol(h, [/tanggal/]), pengirim: findCol(h, [/pengirim|sender/]), subjek: findCol(h, [/subjek|subject/]),
      jenis: findCol(h, [/jenis/]), nomor: findCol(h, [/nomor|no\.? dok/]), file: findCol(h, [/file|pdf/]), halaman: findCol(h, [/halaman|page/])
    };
    Object.keys(ci).forEach(function (k) { if (ci[k] < 0) notes.push('Kolom "' + k + '" tidak ditemukan di Daftar Dokumen.'); });
    var out = [];
    var mdySeen = false, dmySeen = false;
    for (var i = 1; i < rows.length; i++) {
      var row = rows[i];
      var nomor = ci.nomor >= 0 ? String(row[ci.nomor]).trim() : '';
      if (!nomor && !row.some(function (c) { return String(c).trim(); })) continue; // baris kosong
      if (/^total|^jumlah/i.test(String(row[0]))) continue;
      var tgl = ci.tanggal >= 0 ? U.parseDate(row[ci.tanggal], 'auto') : null;
      if (tgl && /^MM/.test(tgl.format || '')) mdySeen = true;
      if (tgl && /^DD/.test(tgl.format || '')) dmySeen = true;
      var jenisRaw = ci.jenis >= 0 ? String(row[ci.jenis]) : '';
      var type = /requisition|\bPR\b/i.test(jenisRaw) ? 'PR' : /voucher|\bPV\b/i.test(jenisRaw) ? 'PV' : /order|\bPO\b/i.test(jenisRaw) ? 'PO' : (nomor.slice(0, 2).toUpperCase());
      out.push({
        excelRow: i + 1, tanggal: tgl, tanggalRaw: ci.tanggal >= 0 ? row[ci.tanggal] : '',
        pengirim: ci.pengirim >= 0 ? String(row[ci.pengirim]) : '', subjek: ci.subjek >= 0 ? String(row[ci.subjek]) : '',
        type: type, nomor: nomor, nomorNorm: U.normDocNo(nomor),
        file: ci.file >= 0 ? String(row[ci.file]).trim() : '', halaman: ci.halaman >= 0 ? U.parseNumber(row[ci.halaman]) : null
      });
    }
    return { rows: out, notes: notes, file: file.name, columnHint: mdySeen && !dmySeen ? 'MDY' : dmySeen && !mdySeen ? 'DMY' : null };
  }

  /* Master xlsx -> objek master (format sama dengan CAPEX.DEFAULT_MASTER) */
  async function readMaster(file) {
    var wb = await readWorkbook(file);
    function body(name) { var r = sheetRows(wb, name); return r ? r.slice(1).filter(function (x) { return String(x[0]).trim(); }) : null; }
    var proyek = body('Master Proyek CAPEX'), katalog = body('Katalog Item'), setara = body('Deskripsi Setara'), konversi = body('Konversi Satuan');
    var missing = [];
    if (!proyek) missing.push('Master Proyek CAPEX');
    if (!katalog) missing.push('Katalog Item');
    if (!setara) missing.push('Deskripsi Setara');
    if (!konversi) missing.push('Konversi Satuan');
    if (missing.length) throw new Error('Sheet master tidak ditemukan: ' + missing.join(', '));
    var template = sheetRows(wb, 'Template Validasi');
    return {
      version: file.name + ' (diunggah ' + new Date().toISOString().slice(0, 16).replace('T', ' ') + ')',
      proyek: proyek.map(function (r) { return { kode: String(r[0]).trim(), nama: String(r[1]).trim() }; }),
      katalog: katalog.map(function (r) { return { deskripsi: String(r[0]).trim(), satuan: String(r[1]).trim(), jenis: String(r[2]).trim() }; }),
      setara: setara.map(function (r) { return { dokumen: String(r[0]).trim(), standar: String(r[1]).trim() }; }),
      konversi: konversi.map(function (r) { return { deskripsi: String(r[0]).trim(), satuanDok: String(r[1]).trim(), isi: U.parseNumber(r[2]), satuanStd: String(r[3]).trim() }; }),
      templateColumns: template && template[0] ? template[0].map(String) : null
    };
  }

  C.xlsxIn = { readDaftar: readDaftar, readMaster: readMaster };
})(window.CAPEX);
