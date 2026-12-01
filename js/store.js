/* Penyimpanan lokal di browser: run log (WF-3), antrean persetujuan (WF-2), konfigurasi, master, koreksi manual.
 * Semua lewat try/catch: aplikasi tetap jalan bila localStorage diblokir. */
window.CAPEX = window.CAPEX || {};

(function (C) {
  'use strict';
  var PREFIX = 'capex-validasi:';
  var mem = {};

  function get(k, dflt) {
    try { var v = localStorage.getItem(PREFIX + k); if (v !== null) return JSON.parse(v); } catch (e) { if (k in mem) return mem[k]; }
    return k in mem ? mem[k] : dflt;
  }
  function set(k, v) {
    mem[k] = v;
    try { localStorage.setItem(PREFIX + k, JSON.stringify(v)); return true; } catch (e) { return false; }
  }

  function hash(s) { var h = 5381; for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(16); }

  var store = {
    getConfig: function () {
      var c = get('config', null);
      return c ? Object.assign(JSON.parse(JSON.stringify(C.DEFAULT_CONFIG)), c) : JSON.parse(JSON.stringify(C.DEFAULT_CONFIG));
    },
    saveConfig: function (cfg) {
      var base = JSON.parse(JSON.stringify(cfg)); delete base.version;
      var def = JSON.parse(JSON.stringify(C.DEFAULT_CONFIG)); delete def.version;
      cfg.version = JSON.stringify(base) === JSON.stringify(def) ? C.DEFAULT_CONFIG.version : 'custom-' + hash(JSON.stringify(base));
      var prev = get('config', null);
      set('config', cfg);
      store.appendRuleChange({ at: new Date().toISOString(), from: prev ? prev.version : C.DEFAULT_CONFIG.version, to: cfg.version, config: cfg });
      return cfg;
    },
    resetConfig: function () { set('config', null); return store.getConfig(); },
    getMaster: function () { return get('master', null) || C.DEFAULT_MASTER; },
    saveMaster: function (m) { set('master', m); },
    resetMaster: function () { set('master', null); },
    getRuleChanges: function () { return get('ruleChanges', []); },
    appendRuleChange: function (c) { var l = get('ruleChanges', []); l.push(c); set('ruleChanges', l.slice(-200)); },

    getLog: function () { return get('runLog', []); },
    appendLog: function (entry) { var l = get('runLog', []); l.push(entry); set('runLog', l.slice(-500)); },
    clearLog: function () { set('runLog', []); },

    getQueue: function () { return get('queue', []); },
    saveQueue: function (q) { set('queue', q); },
    /* Tambah draft baru ke antrean; draft lama untuk PO+kelompok yang sama yang masih menunggu diganti. */
    enqueue: function (emails, runId) {
      var q = get('queue', []);
      emails.forEach(function (e) {
        var i = q.findIndex(function (x) { return x.id === e.id && x.state === 'menunggu'; });
        var item = Object.assign({}, e, { runId: runId, state: 'menunggu', createdAt: new Date().toISOString(), history: [] });
        if (i >= 0) q[i] = item; else if (!q.some(function (x) { return x.id === e.id && x.state !== 'menunggu' && x.runId === runId; })) q.push(item);
      });
      set('queue', q);
      return q;
    },

    getCorrections: function () { return get('corrections', {}); },
    saveCorrection: function (key, value, reason, by) {
      var c = get('corrections', {});
      c[key] = { value: value, reason: reason, by: by, at: new Date().toISOString() };
      set('corrections', c);
    },
    clearCorrections: function () { set('corrections', {}); },

    getLastResult: function () { return get('lastResult', null); },
    saveLastResult: function (r) {
      var copy = Object.assign({}, r); delete copy.masterUsed;
      if (!set('lastResult', copy)) { /* terlalu besar: abaikan */ }
    },
    getPref: function (k, d) { return get('pref:' + k, d); },
    setPref: function (k, v) { set('pref:' + k, v); },
    hash: hash
  };
  C.store = store;
})(window.CAPEX);
