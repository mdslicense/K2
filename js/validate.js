/* Mesin validasi: Langkah 0 (cek & rapikan data), Tahap 1 PR vs PO, Tahap 2 PO vs PV, Tahap 3 rekonsiliasi.
 * Fungsi murni: input sama -> hasil sama (determinism). */
window.CAPEX = window.CAPEX || {};

(function (C) {
  'use strict';
  var U = C.util, N = C.normalize, SOP = C.SOP;
  var EPS = 1e-6;

  function ref(doc, rowNo) {
    return { type: doc.type, no: doc.no || '(tanpa nomor)', file: doc.file, page: doc.page, row: rowNo || null };
  }
  function refText(r) {
    return r.type + ' ' + r.no + ' (' + r.file + ' hal. ' + r.page + (r.row ? ' baris ' + r.row : '') + ')';
  }
  function fq(v, unit) { return v === null || v === undefined ? 'tidak terbaca' : U.fmtQty(v) + (unit ? ' ' + unit : ''); }
  function vendorKey(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, ''); }

  /* Kumpulkan baris per kunci item standar untuk satu dokumen atau beberapa dokumen. */
  function aggregate(docs) {
    var map = {}, order = [];
    docs.forEach(function (d) {
      d.nlines.forEach(function (n) {
        if (n.isDp) return;
        var a = map[n.key];
        if (!a) { a = map[n.key] = { key: n.key, std: n.std, jenis: n.jenis, lines: [], qty: 0, amount: 0, unitValid: true, units: {}, unreadable: false }; order.push(n.key); }
        a.lines.push({ n: n, doc: d });
        if (n.qtyStd === null) { a.unreadable = true; a.qtyNull = true; } else a.qty += n.qtyStd;
        if (n.amount === null) { a.unreadable = true; a.amtNull = true; } else a.amount += n.amount;
        if (n.priceStd === null || Object.keys(n.src.unreadable || {}).length) a.unreadable = true;
        if (!n.unitValid) a.unitValid = false;
        a.units[n.unitOut || '?'] = true;
        if (a.price === undefined) a.price = n.priceStd;
        a.unit = n.unitOut;
      });
    });
    // Nilai yang sebagian tidak terbaca tidak dijumlahkan sebagian (FR-G.4)
    order.forEach(function (k) { if (map[k].qtyNull) map[k].qty = null; if (map[k].amtNull) map[k].amount = null; });
    return { map: map, order: order };
  }

  /* Bandingkan satuan dua sisi: 'ok' (sebanding), 'bad' (tanpa konversi sah). */
  function unitCompat(a, b) {
    if (a.unitValid && b.unitValid) return 'ok';
    var ua = Object.keys(a.units), ub = Object.keys(b.units);
    if (ua.length === 1 && ub.length === 1 && N.unitKey(ua[0]) === N.unitKey(ub[0])) return 'ok';
    return 'bad';
  }

  function run(opts) {
    var t0 = Date.now();
    var cfg = opts.config, master = opts.master;
    var tol = cfg.roundingTolerance;
    var idx = N.buildIndex(master);
    var catatan = [];
    var corrections = opts.corrections || {};
    var appliedCorrections = [];
    function note(kat, teks, src) { catatan.push({ kategori: kat, teks: teks, sumber: src || '-' }); }

    /* ---------- Langkah 0: parse, inventaris, rapikan ---------- */
    var docs = [];
    (opts.extracts || []).forEach(function (ex) {
      ex.pages.forEach(function (p) {
        var d = C.docParser.parsePage(ex.fileName, p);
        var where = ex.fileName + ' hal. ' + p.pageNo;
        if (p.ocr) note('Halaman scan', 'Halaman tanpa lapisan teks; dibaca dengan OCR (confidence rata-rata ' + (p.ocrConf != null ? Math.round(p.ocrConf) + '%' : '-') + '). Semua nilai yang tidak terbaca jelas ditandai "tidak terbaca".', where);
        d.issues.forEach(function (s) { note('Struktur dokumen', s, where); });
        // Koreksi manual operator (setelah cek PDF asli)
        d.lines.forEach(function (l) {
          ['qty', 'price', 'amount', 'unit'].forEach(function (f) {
            var ck = ex.fileName + '|' + p.pageNo + '|' + l.rowNo + '|' + f;
            if (corrections[ck] !== undefined && corrections[ck] !== '') {
              var cv = corrections[ck];
              appliedCorrections.push({ key: ck, field: f, from: l[f], to: cv.value, reason: cv.reason, by: cv.by, at: cv.at });
              l[f] = f === 'unit' ? String(cv.value) : U.parseNumber(cv.value);
              delete l.unreadable[f];
            }
          });
        });
        if (d.type) docs.push(d);
      });
    });

    // Inventaris vs Daftar Dokumen (FR-0.1)
    var daftar = opts.daftar;
    var missingByPo = {};
    if (!daftar) {
      note('Kelengkapan', 'Daftar Dokumen tidak dilampirkan; pemeriksaan kelengkapan dan peta PR-PO-PV hanya memakai isi PDF.', '-');
    } else {
      daftar.notes.forEach(function (s) { note('Daftar Dokumen', s, daftar.file); });
      var used = {};
      docs.forEach(function (d) {
        var rows = daftar.rows.filter(function (r) { return r.file === d.file && r.halaman === d.page; });
        if (!rows.length) { note('Kelengkapan', 'Halaman ' + d.type + ' ' + (d.no || '') + ' tidak tercatat di Daftar Dokumen (dokumen ekstra).', d.file + ' hal. ' + d.page); return; }
        var r = rows[0]; used[r.excelRow] = true;
        if (rows.length > 1) note('Daftar Dokumen', 'Lebih dari satu baris Daftar menunjuk halaman yang sama.', daftar.file + ' baris ' + rows.map(function (x) { return x.excelRow; }).join(', '));
        if ((d.noLow || !d.no) && r.nomor) {
          note('Halaman scan', 'Nomor ' + d.type + ' di halaman tidak terbaca jelas ("' + (d.no || '-') + '"); dipakai nomor dari Daftar Dokumen: ' + r.nomor + '. Mohon cek ulang di PDF.', d.file + ' hal. ' + d.page);
          d.no = r.nomor; d.noNorm = r.nomorNorm; d.noFromDaftar = true;
        } else if (r.nomorNorm && d.noNorm !== r.nomorNorm) {
          note('Kelengkapan', 'Nomor di Daftar (' + r.nomor + ') berbeda dengan nomor di halaman (' + d.no + ').', d.file + ' hal. ' + d.page);
        }
        if (r.type && r.type !== d.type) note('Kelengkapan', 'Jenis dokumen di Daftar (' + r.type + ') berbeda dengan halaman (' + d.type + ').', d.file + ' hal. ' + d.page);
        var sm = r.subjek.match(/\s-\s(.+)$/);
        var pj = d.capexCode && idx.proyek[d.capexCode];
        if (sm && pj && N.key(sm[1]) !== N.key(pj.nama)) note('Proyek', 'Subjek email menyebut proyek "' + sm[1].trim() + '" tetapi kode CAPEX di halaman ' + d.capexCode + ' adalah "' + pj.nama + '".', daftar.file + ' baris ' + r.excelRow);
        d.daftarRow = r;
      });
      var fileNames = {};
      (opts.extracts || []).forEach(function (ex) { fileNames[ex.fileName] = ex.numPages; });
      daftar.rows.forEach(function (r) {
        if (!used[r.excelRow]) {
          var why = fileNames[r.file] === undefined ? 'file PDF "' + r.file + '" tidak dilampirkan' : 'halaman ' + r.halaman + ' tidak ada / tidak dikenali di ' + r.file;
          note('Kelengkapan', 'Dokumen ' + r.type + ' ' + r.nomor + ' tercatat di Daftar tetapi ' + why + '.', daftar.file + ' baris ' + r.excelRow);
          var m = r.file.match(/PO-?CPX-?(\d+)-?(\d+)/i);
          var poKey = m ? U.normDocNo('PO/CPX/' + m[1] + '/' + m[2]) : (r.type === 'PO' ? r.nomorNorm : null);
          if (poKey) (missingByPo[poKey] = missingByPo[poKey] || []).push(r);
        }
        if (r.tanggal) {
          if (r.tanggal.ambiguous) {
            var hint = daftar.columnHint === 'MDY' ? ' Baris lain di kolom ini memakai MM/DD/YYYY, sehingga kemungkinan ' + r.tanggal.alternatives[1] + ', tetapi tidak diasumsikan.' : '';
            note('Tanggal', 'Tanggal email "' + r.tanggalRaw + '" ambigu (bisa ' + r.tanggal.alternatives[0] + ' atau ' + r.tanggal.alternatives[1] + ').' + hint, daftar.file + ' baris ' + r.excelRow);
          } else if (r.tanggal.error) note('Tanggal', 'Tanggal email "' + r.tanggalRaw + '" tidak bisa dibaca (' + r.tanggal.error + ').', daftar.file + ' baris ' + r.excelRow);
        }
      });
    }

    // Normalisasi + aritmetika
    var arith = [];
    docs.forEach(function (d) {
      N.normDoc(d, idx);
      var where = d.file + ' hal. ' + d.page;
      d.nlines.forEach(function (n) {
        if (n.isDp) return;
        if (n.mappedVia === 'Deskripsi Setara') note('Standardisasi', 'Deskripsi "' + n.rawDesc + '" distandarkan menjadi "' + n.std + '" (Deskripsi Setara) - bukan temuan.', where + ' baris ' + n.src.rowNo);
        if (n.unmapped) note('Standardisasi', 'Deskripsi "' + n.rawDesc + '" tidak ada di Katalog Item / Deskripsi Setara; dicocokkan apa adanya.', where + ' baris ' + n.src.rowNo);
        if (n.converted) note('Standardisasi', 'Satuan "' + n.rawUnit + '" dikonversi ke ' + n.unitStd + ' (1 ' + n.rawUnit + ' = ' + n.factor + ' ' + n.unitStd + ') - bukan temuan.', where + ' baris ' + n.src.rowNo);
        if (n.src.descLowConf) note('Halaman scan', 'Deskripsi hasil OCR kurang yakin: "' + n.rawDesc + '" (dibaca sebagai "' + n.std + '"). Mohon cek ulang.', where + ' baris ' + n.src.rowNo);
        Object.keys(n.src.unreadable).forEach(function (f) {
          var label = { qty: 'Qty', price: 'Harga satuan', amount: 'Jumlah', unit: 'Satuan' }[f];
          note('Tidak terbaca', label + ' "' + n.std + '" tidak terbaca: ' + n.src.unreadable[f] + '. Nilai tidak diisi dari perkiraan.', where + ' baris ' + n.src.rowNo, { fixKey: d.file + '|' + d.page + '|' + n.src.rowNo + '|' + f });
          catatan[catatan.length - 1].fixKey = d.file + '|' + d.page + '|' + n.src.rowNo + '|' + f;
        });
      });
      d.unreadable.forEach(function (u) { note('Tidak terbaca', u.field + ' tidak terbaca jelas (' + u.reason + (u.raw ? ': "' + u.raw + '"' : '') + ').', where); });
      N.arithmetic(d, cfg).forEach(function (a) {
        arith.push(a);
        note('Hitung ulang', a.field + ' ' + d.type + ' ' + (d.no || '') + ': tertulis ' + U.fmtRp(a.written) + ', hitung ulang ' + U.fmtRp(a.computed) + ' (selisih ' + U.fmtRp(a.diff, true) + ')' + (Math.abs(a.diff) <= tol ? ' - dalam batas pembulatan Rp' + tol.toLocaleString('id-ID') + ', diabaikan.' : ' - melebihi batas pembulatan.'), where + (a.rowNo ? ' baris ' + a.rowNo : ''));
      });
    });

    /* ---------- Kelompokkan paket PR -> PO -> PV ---------- */
    var prs = docs.filter(function (d) { return d.type === 'PR'; });
    var pos = docs.filter(function (d) { return d.type === 'PO'; });
    var pvs = docs.filter(function (d) { return d.type === 'PV'; });
    var usedPr = {}, usedPv = {};
    pos.sort(function (a, b) { return (a.noNorm || '').localeCompare(b.noNorm || '') || a.file.localeCompare(b.file); });
    var seenPo = {};
    pos.forEach(function (po) {
      if (seenPo[po.noNorm]) note('Kelengkapan', 'Nomor PO ' + po.no + ' muncul lebih dari sekali.', po.file + ' hal. ' + po.page);
      seenPo[po.noNorm] = true;
    });

    var packages = pos.map(function (po) {
      var refPr = U.normDocNo(po.refPR);
      var pr = prs.find(function (p) { return refPr && p.noNorm === refPr; }) || null;
      var prSameFile = prs.find(function (p) { return p.file === po.file; });
      if (!pr && prSameFile) {
        pr = prSameFile;
        note('Kelengkapan', 'Ref PR di PO ' + po.no + ' ("' + (po.refPR || '-') + '") tidak cocok dengan PR mana pun; dipakai PR di file yang sama (' + pr.no + ').', po.file + ' hal. ' + po.page);
      } else if (pr && refPr && po.refPR !== pr.no) {
        note('Standardisasi', 'Nomor PR ditulis "' + po.refPR + '" di PO dan "' + pr.no + '" di PR; setelah normalisasi sama (' + refPr + ').', po.file + ' hal. ' + po.page);
      }
      if (pr) usedPr[pr.file + '#' + pr.page] = true;
      var myPvs = pvs.filter(function (v) {
        var r = U.normDocNo(v.refPO);
        return (r && r === po.noNorm) || (!r && v.file === po.file);
      });
      myPvs.forEach(function (v) { usedPv[v.file + '#' + v.page] = true; });
      myPvs.sort(function (a, b) { return ((a.date && a.date.iso) || '').localeCompare((b.date && b.date.iso) || '') || (a.noNorm || '').localeCompare(b.noNorm || ''); });
      return { po: po, pr: pr, pvs: myPvs, findings: [], rows: [], infos: [] };
    });
    prs.forEach(function (p) { if (!usedPr[p.file + '#' + p.page]) note('Kelengkapan', 'PR ' + p.no + ' belum memiliki PO di batch ini; tidak divalidasi.', p.file + ' hal. ' + p.page); });
    pvs.forEach(function (v) { if (!usedPv[v.file + '#' + v.page]) note('Kelengkapan', 'PV ' + v.no + ' merujuk PO ' + (v.refPO || '-') + ' yang tidak ada di batch ini; tidak divalidasi.', v.file + ' hal. ' + v.page); });

    /* ---------- Tahap 1-3 per paket ---------- */
    packages.forEach(function (pkg) { validatePackage(pkg, idx, cfg, missingByPo); });

    return {
      runAt: new Date(t0).toISOString(),
      durationMs: Date.now() - t0,
      configVersion: cfg.version, sopVersion: cfg.sopVersion, masterVersion: master.version,
      config: JSON.parse(JSON.stringify(cfg)),
      packages: packages.map(stripPkg),
      catatan: catatan,
      corrections: appliedCorrections,
      files: (opts.extracts || []).map(function (e) { return e.fileName; }).concat(daftar ? [daftar.file] : [])
    };
  }

  function stripPkg(p) {
    function d(doc) { return doc ? { no: doc.no, file: doc.file, page: doc.page, vendor: doc.vendor, capexCode: doc.capexCode, date: doc.date && doc.date.iso, dpp: doc.totals.dpp != null ? doc.totals.dpp : doc.totals.totalEstimasi, termin: doc.termin, jenis: doc.jenis, ocr: doc.ocr } : null; }
    return {
      poNo: p.po.no, prNo: p.pr ? p.pr.no : null, pvNos: p.pvs.map(function (v) { return v.no; }),
      po: d(p.po), pr: d(p.pr), pvs: p.pvs.map(d),
      project: p.project, status: p.status, payment: p.payment,
      rows: p.rows, findings: p.findings, infos: p.infos
    };
  }

  function validatePackage(pkg, idx, cfg, missingByPo) {
    var tol = cfg.roundingTolerance;
    var po = pkg.po, pr = pkg.pr, pvs = pkg.pvs;
    var fid = 0;
    var proj = (po.capexCode && idx.proyek[po.capexCode]) || (pr && pr.capexCode && idx.proyek[pr.capexCode]);
    pkg.project = proj ? proj.nama : (po.projectName || (pr && pr.projectName) || '-');

    function add(f) {
      f.id = (po.noNorm || 'PO') + '#' + (++fid);
      f.po = po.no;
      f.refsText = (f.refs || []).map(refText).join('; ');
      pkg.findings.push(f);
      return f;
    }

    var A = aggregate(pr ? [pr] : []), B = aggregate([po]);
    var payPvs = pvs.filter(function (v) { return v.jenisType !== 'dp' && !v.nlines.every(function (n) { return n.isDp; }); });
    var dpPvs = pvs.filter(function (v) { return payPvs.indexOf(v) < 0; });
    var P = aggregate(payPvs);

    // Urutan kunci: PR, lalu tambahan PO, lalu tambahan PV
    var keys = A.order.slice();
    B.order.forEach(function (k) { if (keys.indexOf(k) < 0) keys.push(k); });
    P.order.forEach(function (k) { if (keys.indexOf(k) < 0) keys.push(k); });

    var rowFindings = {}; keys.forEach(function (k) { rowFindings[k] = []; });
    var rowInfos = {}; keys.forEach(function (k) { rowInfos[k] = []; });
    function attach(f, k) { if (rowFindings[k]) rowFindings[k].push(f.id); }
    function attachAll(f) { keys.forEach(function (k) { attach(f, k); }); }
    function attachPv(f, pv) { keys.forEach(function (k) { if (pv.nlines.some(function (n) { return n.key === k; })) attach(f, k); }); }

    /* --- Kelengkapan & data --- */
    if (!pr) {
      add({ rule: 'DATA_MISSING', stage: 'T0', recipient: 'procurement', sop: SOP.DATA,
        text: 'PR untuk PO ini tidak ditemukan (Ref PR: ' + (po.refPR || '-') + '); Tahap 1 tidak bisa dijalankan.',
        refs: [ref(po)], question: 'Mohon kirimkan PR ' + (po.refPR || 'yang mendasari PO ' + po.no) + ' yang sudah disetujui.' });
      attachAll(pkg.findings[pkg.findings.length - 1]);
    }
    (missingByPo[po.noNorm] || []).forEach(function (r) {
      var f = add({ rule: 'DATA_MISSING', stage: 'T0', recipient: r.type === 'PV' ? 'ap' : 'procurement', sop: SOP.DATA,
        text: 'Dokumen ' + r.type + ' ' + r.nomor + ' tercatat di Daftar Dokumen tetapi tidak ada di PDF yang dilampirkan.',
        refs: [{ type: 'Daftar', no: 'baris ' + r.excelRow, file: r.file || '-', page: r.halaman || '-' }],
        question: 'Mohon kirim ulang dokumen ' + r.type + ' ' + r.nomor + ' (lengkap dan terbaca).' });
      attachAll(f);
    });
    [pr, po].concat(pvs).forEach(function (d) {
      if (!d) return;
      d.unreadable.forEach(function (u) {
        if (u.field === 'No ' + d.type && d.noFromDaftar) return;
        var f = add({ rule: 'DATA_UNREADABLE', stage: 'T0', recipient: d.type === 'PV' ? 'ap' : 'procurement', sop: SOP.DATA,
          text: u.field + ' di ' + d.type + ' tidak terbaca jelas' + (d.ocr ? ' (halaman scan)' : '') + '.',
          refs: [ref(d)], question: 'Mohon kirim ulang ' + d.type + ' ' + (d.no || '') + ' dalam format yang terbaca (bukan scan) atau konfirmasi ' + u.field + '.' });
        if (d.type === 'PV') attachPv(f, d); else attachAll(f);
      });
      d.nlines.forEach(function (n) {
        var fields = Object.keys(n.src.unreadable);
        if (!fields.length) return;
        var label = fields.map(function (x) { return { qty: 'qty', price: 'harga satuan', amount: 'jumlah', unit: 'satuan' }[x]; }).join(', ');
        var f = add({ rule: 'DATA_UNREADABLE', stage: 'T0', recipient: d.type === 'PV' ? 'ap' : 'procurement', sop: SOP.DATA,
          text: 'Nilai ' + label + ' untuk "' + n.std + '" di ' + d.type + ' tidak terbaca ("tidak terbaca"); baris tidak bisa dinyatakan sesuai.',
          refs: [ref(d, n.src.rowNo)], question: 'Mohon konfirmasi ' + label + ' "' + n.std + '" pada ' + d.type + ' ' + (d.no || '') + ' atau kirim dokumen yang terbaca.' });
        attach(f, n.key);
      });
      d.nlines.forEach(function (n) {
        var l = n.src;
        if (n.isDp || l.qty === null || l.price === null || l.amount === null) return;
        var diff = l.amount - l.qty * l.price;
        if (Math.abs(diff) > tol) {
          var f = add({ rule: 'DATA_CALC', stage: 'T0', recipient: d.type === 'PV' ? 'ap' : 'procurement', sop: SOP.R_ROUND,
            text: 'Jumlah tertulis ' + U.fmtRp(l.amount) + ' tidak sama dengan qty x harga (' + U.fmtRp(l.qty * l.price) + '), selisih ' + U.fmtRp(diff, true) + ' > batas pembulatan.',
            refs: [ref(d, l.rowNo)], question: 'Mana nilai yang benar untuk "' + n.std + '" di ' + d.type + ' ' + d.no + ': ' + U.fmtRp(l.amount) + ' atau ' + U.fmtRp(l.qty * l.price) + '?', amount: Math.abs(diff) });
          attach(f, n.key);
        }
      });
    });

    /* --- Tahap 1: PR vs PO --- */
    if (pr) {
      var codeKnown = function (c) { return c && idx.proyek[c]; };
      if (po.capexCode && pr.capexCode && po.capexCode !== pr.capexCode) {
        var pPr = idx.proyek[pr.capexCode], pPo = idx.proyek[po.capexCode];
        attachAll(add({ rule: 'S1_CODE', stage: 'T1', recipient: 'procurement', sop: SOP.R_CODE,
          text: 'Kode CAPEX/proyek di PO (' + po.capexCode + (pPo ? ' - ' + pPo.nama : '') + ') berbeda dengan PR (' + pr.capexCode + (pPr ? ' - ' + pPr.nama : '') + ').',
          refs: [ref(pr), ref(po)], amount: po.totals.dpp,
          question: 'PO ' + po.no + ' dibebankan ke ' + po.capexCode + ' padahal PR ' + pr.no + ' untuk ' + pr.capexCode + '. Kode mana yang benar, dan apakah ada persetujuan pengalihan anggaran?' }));
      }
      [pr, po].forEach(function (d) {
        if (d.capexCode && !codeKnown(d.capexCode) && !d.capexLow) {
          attachAll(add({ rule: 'S1_CODE_MASTER', stage: 'T1', recipient: 'procurement', sop: SOP.R_CODE,
            text: 'Kode CAPEX ' + d.capexCode + ' di ' + d.type + ' tidak ada di Master Proyek CAPEX.', refs: [ref(d)],
            question: 'Kode CAPEX ' + d.capexCode + ' pada ' + d.type + ' ' + d.no + ' tidak terdaftar. Proyek apa yang dimaksud?' }));
        }
      });
      if (!po.capexCode) attachAll(add({ rule: 'DATA_UNREADABLE', stage: 'T0', recipient: 'procurement', sop: SOP.DATA, text: 'Kode CAPEX tidak tercantum di PO.', refs: [ref(po)], question: 'Mohon lengkapi kode CAPEX pada PO ' + po.no + '.' }));
      if (cfg.vendorPrVsPoIsFinding) { /* PR tidak mencantumkan vendor pada template ini */ }

      keys.forEach(function (k) {
        var a = A.map[k], b = B.map[k];
        if (!b) {
          if (a) rowInfos[k].push('Item ada di PR tetapi tidak dipesan di PO (info, bukan temuan).');
          return;
        }
        if (!a) {
          attach(add({ rule: 'S1_ITEM', stage: 'T1', recipient: 'procurement', sop: SOP.R_ITEM,
            text: 'Item "' + b.std + '" ada di PO tetapi tidak ada di PR.', refs: b.lines.map(function (x) { return ref(x.doc, x.n.src.rowNo); }), amount: b.amount,
            question: 'Item "' + b.std + '" (' + fq(b.qty, b.unit) + ', ' + U.fmtRp(b.amount) + ') tidak ada di PR ' + pr.no + '. Apa dasar pemesanannya dan apakah ada PR tambahan yang disetujui?' }), k);
          return;
        }
        if (a.unreadable || b.unreadable) return; // sudah DATA_UNREADABLE
        var refs = [ref(pr, a.lines[0].n.src.rowNo), ref(po, b.lines[0].n.src.rowNo)];
        if (unitCompat(a, b) === 'bad') {
          var same = Math.abs(a.amount - b.amount) <= tol;
          attach(add({ rule: 'S1_UNIT', stage: 'T1', recipient: 'procurement', sop: SOP.R_UNIT,
            text: 'Satuan PO (' + Object.keys(b.units).join('/') + ') berbeda dengan PR (' + Object.keys(a.units).join('/') + ') dan tidak ada konversi sah di tabel Konversi Satuan' + (same ? '; total sama tetapi tetap temuan.' : '.'),
            refs: refs, amount: b.amount,
            question: 'PO memesan ' + fq(b.qty, Object.keys(b.units)[0]) + ' "' + b.std + '" sedangkan PR ' + fq(a.qty, Object.keys(a.units)[0]) + '. Berapa isi 1 ' + Object.keys(b.units)[0] + ' dalam ' + (a.unit || 'satuan standar') + ', dan apakah spesifikasinya sama?' }), k);
          return;
        }
        var dq = b.qty - a.qty, dp = (b.price || 0) - (a.price || 0), dv = b.amount - a.amount;
        var offset = Math.abs(dq) > EPS && Math.abs(dp) >= 0.5 && Math.abs(dv) <= tol;
        if (dq > EPS) {
          attach(add({ rule: 'S1_QTY', stage: 'T1', recipient: 'procurement', sop: SOP.R_QTY,
            text: 'Qty PO ' + fq(b.qty, b.unit) + ' melebihi qty PR ' + fq(a.qty, a.unit) + ' (selisih ' + fq(dq, b.unit) + ').', refs: refs, amount: dq * (b.price || 0),
            question: 'Mengapa qty "' + b.std + '" di PO ' + fq(b.qty, b.unit) + ' lebih besar dari PR ' + fq(a.qty, a.unit) + '? Apakah ada revisi PR yang disetujui?' }), k);
        }
        if (offset) {
          attach(add({ rule: 'S1_OFFSET', stage: 'T1', recipient: 'procurement', sop: SOP.R_OFFSET,
            text: 'Qty dan harga satuan berubah (qty ' + fq(a.qty) + ' -> ' + fq(b.qty) + ', harga ' + U.fmtRp(a.price) + ' -> ' + U.fmtRp(b.price) + ') tetapi total hampir sama (' + U.fmtRp(dv, true) + '); saling menutupi, tetap temuan.',
            refs: refs, amount: b.amount,
            question: 'Qty "' + b.std + '" berubah dari ' + fq(a.qty, a.unit) + ' menjadi ' + fq(b.qty, b.unit) + ' dengan harga turun ke ' + U.fmtRp(b.price) + '/' + b.unit + ' sehingga total tetap. Apakah spesifikasi barangnya sama dan apa dasar perubahannya?' }), k);
        }
        if (dp >= 0.5 && dp * b.qty > tol) {
          attach(add({ rule: 'S1_PRICE', stage: 'T1', recipient: 'procurement', sop: SOP.R_PRICE_PO,
            text: 'Harga satuan PO ' + U.fmtRp(b.price) + ' lebih tinggi dari PR ' + U.fmtRp(a.price) + ' (+' + U.fmtRp(dp) + '/' + b.unit + ').', refs: refs, amount: dp * b.qty,
            question: 'Apa dasar kenaikan harga "' + b.std + '" ' + U.fmtRp(dp) + '/' + b.unit + ' (' + U.fmtRp(a.price) + ' -> ' + U.fmtRp(b.price) + ')? Apakah PR sudah direvisi?' }), k);
        } else if (dp <= -0.5 && -dp * b.qty > tol && !offset) {
          if (cfg.lowerPriceIsFinding) {
            attach(add({ rule: 'S1_PRICE_LOWER', stage: 'T1', recipient: 'procurement', sop: SOP.R_PRICE_PO,
              text: 'Harga satuan PO ' + U.fmtRp(b.price) + ' lebih rendah dari PR ' + U.fmtRp(a.price) + ' (konfigurasi: dianggap temuan).', refs: refs, amount: -dp * b.qty,
              question: 'Harga "' + b.std + '" di PO lebih rendah dari PR. Apakah spesifikasinya tetap sama?' }), k);
          } else {
            rowInfos[k].push('Info penghematan: harga satuan PO ' + U.fmtRp(b.price) + ' lebih rendah dari PR ' + U.fmtRp(a.price) + ' (hemat ' + U.fmtRp(-dp * b.qty) + ') - bukan temuan.');
          }
        }
        if (dq < -EPS && !offset) rowInfos[k].push('Qty PO lebih kecil dari PR (' + fq(b.qty) + ' vs ' + fq(a.qty) + ') - bukan temuan.');
      });
    }

    /* --- Tahap 2: PO vs PV --- */
    if (pvs.length) {
      var poDpp = po.totals.dpp != null ? po.totals.dpp : B.order.reduce(function (s, k) { return s + B.map[k].amount; }, 0);
      pvs.forEach(function (pv) {
        if (pv.vendor && po.vendor && vendorKey(pv.vendor) !== vendorKey(po.vendor) && !pv.vendorLow) {
          var f = add({ rule: 'S2_VENDOR', stage: 'T2', recipient: 'ap', sop: SOP.R_CODE,
            text: 'Penerima pembayaran di PV (' + pv.vendor + ') berbeda dengan vendor PO (' + po.vendor + ').', refs: [ref(po), ref(pv)], amount: pv.totals.dpp,
            question: 'PV ' + pv.no + ' dibayarkan kepada ' + pv.vendor + ', sedangkan PO ' + po.no + ' diterbitkan untuk ' + po.vendor + '. Apakah ada dokumen pengalihan yang sah, atau PV salah penerima?' });
          if (dpPvs.indexOf(pv) >= 0) f.dp = true; else attachPv(f, pv);
          pv.findingIds = (pv.findingIds || []).concat(f.id);
        }
        if (pv.capexCode && po.capexCode && pv.capexCode !== po.capexCode && !pv.capexLow) {
          var f2 = add({ rule: 'S2_CODE', stage: 'T2', recipient: 'ap', sop: SOP.R_CODE,
            text: 'Kode CAPEX di PV (' + pv.capexCode + ') berbeda dengan PO (' + po.capexCode + ').', refs: [ref(po), ref(pv)], amount: pv.totals.dpp,
            question: 'Kode CAPEX PV ' + pv.no + ' (' + pv.capexCode + ') tidak sama dengan PO ' + po.no + ' (' + po.capexCode + '). Kode mana yang benar?' });
          if (dpPvs.indexOf(pv) >= 0) f2.dp = true; else attachPv(f2, pv);
        }
      });

      // Uang muka vs termin
      dpPvs.forEach(function (pv) {
        var dpLine = pv.nlines.find(function (n) { return n.isDp; });
        var paid = pv.totals.dpp != null ? pv.totals.dpp : (dpLine ? dpLine.amount : null);
        var pct = po.terminDp || 0;
        var expected = poDpp != null ? Math.round(poDpp * pct / 100) : null;
        var r = ref(pv, dpLine ? dpLine.src.rowNo : null);
        if (paid === null) return; // tidak terbaca -> DATA_UNREADABLE
        if (!pct) {
          add({ rule: 'S2_TERMIN', stage: 'T2', recipient: 'ap', sop: SOP.R_TERMIN, dp: true,
            text: 'PV uang muka ' + U.fmtRp(paid) + ' padahal termin PO ("' + (po.termin || '-') + '") tidak mengatur uang muka.', refs: [ref(po), r], amount: paid,
            question: 'Termin PO ' + po.no + ' adalah "' + (po.termin || '-') + '". Apa dasar pembayaran uang muka ' + U.fmtRp(paid) + ' di PV ' + pv.no + '?' });
        } else if (Math.abs(paid - expected) > tol) {
          var actualPct = poDpp ? paid / poDpp * 100 : null;
          add({ rule: 'S2_TERMIN', stage: 'T2', recipient: 'ap', sop: SOP.R_TERMIN, dp: true,
            text: 'Uang muka di PV ' + U.fmtRp(paid) + (actualPct ? ' (' + U.fmtQty(Math.round(actualPct * 100) / 100) + '% DPP PO)' : '') + ' tidak sama dengan termin ' + pct + '% x DPP PO ' + U.fmtRp(poDpp) + ' = ' + U.fmtRp(expected) + ' (selisih ' + U.fmtRp(paid - expected, true) + ').',
            refs: [ref(po), r], amount: Math.abs(paid - expected),
            question: 'PV ' + pv.no + ' membayar uang muka ' + U.fmtRp(paid) + ', sedangkan termin PO ' + po.no + ' adalah ' + pct + '% x ' + U.fmtRp(poDpp) + ' = ' + U.fmtRp(expected) + '. Mohon koreksi PV atau lampirkan addendum termin.' });
        } else {
          pkg.infos.push('Uang muka PV ' + pv.no + ' ' + U.fmtRp(paid) + ' sesuai termin ' + pct + '% x DPP PO.');
        }
      });

      // Baris item PV
      var unmatchedPvKeys = [];
      payPvs.forEach(function (pv) {
        pv.nlines.forEach(function (n) {
          if (n.isDp) return;
          var b = B.map[n.key];
          var r = [ref(po, b ? b.lines[0].n.src.rowNo : null), ref(pv, n.src.rowNo)];
          if (!b) {
            var f = add({ rule: 'S2_ITEM', stage: 'T2', recipient: 'ap', sop: SOP.R_ITEM,
              text: 'Item/jasa yang dibayar "' + n.std + '" tidak ada di PO.', refs: [ref(pv, n.src.rowNo)], amount: n.amount,
              question: 'PV ' + pv.no + ' membayar "' + n.std + '" (' + fq(n.qtyStd, n.unitOut) + ', ' + U.fmtRp(n.amount) + ') yang tidak ada di PO ' + po.no + '. Apakah ada addendum PO, atau PV salah item?' });
            attach(f, n.key);
            unmatchedPvKeys.push({ key: n.key, f: f, n: n, pv: pv });
            return;
          }
          if (Object.keys(n.src.unreadable).length || b.unreadable) return;
          var pvAgg = { unitValid: n.unitValid, units: {} }; pvAgg.units[n.unitOut || '?'] = true;
          if (unitCompat(b, pvAgg) === 'bad') {
            attach(add({ rule: 'S2_UNIT', stage: 'T2', recipient: 'ap', sop: SOP.R_UNIT,
              text: 'Satuan PV (' + n.unitOut + ') berbeda dengan PO (' + Object.keys(b.units).join('/') + ') tanpa konversi sah.', refs: r, amount: n.amount,
              question: 'PV ' + pv.no + ' membayar "' + n.std + '" dalam satuan ' + n.unitOut + ', PO dalam ' + Object.keys(b.units).join('/') + '. Berapa konversinya?' }), n.key);
            return;
          }
          var dp = n.priceStd - b.price;
          if (Math.abs(dp) >= 0.5 && Math.abs(dp * n.qtyStd) > tol) {
            attach(add({ rule: 'S2_PRICE', stage: 'T2', recipient: 'ap', sop: SOP.R_PRICE_PV,
              text: 'Harga satuan PV ' + U.fmtRp(n.priceStd) + ' berbeda dengan PO ' + U.fmtRp(b.price) + ' (' + U.fmtRp(dp, true) + '/' + n.unitOut + ').', refs: r, amount: Math.abs(dp * n.qtyStd),
              question: 'Harga "' + n.std + '" di PV ' + pv.no + ' ' + U.fmtRp(n.priceStd) + '/' + n.unitOut + ', sedangkan di PO ' + po.no + ' ' + U.fmtRp(b.price) + '. Apa dasar perbedaan ' + U.fmtRp(dp, true) + '/' + n.unitOut + '?' }), n.key);
          }
        });
      });
      // Qty kumulatif
      P.order.forEach(function (k) {
        var p = P.map[k], b = B.map[k];
        if (!b || p.unreadable || b.unreadable) return;
        if (unitCompat(b, p) === 'bad') return;
        if (p.qty - b.qty > EPS) {
          var pvList = p.lines.map(function (x) { return x.doc.no + ' (' + fq(x.n.qtyStd) + ')'; }).join(' + ');
          attach(add({ rule: 'S2_QTY', stage: 'T2', recipient: 'ap', sop: SOP.R_QTY,
            text: 'Qty dibayar kumulatif ' + fq(p.qty, b.unit) + ' (' + pvList + ') melebihi qty PO ' + fq(b.qty, b.unit) + ' (lebih ' + fq(p.qty - b.qty, b.unit) + ').',
            refs: [ref(po, b.lines[0].n.src.rowNo)].concat(p.lines.map(function (x) { return ref(x.doc, x.n.src.rowNo); })), amount: (p.qty - b.qty) * (b.price || 0),
            question: 'Total "' + b.std + '" yang dibayar ' + fq(p.qty, b.unit) + ' (' + pvList + ') melebihi PO ' + fq(b.qty, b.unit) + '. Apakah ada pembayaran ganda atau BAST yang salah? Mohon lampirkan BAST tiap tahap.' }), k);
        }
      });
      // Item PO yang tidak dibayar
      var hasFinal = payPvs.some(function (v) { return v.jenisType === 'pelunasan'; });
      B.order.forEach(function (k) {
        var b = B.map[k], p = P.map[k];
        var paid = p ? p.qty : 0;
        if (!payPvs.length || b.unreadable || (p && p.unreadable)) return;
        if (paid + EPS < b.qty) {
          var sub = unmatchedPvKeys.find(function (u) { return u.n.jenis === b.jenis || !u.n.jenis || !b.jenis; });
          if (sub && paid === 0) {
            attach(sub.f, k);
            sub.f.text += ' Item PO "' + b.std + '" tidak dibayar - kemungkinan diganti.';
            rowInfos[k].push('Tidak dibayar di PV; PV membayar "' + sub.n.std + '" sebagai gantinya.');
          } else if (hasFinal && cfg.pvUnderpayWithoutTerminIsFinding) {
            attach(add({ rule: 'S2_UNDERPAY', stage: 'T2', recipient: 'ap', sop: SOP.R_TERMIN,
              text: 'PV pelunasan membayar ' + fq(paid, b.unit) + ' dari PO ' + fq(b.qty, b.unit) + ' tanpa referensi termin/BAST.', refs: [ref(po, b.lines[0].n.src.rowNo)], amount: (b.qty - paid) * b.price,
              question: 'Mengapa "' + b.std + '" baru dibayar ' + fq(paid, b.unit) + ' dari ' + fq(b.qty, b.unit) + ' pada PV pelunasan?' }), k);
          } else {
            rowInfos[k].push('Dibayar sebagian (' + fq(paid, b.unit) + ' dari ' + fq(b.qty, b.unit) + ')' + (po.terminStaged || !hasFinal ? ' sesuai pembayaran bertahap' : '') + ' - bukan temuan.');
          }
        }
      });
    } else {
      pkg.infos.push('Belum ada PV untuk PO ini; Tahap 2 tidak dijalankan dan tidak ada kesimpulan pembayaran.');
    }

    /* --- Tahap 3: rekonsiliasi per item --- */
    var byId = {}; pkg.findings.forEach(function (f) { byId[f.id] = f; });
    keys.forEach(function (k) {
      var a = A.map[k], b = B.map[k], p = P.map[k];
      var any = a || b || p;
      var pvNos = p ? p.lines.map(function (x) { return x.doc.no; }).filter(function (v, i, s) { return s.indexOf(v) === i; }) : [];
      var ids = rowFindings[k].filter(function (v, i, s) { return s.indexOf(v) === i; });
      var unitOf = function (g) { return g ? Object.keys(g.units).join('/') : ''; };
      var row = {
        key: k, prNo: pr ? pr.no : '-', poNo: po.no, pvNos: pvNos.length ? pvNos : (pvs.length ? [] : null),
        item: any.std,
        qtyPR: a ? a.qty : null, unitPR: unitOf(a),
        qtyPO: b ? b.qty : null, unitPO: unitOf(b),
        qtyPV: p ? p.qty : (pvs.length ? 0 : null), unitPV: p ? unitOf(p) : unitOf(b),
        valPR: a ? a.amount : null, valPO: b ? b.amount : null, valPV: p ? p.amount : (pvs.length ? 0 : null),
        hasPR: !!a, hasPO: !!b, hasPV: !!p, pvStage: pvs.length > 0,
        unreadable: !!((a && a.unreadable) || (b && b.unreadable) || (p && p.unreadable)),
        findingIds: ids, infos: rowInfos[k]
      };
      row.selPOPR = a && b && a.amount !== null && b.amount !== null ? b.amount - a.amount : null;
      row.selPVPO = p && b && p.amount !== null && b.amount !== null ? p.amount - b.amount : null;
      row.status = ids.length || row.unreadable ? 'Perlu review' : 'Sesuai';
      row.temuan = ids.map(function (id) { var f = byId[id]; return f.text + ' [' + f.refsText + '; ' + f.sop + ']'; });
      row.pertanyaan = ids.map(function (id) { return byId[id].question; }).filter(function (v, i, s) { return s.indexOf(v) === i; });
      pkg.rows.push(row);
    });
    if (dpPvs.length) {
      var dpIds = pkg.findings.filter(function (f) { return f.dp; }).map(function (f) { return f.id; });
      var dpPaid = dpPvs.reduce(function (s, v) { return s + (v.totals.dpp || 0); }, 0);
      pkg.rows.push({
        key: '__DP__', prNo: pr ? pr.no : '-', poNo: po.no, pvNos: dpPvs.map(function (v) { return v.no; }),
        item: 'Uang muka (termin ' + (po.terminDp || 0) + '%)', isDp: true,
        qtyPR: null, qtyPO: null, qtyPV: null, unitPR: '', unitPO: '', unitPV: '',
        valPR: null, valPO: po.terminDp ? Math.round((po.totals.dpp || 0) * po.terminDp / 100) : 0, valPV: dpPaid,
        selPOPR: null, selPVPO: dpPaid - (po.terminDp ? Math.round((po.totals.dpp || 0) * po.terminDp / 100) : 0),
        findingIds: dpIds, infos: pkg.infos.filter(function (s) { return /Uang muka/.test(s); }),
        status: dpIds.length ? 'Perlu review' : 'Sesuai',
        temuan: dpIds.map(function (id) { var f = byId[id]; return f.text + ' [' + f.refsText + '; ' + f.sop + ']'; }),
        pertanyaan: dpIds.map(function (id) { return byId[id].question; })
      });
    }

    pkg.status = pkg.rows.some(function (r) { return r.status === 'Perlu review'; }) || pkg.findings.length ? 'Perlu review' : 'Sesuai';
    pkg.payment = pkg.status === 'Perlu review' ? 'Tahan pembayaran' : (pvs.length ? 'Aman diproses' : 'Belum ada PV');
  }

  C.engine = { run: run, refText: refText };
})(window.CAPEX);
