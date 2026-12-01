/* Utilitas parsing: angka Indonesia, tanggal campur, nomor dokumen (FR-0.2, 0.3, 0.4). */
window.CAPEX = window.CAPEX || {};

(function (C) {
  'use strict';

  /* Angka format Indonesia: "Rp9.800.000", "(Rp1.080.000)", "1.234,5", "  12 ", 12.
   * Mengembalikan { value, ambiguous, raw } ; value null jika tidak bisa dibaca. */
  function parseNumberEx(input) {
    if (input === null || input === undefined) return { value: null, ambiguous: false, raw: input };
    if (typeof input === 'number') return { value: isFinite(input) ? input : null, ambiguous: false, raw: input };
    var raw = String(input);
    var s = raw.trim();
    if (!s || s === '-' || /tidak terbaca/i.test(s)) return { value: null, ambiguous: false, raw: raw };
    var neg = false;
    if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
    s = s.replace(/^(-)\s*/, function () { neg = !neg; return ''; });
    s = s.replace(/^Rp\.?\s*/i, '').replace(/\s+/g, '');
    if (s.charAt(0) === '-') { neg = !neg; s = s.slice(1); }
    if (!/^[\d.,]+$/.test(s) || !/\d/.test(s)) return { value: null, ambiguous: false, raw: raw };
    var ambiguous = false;
    var hasDot = s.indexOf('.') >= 0, hasComma = s.indexOf(',') >= 0;
    var norm;
    if (hasDot && hasComma) {
      // Desimal = pemisah yang muncul terakhir
      if (s.lastIndexOf(',') > s.lastIndexOf('.')) norm = s.replace(/\./g, '').replace(',', '.');
      else norm = s.replace(/,/g, '');
    } else if (hasDot) {
      var dotParts = s.split('.');
      if (dotParts.length > 2 || (dotParts[1].length === 3)) norm = s.replace(/\./g, ''); // ribuan
      else norm = s; // "1.5" desimal
      if (dotParts.length === 2 && dotParts[1].length === 3 && dotParts[0].length <= 3 && dotParts[0] === '0') ambiguous = true;
    } else if (hasComma) {
      var cParts = s.split(',');
      if (cParts.length > 2) norm = s.replace(/,/g, ''); // gaya Inggris 1,000,000
      else {
        norm = s.replace(',', '.'); // koma desimal Indonesia
        if (cParts[1].length === 3) ambiguous = true; // "1,000" bisa 1 atau 1000
      }
    } else norm = s;
    var v = parseFloat(norm);
    if (!isFinite(v)) return { value: null, ambiguous: false, raw: raw };
    return { value: neg ? -v : v, ambiguous: ambiguous, raw: raw };
  }
  function parseNumber(input) { return parseNumberEx(input).value; }

  var MONTHS = {
    jan: 1, januari: 1, january: 1, feb: 2, februari: 2, february: 2, mar: 3, maret: 3, march: 3,
    apr: 4, april: 4, mei: 5, may: 5, jun: 6, juni: 6, june: 6, jul: 7, juli: 7, july: 7,
    agu: 8, agt: 8, agustus: 8, aug: 8, august: 8, sep: 9, sept: 9, september: 9,
    okt: 10, oktober: 10, oct: 10, october: 10, nov: 11, november: 11, des: 12, desember: 12, dec: 12, december: 12
  };

  function mkDate(y, m, d) {
    if (y < 100) y += 2000;
    if (m < 1 || m > 12 || d < 1 || d > 31) return null;
    var dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCMonth() !== m - 1) return null;
    return dt;
  }
  function iso(dt) { return dt ? dt.toISOString().slice(0, 10) : null; }

  /* Tanggal campur. order: 'DMY' (format dokumen PDF), 'MDY', atau 'auto' (kolom campur).
   * Mengembalikan { iso, ambiguous, alternatives[], format, raw, error } */
  function parseDate(input, order) {
    order = order || 'auto';
    var raw = input;
    if (input === null || input === undefined || input === '') return { iso: null, raw: raw, error: 'kosong' };
    if (input instanceof Date) return { iso: iso(input), raw: raw, format: 'Date' };
    var s = String(input).trim();
    // Serial Excel
    if (typeof input === 'number' || /^\d{5}(\.\d+)?$/.test(s)) {
      var n = Number(s);
      if (n > 20000 && n < 80000) {
        var dt = new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 86400000);
        return { iso: iso(dt), raw: raw, format: 'Excel serial' };
      }
    }
    var m;
    if ((m = s.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})$/))) {
      var d0 = mkDate(+m[1], +m[2], +m[3]);
      return d0 ? { iso: iso(d0), raw: raw, format: 'ISO' } : { iso: null, raw: raw, error: 'tanggal tidak valid' };
    }
    if ((m = s.match(/^(\d{1,2})[\s\-]+([A-Za-z]+)\.?[\s\-,]+(\d{2,4})$/))) {
      var mon = MONTHS[m[2].toLowerCase()];
      var d1 = mon && mkDate(+m[3], mon, +m[1]);
      return d1 ? { iso: iso(d1), raw: raw, format: 'D Mon YYYY' } : { iso: null, raw: raw, error: 'nama bulan tidak dikenal' };
    }
    if ((m = s.match(/^([A-Za-z]+)\.?\s+(\d{1,2}),?\s+(\d{2,4})$/))) {
      var mon2 = MONTHS[m[1].toLowerCase()];
      var d2 = mon2 && mkDate(+m[3], mon2, +m[2]);
      return d2 ? { iso: iso(d2), raw: raw, format: 'Mon D YYYY' } : { iso: null, raw: raw, error: 'nama bulan tidak dikenal' };
    }
    if ((m = s.match(/^(\d{1,2})([-\/.])(\d{1,2})\2(\d{2,4})$/))) {
      var a = +m[1], b = +m[3], y = +m[4];
      var dmy = mkDate(y, b, a), mdy = mkDate(y, a, b);
      if (dmy && !mdy) return { iso: iso(dmy), raw: raw, format: 'DD' + m[2] + 'MM' + m[2] + 'YYYY' };
      if (mdy && !dmy) return { iso: iso(mdy), raw: raw, format: 'MM' + m[2] + 'DD' + m[2] + 'YYYY' };
      if (!dmy && !mdy) return { iso: null, raw: raw, error: 'tanggal tidak valid' };
      if (a === b) return { iso: iso(dmy), raw: raw, format: 'DD/MM sama' };
      if (order === 'DMY') return { iso: iso(dmy), raw: raw, format: 'DD' + m[2] + 'MM' + m[2] + 'YYYY' };
      if (order === 'MDY') return { iso: iso(mdy), raw: raw, format: 'MM' + m[2] + 'DD' + m[2] + 'YYYY' };
      return { iso: null, raw: raw, ambiguous: true, alternatives: [iso(dmy), iso(mdy)], format: 'ambigu hari/bulan' };
    }
    return { iso: null, raw: raw, error: 'format tidak dikenal' };
  }

  /* Normalisasi nomor dokumen: PR-CPX-26-1001 = PR/CPX/2026/1001 -> "PR/CPX/2026/1001".
   * Segmen tahun hanya dikenali pada PR (PR-CPX-<tahun>-<no>); pada PO/PV segmen ke-3 adalah bulan. */
  function normDocNo(input) {
    if (!input) return '';
    var s = String(input).toUpperCase().replace(/^NO\.?\s*(PR|PO|PV)\s*:?\s*/, '').trim();
    var parts = s.split(/[\s\/\-_.]+/).filter(Boolean);
    if (!parts.length) return '';
    if (parts[0] === 'PR' && parts.length === 4 && /^\d{2}$/.test(parts[2])) parts[2] = '20' + parts[2];
    return parts.join('/');
  }

  function normText(s) {
    return String(s || '').toLowerCase().replace(/[“”"']/g, '').replace(/\s+/g, ' ').replace(/\s*([,()\/])\s*/g, '$1').trim();
  }
  function normUnit(s) { return String(s || '').toLowerCase().replace(/\s+/g, ' ').replace(/²/g, '2').trim(); }

  function fmtRp(v, signed) {
    if (v === null || v === undefined || !isFinite(v)) return '-';
    var neg = v < 0;
    var abs = Math.round(Math.abs(v));
    var str = 'Rp' + abs.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    if (neg) return '-' + str;
    return signed && v > 0 ? '+' + str : str;
  }
  function fmtQty(v) {
    if (v === null || v === undefined || !isFinite(v)) return '-';
    return (Math.round(v * 1000) / 1000).toString().replace('.', ',');
  }

  function addWorkingDays(date, n) {
    var d = new Date(date.getTime());
    while (n > 0) { d.setDate(d.getDate() + 1); var w = d.getDay(); if (w !== 0 && w !== 6) n--; }
    return d;
  }
  function fmtDateId(d) {
    var bln = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
    return d.getDate() + ' ' + bln[d.getMonth()] + ' ' + d.getFullYear();
  }
  function escapeHtml(s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  C.util = {
    parseNumber: parseNumber, parseNumberEx: parseNumberEx, parseDate: parseDate, normDocNo: normDocNo,
    normText: normText, normUnit: normUnit, fmtRp: fmtRp, fmtQty: fmtQty,
    addWorkingDays: addWorkingDays, fmtDateId: fmtDateId, escapeHtml: escapeHtml
  };
})(window.CAPEX);
