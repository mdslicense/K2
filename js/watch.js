/* Pemicu WF-1: pantau folder (simulasi mailbox CAPEX) dengan File System Access API (Edge/Chrome, lewat localhost). */
window.CAPEX = window.CAPEX || {};

(function (C) {
  'use strict';
  var state = { handle: null, timer: null, seen: '', busy: false };

  function supported() { return typeof window.showDirectoryPicker === 'function' && window.isSecureContext; }

  async function listFiles(handle) {
    var out = [];
    for await (var entry of handle.values()) {
      if (entry.kind !== 'file') continue;
      if (!/\.(pdf|xlsx|xls)$/i.test(entry.name) || entry.name.startsWith('~$')) continue;
      out.push(await entry.getFile());
    }
    out.sort(function (a, b) { return a.name.localeCompare(b.name); });
    return out;
  }
  function signature(files) { return files.map(function (f) { return f.name + ':' + f.size + ':' + f.lastModified; }).join('|'); }

  /* onChange(files, reason) dipanggil saat isi folder berubah (file baru/berubah). */
  async function start(onChange, intervalSec) {
    if (!supported()) throw new Error('Browser ini tidak mendukung pemantauan folder. Gunakan Edge/Chrome dan buka aplikasi lewat http://localhost (serve.ps1).');
    state.handle = await window.showDirectoryPicker({ mode: 'read' });
    state.seen = '';
    async function tick() {
      if (state.busy || !state.handle) return;
      state.busy = true;
      try {
        var files = await listFiles(state.handle);
        var sig = signature(files);
        var hasPdf = files.some(function (f) { return /\.pdf$/i.test(f.name); });
        if (sig !== state.seen && hasPdf) {
          var first = state.seen === '';
          state.seen = sig;
          await onChange(files, first ? 'Folder dipilih' : 'File baru/berubah terdeteksi');
        } else state.seen = sig;
      } catch (e) { onChange(null, 'Gagal membaca folder: ' + e.message); }
      finally { state.busy = false; }
    }
    await tick();
    state.timer = setInterval(tick, (intervalSec || 30) * 1000);
    return state.handle.name;
  }
  function stop() { if (state.timer) clearInterval(state.timer); state.timer = null; state.handle = null; state.seen = ''; }
  function active() { return !!state.handle; }

  C.watch = { start: start, stop: stop, active: active, supported: supported };
})(window.CAPEX);
