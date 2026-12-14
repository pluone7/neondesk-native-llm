/* ChartDesk backup & restore: one JSON file with the app's settings and data (the cd_ keys) and the trade journal, to move
   everything to another phone. Login sessions never go in a backup; passwords, PINs, the TOTP secret and API keys only when asked.
   Market data (candles, ticks) is left out: the other phone downloads it again. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BACKUP = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  var FORMAT = 1;
  var NEVER = { cd_session: 1, cd_kite_sess: 1, cd_log: 1, cd_proxy_draft: 1 };   // live logins, the log, unsaved drafts
  var SECRET = { cd_pin: 1, cd_totp: 1, cd_apikey: 1, cd_claude: 1, cd_kite: 1, cd_proxy: 1, cd_relay: 1 };   // relay secret too   // PIN, TOTP secret, API keys, proxy login
  function allowed(k) { return /^cd_/.test(k) && !NEVER[k]; }
  function make(ls, journal, opt) {
    opt = opt || {};
    var items = {};
    Object.keys(ls || {}).forEach(function (k) { if (allowed(k) && (opt.secrets || !SECRET[k])) items[k] = ls[k]; });
    return JSON.stringify({ app: 'ChartDesk', format: FORMAT, version: opt.version || '', at: opt.now || Date.now(), secrets: !!opt.secrets, items: items, journal: journal || [] });
  }
  function parse(text) {
    var j = null, no = { ok: false, error: 'This file is not a ChartDesk backup.' };
    try { j = JSON.parse(text); } catch (e) { return no; }
    if (!j || j.app !== 'ChartDesk' || typeof j.items !== 'object' || !j.items) return no;
    if (!(j.format <= FORMAT)) return { ok: false, error: 'This backup comes from a newer ChartDesk. Update the app on this phone first.' };
    var items = {};
    Object.keys(j.items).forEach(function (k) { if (allowed(k) && typeof j.items[k] === 'string' && (j.secrets || !SECRET[k])) items[k] = j.items[k]; });
    return { ok: true, items: items, journal: Array.isArray(j.journal) ? j.journal.filter(function (r) { return r && r.k != null; }) : [],
      secrets: !!j.secrets, at: j.at || 0, version: j.version || '', count: Object.keys(items).length };
  }
  /* here: this phone's stored keys. The backup replaces the app's data; logins stay, and so do saved secrets when the backup has none. */
  function plan(here, b) {
    var remove = Object.keys(here || {}).filter(function (k) { return allowed(k) && !(k in b.items) && (b.secrets || !SECRET[k]); });
    return { set: b.items, remove: remove };
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function fileName(ms) {
    var d = new Date(ms + 19800000);
    return 'chartdesk-backup-' + d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()) + '-' + pad(d.getUTCHours()) + pad(d.getUTCMinutes()) + '.json';
  }
  function fromB64(b) {
    var bin = atob(b), u = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return new TextDecoder('utf-8').decode(u);
  }
  return { FORMAT: FORMAT, NEVER: NEVER, SECRET: SECRET, make: make, parse: parse, plan: plan, fileName: fileName, fromB64: fromB64 };
}));
