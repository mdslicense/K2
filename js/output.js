/* Output: Ringkasan, Laporan validasi (Template Validasi), Catatan data, draft email, ekspor .xlsx. */
window.CAPEX = window.CAPEX || {};

(function (C) {
  'use strict';
  var U = C.util;

  var TEMPLATE_COLUMNS = ['No PR', 'No PO', 'No PV', 'Item (deskripsi standar)', 'Qty PR', 'Qty PO', 'Qty PV',
    'Nilai PR (Rp)', 'Nilai PO (Rp)', 'Nilai PV (Rp)', 'Selisih (Rp)', 'Status', 'Temuan', 'Pertanyaan untuk Finance/Procurement'];

  var RULE_LABEL = {
    S1_ITEM: 'Item PO tidak ada di PR', S1_QTY: 'Qty PO melebihi PR', S1_PRICE: 'Harga satuan PO lebih tinggi dari PR',
    S1_PRICE_LOWER: 'Harga satuan PO lebih rendah dari PR', S1_CODE: 'Kode CAPEX PO berbeda dengan PR', S1_CODE_MASTER: 'Kode CAPEX tidak ada di Master',
    S1_OFFSET: 'Qty & harga saling menutupi', S1_UNIT: 'Satuan berbeda tanpa konversi sah',
    S2_ITEM: 'Item dibayar tidak ada di PO', S2_QTY: 'Qty dibayar kumulatif melebihi PO', S2_PRICE: 'Harga satuan PV berbeda dengan PO',
    S2_VENDOR: 'Vendor PV berbeda dengan PO', S2_CODE: 'Kode CAPEX PV berbeda dengan PO', S2_TERMIN: 'Uang muka tidak sesuai termin',
    S2_UNIT: 'Satuan PV tanpa konversi sah', S2_UNDERPAY: 'PV pelunasan kurang bayar',
    DATA_UNREADABLE: 'Data tidak terbaca', DATA_MISSING: 'Dokumen tidak lengkap', DATA_CALC: 'Hitungan tidak cocok'
  };

  function qtyCell(q, unit, stageExists) {
    if (q === null || q === undefined) return stageExists === false ? '-' : (stageExists ? 'tidak terbaca' : '-');
    return U.fmtQty(q) + (unit ? ' ' + unit : '');
  }

  function valCell(v, exists) {
    if (v === null || v === undefined) return exists ? 'tidak terbaca' : null;
    return v;
  }

  /* Baris laporan sesuai Template Validasi. */
  function laporanRows(result) {
    var out = [];
    result.packages.forEach(function (p) {
      p.rows.forEach(function (r) {
        var pvTxt = r.pvNos === null ? '-' : (r.pvNos.length ? r.pvNos.join(', ') : (p.pvNos.length ? '(belum dibayar)' : '-'));
        var sel = [];
        if (r.selPOPR !== null && r.selPOPR !== undefined) sel.push('PO-PR ' + U.fmtRp(r.selPOPR, true));
        if (r.selPVPO !== null && r.selPVPO !== undefined) sel.push('PV-PO ' + U.fmtRp(r.selPVPO, true));
        var temuan = r.temuan.slice();
        if (!temuan.length && r.infos.length) temuan = r.infos.slice();
        else if (r.infos.length) temuan = temuan.concat(r.infos.map(function (s) { return 'Info: ' + s; }));
        out.push({
          pkg: p, row: r,
          cells: [
            r.prNo || '-', r.poNo || '-', pvTxt, r.item,
            r.isDp ? '-' : qtyCell(r.qtyPR, r.unitPR, r.hasPR ? true : false),
            r.isDp ? '-' : qtyCell(r.qtyPO, r.unitPO, r.hasPO ? true : false),
            r.isDp ? '-' : (r.pvStage ? qtyCell(r.qtyPV, r.unitPV || r.unitPO, true) : '-'),
            valCell(r.valPR, r.hasPR), valCell(r.valPO, r.hasPO || r.isDp), r.pvStage || r.isDp ? valCell(r.valPV, r.hasPV || r.isDp) : null,
            sel.length ? sel.join('; ') : '-',
            r.status,
            temuan.length ? temuan.join(' | ') : '-',
            r.status === 'Sesuai' ? '-' : (r.pertanyaan.length ? r.pertanyaan.join(' ') : 'Mohon cek ulang dokumen sumber (lihat Catatan data).')
          ]
        });
      });
    });
    return out;
  }

  function allFindings(result) {
    var out = [];
    result.packages.forEach(function (p) { p.findings.forEach(function (f) { out.push({ pkg: p, f: f }); }); });
    return out;
  }

  /* Ringkasan 3-5 kalimat. */
  function ringkasan(result) {
    var pk = result.packages;
    var nPv = pk.reduce(function (s, p) { return s + p.pvNos.length; }, 0);
    var fs = allFindings(result);
    var hold = pk.filter(function (p) { return p.payment === 'Tahan pembayaran'; });
    var rowsReview = 0, nilai = 0;
    pk.forEach(function (p) {
      p.rows.forEach(function (r) {
        if (r.status !== 'Perlu review') return;
        rowsReview++;
        var v = r.pvStage && r.valPV ? r.valPV : (r.valPO !== null ? r.valPO : r.valPR);
        nilai += v || 0;
      });
    });
    var s = [];
    s.push('Validasi ' + pk.length + ' PO' + (nPv ? ' dengan ' + nPv + ' PV' : ' (tahap PR-PO, belum ada PV)') + ' menemukan ' + fs.length + ' temuan pada ' + rowsReview + ' baris item berstatus Perlu review.');
    if (hold.length) s.push(hold.length + ' PO ditahan pembayarannya: ' + hold.map(function (p) { return p.poNo; }).join(', ') + '; nilai baris terdampak ' + U.fmtRp(nilai) + ' (DPP).');
    else s.push('Tidak ada PO yang perlu ditahan; semua baris Sesuai.');
    var clean = pk.filter(function (p) { return p.status === 'Sesuai'; });
    if (clean.length) s.push(clean.length + ' PO tanpa temuan' + (clean.some(function (p) { return p.pvNos.length; }) ? ' dan PV-nya aman diteruskan ke AP' : '') + ': ' + clean.map(function (p) { return p.poNo; }).join(', ') + '.');
    if (fs.length) {
      var urgent = fs.slice().sort(function (a, b) {
        var pa = a.pkg.pvNos.length ? 1 : 0, pb = b.pkg.pvNos.length ? 1 : 0;
        if (pa !== pb) return pb - pa;
        return (b.f.amount || 0) - (a.f.amount || 0);
      })[0];
      s.push('Paling mendesak: ' + urgent.f.po + ' - ' + (RULE_LABEL[urgent.f.rule] || urgent.f.rule) + (urgent.f.amount ? ' (dampak ' + U.fmtRp(urgent.f.amount) + ')' : '') + (urgent.pkg.pvNos.length ? ', PV ' + urgent.pkg.pvNos.join(', ') + ' menunggu pembayaran.' : '.'));
    }
    var nCat = result.catatan.filter(function (c) { return c.kategori === 'Tidak terbaca' || c.kategori === 'Kelengkapan' || c.kategori === 'Tanggal'; }).length;
    if (nCat) s.push(nCat + ' catatan data (tidak terbaca / kelengkapan / tanggal ambigu) perlu dicek ulang di dokumen sumber.');
    return s.slice(0, 5);
  }

  /* Draft email per PO per kelompok penerima. */
  function emails(result, cfg, now) {
    now = now || new Date(result.runAt);
    var deadline = U.addWorkingDays(now, cfg.followUpWorkingDays || 3);
    var out = [];
    result.packages.forEach(function (p) {
      ['procurement', 'ap'].forEach(function (grp) {
        var fs = p.findings.filter(function (f) { return f.recipient === grp; });
        if (!fs.length) return;
        var isProc = grp === 'procurement';
        var to = isProc ? cfg.recipients.procurement : cfg.recipients.ap;
        var subj = '[CAPEX - Mohon konfirmasi] ' + p.poNo + ' - ' + p.project + (isProc ? ' (PR vs PO)' : ' (PO vs PV ' + p.pvNos.join(', ') + ')');
        var greet = isProc ? 'Yth. Tim Procurement,' : 'Yth. Tim AP' + (p.po && p.po.vendor ? ' / ' + p.po.vendor : '') + ',';
        var body = [greet, '',
          'Dalam validasi CAPEX per baris item, kami menemukan ' + fs.length + ' hal pada ' + (isProc ? 'PO ' + p.poNo + ' dibandingkan PR ' + (p.prNo || '-') : 'pembayaran PO ' + p.poNo + ' (' + p.pvNos.join(', ') + ')') + ' untuk proyek ' + p.project + '. ' +
          (p.pvNos.length ? 'Pembayaran PV terkait kami tahan sampai pertanyaan di bawah terjawab. ' : 'Pembayaran PO ini akan ditahan sampai pertanyaan di bawah terjawab. ') +
          'Mohon jawaban beserta dokumen pendukung paling lambat ' + U.fmtDateId(deadline) + '. Terima kasih.', '',
          'Temuan dan pertanyaan:'];
        fs.forEach(function (f, i) {
          body.push((i + 1) + '. ' + (RULE_LABEL[f.rule] || f.rule) + ' - ' + f.text);
          body.push('   Sumber: ' + f.refsText);
          body.push('   Pertanyaan: ' + f.question);
        });
        body.push('', 'Salam,', 'FP&A / Financial Analyst - Finance MDS');
        out.push({
          id: p.poNo + '|' + grp, poNo: p.poNo, group: grp, groupLabel: isProc ? 'Procurement (PR vs PO)' : 'AP / vendor (PO vs PV)',
          to: to, cc: cfg.recipients.cc, subject: subj, body: body.join('\n'), deadline: deadline.toISOString().slice(0, 10),
          findings: fs.map(function (f) { return { rule: RULE_LABEL[f.rule] || f.rule, text: f.text, refs: f.refsText, question: f.question }; })
        });
      });
    });
    return out;
  }

  /* Ekspor .xlsx */
  function exportXlsx(result, cfg) {
    var wb = XLSX.utils.book_new();
    var rs = ringkasan(result);
    var ws0 = XLSX.utils.aoa_to_sheet([['Ringkasan Validasi CAPEX PR-PO-PV'], ['Waktu jalan', result.runAt], []].concat(rs.map(function (s) { return [s]; }))
      .concat([[], ['PO', 'Proyek', 'PR', 'PV', 'Status', 'Keputusan pembayaran', 'Jumlah temuan']])
      .concat(result.packages.map(function (p) { return [p.poNo, p.project, p.prNo || '-', p.pvNos.join(', ') || '-', p.status, p.payment, p.findings.length]; })));
    ws0['!cols'] = [{ wch: 18 }, { wch: 40 }, { wch: 18 }, { wch: 34 }, { wch: 14 }, { wch: 20 }, { wch: 14 }];
    XLSX.utils.book_append_sheet(wb, ws0, 'Ringkasan');

    var rows = laporanRows(result).map(function (x) { return x.cells; });
    var ws1 = XLSX.utils.aoa_to_sheet([TEMPLATE_COLUMNS].concat(rows));
    ws1['!cols'] = [18, 18, 30, 40, 12, 12, 12, 16, 16, 16, 30, 13, 80, 80].map(function (w) { return { wch: w }; });
    XLSX.utils.book_append_sheet(wb, ws1, 'Laporan Validasi');

    var rek = [['No PO', 'Item (deskripsi standar)', 'Qty PR', 'Satuan PR', 'Qty PO', 'Satuan PO', 'Qty PV (kumulatif)', 'Satuan PV', 'Nilai PR', 'Nilai PO', 'Nilai PV', 'Selisih PO-PR', 'Selisih PV-PO', 'Status']];
    result.packages.forEach(function (p) {
      p.rows.forEach(function (r) {
        rek.push([p.poNo, r.item, r.qtyPR, r.unitPR, r.qtyPO, r.unitPO, r.pvStage ? r.qtyPV : null, r.unitPV, r.valPR, r.valPO, r.pvStage || r.isDp ? r.valPV : null, r.selPOPR, r.selPVPO, r.status]);
      });
    });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rek), 'Rekonsiliasi');

    var cat = [['No', 'Kategori', 'Catatan', 'Halaman / sumber untuk dicek']].concat(result.catatan.map(function (c, i) { return [i + 1, c.kategori, c.teks, c.sumber]; }));
    var ws3 = XLSX.utils.aoa_to_sheet(cat); ws3['!cols'] = [{ wch: 5 }, { wch: 16 }, { wch: 110 }, { wch: 50 }];
    XLSX.utils.book_append_sheet(wb, ws3, 'Catatan Data');

    var tem = [['ID', 'PO', 'Tahap', 'Aturan', 'Temuan', 'Sumber (file, halaman, baris)', 'Klausul SOP', 'Penerima', 'Pertanyaan']];
    allFindings(result).forEach(function (x) { var f = x.f; tem.push([f.id, f.po, f.stage, RULE_LABEL[f.rule] || f.rule, f.text, f.refsText, f.sop, f.recipient === 'ap' ? 'AP/vendor' : 'Procurement', f.question]); });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(tem), 'Daftar Temuan');

    var info = [['Info versi'], ['Waktu jalan', result.runAt], ['Operator', result.operator || '-'], ['Versi aturan', result.configVersion], ['SOP', result.sopVersion], ['Master', result.masterVersion],
      ['File', result.files.join(', ')], ['Batas pembulatan (Rp)', cfg.roundingTolerance], ['PPN', cfg.ppnRate], ['PPh 23', cfg.pph23Rate],
      ['Harga PO lebih rendah = temuan', cfg.lowerPriceIsFinding ? 'Ya' : 'Tidak (info penghematan)'], ['Koreksi manual', result.corrections.length]];
    result.corrections.forEach(function (c) { info.push(['Koreksi', c.key, String(c.from), String(c.to), c.reason || '', c.by || '']); });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(info), 'Info Versi');

    var stamp = result.runAt.slice(0, 16).replace(/[-:T]/g, '');
    XLSX.writeFile(wb, 'Laporan_Validasi_CAPEX_' + stamp + '.xlsx');
  }

  C.output = { TEMPLATE_COLUMNS: TEMPLATE_COLUMNS, RULE_LABEL: RULE_LABEL, laporanRows: laporanRows, ringkasan: ringkasan, emails: emails, exportXlsx: exportXlsx, allFindings: allFindings };
})(window.CAPEX);
