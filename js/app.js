/* UI aplikasi Validasi CAPEX. */
(function (C) {
  'use strict';
  var U = C.util, S = C.store, O = C.output;
  var E = U.escapeHtml;
  var $ = function (id) { return document.getElementById(id); };
  var state = { files: [], result: null, extractCache: {}, running: false };

  /* ---------- umum ---------- */
  function toast(msg, ms) {
    var t = document.createElement('div');
    t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, ms || 3500);
  }
  function setStatus(msg, err) { var s = $('status'); s.textContent = msg || ''; s.classList.toggle('err', !!err); }
  function download(name, content, type) {
    var blob = content instanceof Blob ? content : new Blob([content], { type: type || 'text/plain;charset=utf-8' });
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  function showTab(name) {
    document.querySelectorAll('.tab').forEach(function (b) { b.setAttribute('aria-selected', b.dataset.tab === name ? 'true' : 'false'); });
    document.querySelectorAll('.panel').forEach(function (p) { p.classList.toggle('active', p.id === 'panel-' + name); });
    S.setPref('tab', name);
  }
  function rpCell(v) {
    if (v === null || v === undefined || v === '') return '<td class="num muted">-</td>';
    if (typeof v === 'string') return '<td class="num ' + (v === 'tidak terbaca' ? 'unreadable' : '') + '">' + E(v) + '</td>';
    return '<td class="num">' + U.fmtRp(v) + '</td>';
  }
  function txtCell(v, cls) {
    var s = v === null || v === undefined ? '-' : String(v);
    return '<td class="' + (cls || '') + (s === 'tidak terbaca' ? ' unreadable' : '') + '">' + E(s) + '</td>';
  }
  function pill(text) {
    var cls = /Sesuai|Aman/.test(text) ? 'ok' : /Tahan|Perlu/.test(text) ? 'bad' : /menunggu/.test(text) ? 'warn' : 'neutral';
    return '<span class="pill ' + cls + '">' + E(text) + '</span>';
  }
  function versionChip() {
    var cfg = S.getConfig(), m = S.getMaster();
    $('versionChip').textContent = 'Aturan ' + cfg.version + ' · Master ' + (m === C.DEFAULT_MASTER ? 'bawaan' : 'unggahan');
    $('versionChip').title = 'Aturan: ' + cfg.version + '\nSOP: ' + cfg.sopVersion + '\nMaster: ' + m.version;
  }

  /* ---------- file ---------- */
  function kindOf(f) {
    var n = f.name.toLowerCase();
    if (n.endsWith('.pdf')) return 'PDF';
    if (/master|konteks/.test(n)) return 'Master';
    if (/\.xlsx?$/.test(n)) return 'Daftar';
    return 'Diabaikan';
  }
  function addFiles(list) {
    Array.prototype.forEach.call(list, function (f) {
      var i = state.files.findIndex(function (x) { return x.name === f.name; });
      if (i >= 0) state.files[i] = f; else state.files.push(f);
    });
    state.files.sort(function (a, b) { return a.name.localeCompare(b.name); });
    renderFiles();
  }
  function renderFiles() {
    var ul = $('fileList');
    ul.innerHTML = state.files.map(function (f, i) {
      return '<li><span><span class="kind">' + kindOf(f) + '</span> ' + E(f.name) + '</span><button class="btn sm" data-rm="' + i + '" aria-label="Hapus ' + E(f.name) + '">×</button></li>';
    }).join('');
    var pdfs = state.files.filter(function (f) { return kindOf(f) === 'PDF'; }).length;
    var daftar = state.files.some(function (f) { return kindOf(f) === 'Daftar'; });
    $('runBtn').disabled = !pdfs || state.running;
    if (state.files.length && !state.running) setStatus(pdfs + ' PDF' + (daftar ? ' + Daftar Dokumen' : ' (tanpa Daftar Dokumen – kelengkapan tidak dapat dicek)') + ' siap divalidasi.');
  }

  /* ---------- jalankan ---------- */
  async function runValidation(files, trigger) {
    if (state.running) return;
    state.running = true; $('runBtn').disabled = true;
    var cfg = S.getConfig();
    try {
      var result = await C.pipeline.process(files, {
        config: cfg, master: S.getMaster(), corrections: S.getCorrections(), operator: $('operator').value.trim(),
        ocr: $('ocrToggle').checked, onStatus: function (m) { setStatus(m); }, extractCache: state.extractCache
      });
      if (result.masterUsed && result.masterUsed !== S.getMaster() && files.some(function (f) { return kindOf(f) === 'Master'; })) {
        S.saveMaster(result.masterUsed); renderSettings(); toast('Master dari batch disimpan sebagai master aktif.');
      }
      result.trigger = trigger;
      result.runId = result.runAt.replace(/[-:.TZ]/g, '').slice(0, 14) + '-' + S.hash(result.files.join('|') + result.configVersion);
      state.result = result;
      S.saveLastResult(result);
      var fs = O.allFindings(result);
      S.appendLog({
        runId: result.runId, at: result.runAt, operator: result.operator || '-', trigger: trigger, files: result.files,
        durationMs: result.durationMs, poCount: result.packages.length,
        pvCount: result.packages.reduce(function (s, p) { return s + p.pvNos.length; }, 0),
        findings: fs.length, hold: result.packages.filter(function (p) { return p.payment === 'Tahan pembayaran'; }).map(function (p) { return p.poNo; }),
        catatan: result.catatan.length, configVersion: result.configVersion, masterVersion: result.masterVersion,
        corrections: result.corrections.map(function (c) { return c.key + ': ' + c.from + ' -> ' + c.to + (c.reason ? ' (' + c.reason + ')' : ''); })
      });
      S.enqueue(result.emails, result.runId);
      setStatus('Selesai dalam ' + (result.durationMs / 1000).toFixed(1) + ' dtk: ' + result.packages.length + ' PO, ' + fs.length + ' temuan.');
      renderResult(); renderQueue(); renderLog();
      showTab('hasil');
    } catch (e) {
      console.error(e);
      setStatus('Gagal: ' + (e.message || e), true);
    } finally {
      state.running = false; renderFiles();
    }
  }

  /* ---------- hasil ---------- */
  function renderResult() {
    var r = state.result;
    $('noResult').classList.toggle('hidden', !!r);
    $('resultArea').classList.toggle('hidden', !r);
    if (!r) return;
    var fs = O.allFindings(r);
    var rows = O.laporanRows(r);
    var hold = r.packages.filter(function (p) { return p.payment === 'Tahan pembayaran'; });
    var kp = [
      ['PO divalidasi', r.packages.length, ''], ['PV', r.packages.reduce(function (s, p) { return s + p.pvNos.length; }, 0), ''],
      ['Temuan', fs.length, fs.length ? 'bad' : 'ok'], ['Baris Perlu review', rows.filter(function (x) { return x.row.status === 'Perlu review'; }).length, ''],
      ['PO ditahan', hold.length, hold.length ? 'bad' : 'ok'], ['Catatan data', r.catatan.length, '']
    ];
    $('kpis').innerHTML = kp.map(function (k) { return '<div class="kpi ' + k[2] + '"><div class="v">' + k[1] + '</div><div class="l">' + k[0] + '</div></div>'; }).join('');
    $('ringkasan').innerHTML = (r.ringkasan || O.ringkasan(r)).map(function (s) { return '<p>' + E(s) + '</p>'; }).join('');
    $('runMeta').textContent = 'Jalan ' + new Date(r.runAt).toLocaleString('id-ID') + ' · operator ' + (r.operator || '-') + ' · ' + (r.durationMs / 1000).toFixed(1) + ' dtk · aturan ' + r.configVersion + ' · ' + r.sopVersion + ' · master ' + r.masterVersion + ' · koreksi manual ' + r.corrections.length + ' · file: ' + r.files.join(', ');

    $('poCards').innerHTML = r.packages.map(function (p) {
      var cls = p.payment === 'Tahan pembayaran' ? 'hold' : p.payment === 'Belum ada PV' ? 'nopv' : '';
      return '<div class="po-card ' + cls + '" data-po="' + E(p.poNo) + '" tabindex="0"><div class="btn-row" style="justify-content:space-between"><span class="no">' + E(p.poNo) + '</span>' + pill(p.payment) + '</div>' +
        '<div class="meta">' + E(p.project) + '</div><div class="meta">PR ' + E(p.prNo || '-') + ' · PV ' + E(p.pvNos.join(', ') || '-') + '</div>' +
        '<div class="meta">' + (p.findings.length ? p.findings.length + ' temuan: ' + E(Array.from(new Set(p.findings.map(function (f) { return O.RULE_LABEL[f.rule] || f.rule; }))).join(', ')) : 'Tanpa temuan') + '</div></div>';
    }).join('');

    var sel = $('fPo'); var cur = sel.value;
    sel.innerHTML = '<option value="">Semua PO</option>' + r.packages.map(function (p) { return '<option>' + E(p.poNo) + '</option>'; }).join('');
    sel.value = r.packages.some(function (p) { return p.poNo === cur; }) ? cur : '';
    renderLaporan();

    var rk = '<thead><tr><th>PO</th><th>Item</th><th>Qty PR</th><th>Qty PO</th><th>Qty PV (kum.)</th><th>Nilai PR</th><th>Nilai PO</th><th>Nilai PV</th><th>Δ PO−PR</th><th>Δ PV−PO</th><th>Status</th><th>Info</th></tr></thead><tbody>';
    r.packages.forEach(function (p) {
      p.rows.forEach(function (x) {
        var q = function (v, u, ex) { return v === null || v === undefined ? (ex ? 'tidak terbaca' : '-') : U.fmtQty(v) + ' ' + (u || ''); };
        rk += '<tr class="' + (x.status === 'Perlu review' ? 'review' : '') + '">' + txtCell(p.poNo, 'nowrap') + txtCell(x.item) +
          txtCell(x.isDp ? '-' : q(x.qtyPR, x.unitPR, x.hasPR), 'nowrap') + txtCell(x.isDp ? '-' : q(x.qtyPO, x.unitPO, x.hasPO), 'nowrap') + txtCell(x.isDp || !x.pvStage ? '-' : q(x.qtyPV, x.unitPV, x.hasPV), 'nowrap') +
          rpCell(x.valPR) + rpCell(x.valPO) + rpCell(x.pvStage || x.isDp ? x.valPV : null) +
          '<td class="num">' + (x.selPOPR === null || x.selPOPR === undefined ? '-' : U.fmtRp(x.selPOPR, true)) + '</td><td class="num">' + (x.selPVPO === null || x.selPVPO === undefined ? '-' : U.fmtRp(x.selPVPO, true)) + '</td>' +
          '<td>' + pill(x.status) + '</td>' + txtCell(x.infos.join(' ') || '-', 'small') + '</tr>';
      });
    });
    $('rekon').innerHTML = rk + '</tbody>';

    $('catatan').innerHTML = '<thead><tr><th>#</th><th>Kategori</th><th>Catatan</th><th>Cek di</th><th></th></tr></thead><tbody>' +
      (r.catatan.length ? r.catatan.map(function (c, i) {
        return '<tr><td>' + (i + 1) + '</td>' + txtCell(c.kategori, 'nowrap') + txtCell(c.teks, 'wide') + txtCell(c.sumber, 'small') +
          '<td>' + (c.fixKey ? '<button class="btn sm" data-fix="' + E(c.fixKey) + '">Koreksi</button>' : '') + '</td></tr>';
      }).join('') : '<tr><td colspan="5" class="muted">Tidak ada catatan data.</td></tr>') + '</tbody>';
  }

  function renderLaporan() {
    var r = state.result; if (!r) return;
    var fPo = $('fPo').value, fSt = $('fStatus').value, fT = $('fText').value.trim().toLowerCase();
    var rows = O.laporanRows(r).filter(function (x) {
      if (fPo && x.row.poNo !== fPo) return false;
      if (fSt && x.row.status !== fSt) return false;
      if (fT && x.cells.join(' ').toLowerCase().indexOf(fT) < 0) return false;
      return true;
    });
    var h = '<thead><tr>' + O.TEMPLATE_COLUMNS.map(function (c) { return '<th>' + E(c) + '</th>'; }).join('') + '</tr></thead><tbody>';
    h += rows.length ? rows.map(function (x) {
      var c = x.cells;
      return '<tr class="' + (x.row.status === 'Perlu review' ? 'review' : '') + '">' + txtCell(c[0], 'nowrap') + txtCell(c[1], 'nowrap') + txtCell(c[2]) + txtCell(c[3]) +
        txtCell(c[4], 'nowrap') + txtCell(c[5], 'nowrap') + txtCell(c[6], 'nowrap') + rpCell(c[7]) + rpCell(c[8]) + rpCell(c[9]) + txtCell(c[10], 'nowrap') +
        '<td>' + pill(c[11]) + '</td>' + txtCell(c[12], 'wide') + txtCell(c[13], 'wide') + '</tr>';
    }).join('') : '<tr><td colspan="14" class="muted">Tidak ada baris yang cocok dengan filter.</td></tr>';
    $('laporan').innerHTML = h + '</tbody>';
  }

  /* ---------- antrean persetujuan ---------- */
  function emlFor(d) {
    var ccMail = /@/.test(d.cc) ? d.cc : '';
    return ['To: ' + d.to, ccMail ? 'Cc: ' + ccMail : null, 'Subject: ' + d.subject, 'X-Unsent: 1', 'Content-Type: text/plain; charset=utf-8', '',
      (ccMail ? '' : 'Tembusan: ' + d.cc + '\n\n') + d.body].filter(function (x) { return x !== null; }).join('\r\n');
  }
  function renderQueue() {
    var q = S.getQueue();
    var f = $('qFilter').value;
    var waiting = q.filter(function (d) { return d.state === 'menunggu'; }).length;
    var b = $('queueBadge'); b.textContent = waiting; b.classList.toggle('hidden', !waiting);
    var list = q.map(function (d, i) { return { d: d, i: i }; }).filter(function (x) { return !f || x.d.state === f; }).reverse();
    if (!list.length) { $('queue').innerHTML = '<div class="empty">Tidak ada draft ' + (f ? 'berstatus "' + E(f) + '"' : '') + '.</div>'; return; }
    $('queue').innerHTML = list.map(function (x) {
      var d = x.d, i = x.i, editable = d.state === 'menunggu';
      var btns = editable
        ? '<button class="btn primary" data-q="approve" data-i="' + i + '">Setujui &amp; kirim</button><button class="btn" data-q="copy" data-i="' + i + '">Salin</button><button class="btn" data-q="eml" data-i="' + i + '">Unduh .eml</button><button class="btn danger" data-q="reject" data-i="' + i + '">Tolak</button>'
        : d.state === 'terkirim' ? '<button class="btn" data-q="answered" data-i="' + i + '">Tandai sudah dijawab</button><button class="btn" data-q="eml" data-i="' + i + '">Unduh .eml</button>' : '';
      return '<div class="draft"><div class="draft-head"><div><h3>' + E(d.poNo) + ' · ' + E(d.groupLabel) + '</h3><div class="addr">Kepada: ' + E(d.to) + ' · Cc: ' + E(d.cc) + ' · Tenggat ' + E(d.deadline) + ' · ' + d.findings.length + ' temuan</div></div>' + pill(d.state) + '</div>' +
        '<input type="text" class="subject" data-edit="subject" data-i="' + i + '" value="' + E(d.subject) + '"' + (editable ? '' : ' readonly') + ' aria-label="Subjek">' +
        '<textarea data-edit="body" data-i="' + i + '"' + (editable ? '' : ' readonly') + ' aria-label="Isi email">' + E(d.body) + '</textarea>' +
        '<div class="btn-row" style="margin-top:8px">' + btns + '</div>' +
        (d.history && d.history.length ? '<div class="history">' + d.history.map(function (h) { return E(new Date(h.at).toLocaleString('id-ID') + ' – ' + h.action + ' oleh ' + h.by + (h.note ? ': ' + h.note : '')); }).join('<br>') + '</div>' : '') + '</div>';
    }).join('');
  }
  function queueAction(action, i) {
    var q = S.getQueue(), d = q[i]; if (!d) return;
    var who = $('approver').value.trim();
    if ((action === 'approve' || action === 'reject' || action === 'answered') && !who) { toast('Isi nama approver terlebih dahulu.'); $('approver').focus(); return; }
    if (action === 'copy') {
      var txt = 'Kepada: ' + d.to + '\nCc: ' + d.cc + '\nSubjek: ' + d.subject + '\n\n' + d.body;
      (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(function () { toast('Draft disalin.'); }, function () { toast('Gagal menyalin; pilih teks secara manual.'); });
      return;
    }
    if (action === 'eml') { download(d.poNo.replace(/\W+/g, '_') + '_' + d.group + '.eml', emlFor(d), 'message/rfc822'); return; }
    d.history = d.history || [];
    if (action === 'approve') {
      d.state = 'terkirim'; d.history.push({ at: new Date().toISOString(), by: who, action: 'disetujui & dikirim' });
      var ccMail = /@/.test(d.cc) ? '&cc=' + encodeURIComponent(d.cc) : '';
      var body = (ccMail ? '' : 'Tembusan: ' + d.cc + '\n\n') + d.body;
      window.location.href = 'mailto:' + encodeURIComponent(d.to) + '?subject=' + encodeURIComponent(d.subject) + ccMail + '&body=' + encodeURIComponent(body);
    } else if (action === 'reject') {
      var why = window.prompt('Alasan menolak draft ini?'); if (why === null) return;
      d.state = 'ditolak'; d.history.push({ at: new Date().toISOString(), by: who, action: 'ditolak', note: why });
    } else if (action === 'answered') {
      var note = window.prompt('Ringkas jawaban yang diterima (opsional):', ''); if (note === null) return;
      d.state = 'dijawab'; d.history.push({ at: new Date().toISOString(), by: who, action: 'jawaban diterima', note: note });
      toast('Tandai diterima. Jalankan ulang validasi dengan dokumen revisi sebelum PV dilepas.');
    }
    S.saveQueue(q); renderQueue();
  }

  /* ---------- log ---------- */
  function renderLog() {
    var l = S.getLog().slice().reverse();
    $('logTable').innerHTML = '<thead><tr><th>Waktu</th><th>Operator</th><th>Pemicu</th><th>File</th><th>PO</th><th>PV</th><th>Temuan</th><th>Ditahan</th><th>Durasi</th><th>Versi aturan / master</th><th>Koreksi manual</th></tr></thead><tbody>' +
      (l.length ? l.map(function (e) {
        return '<tr>' + txtCell(new Date(e.at).toLocaleString('id-ID'), 'nowrap') + txtCell(e.operator) + txtCell(e.trigger) + txtCell(e.files.length + ' file', 'nowrap') +
          '<td class="num">' + e.poCount + '</td><td class="num">' + e.pvCount + '</td><td class="num">' + e.findings + '</td>' + txtCell(e.hold.join(', ') || '-', 'small') +
          '<td class="num">' + (e.durationMs / 1000).toFixed(1) + ' dtk</td>' + txtCell(e.configVersion + ' / ' + e.masterVersion, 'small') + txtCell(e.corrections.join('; ') || '-', 'small') + '</tr>';
      }).join('') : '<tr><td colspan="11" class="muted">Belum ada run.</td></tr>') + '</tbody>';
    var rl = S.getRuleChanges().slice().reverse();
    $('ruleLog').innerHTML = '<thead><tr><th>Waktu</th><th>Dari versi</th><th>Ke versi</th><th>Pembulatan</th><th>Harga lebih rendah</th><th>Kurang bayar</th></tr></thead><tbody>' +
      (rl.length ? rl.map(function (c) {
        return '<tr>' + txtCell(new Date(c.at).toLocaleString('id-ID'), 'nowrap') + txtCell(c.from) + txtCell(c.to) + rpCell(c.config.roundingTolerance) +
          txtCell(c.config.lowerPriceIsFinding ? 'temuan' : 'info') + txtCell(c.config.pvUnderpayWithoutTerminIsFinding ? 'temuan' : 'info') + '</tr>';
      }).join('') : '<tr><td colspan="6" class="muted">Aturan belum pernah diubah (memakai default ' + E(C.DEFAULT_CONFIG.version) + ').</td></tr>') + '</tbody>';
  }
  function csvEsc(v) { var s = String(v === null || v === undefined ? '' : v); return /[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }

  /* ---------- pengaturan ---------- */
  function renderSettings() {
    var c = S.getConfig();
    $('cfgVersion').textContent = c.version;
    $('cRound').value = c.roundingTolerance; $('cPpn').value = c.ppnRate; $('cPph').value = c.pph23Rate;
    $('cLower').checked = !!c.lowerPriceIsFinding; $('cUnder').checked = !!c.pvUnderpayWithoutTerminIsFinding;
    $('cDays').value = c.followUpWorkingDays; $('cProc').value = c.recipients.procurement; $('cAp').value = c.recipients.ap; $('cCc').value = c.recipients.cc;
    var m = S.getMaster();
    $('masterInfo').innerHTML = '<b>' + E(m.version) + '</b><br>' + m.proyek.length + ' kode CAPEX · ' + m.katalog.length + ' item katalog · ' + m.setara.length + ' deskripsi setara · ' + m.konversi.length + ' konversi satuan';
    function tbl(head, rows) { return '<div class="table-wrap" style="margin:8px 0;max-height:260px"><table class="data"><thead><tr>' + head.map(function (h) { return '<th>' + E(h) + '</th>'; }).join('') + '</tr></thead><tbody>' + rows.map(function (r) { return '<tr>' + r.map(function (v) { return '<td>' + E(v) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>'; }
    $('masterView').innerHTML = '<h3 style="margin-top:8px">Master Proyek CAPEX</h3>' + tbl(['Kode', 'Nama proyek'], m.proyek.map(function (p) { return [p.kode, p.nama]; })) +
      '<h3>Katalog Item</h3>' + tbl(['Deskripsi standar', 'Satuan', 'Jenis'], m.katalog.map(function (k) { return [k.deskripsi, k.satuan, k.jenis]; })) +
      '<h3>Deskripsi Setara</h3>' + tbl(['Penulisan di dokumen', 'Deskripsi standar'], m.setara.map(function (s) { return [s.dokumen, s.standar]; })) +
      '<h3>Konversi Satuan</h3>' + tbl(['Deskripsi standar', 'Satuan dokumen', 'Isi', 'Satuan standar'], m.konversi.map(function (k) { return [k.deskripsi, k.satuanDok, k.isi, k.satuanStd]; }));
    var corr = S.getCorrections(), keys = Object.keys(corr);
    $('corrList').innerHTML = keys.length ? '<ul>' + keys.map(function (k) { var c2 = corr[k]; return '<li><span class="mono">' + E(k) + '</span> = <b>' + E(c2.value) + '</b> (' + E(c2.reason || '-') + ', ' + E(c2.by || '-') + ')</li>'; }).join('') + '</ul>' : '<span class="muted">Belum ada koreksi.</span>';
    versionChip();
  }

  /* ---------- paket uji ---------- */
  function setupSamples() {
    if (!/^https?:/.test(location.protocol) || !window.TEST_PACKS) { $('samplesCard').classList.add('hidden'); return; }
    $('sampleBtns').innerHTML = Object.keys(TEST_PACKS).map(function (s) { return '<button class="btn" data-sample="' + s + '">Muat ' + s + ' (' + TEST_PACKS[s].pdfs.length + ' PO)</button>'; }).join('');
  }
  async function loadSample(s) {
    try {
      state.files = []; renderFiles();
      setStatus('Memuat paket ' + s + '...');
      var paths = [TEST_PACKS[s].daftar].concat(TEST_PACKS[s].pdfs).map(function (f) { return 'testdata/' + s + '/' + f; });
      var files = [];
      for (var p of paths) {
        var r = await fetch(p); if (!r.ok) throw new Error(p + ' tidak ditemukan');
        files.push(new File([await r.blob()], p.split('/').pop(), { lastModified: 0 }));
      }
      state.files = []; addFiles(files);
    } catch (e) { setStatus('Gagal memuat paket uji: ' + e.message, true); }
  }

  /* ---------- event ---------- */
  function wire() {
    document.querySelectorAll('.tab').forEach(function (b) { b.addEventListener('click', function () { showTab(b.dataset.tab); }); });
    var drop = $('drop'), input = $('fileInput');
    drop.addEventListener('click', function () { input.click(); });
    drop.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
    input.addEventListener('change', function () { addFiles(input.files); input.value = ''; });
    ['dragenter', 'dragover'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('over'); }); });
    ['dragleave', 'drop'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('over'); }); });
    drop.addEventListener('drop', function (e) { addFiles(e.dataTransfer.files); });
    $('fileList').addEventListener('click', function (e) { var b = e.target.closest('[data-rm]'); if (b) { state.files.splice(+b.dataset.rm, 1); renderFiles(); } });
    $('runBtn').addEventListener('click', function () { runValidation(state.files.slice(), 'Manual'); });
    $('clearBtn').addEventListener('click', function () { state.files = []; renderFiles(); setStatus(''); });
    $('sampleBtns').addEventListener('click', function (e) { var b = e.target.closest('[data-sample]'); if (b) loadSample(b.dataset.sample); });

    $('watchBtn').addEventListener('click', async function () {
      if (C.watch.active()) { C.watch.stop(); $('watchBtn').textContent = 'Pilih folder & pantau'; $('watchStatus').textContent = 'Tidak aktif'; return; }
      try {
        var name = await C.watch.start(async function (files, reason) {
          if (!files) { $('watchStatus').textContent = reason; return; }
          $('watchStatus').textContent = reason + ' (' + new Date().toLocaleTimeString('id-ID') + ')';
          state.files = []; addFiles(files);
          await runValidation(files, 'Pantau folder');
        }, +$('watchInterval').value || 30);
        $('watchBtn').textContent = 'Berhenti memantau';
        $('watchStatus').textContent = 'Memantau "' + name + '"';
      } catch (e) { if (e.name !== 'AbortError') toast(e.message, 6000); }
    });

    $('poCards').addEventListener('click', function (e) { var c = e.target.closest('[data-po]'); if (c) { $('fPo').value = c.dataset.po; $('fStatus').value = ''; renderLaporan(); $('laporan').scrollIntoView({ behavior: 'smooth', block: 'start' }); } });
    $('poCards').addEventListener('keydown', function (e) { if (e.key === 'Enter') e.target.click(); });
    ['fPo', 'fStatus'].forEach(function (id) { $(id).addEventListener('change', renderLaporan); });
    $('fText').addEventListener('input', renderLaporan);
    $('exportXlsx').addEventListener('click', function () { if (state.result) O.exportXlsx(state.result, state.result.config); });
    $('exportJson').addEventListener('click', function () { if (state.result) { var c = Object.assign({}, state.result); delete c.masterUsed; download('Hasil_Validasi_CAPEX_' + state.result.runId + '.json', JSON.stringify(c, null, 2), 'application/json'); } });
    $('catatan').addEventListener('click', function (e) {
      var b = e.target.closest('[data-fix]'); if (!b) return;
      var key = b.dataset.fix;
      var v = window.prompt('Nilai sebenarnya setelah dicek di PDF asli (' + key.split('|').slice(1).join(' / ') + '):'); if (v === null || v.trim() === '') return;
      var why = window.prompt('Dasar koreksi (mis. "dicek di dokumen fisik", "konfirmasi AP"):', '') || '';
      S.saveCorrection(key, v.trim(), why, $('operator').value.trim() || '-');
      renderSettings();
      if (state.files.length) { toast('Koreksi disimpan; validasi dijalankan ulang.'); runValidation(state.files.slice(), 'Ulang setelah koreksi'); }
      else toast('Koreksi disimpan; berlaku pada jalan berikutnya.');
    });

    $('qFilter').addEventListener('change', renderQueue);
    $('queue').addEventListener('click', function (e) { var b = e.target.closest('[data-q]'); if (b) queueAction(b.dataset.q, +b.dataset.i); });
    $('queue').addEventListener('change', function (e) {
      var t = e.target.closest('[data-edit]'); if (!t) return;
      var q = S.getQueue(), d = q[+t.dataset.i]; if (!d || d.state !== 'menunggu') return;
      d[t.dataset.edit] = t.value;
      d.history = d.history || []; d.history.push({ at: new Date().toISOString(), by: $('approver').value.trim() || '-', action: 'diedit (' + (t.dataset.edit === 'subject' ? 'subjek' : 'isi') + ')' });
      S.saveQueue(q); renderQueue();
    });
    $('approver').addEventListener('change', function () { S.setPref('approver', $('approver').value); });
    $('operator').addEventListener('change', function () { S.setPref('operator', $('operator').value); });

    $('logClear').addEventListener('click', function () { if (window.confirm('Hapus seluruh run log di browser ini? Ekspor dulu bila perlu untuk audit.')) { S.clearLog(); renderLog(); } });
    $('logJson').addEventListener('click', function () { download('RunLog_Validasi_CAPEX.json', JSON.stringify({ runs: S.getLog(), ruleChanges: S.getRuleChanges() }, null, 2), 'application/json'); });
    $('logCsv').addEventListener('click', function () {
      var head = ['Waktu', 'Operator', 'Pemicu', 'File', 'PO', 'PV', 'Temuan', 'Ditahan', 'Durasi (dtk)', 'Versi aturan', 'Versi master', 'Koreksi manual'];
      var lines = [head.join(';')].concat(S.getLog().map(function (e) { return [e.at, e.operator, e.trigger, e.files.join(', '), e.poCount, e.pvCount, e.findings, e.hold.join(', '), (e.durationMs / 1000).toFixed(1), e.configVersion, e.masterVersion, e.corrections.join(' | ')].map(csvEsc).join(';'); }));
      download('RunLog_Validasi_CAPEX.csv', '﻿' + lines.join('\r\n'), 'text/csv;charset=utf-8');
    });

    $('cfgForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var c = S.getConfig();
      c.roundingTolerance = Math.max(0, +$('cRound').value || 0); c.ppnRate = +$('cPpn').value; c.pph23Rate = +$('cPph').value;
      c.lowerPriceIsFinding = $('cLower').checked; c.pvUnderpayWithoutTerminIsFinding = $('cUnder').checked;
      c.followUpWorkingDays = Math.max(1, +$('cDays').value || 3);
      c.recipients = { procurement: $('cProc').value.trim(), ap: $('cAp').value.trim(), cc: $('cCc').value.trim() };
      c = S.saveConfig(c); renderSettings(); renderLog();
      toast('Aturan disimpan sebagai versi ' + c.version + '. Jalankan ulang paket uji sebelumnya untuk memastikan tidak ada regresi.', 6000);
    });
    $('cfgReset').addEventListener('click', function () { var c = S.saveConfig(JSON.parse(JSON.stringify(C.DEFAULT_CONFIG))); renderSettings(); renderLog(); toast('Aturan kembali ke default (' + c.version + ').'); });
    $('masterBtn').addEventListener('click', function () { $('masterInput').click(); });
    $('masterInput').addEventListener('change', async function () {
      var f = $('masterInput').files[0]; $('masterInput').value = ''; if (!f) return;
      try { S.saveMaster(await C.xlsxIn.readMaster(f)); renderSettings(); toast('Master diperbarui dari ' + f.name + '.'); }
      catch (e) { toast('Gagal membaca master: ' + e.message, 6000); }
    });
    $('masterReset').addEventListener('click', function () { S.resetMaster(); renderSettings(); toast('Memakai master bawaan.'); });
    $('ocrToggle').addEventListener('change', function () { S.setPref('ocr', $('ocrToggle').checked); state.extractCache = {}; });
    $('corrClear').addEventListener('click', function () { if (window.confirm('Hapus semua koreksi manual?')) { S.clearCorrections(); renderSettings(); } });
  }

  function init() {
    wire();
    $('operator').value = S.getPref('operator', '');
    $('approver').value = S.getPref('approver', '');
    $('ocrToggle').checked = S.getPref('ocr', true);
    if (!C.watch.supported()) { $('watchBtn').disabled = true; $('watchStatus').textContent = 'Butuh Edge/Chrome via http://localhost (serve.ps1)'; }
    setupSamples();
    state.result = S.getLastResult();
    renderFiles(); renderResult(); renderQueue(); renderLog(); renderSettings();
    showTab(S.getPref('tab', 'validasi'));
    if (!window.pdfjsLib || !window.XLSX) setStatus('Pustaka pdf.js / SheetJS gagal dimuat. Periksa koneksi internet ke cdnjs.cloudflare.com.', true);
  }
  init();
})(window.CAPEX);
