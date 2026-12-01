/* Alur satu kali jalan: baca file -> Langkah 0-3 -> hasil + output. Dipakai UI, pemantau folder, dan tes. */
window.CAPEX = window.CAPEX || {};

(function (C) {
  'use strict';

  function classifyFiles(files) {
    var pdfs = [], daftar = null, master = null, other = [];
    files.forEach(function (f) {
      var n = f.name.toLowerCase();
      if (n.endsWith('.pdf')) pdfs.push(f);
      else if (/\.xlsx?$/.test(n) && /master|konteks/.test(n)) master = f;
      else if (/\.xlsx?$/.test(n)) daftar = daftar || f;
      else other.push(f);
    });
    pdfs.sort(function (a, b) { return a.name.localeCompare(b.name); });
    return { pdfs: pdfs, daftar: daftar, master: master, other: other };
  }

  /* opts: { config, master, corrections, operator, ocr, onStatus, extractCache } */
  async function process(files, opts) {
    var t0 = Date.now();
    var st = opts.onStatus || function () {};
    var cls = classifyFiles(files);
    var master = opts.master;
    if (cls.master) { st('Membaca master ' + cls.master.name + '...'); master = await C.xlsxIn.readMaster(cls.master); }
    var daftar = null;
    if (cls.daftar) { st('Membaca Daftar Dokumen...'); daftar = await C.xlsxIn.readDaftar(cls.daftar); }
    var extracts = [];
    for (var i = 0; i < cls.pdfs.length; i++) {
      var f = cls.pdfs[i];
      var ck = f.name + '|' + (f.size || '') + '|' + (f.lastModified || '');
      if (opts.extractCache && opts.extractCache[ck]) { extracts.push(opts.extractCache[ck]); continue; }
      st('Membaca PDF ' + (i + 1) + '/' + cls.pdfs.length + ': ' + f.name);
      var ex = await C.pdf.extractPdf(f, { ocr: opts.ocr !== false, onStatus: st });
      if (opts.extractCache) opts.extractCache[ck] = ex;
      extracts.push(ex);
    }
    st('Menjalankan validasi...');
    var result = C.engine.run({ extracts: extracts, daftar: daftar, master: master, config: opts.config, corrections: opts.corrections });
    result.operator = opts.operator || '';
    result.durationMs = Date.now() - t0;
    result.ignoredFiles = cls.other.map(function (f) { return f.name; });
    result.masterUsed = master;
    result.ringkasan = C.output.ringkasan(result);
    result.emails = C.output.emails(result, opts.config);
    return result;
  }

  C.pipeline = { process: process, classifyFiles: classifyFiles };
})(window.CAPEX);
