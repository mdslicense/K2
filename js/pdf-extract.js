/* Ekstraksi teks PDF per halaman dengan posisi (pdf.js) dan OCR untuk halaman scan (FR-0.9). */
window.CAPEX = window.CAPEX || {};

(function (C) {
  'use strict';

  var OCR_MIN_CONF = 70;      // kata dengan confidence < ini dianggap "tidak terbaca"
  var SCANNED_MIN_CHARS = 25; // halaman dengan teks < ini dianggap gambar/scan

  function setupPdfJs() {
    if (!window.pdfjsLib) throw new Error('pdf.js belum dimuat (perlu koneksi internet ke cdnjs).');
    if (!pdfjsLib.GlobalWorkerOptions.workerSrc) {
      pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    }
  }

  /* Kelompokkan item teks pdf.js menjadi baris berdasarkan koordinat y. */
  function groupLines(items) {
    var arr = items.filter(function (it) { return it.str && it.str.trim(); }).map(function (it) {
      return { str: it.str, x: it.transform[4], y: it.transform[5], w: it.width, h: Math.abs(it.transform[3]) || 8 };
    });
    arr.sort(function (a, b) { return b.y - a.y || a.x - b.x; });
    var lines = [];
    arr.forEach(function (it) {
      var line = null;
      for (var i = lines.length - 1; i >= 0 && i >= lines.length - 3; i--) {
        if (Math.abs(lines[i].y - it.y) <= Math.max(2, it.h * 0.35)) { line = lines[i]; break; }
      }
      if (!line) { line = { y: it.y, items: [] }; lines.push(line); }
      line.items.push(it);
    });
    lines.forEach(function (l) {
      l.items.sort(function (a, b) { return a.x - b.x; });
      var t = '';
      l.items.forEach(function (it, idx) {
        if (idx > 0) {
          var prev = l.items[idx - 1];
          var gap = it.x - (prev.x + prev.w);
          if (gap > 0.8 && !/\s$/.test(t) && !/^\s/.test(it.str)) t += ' ';
        }
        t += it.str;
      });
      l.text = t.replace(/\s+/g, ' ').trim();
    });
    return lines;
  }

  var ocrWorkerPromise = null;
  function getOcrWorker(onStatus) {
    if (!window.Tesseract) return Promise.reject(new Error('tesseract.js belum dimuat (perlu koneksi internet).'));
    if (!ocrWorkerPromise) {
      onStatus && onStatus('Menyiapkan OCR (unduh model bahasa sekali saja)...');
      ocrWorkerPromise = Tesseract.createWorker('ind+eng');
    }
    return ocrWorkerPromise;
  }

  /* OCR satu halaman: hasil baris dengan kata dan confidence. */
  async function ocrPage(page, onStatus) {
    var viewport = page.getViewport({ scale: 2.5 });
    var canvas = document.createElement('canvas');
    canvas.width = Math.floor(viewport.width); canvas.height = Math.floor(viewport.height);
    await page.render({ canvasContext: canvas.getContext('2d'), viewport: viewport }).promise;
    var worker = await getOcrWorker(onStatus);
    onStatus && onStatus('OCR halaman scan...');
    var res = await worker.recognize(canvas);
    var data = res.data;
    var lines = [];
    (data.lines || []).forEach(function (ln) {
      var words = (ln.words || []).map(function (w) {
        return { str: w.text, conf: w.confidence, x: w.bbox.x0 / 2.5, w: (w.bbox.x1 - w.bbox.x0) / 2.5 };
      });
      if (!words.length) return;
      var text = words.map(function (w) { return w.str; }).join(' ').replace(/\s+/g, ' ').trim();
      var low = words.filter(function (w) { return w.conf < OCR_MIN_CONF; });
      lines.push({ y: viewport.height - ln.bbox.y0, text: text, items: words, ocr: true,
        conf: ln.confidence, lowConfWords: low.map(function (w) { return w.str; }) });
    });
    return { lines: lines, conf: data.confidence };
  }

  /* Baca seluruh PDF. Mengembalikan { fileName, pages:[{pageNo, lines, ocr, ocrConf, textChars}] } */
  async function extractPdf(file, opts) {
    opts = opts || {};
    setupPdfJs();
    var buf = file.arrayBuffer ? await file.arrayBuffer() : file.data;
    var pdf = await pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
    var pages = [];
    for (var p = 1; p <= pdf.numPages; p++) {
      var page = await pdf.getPage(p);
      var tc = await page.getTextContent();
      var chars = tc.items.reduce(function (n, it) { return n + (it.str || '').replace(/\s/g, '').length; }, 0);
      var entry = { pageNo: p, textChars: chars, ocr: false };
      if (chars < SCANNED_MIN_CHARS) {
        entry.ocr = true;
        if (opts.ocr === false) { entry.lines = []; entry.ocrError = 'OCR dimatikan'; }
        else {
          try {
            var o = await ocrPage(page, opts.onStatus);
            entry.lines = o.lines; entry.ocrConf = o.conf;
          } catch (e) { entry.lines = []; entry.ocrError = e.message || String(e); }
        }
      } else {
        entry.lines = groupLines(tc.items);
      }
      pages.push(entry);
    }
    return { fileName: file.name, numPages: pdf.numPages, pages: pages };
  }

  C.pdf = { extractPdf: extractPdf, groupLines: groupLines, OCR_MIN_CONF: OCR_MIN_CONF };
})(window.CAPEX);
