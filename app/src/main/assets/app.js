/* ChartDesk 1.2: Angel One SmartAPI charts in an Android WebView. Pure logic lives in core.js (window.CD). */
(function () {
  'use strict';
  var CD = window.CD, IND = window.IND, STUDY = window.STUDY, DRAW = window.DRAW, CTYPE = window.CTYPE, PAPER = window.PAPER, VOLST = window.VOLST, RULES = window.RULES, CHAIN = window.CHAIN, PANES = window.PANES, CHARTCFG = window.CHARTCFG, PINERT = window.PINERT, LAYOUT = window.LAYOUT, INDSTYLE = window.INDSTYLE, ATMREC = window.ATMREC, BOT = window.BOT;
  var API = 'https://apiconnect.angelone.in';
  var CANDLES = '/rest/secure/angelbroking/historical/v1/getCandleData', OI_PATH = '/rest/secure/angelbroking/historical/v1/getOIData';
  var SCRIP_URL = 'https://margincalculator.angelbroking.com/OpenAPI_File/files/OpenAPIScripMaster.json';
  var FEED_URL = 'wss://smartapisocket.angelone.in/smart-stream';
  var LWC_URLS = ['https://cdn.jsdelivr.net/npm/lightweight-charts@5.0.9/dist/lightweight-charts.standalone.production.js',
    'https://unpkg.com/lightweight-charts@5.0.9/dist/lightweight-charts.standalone.production.js'];
  var INDEXES = [
    { token: '99926000', exch: 'NSE', kind: 'INDEX', name: 'NIFTY', symbol: 'Nifty 50' },
    { token: '99926009', exch: 'NSE', kind: 'INDEX', name: 'BANKNIFTY', symbol: 'Bank Nifty' }];
  var INDEX_OPTION_NAMES = { NIFTY: 1, BANKNIFTY: 1, FINNIFTY: 1, MIDCPNIFTY: 1, NIFTYNXT50: 1 };
  var TFS = [[1, '1m'], [3, '3m'], [5, '5m'], [15, '15m'], [60, '1h'], [1440, '1D']];
  var LS = window.localStorage;
  var $ = function (id) { return document.getElementById(id); };

  var S = { apiKey: '', session: null, insts: [], listDay: null, watch: [], ticks: {}, builders: {}, pendingSave: {},
    ws: null, wsAttempt: 0, subscribed: {}, corr: 0, liveSince: null, lastTickMs: null, lastExchMs: null,
    chart: null, atm: {}, useNext: {}, oiBase: {}, view: 'loginView', editing: false, stopped: false };

  /* ---------- helpers ---------- */
  function keyOf(i) { return i.exch + ':' + i.token; }
  function p2(n) { return (n < 10 ? '0' : '') + n; }
  function fmt(n) { return n == null || isNaN(n) ? '—' : Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function fmtInt(n) { return n == null || isNaN(n) ? '—' : Math.round(n).toLocaleString('en-IN'); }
  function istFmt(ms) {
    var d = new Date(ms + CD.IST_OFFSET_S * 1000);
    return d.getUTCFullYear() + '-' + p2(d.getUTCMonth() + 1) + '-' + p2(d.getUTCDate()) + ' ' + p2(d.getUTCHours()) + ':' + p2(d.getUTCMinutes());
  }
  function today() { return CD.istDateStr(Date.now()); }
  function dayOf(sec) { return CD.istDateStr(sec * 1000); }
  function dayStartMs(day) { var p = day.split('-').map(Number); return CD.istMidnightSec(p[0], p[1], p[2]) * 1000; }
  function num(key, def) { var v = parseFloat(LS.getItem(key)); return isNaN(v) ? def : v; }
  function rate() { return num('cd_rate', 6.5) / 100; }
  function goldName() { return LS.getItem('cd_gold') === 'GOLDM' ? 'GOLDM' : 'GOLD'; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function byTime(a, b) { return a.time - b.time; }
  function sessionExch(e) { return e === 'MCX' ? 'MCX' : 'NSE'; }
  function label(i) {
    if (i.kind === 'INDEX') return i.symbol;
    if (i.kind === 'FUTURE') return i.name + ' FUT';
    if (i.kind === 'OPTION') return i.name + ' ' + i.strike + ' ' + i.opt;
    return i.symbol.replace(/-EQ$/, '');
  }

  /* ---------- log (kept across restarts, secrets masked) ---------- */
  var logLines = [];
  try { logLines = JSON.parse(LS.getItem('cd_log') || '[]'); } catch (e) { logLines = []; }
  var logSaveTimer = null;
  function secrets() {
    var s = S.session || {};
    return [s.jwt, s.feedToken, s.refreshToken, S.apiKey, LS.getItem('cd_totp'), LS.getItem('cd_pin')].filter(function (x) { return x && x.length >= 4; });
  }
  function mask(text) {
    var t = String(text);
    secrets().forEach(function (s) { t = t.split(s).join('****'); });
    return t.replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g, '****');
  }
  function log(msg) {
    logLines.push(istFmt(Date.now()).slice(5) + '  ' + mask(msg));
    if (logLines.length > 300) logLines.splice(0, logLines.length - 300);
    if (S.view === 'logView') $('logText').value = logLines.join('\n');
    clearTimeout(logSaveTimer);
    logSaveTimer = setTimeout(function () { try { LS.setItem('cd_log', JSON.stringify(logLines)); } catch (e) { /* storage full */ } }, 1000);
  }
  window.addEventListener('error', function (e) {   // the same error over and over is logged once a minute, with where in ChartDesk it started
    var msg = e.message + ' (' + (e.filename || '').split('/').pop() + ':' + e.lineno + ')', now = Date.now(), r = S.errRep || (S.errRep = {});
    if (r[msg] && now - r[msg].at < 60000) { r[msg].n++; return; }
    var more = r[msg] && r[msg].n ? ' [+' + r[msg].n + ' more]' : '', st = String((e.error && e.error.stack) || '').split('\n').filter(function (l) { return /app\.js|pine|chart|draw/.test(l) && !/lightweight/.test(l); })[0];
    r[msg] = { at: now, n: 0 };
    log('Error: ' + msg + more + (st ? ' at ' + st.trim().replace(/^at /, '').slice(0, 120) : ''));
  });
  window.addEventListener('unhandledrejection', function (e) { log('Error: ' + (e.reason && e.reason.message || e.reason)); });

  /* ---------- phone storage (IndexedDB, with an in-memory fallback) ---------- */
  var DB = (function () {
    var opened = null, mem = null;
    function open() {
      if (!opened) opened = new Promise(function (res, rej) {
        if (!window.indexedDB) return rej(new Error('IndexedDB missing'));
        var r = indexedDB.open('chartdesk', 4);
        r.onupgradeneeded = function () { ['m1', 'd1', 'atm', 'meta', 'ticks', 'atmsec', 'journal'].forEach(function (n) { if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n, { keyPath: 'k' }); }); };
        r.onsuccess = function () { res(r.result); };
        r.onerror = function () { rej(r.error || new Error('IndexedDB failed')); };
      }).catch(function (e) { log('Phone storage unavailable, keeping data in memory only: ' + e.message); mem = { m1: {}, d1: {}, atm: {}, meta: {}, ticks: {}, atmsec: {}, journal: {} }; return null; });
      return opened;
    }
    function run(store, mode, fn) {
      return open().then(function (d) {
        if (!d) return fn(null, mem[store]);
        return new Promise(function (res, rej) {
          var t = d.transaction(store, mode), out = { value: undefined };
          fn(t.objectStore(store), null, out);
          t.oncomplete = function () { res(out.value); };
          t.onerror = t.onabort = function () { rej(t.error || new Error('Storage error')); };
        });
      });
    }
    return {
      get: function (store, k) { return run(store, 'readonly', function (st, m, out) { if (m) return m[k] || null; st.get(k).onsuccess = function (e) { out.value = e.target.result || null; }; }); },
      put: function (store, rec) { return run(store, 'readwrite', function (st, m) { if (m) { m[rec.k] = rec; return; } st.put(rec); }); },
      range: function (store, lo, hi) {
        return run(store, 'readonly', function (st, m, out) {
          if (m) return Object.keys(m).filter(function (k) { return k >= lo && k <= hi; }).sort().map(function (k) { return m[k]; });
          out.value = [];
          st.openCursor(IDBKeyRange.bound(lo, hi)).onsuccess = function (e) { var c = e.target.result; if (c) { out.value.push(c.value); c.continue(); } };
        });
      },
      sweep: function (store, drop) {
        return run(store, 'readwrite', function (st, m, out) {
          if (m) { var n = 0; Object.keys(m).forEach(function (k) { if (drop(m[k])) { delete m[k]; n++; } }); return n; }
          out.value = 0;
          st.openCursor().onsuccess = function (e) { var c = e.target.result; if (c) { if (drop(c.value)) { c.delete(); out.value++; } c.continue(); } };
        });
      },
      clear: function (store) { return run(store, 'readwrite', function (st, m) { if (m) { Object.keys(m).forEach(function (k) { delete m[k]; }); return; } st.clear(); }); }
    };
  })();

  function saveM1(inst, candles) {
    var byDay = {};
    candles.forEach(function (c) { (byDay[dayOf(c.time)] = byDay[dayOf(c.time)] || []).push(c); });
    return Object.keys(byDay).reduce(function (p, day) {
      var k = keyOf(inst) + ':' + day;
      return p.then(function () { return DB.get('m1', k); }).then(function (rec) {
        return DB.put('m1', { k: k, day: day, kind: inst.kind, expiry: inst.expiry || null, c: CD.mergeHistory(byDay[day], rec ? rec.c : [], null) });
      });
    }, Promise.resolve()).catch(function (e) { log('Saving candles failed: ' + e.message); });
  }
  function loadM1(inst, fromDay, toDay) {
    return DB.range('m1', keyOf(inst) + ':' + fromDay, keyOf(inst) + ':' + toDay).then(function (recs) {
      var all = [];
      recs.forEach(function (r) { all = all.concat(r.c); });
      return CD.sessionCandles(inst.exch, all).sort(byTime);
    }).catch(function () { return []; });
  }
  function flushSaves() {
    var pending = S.pendingSave;
    S.pendingSave = {};
    Object.keys(pending).forEach(function (k) { saveM1(pending[k].inst, pending[k].candles); });
  }

  /* ---------- views, with Android back-button support through browser history ---------- */
  var VIEWS = ['loginView', 'mainView', 'searchView', 'chartView', 'logView', 'settingsView', 'paperView', 'newsView'];
  function show(v) {
    VIEWS.forEach(function (id) { $(id).hidden = id !== v; document.body.classList.toggle('v-' + id, id === v); });
    S.view = v;
    var tabOn = { mainView: 'tabWatch', searchView: 'tabWatch', chartView: 'tabChart', newsView: 'tabNews', paperView: 'openPaper', logView: 'openSettings', settingsView: 'openSettings' }[v];
    Array.prototype.forEach.call(document.querySelectorAll('#tabBar button'), function (b) { b.classList.toggle('on', b.id === tabOn); });
    if (v === 'logView') $('logText').value = logLines.join('\n');
    if (v === 'settingsView') { renderSettings(); arRender(); }
    if (v === 'mainView') arRender();
    if (v === 'searchView') { $('searchBox').value = ''; $('results').innerHTML = ''; setTimeout(function () { $('searchBox').focus(); }, 50); }
    renderBanners();
  }
  function go(v, replace) { history[replace ? 'replaceState' : 'pushState']({ v: v }, ''); show(v); }
  window.addEventListener('popstate', function (e) {
    var v = e.state && e.state.v;
    document.body.classList.toggle('full', !!(e.state && e.state.full) && v === 'chartView');
    if (S.view === 'chartView' && v !== 'chartView') { closeChart(); syncSubscriptions(); }
    if (v === 'chartView' && !S.chart) v = 'mainView';   // a chart closed from the tab bar is not reopened by Back
    if (!S.session && v !== 'logView' && v !== 'settingsView') v = 'loginView';
    show(v || (S.session ? 'mainView' : 'loginView'));
  });
  /* ---------- market news: the business papers' market feeds, kept on the phone for offline reading ---------- */
  function newsCache() { try { return JSON.parse(LS.getItem('cd_news') || 'null') || { items: [], at: 0 }; } catch (e) { return { items: [], at: 0 }; } }
  function loadNews() {
    if (S.newsBusy) return S.newsBusy;
    $('newsStatus').textContent = 'Loading headlines…';
    var failed = [];
    var one = function (f) {
      var ctl = window.AbortController ? new AbortController() : null, tm = setTimeout(function () { if (ctl) ctl.abort(); }, 12000);
      return fetch(f.url, ctl ? { signal: ctl.signal } : {}).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); })
        .then(function (x) { clearTimeout(tm); var l = NEWS.parseRss(x, f.name); if (!l.length) throw new Error('no headlines'); return l; })
        .catch(function () { clearTimeout(tm); failed.push(f.name); return []; });
    };
    S.newsBusy = Promise.all(NEWS.FEEDS.map(one)).then(function (lists) {
      var items = NEWS.merge(lists).slice(0, 150);
      if (items.length) { S.newsAt = Date.now(); LS.setItem('cd_news', JSON.stringify({ items: items, at: S.newsAt })); }
      S.newsFailed = failed; S.newsBusy = null; renderNews(); moodRender();
    });
    return S.newsBusy;
  }
  function renderNews() {
    var c = newsCache(), q = $('newsQ').value, list = NEWS.filter(c.items, q), now = Date.now();
    var chips = ['Nifty', 'Bank Nifty', 'Sensex', 'Gold', 'Crude'].concat(S.watch.map(function (i) { return i.name || label(i); }));
    chips = chips.filter(function (x, i) { return x && chips.indexOf(x) === i; }).slice(0, 10);
    $('newsChips').innerHTML = '<button type="button" data-nq=""' + (!q ? ' class="on"' : '') + '>All</button>' + chips.map(function (x) { return '<button type="button" data-nq="' + esc(x) + '"' + (q === x ? ' class="on"' : '') + '>' + esc(x) + '</button>'; }).join('');
    $('newsStatus').textContent = S.newsBusy ? 'Loading headlines…' : (c.at ? 'Updated ' + NEWS.ago(c.at, now) : 'No headlines yet') + ((S.newsFailed || []).length ? '. Not loaded: ' + S.newsFailed.join(', ') : '') + (c.at && !navigator.onLine ? '. Offline: showing saved headlines' : '');
    $('newsList').innerHTML = list.length ? list.map(function (x) {
      return '<div class="nitem"><div class="ntitle">' + esc(x.title) + '</div><div class="nmeta"><b>' + esc(x.source) + '</b> · ' + (x.time ? NEWS.ago(x.time, now) : '') + '</div>' +
        '<div class="nbody">' + (x.summary ? esc(x.summary) : 'No summary in the feed.') + '<br><button type="button" data-ncopy="' + esc(x.link) + '">Copy link</button></div></div>';
    }).join('') : '<p class="note" style="padding:0 16px">' + (c.items.length ? 'No headlines match.' : 'Tap refresh to load the market headlines.') + '</p>';
  }
  function copyText(t) {
    try { if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(t); return; } } catch (e) { /* fallback */ }
    var ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); } catch (e) { /* no clipboard */ } ta.remove();
  }
  function setStatus(text, cls) {
    var el = $('status'); el.textContent = text; el.className = 'pill' + (cls ? ' ' + cls : '');
    var d = $('chartStatus'); if (d) { d.className = cls || ''; d.title = text; }   // the chart's top bar shows it as a dot
  }
  function feedStatus() {
    if (!navigator.onLine) return setStatus('Offline', 'bad');
    if (!S.session) return setStatus('Logged out', '');
    if (!S.ws) return setStatus(marketSoon() ? 'Reconnecting' : 'Market closed', marketSoon() ? 'wait' : '');
    if (S.ws.readyState !== 1) return setStatus(marketSoon() ? 'Connecting' : 'Market closed', marketSoon() ? 'wait' : '');
    if (!marketSoon() && !feedFreshNow()) return setStatus('Market closed', '');
    setStatus(marketSoon() ? 'Live' : 'Live: special session', 'live');
  }
  window.addEventListener('online', function () { S.wsAttempt = 0; S.wsDueAt = 0; clearTimeout(S.wsTimer); feedStatus(); renderBanners(); gate(); if (S.cx && !S.cx.closed && (!S.cx.ws || S.cx.ws.readyState > 1)) { S.cx.attempt = 0; S.cx.retryDue = 0; clearTimeout(S.cx.retry); if (S.cx.openNow) S.cx.openNow(); } });
  window.addEventListener('offline', function () { feedStatus(); renderBanners(); });

  /* ---------- warning banners ---------- */
  function renderBanners() {
    var b = [], now = Date.now();
    if (!navigator.onLine) b.push(['bad', 'Offline: showing saved data. The app reconnects by itself.']);
    if (S.session && S.ws && S.ws.readyState === 1 && CD.noData(S.lastTickMs, S.liveSince || now, now, marketOpenNow()))
      b.push(['', 'No live prices for 5 minutes. The market may be closed today.']);
    if (S.session && S.listDay && CD.listStale(S.listDay, today())) b.push(['', 'Contract list is from ' + S.listDay + '. Settings → Download the contract list again.']);
    if (S.lastExchMs && now - S.lastExchSeenAt < 10000 && CD.clockOff(S.lastExchSeenAt, S.lastExchMs))
      b.push(['', 'Your phone clock is off by ' + Math.round(Math.abs(S.lastExchSeenAt - S.lastExchMs) / 1000) + ' seconds. Set it to automatic time.']);
    $('banners').innerHTML = b.map(function (x) { return '<div class="banner ' + x[0] + '">' + esc(x[1]) + '</div>'; }).join('');
  }

  /* ---------- HTTP; history calls go through one queue, at least 500 ms apart ---------- */
  /* ---- static-IP proxy: order calls go through the Android app's native side (the page itself cannot use a proxy) ---- */
  function proxyCfg() { try { return JSON.parse(LS.getItem('cd_proxy') || 'null'); } catch (e) { return null; } }
  function nativeOk() { return window.__cdNative != null ? !!window.__cdNative : /; wv\)/.test(navigator.userAgent || ''); }
  var PX = { n: 0, wait: {} };
  window.cdProxyDone = function (id, status, b64) {
    var w = PX.wait[id];
    if (!w) return;
    delete PX.wait[id]; clearTimeout(w.timer);
    try {
      if (status === 0) { w.resolve(LIVE.parseRawHttp(b64)); return; }
      if (status === -2) { w.reject(new Error('The proxy refused: ' + LIVE.proxyRefusal(b64) + (/407/.test(LIVE.proxyRefusal(b64)) ? ' (check the proxy username and password)' : ''))); return; }
      if (status === -3) { w.reject(new Error('Proxy: the secure certificate is not for ' + LIVE.b64text(b64) + '; nothing was sent')); return; }
      w.reject(new Error('Proxy: ' + (LIVE.b64text(b64) || 'request failed')));
    } catch (e) { w.reject(e); }
  };
  function proxyHttp(method, url, body, headers, cfg) {
    return new Promise(function (resolve, reject) {
      if (!nativeOk()) { reject(new Error('The static-IP proxy needs the ChartDesk Android app')); return; }
      var id = 'px' + (++PX.n), payload;
      try { payload = LIVE.tunnelPayload(id, method, url, body, headers, cfg); } catch (e) { reject(e); return; }
      PX.wait[id] = { resolve: resolve, reject: reject, timer: setTimeout(function () { if (PX.wait[id]) { delete PX.wait[id]; reject(new Error('Proxy: no reply in 70 s')); } }, 70000) };
      try { window.prompt('cdproxy', payload); } catch (e) { delete PX.wait[id]; reject(new Error('Proxy: ' + e.message)); }
    });
  }
  function http(method, url, body, headers) {
    var pc = proxyCfg();
    if (LIVE.proxyRoute(method, url, pc)) return proxyHttp(method, url, body, headers, pc);   // never falls back to a direct send
    return new Promise(function (resolve, reject) {
      var x = new XMLHttpRequest();
      x.open(method, url, true);
      Object.keys(headers || {}).forEach(function (k) { x.setRequestHeader(k, headers[k]); });
      x.timeout = 120000;
      x.onload = function () { resolve({ status: x.status, text: x.responseText }); };
      x.onerror = function () { reject(new Error('Network error')); };
      x.ontimeout = function () { reject(new Error('Network timeout')); };
      x.send(body == null ? null : body);
    });
  }
  function api(method, path, payload, auth) {
    if (auth && !(S.session && S.session.jwt)) {   // the session ended while this request was waiting in the queue
      var gone = new Error('Not logged in'); gone.loggedOut = true;
      return Promise.reject(gone);
    }
    var h = { 'Content-Type': 'application/json', 'Accept': 'application/json', 'X-UserType': 'USER', 'X-SourceID': 'WEB',
      'X-ClientLocalIP': '127.0.0.1', 'X-ClientPublicIP': '127.0.0.1', 'X-MACAddress': '00:00:00:00:00:00', 'X-PrivateKey': S.apiKey };
    if (auth) h.Authorization = 'Bearer ' + S.session.jwt;
    return http(method, API + path, payload ? JSON.stringify(payload) : null, h).then(function (r) {
      var err, j;
      if (r.status === 401 || r.status === 403) {
        // Angel One answers its rate limit with HTTP 403 and plain text ("Access denied because of exceeding access rate"):
        // that is a reason to slow down and retry, never to log out. Only 401, or an AG8001-AG8003 code, ends the session.
        var txt = String(r.text || ''), jj = null;
        try { jj = JSON.parse(txt); } catch (e) { jj = null; }
        var ec = jj ? (jj.errorcode || jj.errorCode || '') : '';
        if (/exceeding access rate|rate limit|too many requests/i.test(txt)) { err = new Error('Angel One is limiting requests (HTTP ' + r.status + ', exceeding access rate)'); err.rate = true; throw err; }
        if (r.status === 401 || /^AG800[123]$/.test(ec)) { err = new Error('Session ended (HTTP ' + r.status + (ec ? ', ' + ec : '') + ')'); err.session = true; throw err; }
        throw new Error('Angel One refused the request (HTTP ' + r.status + ')' + (txt ? ': ' + txt.trim().slice(0, 80) : ''));
      }
      try { j = JSON.parse(r.text); } catch (e) { throw new Error('Unexpected reply from Angel One (HTTP ' + r.status + ')'); }
      if (j.status === false || j.success === false) {
        var code = j.errorcode || j.errorCode || '';
        err = new Error((j.message || 'Request failed') + (code ? ' [' + code + ']' : ''));
        err.code = code; err.session = /^AG800[123]$/.test(code);
        throw err;
      }
      return j.data;
    });
  }
  var queue = Promise.resolve(), lastCall = 0;
  function queued(fn, attempt) {
    attempt = attempt || 0;
    var run = queue.then(function () {
      return new Promise(function (r) { setTimeout(r, Math.max(0, lastCall + 500 - Date.now())); });
    }).then(function () { lastCall = Date.now(); return fn(); });
    queue = run.catch(function () { /* the next call still runs */ });
    return run.catch(function (e) {
      if (attempt < 3 && (e.rate || /access rate|rate limit|too many|HTTP 429/i.test(e.message))) {
        lastCall = Math.max(lastCall, Date.now() + 1000 * Math.pow(2, attempt));   // 1 s, 2 s, 4 s: the whole queue slows down, not just this call
        return queued(fn, attempt + 1);
      }
      throw e;
    });
  }
  /* chunkDays: a smaller request span (the backtest uses 7 days: Angel One sends at most about 8000 candles a request, and MCX trades ~895 minutes a day). */
  /* BTCUSD history from Binance's public klines (no session needed): pages of 1000 bars, the mirror first */
  function cxGet(url) {
    return http('GET', url, null, {}).then(function (r) {
      if (r.status === 429 || r.status === 418) { var e = new Error('Binance is limiting requests (HTTP ' + r.status + ')'); e.rate = true; throw e; }
      if (r.status !== 200) throw new Error('Binance answered HTTP ' + r.status);
      return JSON.parse(r.text);
    });
  }
  function cxKlines(interval, fromMs, toMs) {
    return CX.pages(interval, fromMs, toMs).reduce(function (p, pg) {
      return p.then(function (acc) {
        var tryHost = function (i) { return cxGet(CX.klineUrl(CX.REST[i], interval, pg[0], pg[1] - 1)).catch(function (e) { if (i + 1 < CX.REST.length && !e.rate) return tryHost(i + 1); throw e; }); };
        return tryHost(S.cxHost || 0).then(function (rows) { return acc.concat(CX.parseKlines(rows)); });
      });
    }, Promise.resolve([]));
  }
  function fetchCandles(inst, interval, fromMs, toMs, chunkDays) {
    if (CX.isCrypto(inst)) return cxKlines(interval, fromMs, toMs);
    var chunks = chunkDays ? [] : CD.historyChunks(fromMs, toMs, interval === 'ONE_DAY' ? 1440 : 1);
    for (var ca = fromMs; chunkDays && ca < toMs; ca += chunkDays * 86400000) chunks.push([ca, Math.min(ca + chunkDays * 86400000, toMs)]);
    return chunks.reduce(function (p, ch) {
      return p.then(function (acc) {
        return queued(function () {
          return api('POST', CANDLES, { exchange: inst.exch, symboltoken: inst.token, interval: interval, fromdate: istFmt(ch[0]), todate: istFmt(ch[1]) }, true);
        }).then(function (rows) { return acc.concat(CD.parseCandleRows(rows)); });
      });
    }, Promise.resolve([]));
  }
  function handleApiError(where, e) { if (e.loggedOut) return; log(where + ': ' + e.message); if (e.session) sessionEnded(); }   // requests left over after a logout stop quietly
  window.__cdApiProbe = function () {   // for the app's own tests: one call that needs a session
    return Promise.resolve().then(function () { return api('GET', '/rest/secure/angelbroking/user/v1/getProfile', null, true); }).then(function () { return 'ok'; }, function (e) { return e.message; });
  };

  /* ---------- login, including one-tap ---------- */
  function fillLogin() {
    $('apiKey').value = LS.getItem('cd_apikey') || '';
    $('clientId').value = LS.getItem('cd_client') || '';
    $('totpSecret').value = LS.getItem('cd_totp') || '';
    $('saveSecret').checked = !!LS.getItem('cd_totp');
    $('savePin').checked = !!LS.getItem('cd_pin');
    $('pin').value = ''; $('totp').value = '';
    $('quickBtn').hidden = !(LS.getItem('cd_pin') && LS.getItem('cd_totp') && LS.getItem('cd_apikey') && LS.getItem('cd_client'));
  }
  function login(apiKey, client, pin, code) {
    S.apiKey = apiKey;
    return api('POST', '/rest/auth/angelbroking/user/v1/loginByPassword', { clientcode: client, password: pin, totp: code }, false).then(function (d) {
      if (!d || !d.jwtToken) throw new Error('Login reply had no session token');
      S.session = { jwt: String(d.jwtToken).replace(/^Bearer\s+/, ''), feedToken: d.feedToken, refreshToken: d.refreshToken, clientCode: client, day: today() };
      LS.setItem('cd_session', JSON.stringify(S.session));
      S.loggedOut = false;
      return api('GET', '/rest/secure/angelbroking/user/v1/getProfile', null, true);
    }).then(function (p) { log('Login OK as ' + (p && p.name ? p.name : client)); });
  }
  function busy(btn, on, text) { btn.disabled = on; btn.textContent = text; }
  function doLogin() {
    var apiKey = $('apiKey').value.trim(), client = $('clientId').value.trim().toUpperCase(), pin = $('pin').value.trim();
    var code = $('totp').value.trim(), secret = $('totpSecret').value.replace(/\s/g, '');
    $('loginError').textContent = '';
    try { if (!code && secret) code = CD.totp(secret, Math.floor(Date.now() / 1000)); } catch (e) { $('loginError').textContent = e.message; return; }
    if (!apiKey || !client || !pin || !/^\d{6}$/.test(code)) { $('loginError').textContent = 'Fill in the API key, client ID, PIN and the 6-digit code (or the authenticator key).'; return; }
    LS.setItem('cd_apikey', apiKey); LS.setItem('cd_client', client);
    if ($('saveSecret').checked && secret) LS.setItem('cd_totp', secret); else LS.removeItem('cd_totp');
    if ($('savePin').checked && secret && $('saveSecret').checked) LS.setItem('cd_pin', pin); else LS.removeItem('cd_pin');
    busy($('loginBtn'), true, 'Logging in…');
    login(apiKey, client, pin, code).then(afterLogin)
      .catch(function (e) { log('Login failed: ' + e.message); $('loginError').textContent = 'Login failed: ' + e.message; })
      .then(function () { $('pin').value = ''; busy($('loginBtn'), false, 'Log in'); });
  }
  function quickLogin() {
    $('loginError').textContent = '';
    var code;
    try { code = CD.totp(LS.getItem('cd_totp'), Math.floor(Date.now() / 1000)); } catch (e) { $('loginError').textContent = e.message; return; }
    busy($('quickBtn'), true, 'Logging in…');
    login(LS.getItem('cd_apikey'), LS.getItem('cd_client'), LS.getItem('cd_pin'), code).then(afterLogin)
      .catch(function (e) { log('One-tap login failed: ' + e.message); $('loginError').textContent = 'Login failed: ' + e.message; })
      .then(function () { busy($('quickBtn'), false, 'One-tap login'); });
  }
  /* ---- logging in again by itself: Angel One sessions last a day, so for weeks of background recording the app logs in
     with the saved one-tap details 30 minutes before NSE or MCX opens (at most 3 tries a day; never after Log out). ---- */
  function quickReady() { return !!(LS.getItem('cd_pin') && LS.getItem('cd_totp') && LS.getItem('cd_apikey') && LS.getItem('cd_client')); }
  function autoLoginOn() { return LS.getItem('cd_autologin') !== '0'; }
  function autoLoginTick() {
    if (S.loggedOut || S.autoLogging || !autoLoginOn() || !quickReady()) return;
    if (S.session && S.session.day === today()) return;
    var now = Date.now();
    if (!['NSE', 'MCX'].some(function (e) { return CD.isOpen(e, now) || CD.isOpen(e, now + 1800000); })) return;
    var tr; try { tr = JSON.parse(LS.getItem('cd_autologin_tries') || 'null') || {}; } catch (e) { tr = {}; }
    if (tr.day !== today()) tr = { day: today(), n: 0 };
    if (tr.n >= 3) return;
    tr.n++; LS.setItem('cd_autologin_tries', JSON.stringify(tr));
    S.autoLogging = true;
    var had = !!S.session, code;
    try { code = CD.totp(LS.getItem('cd_totp'), Math.floor(now / 1000)); } catch (e) { S.autoLogging = false; log('Automatic login: ' + e.message); return; }
    if (had) stopFeed();
    return login(LS.getItem('cd_apikey'), LS.getItem('cd_client'), LS.getItem('cd_pin'), code).then(function () {
      log('Logged in again by itself for today\'s session');
      LS.setItem('cd_autologin_last', JSON.stringify({ at: Date.now(), ok: true }));
      if (S.view === 'loginView' || !had) afterLogin(); else { S.stopped = false; loadInstruments(false).then(function () { arSetup(); moodBgSetup(); gate(); syncSubscriptions(); relayLoop(); }).catch(function (e) { log(e.message); }); }
    }).catch(function (e) { log('Automatic login failed: ' + e.message); LS.setItem('cd_autologin_last', JSON.stringify({ at: Date.now(), ok: false, msg: e.message })); }).then(function () { S.autoLogging = false; });
  }
  setInterval(autoLoginTick, 60000);
  window.__cdAutoLogin = autoLoginTick;
  window.__cdAiTool = function (n, x) { return AI_TOOLS[n](x || {}); };   // for the app's own tests   // for the app's own tests
  function sessionEnded() {
    stopFeed(); flushSaves();
    setTimeout(autoLoginTick, 5000);   // an expired session: log in again if it is set up (Log out sets S.loggedOut first)
    S.session = null; LS.removeItem('cd_session');
    fillLogin(); $('loginError').textContent = 'Your Angel One session ended. Please log in again.';
    go('loginView', true); feedStatus();
  }

  /* ---------- contract list: once a day, kept in phone storage ---------- */
  function trimExpiries(list) {
    var groups = {}, day = today(), keep = {};
    list.forEach(function (i) { if (i.expiry) ((groups[i.kind + i.exch + i.name] = groups[i.kind + i.exch + i.name] || {})[i.expiry] = 1); });
    Object.keys(groups).forEach(function (g) {
      Object.keys(groups[g]).filter(function (e) { return e >= day; }).sort().slice(0, /CDS/.test(g) ? 12 : 3).forEach(function (e) { keep[g + e] = 1; });   // USD/INR: its weeklies would crowd out the monthly
    });
    return list.filter(function (i) { return !i.expiry || keep[i.kind + i.exch + i.name + i.expiry]; });
  }
  function setInsts(list, day) {
    S.insts = CD.fixLots(list); S.listDay = day; S.wmU = {};   // also corrects a list saved on the phone before the MCX multiplier fix
    setTimeout(arSetup, 0);
    $('listInfo').textContent = 'Contract list: ' + list.length + ' contracts from ' + day + '.';
    renderBanners();
  }
  function loadInstruments(force) {
    return DB.get('meta', 'contracts').then(function (rec) {
      if (!force && rec && rec.day === today() && rec.ver === 4) { setInsts(rec.list, rec.day); return; }   // ver 4: every USD/INR expiry (3: USD/INR, 2: BSE indices, Sensex options)
      $('mainMsg').textContent = 'Downloading the contract list from Angel One (a large file, once a day)…';
      log('Downloading contract list');
      return http('GET', SCRIP_URL, null, {}).then(function (r) {
        if (r.status !== 200) throw new Error('Contract list download failed (HTTP ' + r.status + ')');
        var seg = /"exch_seg"\s*:\s*"(NSE|NFO|MCX|BSE|BFO|CDS)"/, bfo = /"exch_seg"\s*:\s*"BFO"/, bfoName = /"name"\s*:\s*"(SENSEX|BANKEX)"/;
        var cds = /"exch_seg"\s*:\s*"CDS"/, usd = /"name"\s*:\s*"USDINR"/, futcur = /"instrumenttype"\s*:\s*"FUTCUR"/;   // currency: USD/INR futures only (a mood input)
        var list = trimExpiries(CD.parseScripText(r.text, function (row) { return seg.test(row) && (!bfo.test(row) || bfoName.test(row)) && (!cds.test(row) || (usd.test(row) && futcur.test(row))); }).filter(function (i) {
          return !(i.kind === 'OPTION' && i.exch === 'NFO' && !INDEX_OPTION_NAMES[i.name]);
        }));
        if (!list.length) throw new Error('The contract list came back empty');
        log('Contract list ready: ' + list.length + ' contracts');
        setInsts(list, today());
        return DB.put('meta', { k: 'contracts', day: today(), list: list, ver: 4 });
      }).catch(function (e) {
        if (rec) { log('Contract list download failed, using the copy from ' + rec.day + ': ' + e.message); setInsts(rec.list, rec.day); return; }
        throw e;
      });
    }).then(function () { $('mainMsg').textContent = ''; });
  }
  function findInst(exch, token) {
    if (exch === CX.INST.exch && token === CX.INST.token) return CX.INST;
    for (var i = 0; i < INDEXES.length; i++) if (INDEXES[i].exch === exch && INDEXES[i].token === token) return INDEXES[i];
    for (i = 0; i < S.insts.length; i++) if (S.insts[i].exch === exch && S.insts[i].token === token) return S.insts[i];
    return null;
  }

  /* ---------- watchlist: defaults, edits, futures roll to the next contract ---------- */
  function defaultWatch() {
    var list = INDEXES.slice();
    [['NIFTY', 'NFO'], ['BANKNIFTY', 'NFO'], [goldName(), 'MCX']].forEach(function (p) {
      var f = CD.nearestFuture(S.insts, p[0], p[1], today());
      if (f) list.push(f);
    });
    return list;
  }
  function loadWatch() {
    var saved = null;
    try { saved = JSON.parse(LS.getItem('cd_watch') || 'null'); } catch (e) { saved = null; }
    if (!saved) { S.watch = defaultWatch(); saveWatch(); return; }
    S.watch = [];
    saved.forEach(function (w) {
      var inst = findInst(w.exch, w.token);
      if (!inst && w.kind === 'FUTURE' && w.name) inst = CD.nearestFuture(S.insts, w.name, w.exch, today());
      if (!inst && w.kind !== 'FUTURE' && w.symbol) log('Removed expired contract ' + w.symbol + ' from the watchlist');
      if (inst && !S.watch.some(function (x) { return keyOf(x) === keyOf(inst); })) S.watch.push(inst);
    });
    if (btcOn() && !LS.getItem('cd_btc_added')) {   // BTCUSD joins the watchlist once; remove it like any row if you do not want it
      LS.setItem('cd_btc_added', '1');
      if (!S.watch.some(function (x) { return keyOf(x) === CX.key; })) S.watch.push(CX.INST);
    }
    saveWatch();
  }
  function saveWatch() {
    LS.setItem('cd_watch', JSON.stringify(S.watch.map(function (i) { return { exch: i.exch, token: i.token, kind: i.kind, name: i.name, symbol: i.symbol }; })));
  }
  function renderWatchList() {
    $('editBtn').textContent = S.editing ? 'Done' : 'Edit';
    $('watch').innerHTML = S.watch.map(function (i, n) {
      var edit = S.editing ? '<div class="edit"><button type="button" data-act="up" data-n="' + n + '">▲</button><button type="button" data-act="down" data-n="' + n +
        '">▼</button><button type="button" data-act="del" data-n="' + n + '">✕</button></div>' : '<div class="px"><b id="ltp' + n + '">—</b><span id="chg' + n + '"></span></div>';
      return '<div class="row" data-n="' + n + '"><span class="dot" id="dot' + n + '"></span><div class="name"><b>' + esc(label(i)) +
        '</b><span><em class="xtag">' + esc(i.exch) + '</em>' + esc(i.expiry ? i.expiry : '') + '<i class="wmood" id="wm' + n + '"></i></span></div>' + edit + '</div>';
    }).join('') || '<p class="note" style="padding:0 14px">Your watchlist is empty. Tap + Add.</p>';
    renderWatch();
  }
  function watchClick(e) {
    var btn = e.target.closest('button'), row = e.target.closest('.row');
    if (btn && btn.getAttribute('data-act')) {
      var n = +btn.getAttribute('data-n'), act = btn.getAttribute('data-act'), w = S.watch;
      if (act === 'up' && n > 0) w.splice(n - 1, 0, w.splice(n, 1)[0]);
      if (act === 'down' && n < w.length - 1) w.splice(n + 1, 0, w.splice(n, 1)[0]);
      if (act === 'del') w.splice(n, 1);
      saveWatch(); renderWatchList(); syncSubscriptions();
      return;
    }
    if (row && !S.editing) openChart(S.watch[+row.getAttribute('data-n')]);
  }
  function addToWatch(inst) {
    if (!S.watch.some(function (x) { return keyOf(x) === keyOf(inst); })) { S.watch.push(inst); saveWatch(); log('Added ' + label(inst) + ' to the watchlist'); }
    renderWatchList(); syncSubscriptions(); quoteSnapshot([inst]);
    history.back();
  }
  function renderSearch() {
    var q = $('searchBox').value, found = CD.searchContracts(INDEXES.concat(btcOn() ? [CX.INST] : [], S.insts.filter(function (i) { return i.exch !== 'CDS' && (i.kind !== 'INDEX' || i.exch !== 'NSE' || !/^9992600[09]$/.test(i.token)); })), q, 40, today());
    $('searchNote').textContent = q.trim() ? (found.length ? found.length + ' matches' : 'No matches. Check the spelling.') : 'Type the start of a symbol or name. Tap a result to add it.';
    $('results').innerHTML = found.map(function (i, n) {
      return '<div class="row" data-n="' + n + '"><div class="name"><b>' + esc(label(i)) + '</b><span>' + esc(i.symbol + ' · ' + i.exch + (i.expiry ? ' · ' + i.expiry : '')) + '</span></div><span class="note">Add</span></div>';
    }).join('');
    S.searchResults = found;
  }
  var renderPending = false, renderAt = 0;
  function setHtml(el, h) { if (el && el._lh !== h) { el._lh = h; el.innerHTML = h; } }
  function setTxt(el, t) { if (el && el._lt !== t) { el._lt = t; el.textContent = t; } }
  function scheduleRender() {
    if (document.hidden || renderPending) return;
    renderPending = true;
    var wait = Math.max(0, 120 - (Date.now() - renderAt));
    var run = function () {
      renderPending = false;
      if (document.hidden) return;
      renderAt = Date.now();
      if (S.view === 'mainView') renderWatch();
      else if (S.view === 'chartView') { renderChartHeader(); renderStrip(); }
      feedStatus();
    };
    if (wait > 16) setTimeout(function () { requestAnimationFrame(run); }, wait);
    else requestAnimationFrame(run);
  }
  function changeHtml(t) {
    var c = t && CD.dayChange(t.ltp, t.prevClose);
    return c ? '<span class="' + (c.abs >= 0 ? 'up' : 'down') + '">' + (c.abs >= 0 ? '+' : '') + fmt(c.abs) + ' (' + c.pct.toFixed(2) + '%)</span>' : '';
  }
  /* each watchlist row of a tracked underlying carries its live mood, worked out at most every 5 seconds */
  var WM_CLS = { 'Longs only': 'up', 'Shorts only': 'down', 'Both ways': 'both', 'Stand aside': 'aside' }, WM_TXT = { 'Longs only': 'Longs', 'Shorts only': 'Shorts', 'Both ways': 'Both', 'Stand aside': 'Aside' };
  function watchMood(now) {
    if (S.wmAt && now - S.wmAt < 5000) return;
    S.wmAt = now; S.wm = {};
    if (!moodOn()) return;
    var cu = S.wmU || (S.wmU = {});
    S.watch.forEach(function (i) {
      var k = keyOf(i), u = k in cu ? cu[k] : moodUnd(i);
      if (S.insts && S.insts.length && !(k in cu)) cu[k] = u;   // only once the contract list is in   // the underlying lookup scans the contract list: once per row
      if (!u || S.wm[u] !== undefined) return;
      try { S.wm[u] = atmFor(u) ? moodNow(u).gate.label : null; } catch (e) { S.wm[u] = null; }
    });
  }
  setInterval(function () { var w = $('watch'); if (w && w.offsetParent && !S.editing) { S.wmAt = 0; S.mbAt = 0; renderWatch(); } }, 10000);   // badges stay fresh when prices are quiet
  /* the mood board above the watchlist: Nifty, Bank Nifty and gold (the background mood), one strip each; tap opens the chart */
  function moodBoardOn() { return LS.getItem('cd_mood_board') !== '0'; }
  function moodBoardRender(force) {
    var el = $('moodBoard');
    if (!el) return;
    var show = moodOn() && moodBoardOn() && moodBgOn(), us = show ? moodBgList().filter(function (u) { return atmFor(u); }).concat(btcBgOn() && S.ticks[CX.key] ? ['BTCUSD'] : []) : [];
    el.hidden = !show;
    if (!show) return;
    var now = Date.now();
    if (!force && S.mbAt && now - S.mbAt < 5000) return;
    S.mbAt = now;
    var all = moodBgAll().concat(btcMoodOn() ? ['BTCUSD'] : []);
    var tog = '<div class="mbtog"><span>Moods</span><button type="button" class="mbt on" data-mbver="1" title="Switch between the old mood, Mood 2.0 and both">' + MOOD_VER_LBL[moodVer()] + ' ⇄</button>' + all.map(function (u) { var on = moodUOn(u); return '<button type="button" class="mbt' + (on ? ' on' : '') + '" data-mbtog="' + u + '" aria-pressed="' + on + '">' + (on ? '✓ ' : '') + (LIVE_SHORT[u] || u) + '</button>'; }).join('') + '</div>';
    var sw = function (x, up, dn, flat) { return x === 1 ? '<b class="up">' + up + '</b>' : x === -1 ? '<b class="down">' + dn + '</b>' : x === 0 ? '<b>' + flat + '</b>' : '<b>–</b>'; };
    el.innerHTML = tog + us.map(function (u) {
      var m; try { m = moodNow(u); } catch (e) { return ''; }
      var g = m.gate, fs = m.flow.state == null ? null : m.flow.score, a = atmFor(u), t = u === 'BTCUSD' ? S.ticks[CX.key] : a && a.refKey && S.ticks[a.refKey];
      return '<button type="button" class="mbrow ' + WM_CLS[g.label] + '" data-mbu="' + u + '"><span class="mbu">' + u + (t && t.ltp ? ' <span class="note">' + fmt(t.ltp) + '</span>' : '') + '</span>' +
        '<span class="mbv">' + MOOD_ICON[g.label] + ' ' + g.label + (g.size < 1 ? ' · ½' : '') + '</span>' +
        '<span class="mbd"><span class="smeter' + (fs == null ? ' wait' : '') + '"><i style="left:' + (fs == null ? 50 : Math.max(0, Math.min(100, (fs + 1) * 50))).toFixed(0) + '%"></i></span>' +
        '<span>' + (fs == null ? 'warming up' : (/^GOLD/.test(u) ? 'Flow ' : '') + MOOD.signed(fs)) + '</span>' + (m.vix ? '<span>VIX <b>' + fmt(m.vix.vix) + '</b></span>' : '') +
        (g.event ? '<span class="down">⚠ ' + esc(g.event) + '</span>' : '') + '</span></button>';
    }).join('');
  }
  function renderWatch() {
    if (document.hidden || S.view !== 'mainView') return;
    var now = Date.now();
    watchMood(now);
    moodBoardRender();
    S.watch.forEach(function (i, n) {
      var wm = $('wm' + n), lab = S.wm && S.wmU && S.wm[S.wmU[keyOf(i)]];
      if (wm) {
        var wc = 'wmood' + (lab ? ' ' + WM_CLS[lab] : ''), wt = lab ? MOOD_ICON[lab] + ' ' + WM_TXT[lab] : '';
        if (wm.className !== wc) wm.className = wc;
        setTxt(wm, wt);
      }
      var t = S.ticks[keyOf(i)], ltp = $('ltp' + n), dot = $('dot' + n);
      if (dot) { var dc = 'dot' + (t && t.live && now - t.seenAt < 60000 ? ' on' : ''); if (dot.className !== dc) dot.className = dc; }
      if (!ltp) return;
      setTxt(ltp, t ? fmt(t.ltp) : '—');
      setHtml($('chg' + n), changeHtml(t));
    });
  }
  function quoteSnapshot(insts) {
    if (!insts.length || !S.session) return Promise.resolve();
    return CHAIN.batches(insts, 50).reduce(function (p, part) {   // Angel One takes at most 50 tokens a call; each call waits its turn in the queue
      return p.then(function () { return queued(function () { return quoteOnce(part); }); });
    }, Promise.resolve()).catch(function (e) { handleApiError('Quote snapshot', e); });
  }
  function quoteOnce(insts) {
    var byEx = {};
    insts.forEach(function (i) { (byEx[i.exch] = byEx[i.exch] || []).push(i.token); });
    return api('POST', '/rest/secure/angelbroking/market/v1/quote', { mode: 'FULL', exchangeTokens: byEx }, true).then(function (d) {
      ((d && d.fetched) || []).forEach(function (q) {
        var k = (q.exchange || '') + ':' + (q.symbolToken || q.symboltoken || '');
        if (S.ticks[k] && S.ticks[k].live) return;
        S.ticks[k] = { token: q.symbolToken || q.symboltoken, exch: q.exchange, mode: 0, seq: -1, ltp: +q.ltp || 0, prevClose: +q.close || 0,
          dayVolume: +q.tradeVolume || 0, oi: +(q.opnInterest || q.openInterest || 0), live: false, seenAt: Date.now() };
      });
      scheduleRender();
    });
  }

  /* ---------- live feed: connected while an exchange in use is open (or opens within 10 minutes) ---------- */
  function exchangesInUse() {
    var set = {};
    S.watch.forEach(function (i) { set[sessionExch(i.exch)] = 1; });
    if (S.chart) set[sessionExch(S.chart.inst.exch)] = 1;
    alerts().forEach(function (a) { if (a.on && a.inst) set[sessionExch(a.inst.exch)] = 1; });   // an alert keeps its market's feed on
    moodExchanges().forEach(function (e) { set[e] = 1; });
    return Object.keys(set);
  }
  /* The background mood (gold on MCX from 09:00 to 23:55, or 23:30 while the US is on summer time) keeps its own market's feed on, even with no chart, watchlist row or alert there. BTCUSD has its own Binance feed. */
  function moodExchanges() {
    var set = {};
    if (moodOn()) Object.keys(S.bgAtm || {}).forEach(function (u) { var e = moodExchOf(u); if (e !== 'CRYPTO') set[sessionExch(e)] = 1; });
    return Object.keys(set);
  }
  function marketOpenNow() { var now = Date.now(); return exchangesInUse().some(function (e) { return CD.isOpen(e, now); }); }
  function marketSoon() { var now = Date.now(); return exchangesInUse().some(function (e) { return CD.isOpen(e, now) || CD.isOpen(e, now + 600000); }); }
  /* Normal hours keep the feed connected. Outside them a 2-minute check runs every 10 minutes, and the feed stays on
     while current exchange data arrives, so special sessions (Muhurat trading, Budget day) are live too. */
  function feedFreshNow() { return CD.feedFresh({ nowMs: Date.now(), lastExchMs: S.lastExchMs, lastExchSeenAt: S.lastExchSeenAt }); }
  function gate() {
    if (!S.session) return;
    var now = Date.now(), soon = marketSoon();
    var plan = CD.feedPlan({ nowMs: now, marketSoon: soon, connected: !!S.ws, probeUntil: S.probeUntil, nextProbe: S.nextProbe, lastExchMs: S.lastExchMs, lastExchSeenAt: S.lastExchSeenAt });
    if (plan === 'connect') { S.probeUntil = 0; connectFeed(); }
    else if (plan === 'probe') { S.nextProbe = now + 600000; S.probeUntil = now + 120000; connectFeed(); }
    else if (plan === 'pause') {
      if (S.special) log('Special session over: live feed paused'); else if (!S.probeUntil) log('Markets closed: live feed paused');
      S.probeUntil = 0; S.special = false; stopFeed(); S.stopped = false;
    } else if (plan === 'stay' && !soon && !S.special && feedFreshNow()) { S.special = true; log('Trading outside normal hours (special session such as Muhurat): staying live'); }
    feedStatus();
  }
  function connectFeed() {
    if (S.ws || !S.session) return;
    S.stopped = false;
    var url = FEED_URL + '?clientCode=' + encodeURIComponent(S.session.clientCode) + '&feedToken=' + encodeURIComponent(S.session.feedToken) + '&apiKey=' + encodeURIComponent(S.apiKey);
    var ws = new WebSocket(url);
    ws.binaryType = 'arraybuffer';
    S.ws = ws; S.subscribed = {};
    feedStatus();
    ws.onopen = function () {
      S.wsAttempt = 0; S.liveSince = Date.now(); log('Live feed connected'); feedStatus(); syncSubscriptions(); refillAfterReconnect();
      ws.pingTimer = setInterval(function () { if (ws.readyState === 1) { ws.send('ping'); S.lastPing = Date.now(); } }, 25000); S.lastPing = Date.now();
    };
    ws.onmessage = function (ev) { if (typeof ev.data !== 'string') { var t = CD.decodePacket(ev.data); if (t) onTick(t); } };
    ws.onerror = function () { log('Live feed error'); };
    ws.onclose = function (ev) {
      clearInterval(ws.pingTimer);
      if (S.ws === ws) S.ws = null;
      feedStatus();
      if (S.stopped || !S.session || !(marketSoon() || feedFreshNow())) return;
      var d = CD.reconnectDelay(S.wsAttempt++);
      log('Live feed closed (code ' + ev.code + '), reconnecting in ' + d + ' s');
      S.wsTimer = setTimeout(connectFeed, d * 1000); S.wsDueAt = Date.now() + d * 1000;
    };
  }
  /* A clock from a Web Worker. A page in the background gets its timers slowed to about one a minute, which is too slow for the broker's
     25-second heartbeat (the feed drops and the mood journal stops filling); a worker's messages are not slowed. Each beat, while the page is
     hidden: send the heartbeat if it is due, reconnect if the delay has passed, and run the journal. */
  function wsWatchdog(now) {
    // Detect silent/zombie Angel One WebSocket (OPEN locally but zero ticks for >45s during market hours)
    if (S.ws && S.ws.readyState === 1 && marketSoon() && navigator.onLine !== false) {
      var lastAct = Math.max(S.lastTickMs || 0, S.liveSince || 0);
      if (lastAct > 0 && now - lastAct > 45000) {
        log('Live feed stalled (>45s no ticks): reconnecting');
        try { S.ws.close(); } catch (e) { /* closing */ }
        S.ws = null; S.wsAttempt = 0; S.wsDueAt = 0; connectFeed();
      }
    }
    // Same zombie watchdog + background retry driver for Binance BTCUSD stream
    if (S.cx && !S.cx.closed && navigator.onLine !== false) {
      if (S.cx.ws && S.cx.ws.readyState === 1 && S.cx.lastMsg && now - S.cx.lastMsg > 45000) {
        log('BTCUSD stream stalled (>45s): reconnecting');
        try { S.cx.ws.close(); } catch (e) { /* closing */ }
        S.cx.ws = null; S.cx.attempt = 0; if (S.cx.openNow) S.cx.openNow();
      } else if (!S.cx.ws && S.cx.retryDue && now >= S.cx.retryDue) {
        clearTimeout(S.cx.retry); S.cx.retryDue = 0;
        if (S.cx.openNow) S.cx.openNow();
      }
    }
  }
  function bgBeat() {
    var b = S.bgClock; if (!b) return;
    b.beats++;
    var now = Date.now(), n = b.beats;
    if (n % 15 === 0) { try { wsWatchdog(now); } catch (e) { /* ignore */ } }
    if (!document.hidden) return;   // in front, the ordinary timers handle active loops
    try {
      // Every 1s: high-precision recorder, bot loop, SL/TP monitor & reconnect triggers
      try { arSecond(); } catch (e) { /* ignore */ }
      try { botTimer(); } catch (e) { /* ignore */ }
      try { cartGroupsCheck(); } catch (e) { /* ignore */ }
      if (S.ws && S.ws.readyState === 1 && now - (S.lastPing || 0) >= 20000) { S.ws.send('ping'); S.lastPing = now; }
      if (!S.ws && S.wsDueAt && now >= S.wsDueAt) { clearTimeout(S.wsTimer); S.wsDueAt = 0; connectFeed(); }
      if (S.cx && !S.cx.closed && !S.cx.ws && S.cx.retryDue && now >= S.cx.retryDue) { clearTimeout(S.cx.retry); S.cx.retryDue = 0; if (S.cx.openNow) S.cx.openNow(); }
      // Every 5s: mood journal, lock-screen notification, overnight straddle, session gate, MIS square-off, Binance beat
      if (n % 5 === 0) {
        try { moodLogTick(); } catch (e) { /* ignore */ }
        try { liveMoodNotify(); } catch (e) { /* ignore */ }
        try { onsTick(); } catch (e) { /* ignore */ }
        try { gate(); } catch (e) { /* ignore */ }
        try { paperHousekeeping(); } catch (e) { /* ignore */ }
        if (S.cx && S.cx.emitNow && S.cx.market && S.cx.market.last) { try { S.cx.emitNow(); } catch (e) { /* ignore */ } }
      }
      // Every 10s / 15s / 30s / 60s: persistence, auto-login & news
      if (n % 10 === 0) { try { arFlush(); } catch (e) { /* ignore */ } }
      if (n % 15 === 0) { try { flushSaves(); } catch (e) { /* ignore */ } }
      if (n % 30 === 0) { try { saveTicks(); } catch (e) { /* ignore */ } }
      if (n % 60 === 0) {
        try { autoLoginTick(); } catch (e) { /* ignore */ }
        if (moodOn() && navigator.onLine !== false && !S.newsBusy && now - (newsCache().at || 0) > 300000) loadNews();
      }
    } catch (e) { log('Background beat: ' + e.message); }
  }
  function bgClockStart() {
    if (S.bgClock) return;
    // Hold a non-blocking Web Lock so Chromium's Android WebView Page Freezing policy never freezes this tab in background
    try { if (navigator.locks && navigator.locks.request) navigator.locks.request('neondesk_bg_alive', function () { return new Promise(function () {}); }); } catch (e) { /* unsupported */ }
    try {
      var url = URL.createObjectURL(new Blob(['setInterval(function(){postMessage(1)},1000)'], { type: 'text/javascript' })), w = new Worker(url);
      S.bgClock = { on: true, beats: 0, w: w };
      w.onmessage = bgBeat;
    } catch (e) { log('Background clock unavailable: ' + e.message); }
  }
  window.__cdBgClock = function () { return S.bgClock || null; };   // for the app's own tests
  /* ---------- BTCUSD live: Binance's trade + best bid/offer stream, separate from Angel One's feed; the last day of minutes
     first, so the VWAP, the day's volume and the change are right from the first tick. Runs while BTCUSD is wanted. ---------- */
  function btcOn() { return LS.getItem('cd_btc') !== '0'; }
  function cxSync(want) {
    var need = btcOn() && !!want[CX.key];
    if (need && !S.cx) cxConnect();
    if (!need && S.cx) cxClose();
  }
  function cxClose() { var c = S.cx; S.cx = null; if (c) { c.closed = true; clearTimeout(c.retry); clearInterval(c.beat); if (c.ws) { try { c.ws.close(); } catch (e) { /* closed */ } } } }
  function cxConnect() {
    var c = S.cx = { market: S.cxMarket || (S.cxMarket = new CX.Market()), attempt: 0, host: 0 };
    var emit = function () { c.pend = false; var t = c.market.tick(Date.now()); if (t.ltp > 0) onTick(t); };
    var soon = function () { if (!c.pend) { c.pend = true; setTimeout(emit, 300); } };   // at most about three ticks a second
    var open = function () {
      if (c.closed) return;
      var ws;
      try { ws = new WebSocket(CX.streamUrl(CX.WS[c.host % CX.WS.length])); } catch (e) { return again(); }
      c.ws = ws;
      ws.onopen = function () { c.attempt = 0; c.lastMsg = Date.now(); log('BTCUSD live prices connected (Binance)'); };
      ws.onmessage = function (ev) {
        c.lastMsg = Date.now();
        var m = CX.parseStream(typeof ev.data === 'string' ? ev.data : '');
        if (!m) return;
        if (m.type === 'trade') c.market.trade(m); else c.market.book(m);
        soon();
      };
      ws.onclose = function () { if (c.ws === ws) c.ws = null; again(); };
      ws.onerror = function () { /* onclose follows */ };
    };
    c.openNow = open; c.emitNow = emit;
    var again = function () {
      if (c.closed || S.cx !== c) return;
      c.host++; var d = Math.min(60, 2 * Math.pow(2, Math.min(c.attempt++, 5)));
      c.retryDue = Date.now() + d * 1000;
      c.retry = setTimeout(open, d * 1000);
    };
    var now = Date.now();
    cxKlines('ONE_MINUTE', CX.dayStart(now) - 86400000, now).then(function (bars) { c.market.seed(bars); emit(); }, function (e) { log('BTCUSD history: ' + e.message); }).then(open);
    c.beat = setInterval(function () { if (S.cx === c && c.market.last) emit(); }, 5000);   // the minute rolls on even in a quiet spell
  }
  window.__cdCx = function () { return S.cx ? { open: !!(S.cx.ws && S.cx.ws.readyState === 1), bars: S.cx.market.bars().length } : null; };   // for the app's own tests
  function stopFeed() { S.stopped = true; clearTimeout(S.wsTimer); var ws = S.ws; S.ws = null; if (ws) { try { ws.close(); } catch (e) { /* closed */ } } }
  function wanted() {
    var w = {};
    function add(i) { if (i) w[keyOf(i)] = { mode: i.kind === 'INDEX' ? 2 : 3, inst: i }; }
    S.watch.forEach(add);
    if (S.chart) { add(S.chart.inst); Object.keys(S.chart.rel || {}).forEach(function (k) { add(S.chart.rel[k].inst); }); }
    Object.keys(S.atm).forEach(function (u) { S.atm[u].subs.forEach(add); });
    Object.keys(S.arec || {}).forEach(function (u) { (S.arec[u].subs || []).forEach(add); });
    if (S.chart2) { add(S.chart2.inst); Object.keys(S.chart2.rel || {}).forEach(function (k) { add(S.chart2.rel[k].inst); }); }
    (S.cells || []).forEach(function (cl) { add(cl.inst); });
    paperInsts().forEach(add);
    onsInsts().forEach(add);
    (S.stratInsts || []).forEach(add);
    if (moodOn()) {   // India VIX and the index heavyweights (breadth), for the market mood
      add(vixInst());
      var mu = S.chart && S.chart.inst ? moodUnd(S.chart.inst) : null;
      var mus = Object.keys(S.bgAtm || {});
      if (mu && mus.indexOf(mu) < 0) mus.push(mu);
      mus.forEach(function (m2) { heavyFor(m2).forEach(function (h) { add(h.inst); }); var nf = niftyFutFor(m2); if (nf) add(nf); var bf = bnFutFor(m2); if (bf) add(bf); var xw = moodXInsts(m2); if (xw.usd) add(xw.usd); if (xw.crude) add(xw.crude); });
      Object.keys(S.bgAtm || {}).forEach(function (u2) { S.bgAtm[u2].subs.forEach(add); });
      if (btcBgOn()) add(CX.INST);
    }
    alerts().forEach(function (a) { if (a.on && (a.kind === 'price' || a.kind === 'pct')) add(a.inst); });
    if (S.mpp && S.chart && indCfg().mpp && S.mpp.day === today()) S.mpp.legs.forEach(function (l) { add(l.ce); add(l.pe); });   // live OI for Max pain & PCR
    if (S.sheet === 'strat' && S.strat && S.strat.tab === 'chain') (S.chainLive || []).forEach(add);   // only the chain rows near the screen
    if (S.sheet === 'strat' && S.strat && S.strat.tab === 'cart') cartLoad().forEach(function (l) { add(l.inst); });
    [1, 2].forEach(function (slot) {
      var B = S.bots[slot];
      if (!B) return;
      var st = B.eng.st, ii = botIndexInst(botTradeIx(B));
      if (ii && (st.pos || st.next || botArmed(slot))) add(ii);
      if (st.pos || st.next) add(botRefInst(B));
      if (st.pos) add(st.pos.inst);
      B.cands.forEach(add);
    });
    return w;
  }
  function syncSubscriptions() {
    var want = wanted();
    cxSync(want);
    Object.keys(want).forEach(function (k) { if (k.indexOf('CRYPTO:') === 0) { if (!S.builders[k]) { S.builders[k] = { b: new CD.CandleBuilder('CRYPTO'), inst: want[k].inst }; S.builders[k].b.clock = Date.now; } delete want[k]; } });   // BTCUSD has its own feed
    S.tickKeys = tickKeySet();
    Object.keys(want).forEach(function (k) { if (!S.builders[k]) { S.builders[k] = { b: new CD.CandleBuilder(want[k].inst.exch), inst: want[k].inst }; S.builders[k].b.clock = Date.now; } });
    if (!S.ws || S.ws.readyState !== 1) return;
    var add = {}, remove = {};
    Object.keys(want).forEach(function (k) { if (S.subscribed[k] !== want[k].mode) (add[want[k].mode] = add[want[k].mode] || []).push(k); });
    Object.keys(S.subscribed).forEach(function (k) { if (!want[k]) (remove[S.subscribed[k]] = remove[S.subscribed[k]] || []).push(k); });
    [[add, 1], [remove, 0]].forEach(function (pair) {
      Object.keys(pair[0]).forEach(function (mode) {
        var byEx = {};
        pair[0][mode].forEach(function (k) {
          var p = k.split(':'); (byEx[p[0]] = byEx[p[0]] || []).push(p[1]);
          if (pair[1]) S.subscribed[k] = +mode; else delete S.subscribed[k];
        });
        S.ws.send(CD.feedMessage(pair[1], 'cd' + (++S.corr % 100000), +mode, byEx));
      });
    });
  }
  function onTick(t) {
    var k = keyOf(t), prev = S.ticks[k], now = Date.now();
    if (prev && !(t.prevClose > 0)) t.prevClose = prev.prevClose;
    if (t.mode < 2 && prev) { t.dayVolume = prev.dayVolume; t.oi = prev.oi; }
    t.live = true; t.seenAt = now;
    t.movedAt = prev && prev.ltp === t.ltp ? (prev.movedAt || now) : now;   // when the price last changed (NSE indices stop at 15:15 while futures trade on)
    S.ticks[k] = t; S.lastTickMs = now;
    if (!S.lastExchMs || t.timeMs > S.lastExchMs) { S.lastExchMs = t.timeMs; S.lastExchSeenAt = now; }
    var holder = S.builders[k], ups = holder ? holder.b.onTick(t) : [];
    ups.forEach(function (u) {
      if (u.closed) { var p = S.pendingSave[k] = S.pendingSave[k] || { inst: holder.inst, candles: [] }; p.candles.push(u.candle); }
    });
    if (S.chart && S.chart.key === k && ups.length) { chartTick(ups); scheduleIndicators(true); }
    if (S.chart && S.chart.rel && S.chart.rel[k] && ups.length) { ups.forEach(function (u) { upsertM1(S.chart.rel[k], u.candle); }); scheduleIndicators(true); }
    if (S.chart2 && S.chart2.key === k && ups.length) { ups.forEach(function (u) { upsertM1(S.chart2, u.candle); }); scheduleChart2(); }
    if (ups.length) S.cells.forEach(function (cl) { if (cl.key === k) { ups.forEach(function (u) { upsertM1(cl, u.candle); }); scheduleCell(cl); } });
    if (S.chart2 && S.chart2.rel && S.chart2.rel[k] && ups.length) { ups.forEach(function (u) { upsertM1(S.chart2.rel[k], u.candle); }); scheduleChart2(); }
    if (recordTick(k, t, holder)) {
      if (S.chart && S.chart.ticks && S.chart.key === k) scheduleTickRedraw();
      if (S.chart2 && S.chart && S.chart.ticks && S.chart2.key === k) scheduleChart2();
    }
    checkPriceAlerts(k, t.ltp);
    mppTick(k, t);
    paperTick(k);
    botTick(k, ups);
    if (S.sheet === 'strat' && S.chainByKey && S.chainByKey[k]) chainPaintSoon(k);   // the chain updates its cells in place
    if (S.chart && k === S.chart.key) depthSoon();
    if (S.sheet === 'strat' && S.strat && S.strat.tab === 'cart' && S.cartKeys && S.cartKeys[k] && !S.stratT) S.stratT = setTimeout(function () {
      S.stratT = null;
      var fe = document.activeElement;
      if (S.sheet === 'strat' && !(fe && $('sheetBody').contains(fe) && /INPUT|SELECT/.test(fe.tagName))) renderSheet();   // never while you are typing
    }, 700);
    if (S.sheet === 'strat' && S.stratKeys && S.stratKeys[k] && !S.stratT && !(S.strat && S.strat.tab === 'chain')) S.stratT = setTimeout(function () { S.stratT = null; if (S.sheet === 'strat') renderSheet(); }, 700);
    if (t.mode >= 2 && t.totBuy + t.totSell > 0 && isFinite(t.totBuy + t.totSell)) S.book[k] = { buy: t.totBuy, sell: t.totSell };
    atmTick(k, t, ups);
    scheduleRender();
  }

  /* ---------- chart: saved candles first, then the gap from Angel One, scroll back for more ---------- */
  function loadScript(url) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = url; s.onload = resolve; s.onerror = function () { reject(new Error('Could not load ' + url)); };
      document.head.appendChild(s);
    });
  }
  function ensureLwc() {
    if (window.LightweightCharts) return Promise.resolve();
    return LWC_URLS.reduce(function (p, url) {
      return p.then(function () { if (!window.LightweightCharts) return loadScript(url).catch(function (e) { log(e.message); }); });
    }, Promise.resolve()).then(function () {
      if (!window.LightweightCharts) throw new Error('The chart library could not be downloaded. Check the internet connection and open the chart again.');
    });
  }
  function formingTime(c) { var h = S.builders[c.key]; return h && h.b.cur ? h.b.cur.time : null; }
  /* ---------- market depth under the chart, and the best bid / offer in its header ---------- */
  var depthT = null;
  function depthSoon() { if (document.hidden || S.view !== 'chartView' || depthT) return; depthT = setTimeout(function () { depthT = null; if (!document.hidden && S.view === 'chartView') requestAnimationFrame(depthRender); }, 300); }
  function depthRender() {
    var c = S.chart, el = $('depthPanel'), ba = $('chartBA');
    if (document.hidden || !el || !c || !c.inst) return;
    var t = S.ticks[c.key], open = LS.getItem('cd_depth') !== '0';
    if (c.inst.kind === 'INDEX') { setHtml(el, '<p class="note">Indices have no market depth.</p>'); setTxt(ba, ''); return; }
    setTxt(ba, t && t.bid > 0 && t.ask > 0 ? 'Bid ' + fmt(t.bid) + ' · Offer ' + fmt(t.ask) + ' · Spread ' + fmt(t.ask - t.bid) : '');
    var head = '<button type="button" id="depthToggle" class="link">Market depth ' + (open ? '▾' : '▸') + '</button>', d = t && t.depth;
    if (!open) { setHtml(el, head); return; }
    if (!d || !(d.bids.length || d.asks.length)) { setHtml(el, head + '<p class="note">Waiting for the order book…</p>'); return; }
    var q = function (x) { return Math.round(x).toLocaleString('en-IN'); }, rows = '';
    for (var i = 0; i < 5; i++) {
      var b = d.bids[i], s = d.asks[i];
      rows += '<tr' + (b ? ' data-dbid' : '') + (s ? ' data-dask' : '') + '>' +
        (b ? '<td class="b">' + fmt(b.price) + '</td><td>' + b.orders + '</td><td>' + q(b.qty) + '</td>' : '<td></td><td></td><td></td>') +
        (s ? '<td class="a">' + fmt(s.price) + '</td><td>' + s.orders + '</td><td>' + q(s.qty) + '</td>' : '<td></td><td></td><td></td>') + '</tr>';
    }
    setHtml(el, head + '<table class="depth"><thead><tr><th>Bid</th><th>Orders</th><th>Qty</th><th>Offer</th><th>Orders</th><th>Qty</th></tr></thead><tbody>' + rows +
      '<tr><td class="b">Total</td><td></td><td>' + q(t.totBuy || 0) + '</td><td class="a">Total</td><td></td><td>' + q(t.totSell || 0) + '</td></tr></tbody></table>');
  }
  function openChart(inst) {
    setTimeout(bsUpdate, 0);   // the one-tap option bar follows the chart
    setTimeout(depthRender, 0);
    var replace = S.view === 'chartView';
    closeChart();
    S.lastInst = inst; LS.setItem('cd_lastchart', JSON.stringify(inst));
    var c = S.chart = { inst: inst, key: keyOf(inst), tf: 1, m1: [], d1: null, api: null, layers: {}, layerPane: {}, loadingOlder: false, exhausted: false, rel: {}, relInfo: null, priceLines: [],
      draw: drawInit(keyOf(inst)), replay: null, pickReplay: false, times: [], ticks: 0 };
    $('chartTitle').textContent = label(inst) + (inst.expiry ? ' · ' + inst.expiry : '');
    $('chartMsg').hidden = false; $('chartMsg').textContent = 'Loading chart…'; $('legend').textContent = '';
    $('tfBar').innerHTML = TFS.map(function (tf) { return '<button type="button" data-tf="' + tf[0] + '"' + (tf[0] === 1 ? ' class="on"' : '') + '>' + tf[1] + '</button>'; }).join('') +
      '<button type="button" data-tf="ticks">Sec/Ticks</button>';
    go('chartView', replace);
    renderToolBar(); setMode(null); hint(''); $('hud').textContent = '';
    var u = underlyingFor(inst);
    if (u) setupAtm(u); else { S.atm = {}; $('strip').hidden = true; }
    syncSubscriptions(); renderChartHeader(); gate();
    var holder = S.builders[c.key];
    S.feedBase = Object.assign({ key: c.key }, holder ? holder.b.stats : {});
    if (holder && holder.b.cur) c.m1 = [holder.b.forming()];
    ensureLwc().then(function () {
      if (S.chart !== c) return;
      createChartApi(c);
      applyLayout();
      return loadM1(inst, CD.shiftDate(today(), 5), today());
    }).then(function (saved) {
      if (S.chart !== c) return;
      c.m1 = CD.mergeHistory(saved || [], c.m1, formingTime(c));
      redraw(c);
      return fillGap(c);
    }).then(function () { if (S.chart === c && inst.kind !== 'EQUITY') return loadRelated(c); scheduleIndicators(); }).catch(function (e) { if (S.chart === c) $('chartMsg').textContent = e.message; log('Chart: ' + e.message); });
  }
  /* Where to start fetching 1-minute history for a series already holding saved candles (see CD.historyFrom). */
  function histFrom(inst, list) {
    var t = today(), p = t.split('-'), open = dayStartMs(t) / 1000 + CD.session(inst.exch, +p[0], +p[1], +p[2]).openMin * 60;
    return CD.historyFrom(list, t, open, dayStartMs(CD.shiftDate(t, 5)));
  }
  function fillGap(c) {
    var closed = c.m1.filter(function (x) { return x.time !== formingTime(c); }), last = closed[closed.length - 1];
    var fromMs = histFrom(c.inst, closed);
    $('chartMsg').hidden = c.m1.length > 0; $('chartMsg').textContent = 'Loading history…';
    return fetchCandles(c.inst, 'ONE_MINUTE', fromMs, Date.now()).then(function (hist) {
      if (S.chart !== c) return;
      c.m1 = CD.mergeHistory(hist, c.m1, formingTime(c));
      saveM1(c.inst, hist);
      redraw(c);
    }).catch(function (e) {
      handleApiError('History', e);
      if (S.chart === c) { redraw(c); if (!barsFor(c).length) { $('chartMsg').hidden = false; $('chartMsg').textContent = 'No history yet: ' + e.message; } }
    });
  }
  function loadOlder(c) {
    if (c.loadingOlder || c.exhausted || !c.m1.length || c.tf === 1440 || c.ticks) return;
    var oldestDay = dayOf(c.m1[0].time), fromDay = CD.shiftDate(oldestDay, 5), limit = CD.shiftDate(today(), num('cd_keep_m1', 60));
    if (oldestDay <= limit) { c.exhausted = true; return; }
    c.loadingOlder = true;
    log('Loading older candles before ' + oldestDay);
    loadM1(c.inst, fromDay, CD.shiftDate(oldestDay, 1)).then(function (saved) {
      if (saved.length) return saved;
      return fetchCandles(c.inst, 'ONE_MINUTE', dayStartMs(fromDay), c.m1[0].time * 1000 - 60000).then(function (h) { saveM1(c.inst, h); return h; });
    }).then(function (older) {
      if (S.chart !== c) return;
      if (!older.length) { c.exhausted = true; log('No older candles available'); return; }
      c.m1 = CD.mergeHistory(older, c.m1, formingTime(c));
      redraw(c, true);
    }).catch(function (e) { handleApiError('Older history', e); c.exhausted = true; })
      .then(function () { c.loadingOlder = false; });
  }
  function closeChart() {
    if (S.chart && S.chart.replay && S.chart.replay.timer) clearInterval(S.chart.replay.timer);
    if (S.chart && S.chart.replay) endReplayAccount(S.chart);
    try { chartFeedReport(true); } catch (e) { /* report only */ }
    saveTicks();
    S.feedRep = null; S.feedRepAt = 0;
    closeChart2(); closeCells(); closeSheet(); document.body.classList.remove('full');
    if (S.chart && S.chart.api) { try { S.chart.api.chart.remove(); } catch (e) { /* gone */ } }
    S.chart = null; S.atm = {}; $('strip').hidden = true;
  }
  /* 14.11 the chart reports the crosshair many times in a burst (every redraw while candles stream in); redo the legend and the plus button once per frame, from the latest report */
  function perFrame(fn) { var raf = 0, last; return function (a) { last = a; if (!raf) raf = requestAnimationFrame(function () { raf = 0; fn(last); }); }; }
  function createChartApi(c) {
    var L = window.LightweightCharts, el = $('chart'); el.innerHTML = '';
    var chart = L.createChart(el, chartLook());
    c.api = { chart: chart, candles: null };
    layoutHook(c.api);
    makeMain(c);
    if (volOn()) setLayer('volume', 'histogram', 1, []);
    try { var panes = chart.panes(); if (panes[1] && panes[0].setStretchFactor) { panes[0].setStretchFactor(3); panes[1].setStretchFactor(1); } } catch (e) { /* older pane API */ }
    chart.subscribeCrosshairMove(perFrame(function (p) {
      var d = p && p.seriesData && p.seriesData.get(c.api.candles), v = p && p.seriesData && c.layers.volume && p.seriesData.get(c.layers.volume);
      c.xhair = !!d;
      if (d) legendShow(c, d, v); else legendLatest(c);   // the bar under the finger, else the latest bar
    }));
    var ts = chart.timeScale && chart.timeScale();
    if (ts && ts.subscribeVisibleLogicalRangeChange) ts.subscribeVisibleLogicalRangeChange(function (r) { if (r && r.from < 10 && S.chart === c) loadOlder(c); if (S.lockRatio && S.chart === c) applyRatioLock(c); });
    chart.subscribeCrosshairMove(perFrame(function (p) { if (S.chart === c) plusMove(c, p); }));
  }
  /* Chart layers: volume uses this now; part 2's indicators will draw through it. */
  /* ---------- Pine scripts (engine in pine.js, pineta.js, pinert.js) ---------- */
  var PINE_NEW = '//@version=6\nindicator("My script")\nplot(close)\n';
  function pineScripts() { try { var l = JSON.parse(LS.getItem('cd_pine') || '[]'); return Array.isArray(l) ? l : []; } catch (e) { return []; } }
  function pineChart() { try { var l = JSON.parse(LS.getItem('cd_pinechart') || '[]'); return Array.isArray(l) ? l : []; } catch (e) { return []; } }
  /* Saves your scripts. If the phone's storage for ChartDesk is full, old logs make room; if that is not enough, it says so. */
  function pineSave(l) {
    var v = JSON.stringify(l);
    try { LS.setItem('cd_pine', v); return true; } catch (e) { /* full: make room below */ }
    ['cd_log', 'cd_rp_journal'].forEach(function (k) { try { LS.removeItem(k); } catch (e) { /* ignore */ } });
    try { LS.setItem('cd_pine', v); return true; } catch (e2) { return false; }
  }
  function pineChartSave(l) { LS.setItem('cd_pinechart', JSON.stringify(l)); }
  function pineId(list) { var id = Date.now(); while (list.some(function (x) { return x.id === id; })) id++; return id; }   // never reuses an id, even within one millisecond
  var pineProgs = {};
  /* A library script for "import user/Name/1": one of your scripts declared library("Name"), or named Name. */
  function pineLibSource(name) {
    var re = new RegExp('^\\s*library\\s*\\(\\s*(?:title\\s*=\\s*)?["\']' + String(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '["\']', 'm');
    var l = pineScripts(), hit = l.filter(function (x) { return re.test(x.code); })[0] || l.filter(function (x) { return x.name === name && /^\s*library\s*\(/m.test(x.code); })[0];
    return hit ? hit.code : null;
  }
  function pineLibSig(code) { var m = String(code).match(/^\s*import\s+\S+/gm); return m ? m.map(function (x) { var nm = x.split('/')[1]; return nm + ':' + (pineLibSource(nm) || ''); }).join('|') : ''; }
  function pineProg(sc) {
    var sig = pineLibSig(sc.code), p = pineProgs[sc.id];
    if (!p || p.code !== sc.code || p.libs !== sig) p = pineProgs[sc.id] = { code: sc.code, libs: sig, prog: PINERT.compile(sc.code, { libraries: pineLibSource }) };
    return p.prog;
  }
  /* A chart entry's script: a built-in ("b:<key>", from pinelib.js) or one of the user's own. */
  function pineScriptOf(sid, mine) {
    if (/^b:/.test(String(sid))) { var b = window.PINELIB && PINELIB.find(String(sid).slice(2)); return b ? { id: sid, name: b.name, code: b.code, builtin: true } : null; }
    return (mine || pineScripts()).filter(function (x) { return x.id === sid; })[0] || null;
  }
  function pineName(cs) { var sc = pineScriptOf(cs.sid); return sc ? sc.name : 'Pine script'; }
  function pineTimeAt(bars, j) { var n = bars.length, step = n > 1 ? Math.max(1, bars[n - 1].time - bars[n - 2].time) : 60; return j < n ? bars[j].time : bars[n - 1].time + (j - n + 1) * step; }
  function pineGutter(code) { var n = String(code).split('\n').length, a = []; for (var i = 1; i <= n; i++) a.push(i); return a.join('\n'); }
  var PINE_SHAPE = { triangleup: 'arrowUp', arrowup: 'arrowUp', labelup: 'arrowUp', triangledown: 'arrowDown', arrowdown: 'arrowDown', labeldown: 'arrowDown', square: 'square', diamond: 'square', flag: 'square' };
  /* Open interest for Pine's oi series: Angel One's OI history for the chart (index charts use their futures) over the
     bars on screen, then the live feed's OI; each bar gets the latest OI known by its close. Returns a version number that
     changes whenever new history arrives, so scripts re-run in full. */
  var OI_LIMIT = { ONE_MINUTE: 30, FIVE_MINUTE: 100, FIFTEEN_MINUTE: 200, ONE_HOUR: 400, ONE_DAY: 2000 };
  function chartOi(c, bars, pb) {
    var src = flowSource(c);
    if (!/^(NFO|MCX|BFO|CDS)$/.test(src.exch)) { if (c.oiNote !== c.key) { c.oiNote = c.key; log('Open Interest: ' + label(c.inst) + ' has no open interest (only futures and options do).'); } return 0; }
    var k = keyOf(src), all = c.oiH || (c.oiH = {}), e = all[k] || (all[k] = { pts: [], from: null, busy: false, ver: 1 });
    var tick = c.ticks && !c.tickSecs, tfSec = tick ? 1 : c.ticks ? c.ticks : (c.tf || 1) * 60;
    var iv = tick || c.ticks || c.tf < 5 ? 'ONE_MINUTE' : c.tf < 15 ? 'FIVE_MINUTE' : c.tf < 60 ? 'FIFTEEN_MINUTE' : c.tf < 1440 ? 'ONE_HOUR' : 'ONE_DAY';
    var first = pb.length ? pb[0].time * 1000 : Date.now();
    var chunks = null, to, span;
    if (!e.busy && c.api && !(e.retryAt > Date.now()) && (e.from == null || first < e.from - 60000)) {
      to = e.from == null ? Date.now() : e.from; span = OI_LIMIT[iv] * 86400000; chunks = [];
      for (var a = to; a > first; a -= span) chunks.push([Math.max(first, a - span), a]);
    }
    if (chunks && chunks.length) {   // nothing to fetch yet (only the live bar so far): try again when older bars are in
      e.busy = true;
      var got = [];
      chunks.reduce(function (p, ch) {
        return p.then(function () { return queued(function () { return api('POST', OI_PATH, { exchange: src.exch, symboltoken: src.token, interval: iv, fromdate: istFmt(ch[0]), todate: istFmt(ch[1]) }, true); })
          .then(function (rows) { got = got.concat(CD.parseOiRows(rows)); }); });
      }, Promise.resolve()).then(function () {
        e.pts = CD.oiMerge(got, e.pts); e.from = first; e.ver++; e.fails = 0;
        log('Open Interest: ' + label(src) + (got.length ? ' history loaded, ' + got.length + ' points (' + iv.toLowerCase().replace('_', ' ') + ')' : ': Angel One sent no OI history for these days; the line starts from the live OI'));
      }).catch(function (er) {   // try again a little later (up to 3 times), e.g. after a rate limit
        e.fails = (e.fails || 0) + 1; if (e.fails >= 3) e.from = first; else e.retryAt = Date.now() + 20000 * e.fails;
        handleApiError('OI history', er); setTimeout(function () { if (S.chart === c) scheduleIndicators(); }, 20000 * e.fails + 500);
      })
        .then(function () { e.busy = false; if (S.chart === c) scheduleIndicators(); });
    }
    var t = S.ticks[k], now = Math.floor(Date.now() / 1000), last = e.pts[e.pts.length - 1];
    if (!c.replay && t && t.oi > 0 && (!last || last.oi !== t.oi)) { if (last && now - last.time < 60) last.oi = t.oi; else e.pts.push({ time: now, oi: t.oi }); }
    var own = keyOf(src) === c.key, ser = CD.oiSeries(own ? bars : pb.map(function (b) { return { time: b.time }; }), e.pts, tfSec);
    for (var i = 0; i < pb.length; i++) pb[i].oi = ser[i];
    return e.ver;
  }
  /* India VIX at each bar, for Pine's vix: its candles at the chart's interval (refreshed every 5 minutes), then the live price. */
  function chartVix(c, pb) {
    var vi = vixInst(), iv = c.ticks || c.tf < 5 ? 'ONE_MINUTE' : c.tf < 15 ? 'FIVE_MINUTE' : c.tf < 60 ? 'FIFTEEN_MINUTE' : c.tf < 1440 ? 'ONE_HOUR' : 'ONE_DAY';
    var e = c.vixH && c.vixH.iv === iv ? c.vixH : (c.vixH = { iv: iv, pts: [], from: null, at: 0, busy: false, ver: 1 });
    var first = pb.length ? pb[0].time * 1000 : Date.now(), now = Date.now();
    if (!e.busy && c.api && !c.replay && !(e.retryAt > now) && (e.from == null || first < e.from - 60000 || now - e.at > 300000)) {
      var from = e.from == null || first < e.from - 60000 ? first : Math.max(first, now - 2 * 86400000);
      e.busy = true;
      fetchCandles(vi, iv, from, now).then(function (rows) {
        var by = {};
        e.pts.concat(rows.map(function (r) { return { time: r.time, close: r.close }; })).forEach(function (r) { by[r.time] = r; });
        e.pts = Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) { return a.time - b.time; });
        e.from = Math.min(e.from == null ? first : e.from, first); e.at = Date.now(); e.ver++;
      }).catch(function (er) { e.retryAt = Date.now() + 30000; handleApiError('India VIX history', er); })
        .then(function () { e.busy = false; if (S.chart === c) scheduleIndicators(); });
    }
    var j = 0, last = null, lt = S.ticks[keyOf(vi)];
    for (var i = 0; i < pb.length; i++) {
      while (j < e.pts.length && e.pts[j].time <= pb[i].time) { last = e.pts[j]; j++; }
      pb[i].vix = last && pb[i].time - last.time < 86400 * 4 ? last.close : null;
    }
    if (pb.length && lt && lt.ltp > 0 && !c.replay) pb[pb.length - 1].vix = lt.ltp;
    return 'vix' + e.ver;
  }
  /* Total call and put OI of the nearest expiry (every strike), for Pine's calloi and putoi: the same OI that Max pain & PCR
     loads, over its span (this session, or the last days with Continuous). Returns a key that changes as the OI arrives. */
  function chartCallPut(c, bars, pb) {
    var d = mppData(c, bars), by = {};
    if (!d.series) return 'cp:' + (d.note || '');
    d.times.forEach(function (t, i) { var x = d.series[i]; if (x) by[t] = x; });
    for (var i = 0; i < pb.length; i++) { var x = by[pb[i].time]; pb[i].calloi = x ? x.ce : null; pb[i].putoi = x ? x.pe : null; }
    return 'cp:' + S.mpp.key + ':' + d.series.length;
  }
  /* Runs every script on the chart and draws what it returns. A script that fails only loses its own drawing. */
  function pineDraw(c, bars, keep, markers) {
    var list = pineChart();
    (c.pineLines || []).forEach(function (x) { try { x.s.removePriceLine(x.l); } catch (e) { /* gone */ } });
    c.pineLines = []; c.pine = c.pine || {}; c.pineDrawList = []; c.pineTables = []; c.pineLeg = [];
    if (!list.length || !window.PINERT) { pineTablesRender(c); return; }
    var volBy = volByFor(c) || {}, scripts = pineScripts(), barCols = null, n = bars.length;
    c.pineN = n;
    var pb = bars.map(function (b) { return { time: b.time, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume || volBy[b.time] || 0 }; });
    var oiVer = list.some(function (cs) { var sc = !cs.hidden && pineScriptOf(cs.sid, scripts); return sc && /\boi\b/.test(sc.code); }) ? chartOi(c, bars, pb) : 0;
    if (list.some(function (cs) { var sc = !cs.hidden && pineScriptOf(cs.sid, scripts); return sc && /\b(calloi|putoi)\b/.test(sc.code); })) oiVer += '|' + chartCallPut(c, bars, pb);
    if (list.some(function (cs) { var sc = !cs.hidden && pineScriptOf(cs.sid, scripts); return sc && /\bvix\b/.test(sc.code); })) oiVer += '|' + chartVix(c, pb);
    if (list.some(function (cs) { var sc = !cs.hidden && pineScriptOf(cs.sid, scripts); return sc && /\bnewsmood\b/.test(sc.code); })) {
      var nmu = moodUnd(c.inst) || c.inst.name || '', nmi = newsCache(), nms = MOOD.moodSeries(pb, nmi.items || [], nmu);
      for (var nk = 0; nk < pb.length; nk++) pb[nk].newsmood = nms[nk];
      oiVer += '|n' + (nmi.at || 0);
    }
    /* Other symbols for request.security: bars at the chart's interval, null while they load, false when unknown. */
    var secCache = {}, sec = function (sym) {
      if (Object.prototype.hasOwnProperty.call(secCache, sym)) return secCache[sym];
      var rp = ATMREC.parseSym(sym);
      if (rp) return (secCache[sym] = arPineBars(rp, pb.map(function (b) { return b.time; })));
      var inst = CD.pineSymbol(sym, S.insts || [], today()), out = false;
      if (inst) {
        var k = keyOf(inst);
        if (k === c.key) out = pb;
        else {
          if (!c.rel[k]) { addRel(c, inst); syncSubscriptions(); loadRelSeries(c, inst).then(function () { if (S.chart === c) scheduleIndicators(); }); }
          var ob = c.ticks && c.tickSecs ? CD.secBars(tickList(k), c.ticks) : tfBars(c, seriesOf(c, inst), inst.exch);
          out = ob.length ? ob : null;
        }
      }
      return (secCache[sym] = out);
    };
    list.forEach(function (cs) {
      var sc = pineScriptOf(cs.sid, scripts), st = c.pine[cs.id] || (c.pine[cs.id] = {}), res;
      if (!sc) return;
      st.loading = false;
      if (cs.hidden) { c.pineLeg.push({ id: cs.id, text: sc.name, hidden: true }); st.out = null; return; }   // the eye in the status line hid it
      if (!INDSTYLE.visibleOn(INDSTYLE.cleanVis(cs.vis), pineTfMin(c), !!(c.ticks && !c.tickSecs))) { st.out = null; st.err = null; st.name = sc.name; st.hiddenTf = true; return; }   // Visibility: not on this interval
      st.hiddenTf = false;
      st.sec = function (sym) { var o = sec(sym); if (o === null) st.loading = true; return o; };
      var prog = pineProg(sc), sig = sc.code.length + '|' + JSON.stringify(cs.inputs || {}) + '|' + tfName(c) + '|' + c.key + '|' + pineLibSig(sc.code).length + '|' + oiVer;
      if (!prog.ok) res = prog;
      else {
        try {
          var same = st.session && st.sig === sig && n >= st.n && st.t0 === pb[0].time && (st.n < 2 || st.prevT === pb[st.n - 2].time);
          if (same) res = st.session.update(pb);
          else { res = PINERT.start(prog, pb, { inputs: cs.inputs || {}, tfMin: c.ticks && c.tickSecs ? c.ticks / 60 : c.tf, symbol: c.inst.symbol || label(c.inst), exchange: c.inst.exch, mintick: c.inst.tick || 0.05, realtime: !c.replay, chartType: chartType(), chartBg: chartCfg().bg, sessionStart: c.inst.exch === 'MCX' ? 540 : 555,
              security: function (sym) { return st.sec(sym); }, lower: function (sym, tfm) { return pineLower(c, sym, tfm); } }); st.session = res.ok ? res : null; }
          if (!res.ok || st.loading) st.session = null;   // while another symbol loads, the next draw runs the script in full again
        } catch (e) { res = { ok: false, errors: [{ line: 1, col: 1, message: 'ChartDesk Pine stopped: ' + (e && e.message) }] }; st.session = null; }
        st.sig = sig; st.n = n; st.t0 = pb[0].time; st.prevT = n > 1 ? pb[n - 2].time : 0;
      }
      st.err = res.ok ? null : res.errors[0]; st.out = res.ok ? res.outputs : null; st.name = sc.name;
      if (res.ok) {
        try { var bc = pineRender(c, cs, res.outputs, bars, keep, markers); if (bc) barCols = bc; pineDrawings(c, res.outputs, bars, INDSTYLE.clean(cs.style).tables); pineLegend(c, cs, sc, res.outputs); }
        catch (e) { st.err = { line: 1, col: 1, message: 'ChartDesk could not draw this script: ' + (e && e.message) }; st.session = null; }   // only this script loses its drawing
      }
    });
    if (c.draw && c.draw.prim) updateDrawPrims(c);
    pineTablesRender(c);
    if (barCols && chartType() === 'candles') {
      try { c.api.candles.setData(prevCloseColours(mainPoints(c, bars)).map(function (p, i) { var col = barCols[i]; return col && p.close != null ? Object.assign({}, p, { color: col, borderColor: col, wickColor: col }) : p; })); } catch (e) { /* the candles keep their colours */ }
    }
  }
  function pineLegend(c, cs, sc, out) {   // the indicator's name, arguments and values in the status line
    var sty = INDSTYLE.clean(cs.style), cfg = chartCfg();
    var args = cfg.lgArgs && sty.inputsInStatus ? out.inputs.map(function (i) { var v = (cs.inputs || {})[i.id]; v = v == null ? i.defval : v; return typeof v === 'boolean' ? '' : String(v); }).filter(function (x) { return x; }).join(' ') : '';
    var vals = !sty.statusValues ? [] : out.plots.filter(function (p) { return p.display !== 'none' && INDSTYLE.plot(p, sty).show; }).map(function (p) {
      for (var i = p.values.length - 1; i >= 0; i--) if (p.values[i] === p.values[i] && p.values[i] != null) return sty.precision !== 'default' ? p.values[i].toFixed(sty.precision) : (Math.abs(p.values[i]) >= 100 ? fmt(p.values[i]) : (+p.values[i].toFixed(2)).toString());
      return '—';
    });
    (c.pineLeg = c.pineLeg || []).push({ id: cs.id, text: sc.name + (args ? ' ' + args : '') + (vals.length ? ' ' + vals.join(' ') : ''), hidden: false });
  }
  /* Lower-timeframe bars for request.security: the chart's own 1-minute history, or another symbol's, grouped to the asked
     interval; kept between draws while the history has not changed. */
  function pineLower(c, sym, tfm) {
    if (!(tfm >= 1)) return null;
    var inst = sym ? CD.pineSymbol(sym, S.insts || [], today()) : c.inst;
    if (!inst) return null;
    var m1 = keyOf(inst) === c.key ? viewM1(c) : seriesOf(c, inst);
    if (!m1 || !m1.length) return null;
    var cache = c.pineLow = c.pineLow || {}, k = keyOf(inst) + '|' + tfm, sig = m1.length + ':' + m1[m1.length - 1].time + ':' + m1[m1.length - 1].close;
    if (cache[k] && cache[k].sig === sig) return cache[k].bars;
    var bars = tfm === 1 ? m1.slice() : CD.aggregate(m1, tfm, inst.exch);
    cache[k] = { sig: sig, bars: bars };
    return bars;
  }
  function pineRender(c, cs, out, bars, keep, markers) {
    var sty = INDSTYLE.clean(cs.style), cfgS = chartCfg(), overlay = !!out.decl.overlay, pane = overlay ? 0 : 'p' + cs.id, pre = 'pn' + cs.id + '_', first = null, n = bars.length;
    var vals = function (ref) {
      if (ref && ref.plot != null && out.plots[ref.plot]) return out.plots[ref.plot].values;
      if (ref && ref.hline != null && out.hlines[ref.hline]) { var a = [], pr = out.hlines[ref.hline].price; for (var i = 0; i < n; i++) a.push(pr); return a; }
      return null;
    };
    out.plots.forEach(function (p0) {
      var rs = INDSTYLE.plot(p0, sty, pineDefScale(cs, p0.title));
      if (p0.display === 'none' || !rs.show) return;
      var p = Object.assign({}, p0, { colors: rs.colors, linewidth: rs.width, style: rs.type });
      var id = pre + p.id, hist = p.style === 'histogram' || p.style === 'columns', dots = p.style === 'circles' || p.style === 'cross', area = p.style === 'area' || p.style === 'areabr', ppane = p0.forceOverlay ? 0 : pane;
      var col = p.colors.filter(function (x) { return x; })[0] || '#2962FF';
      var look = { lastValueVisible: sty.labels && cfgS.indLabels, priceLineVisible: sty.priceLine };
      if (rs.scale === 'own' || rs.scale === 'own2') look.priceScaleId = 'own_' + cs.id + (rs.scale === 'own2' ? '_2' : '');   // its own, hidden scale, shared with the script's other plots of that group
      else if (!p0.forceOverlay) look.priceScaleId = 'right';
      if (sty.precision !== 'default') look.priceFormat = { type: 'price', precision: sty.precision, minMove: +Math.pow(10, -sty.precision).toFixed(sty.precision) };
      keep[id] = 1;
      var off = p.offset || 0, pts = [];   // offset moves the plot: later bars may lie past the last candle
      for (var pi = 0; pi < n; pi++) if (pi + off >= 0) pts.push({ time: pineTimeAt(bars, pi + off), value: p.values[pi], color: p.colors[pi] || undefined });
      var base6 = /^#[0-9A-F]{6}/i.test(col) ? col.slice(0, 7) : '#2962FF';
      setLayer(id, hist ? 'histogram' : area ? 'area' : 'line', ppane, pts,
        Object.assign(hist ? { color: col, priceFormat: { type: 'price', precision: 2, minMove: 0.01 } }
          : area ? { color: col, lineColor: col, topColor: CHARTCFG.rgba(base6, 0.28), bottomColor: CHARTCFG.rgba(base6, 0.02), lineWidth: Math.max(1, Math.min(4, p.linewidth || 1)) }
          : { color: col, lineWidth: Math.max(1, Math.min(4, p.linewidth || 1)), lineType: p.style === 'stepline' ? 1 : 0, lineVisible: !dots, pointMarkersVisible: dots, lineStyle: p0.linestyle === 'dashed' ? 2 : p0.linestyle === 'dotted' ? 1 : 0 }, look));
      if (!first) first = id;
    });
    (out.candles || []).forEach(function (cd) {   // plotcandle and plotbar draw their own candles
      if (cd.display === 'none') return;
      var cid = pre + 'c' + cd.id, cpts = [];
      keep[cid] = 1;
      for (var ci = 0; ci < n; ci++) cpts.push({ time: bars[ci].time, open: cd.open[ci], high: cd.high[ci], low: cd.low[ci], close: cd.close[ci], color: cd.colors[ci] || undefined, wick: (cd.wick && cd.wick[ci]) || undefined, border: (cd.border && cd.border[ci]) || undefined });
      setLayer(cid, cd.kind === 'bar' ? 'bar' : 'candle', pane, cpts, { upColor: '#26A69A', downColor: '#EF5350', wickUpColor: '#26A69A', wickDownColor: '#EF5350', borderVisible: true, lastValueVisible: !!cfgS.indLabels, priceLineVisible: false, title: cd.title || '' });
      if (!first) first = cid;
    });
    if (!overlay && first && window.PINEX && PINEX.lowerPane) {   // a lower-pane script: its labels, markers and line segments go on its own pane
      var lp = PINEX.lowerPane(out, bars), fs = c.layers[first];
      try { if (fs && fs.setMarkers) fs.setMarkers(lp.markers.map(function (m) { return { time: CD.toChartTime(bars[m.bi].time), position: m.position, color: m.color, shape: m.shape, text: m.text, size: 1 }; })); } catch (e) { /* this chart type has no markers */ }
      lp.lines.forEach(function (ln, k) {
        var lid = pre + 'ln' + k;
        keep[lid] = 1;
        setLayer(lid, 'line', pane, ln.pts, { color: ln.color, lineWidth: Math.max(1, Math.min(4, ln.width)), lineStyle: ln.dash === 'dashed' ? 2 : ln.dash === 'dotted' ? 1 : 0, lineVisible: true, pointMarkersVisible: false, lastValueVisible: false, priceLineVisible: false });
      });
    }
    out.hlines.forEach(function (h0) {
      var hs = INDSTYLE.hline(h0, sty), h = Object.assign({}, h0, { price: hs.price, color: hs.color, style: hs.style, width: hs.width });
      if (!hs.show) return;
      var s = overlay ? c.api.candles : first && c.layers[first];
      if (h.display === 'none' || !s || !s.createPriceLine) return;
      try {
        c.pineLines.push({ s: s, l: s.createPriceLine({ price: h.price, color: h.color, lineWidth: Math.max(1, Math.min(4, h.width)), lineStyle: h.style === 'dashed' ? 2 : h.style === 'dotted' ? 1 : 0,
          axisLabelVisible: true, title: h.title === 'Line' ? '' : h.title }) });
      } catch (e) { /* not now */ }
    });
    out.shapes.filter(function (sh) { return overlay || sh.forceOverlay; }).forEach(function (sh) {   // force_overlay shapes of a pane script mark the candles
        var below = sh.location === 'belowbar' || sh.location === 'bottom', ch = sh.kind === 'char';
        sh.points.forEach(function (pt) {
          var b = bars[pt.bi + (sh.offset || 0)];
          if (b) markers.push({ time: CD.toChartTime(b.time), position: below ? 'belowBar' : 'aboveBar', color: pt.color || '#2962FF', shape: ch ? 'circle' : PINE_SHAPE[sh.style] || 'circle',
            text: (ch ? sh.char + (pt.text ? ' ' : '') : '') + (pt.text || ''), size: ch ? 0 : 1 });
        });
      });
    if (overlay) {
      out.fills.forEach(function (f0) {
        var fs = INDSTYLE.fill(f0, sty), f = Object.assign({}, f0, { colors: fs.colors });
        if (!fs.show) return;
        var fo = f.a && f.a.plot != null && out.plots[f.a.plot] ? out.plots[f.a.plot].offset || 0 : 0;
        var a = vals(f.a), b2 = vals(f.b), col = f.colors.filter(function (x) { return x; })[0], nn = function (arr) { return arr.map(function (v, i) { var w = arr[i - fo]; return w == null || w !== w ? null : w; }); };
        if (a && b2 && col && c.fills) c.fills.push({ top: nn(a), bot: nn(b2), color: col });
      });
    }
    if (out.strategy) {   // the strategy's trades as arrows on the candles
      var mk = function (bi, up, text, colr) { var b = bars[bi]; if (b) markers.push({ time: CD.toChartTime(b.time), position: up ? 'belowBar' : 'aboveBar', color: colr, shape: up ? 'arrowUp' : 'arrowDown', text: text }); };
      out.strategy.trades.slice(-300).forEach(function (t) { mk(t.entryBar, t.dir > 0, t.id, t.dir > 0 ? '#2962FF' : '#FF5252'); mk(t.exitBar, t.dir < 0, t.comment || 'Exit', '#B2B5BE'); });
      out.strategy.position.entries.forEach(function (e) { mk(e.bar, e.dir > 0, e.id, e.dir > 0 ? '#2962FF' : '#FF5252'); });
    }
    if (out.bg.some(function (x) { return x; }) && (overlay || first)) {
      keep[pre + 'bg'] = 1;
      setLayer(pre + 'bg', 'histogram', pane, bars.map(function (b, i) { return { time: b.time, value: out.bg[i] ? 1 : null, color: out.bg[i] || undefined }; }), { priceScaleId: pre + 'bg', priceFormat: { type: 'price' } });
      try { c.layers[pre + 'bg'].priceScale().applyOptions({ scaleMargins: { top: 0, bottom: 0 }, visible: false }); } catch (e) { /* older library */ }
    }
    return out.barcolor.some(function (x) { return x; }) ? out.barcolor : null;
  }
  /* Script drawings into chart coordinates: lines, boxes and labels for overlay scripts; tables for every script. */
  function pineDrawings(c, out, bars, showTables) {
    var d = out.draw, n = bars.length;
    if (!d || !n) return;
    var step = n > 1 ? Math.max(1, bars[n - 1].time - bars[n - 2].time) : 60, ok = function (v) { return v != null && v === v; };
    var tx = function (x, xloc) {
      if (!ok(x)) return null;
      if (xloc === 'bar_time') return Math.floor(x / 1000);
      var i = Math.round(x);
      return i < 0 ? bars[0].time + i * step : i < n ? bars[i].time : bars[n - 1].time + (i - n + 1) * step;
    };
    var barAtX = function (x, xloc) {
      var i = Math.round(x);
      if (xloc === 'bar_time') { var t = Math.floor(x / 1000); for (i = n - 1; i > 0 && bars[i].time > t; i--) { /* walk back */ } }
      return bars[Math.max(0, Math.min(n - 1, i))];
    };
    var on = function (o) { return !!(out.decl.overlay || (o && o.forceOverlay)); };   // a pane script's force_overlay drawings go on the price chart
    {
      d.line.filter(on).forEach(function (o) {
        var t1 = tx(o.x1, o.xloc), t2 = tx(o.x2, o.xloc);
        if (!o.del && t1 != null && t2 != null && ok(o.y1) && ok(o.y2)) c.pineDrawList.push({ type: 'pline', a: { t: t1, p: o.y1 }, b: { t: t2, p: o.y2 }, color: o.color || '#2962FF', width: o.width, dash: o.style, extend: o.extend });
      });
      d.box.filter(on).forEach(function (o) {
        var t1 = tx(o.left, o.xloc), t2 = tx(o.right, o.xloc);
        if (!o.del && t1 != null && t2 != null && ok(o.top) && ok(o.bottom)) c.pineDrawList.push({ type: 'pbox', a: { t: t1, p: o.top }, b: { t: t2, p: o.bottom }, bg: o.bgcolor, color: o.border_color, width: o.border_width,
          dash: o.border_style, text: o.text, textColor: o.text_color, extend: o.extend });
      });
      d.label.filter(on).forEach(function (o) {
        var t = tx(o.x, o.xloc), p = o.y, below = o.yloc === 'belowbar';
        if (o.del || t == null) return;
        if (o.yloc === 'abovebar' || below) { var b = barAtX(o.x, o.xloc); p = below ? b.low : b.high; }
        if (ok(p)) c.pineDrawList.push({ type: 'plabel', a: { t: t, p: p }, text: o.text, color: o.color, textColor: o.textcolor, style: below && o.style === 'label_down' ? 'label_up' : o.style });
      });
    }
    {
      (d.linefill || []).filter(function (o) { return out.decl.overlay || (on(o.a) && on(o.b)); }).forEach(function (o) {   // the area between two lines
        var l1 = o.a, l2 = o.b;
        if (o.del || !o.color || !l1 || !l2 || l1.del || l2.del) return;
        var q = [[l1.x1, l1.y1, l1.xloc], [l1.x2, l1.y2, l1.xloc], [l2.x2, l2.y2, l2.xloc], [l2.x1, l2.y1, l2.xloc]].map(function (z) { var t = tx(z[0], z[2]); return t == null || !ok(z[1]) ? null : { t: t, p: z[1] }; });
        if (q.every(Boolean)) c.pineDrawList.push({ type: 'ppoly', pts: q, fill: o.color, color: null });
      });
      (d.polyline || []).filter(on).forEach(function (o) {   // chart.point values, by bar index or by time
        if (o.del) return;
        var q = o.points.map(function (pt) { var t = o.xloc === 'bar_time' ? tx(pt.time, 'bar_time') : tx(pt.index, 'bar_index'); return t == null || !ok(pt.price) ? null : { t: t, p: pt.price }; }).filter(Boolean);
        if (q.length > 1) c.pineDrawList.push({ type: 'ppoly', pts: q, color: o.line_color, fill: o.fill_color, closed: o.closed, width: o.line_width, dash: o.line_style });
      });
    }
    if (showTables !== false) d.table.forEach(function (o) { if (!o.del) c.pineTables.push(o); });   // the indicator's settings can hide its tables / HUD
  }
  var PINE_TXT = { tiny: 9, small: 10, normal: 12, large: 14, huge: 18, auto: 12 };
  function pineTablesRender(c) {
    var box = $('pineTables');
    if (!box || c !== S.chart) return;
    box.innerHTML = (c.pineTables || []).map(function (t) {
      var rows = '';
      for (var r = 0; r < t.rows; r++) {
        rows += '<tr>';
        for (var k = 0; k < t.columns; k++) {
          var cell = t.cells[k + ',' + r];
          rows += '<td style="' + (cell ? 'color:' + (cell.text_color || '#FFFFFF') + ';font-size:' + (PINE_TXT[cell.text_size] || 12) + 'px;text-align:' + (cell.text_halign || 'center') + ';' + (cell.bgcolor ? 'background:' + cell.bgcolor + ';' : '') : '') +
            (t.border_width && t.border_color ? 'border:' + t.border_width + 'px solid ' + t.border_color + ';' : '') + '">' + (cell ? esc(cell.text) : '') + '</td>';
        }
        rows += '</tr>';
      }
      return '<div class="ptab ' + esc(t.position) + '"><table style="' + (t.bgcolor ? 'background:' + t.bgcolor + ';' : '') + (t.frame_width && t.frame_color ? 'outline:' + t.frame_width + 'px solid ' + t.frame_color + ';' : '') + '">' + rows + '</table></div>';
    }).join('');
  }
  function pineIndHtml() {
    var c = S.chart, list = pineChart();
    return '<p class="note">Pine scripts</p>' + (list.length ? list.map(function (cs) {
      var st = c && c.pine && c.pine[cs.id], nm = pineName(cs);
      return '<div class="row"><div class="name"><b>' + esc(nm) + '</b>' + (st && st.err ? '<span class="pinebad">Line ' + st.err.line + ': ' + esc(st.err.message) + '</span>' : '') + '</div>' +
        (st && st.out && st.out.strategy ? '<button type="button" data-pinest="' + cs.id + '" data-pname="' + esc(nm) + '">Tester</button>' : '') +
        '<button type="button" class="' + (cs.hidden ? '' : 'primary') + '" data-pinevis="' + cs.id + '" title="Show or hide this script on the chart; it keeps its inputs">' + (cs.hidden ? 'Off' : 'On') + '</button>' +
        '<button type="button" data-pinein="' + cs.id + '" data-pname="' + esc(nm) + '">Inputs</button><button type="button" data-pinerm="' + cs.id + '">Remove</button></div>';
    }).join('') : '<p class="note">None on the chart yet.</p>') + '<div class="grid"><button type="button" class="primary" data-act="addOptSwing">Add OptSwingPro to chart</button><button type="button" data-act="pineLib">Built-in indicators</button><button type="button" data-act="pineOpen">Pine Editor</button></div>';
  }
  /* Saves the script in the editor and lists what the parser finds. */
  function pineEdSave() {
    var name = ($('pineName').value || '').trim() || 'My script', raw = $('pineCode').value, code = PINE.clean(raw), list = pineScripts();
    if (code !== raw) { $('pineCode').value = code; $('pineGut').textContent = pineGutter(code); }   // pasted odd spaces and invisible characters, cleaned where you can see it
    var cur = list.filter(function (x) { return String(x.id) === String(S.pineEd); })[0];
    if (cur) { cur.name = name; cur.code = code; } else { cur = { id: pineId(list), name: name, code: code }; list.push(cur); }
    if (!code.trim()) { $('pineErrs').innerHTML = '<p class="note">Nothing to save: the code box is empty. Paste or type a script first.</p>'; return { sc: cur, ok: false }; }
    if (!pineSave(list)) { $('pineErrs').innerHTML = '<p class="note pineerr">Not saved: the phone’s storage for ChartDesk is full. Delete scripts you no longer use, or clear old paper trades, then tap Save again.</p>'; return { sc: cur, ok: false }; }
    S.pineEd = cur.id;
    var prog, crash = null;
    try { prog = pineProg(cur); } catch (e) { crash = e; prog = { ok: false, errors: [{ line: 1, col: 1, message: 'ChartDesk could not read this script: ' + ((e && e.message) || e) }] }; }
    var how = code !== raw ? ' Odd spaces and hidden characters from pasting were cleaned.' : '';
    $('pineErrs').innerHTML = prog.ok ? '<p class="note">Saved.' + how + ' No errors found.</p>' : '<p class="note">Saved.' + how + ' Fix this before it can run:</p>' + prog.errors.map(function (e) {
      return '<button type="button" class="pineerr" data-pline="' + e.line + '" data-pcol="' + e.col + '">Line ' + e.line + ', column ' + e.col + ': ' + esc(e.message) + '</button>';
    }).join('');
    if (crash) log('Pine save: ' + crash.message);
    return { sc: cur, ok: prog.ok };
  }
  function pineInputChanged(el) {
    var list = pineChart(), cs = list.filter(function (x) { return String(x.id) === String(S.pineIn); })[0], t = el.getAttribute('data-ptype');
    if (!cs) return;
    cs.inputs = cs.inputs || {};
    cs.inputs[el.getAttribute('data-pin')] = t === 'bool' ? el.checked : (t === 'int' || t === 'float') ? +el.value : el.value;
    pineChartSave(list); scheduleIndicators();
  }
  function pineAct(b) {   // true when the tap was a Pine action
    var act = b.getAttribute('data-act'), list;
    if (act === 'pineOpen') { openSheet('pine'); return true; }
    if (act === 'pineLib') { openSheet('pinelib'); return true; }
    if (act === 'oiSet') {   // Open Interest settings: put it on the chart first if it is not there yet
      list = pineChart();
      var oiE = list.filter(function (x) { return x.sid === 'b:oi'; })[0];
      if (!oiE) { oiE = pineNewEntry(list, 'b:oi'); list.push(oiE); pineChartSave(list); scheduleIndicators(); }
      S.pineIn = String(oiE.id); S.pineTab = 'inputs'; openSheet('pinein'); return true;
    }
    if (act === 'addOptSwing') {   // one tap: OptSwingPro goes on the chart, unless it is there already
      var onList = pineChart();
      if (!onList.some(function (x) { return x.sid === 'b:optswing'; })) { onList.push(pineNewEntry(onList, 'b:optswing')); pineChartSave(onList); }
      closeSheet(); scheduleIndicators(); return true;
    }
    if (b.getAttribute('data-plib')) { list = pineChart(); list.push(pineNewEntry(list, 'b:' + b.getAttribute('data-plib'))); pineChartSave(list); closeSheet(); scheduleIndicators(); return true; }
    if (b.getAttribute('data-plibcopy')) {
      var bl = PINELIB.find(b.getAttribute('data-plibcopy')), mine = pineScripts();
      if (bl) { var cp = { id: pineId(mine), name: bl.name + ' (copy)', code: bl.code }; mine.push(cp); pineSave(mine); S.pineEd = cp.id; openSheet('pine'); }
      return true;
    }
    if (act === 'pineSave') { pineEdSave(); scheduleIndicators(); return true; }
    if (act === 'pineAdd') {
      var r = pineEdSave();
      if (r.ok) { list = pineChart(); list.push(pineNewEntry(list, r.sc.id)); pineChartSave(list); closeSheet(); scheduleIndicators(); }
      return true;
    }
    if (act === 'pineNew') { S.pineEd = null; openSheet('pine'); return true; }
    if (act === 'pineDel') {
      pineSave(pineScripts().filter(function (x) { return String(x.id) !== String(S.pineEd); }));
      pineChartSave(pineChart().filter(function (x) { return String(x.sid) !== String(S.pineEd); }));
      S.pineEd = null; openSheet('pine'); scheduleIndicators(); return true;
    }
    if (act === 'pinePaste') {
      var no = function () { flash('Long-press in the code box and choose Paste.'); };
      if (navigator.clipboard && navigator.clipboard.readText) navigator.clipboard.readText().then(function (t) { if (!t) return no(); t = PINE.clean(t); $('pineCode').value = t; $('pineGut').textContent = pineGutter(t); }).catch(no); else no();
      return true;
    }
    if (act === 'pineInReset') { list = pineChart(); list.forEach(function (x) { if (String(x.id) === String(S.pineIn)) { x.inputs = {}; x.style = {}; x.vis = {}; } }); pineChartSave(list); scheduleIndicators(); openSheet('pinein'); return true; }
    if (act === 'pineDefSave') {
      var dcs = pineChart().filter(function (x) { return String(x.id) === String(S.pineIn); })[0], defs = pineDefaults();
      if (dcs) { defs[dcs.sid] = { inputs: dcs.inputs || {}, style: dcs.style || {}, vis: dcs.vis || {} }; LS.setItem('cd_pinedef', JSON.stringify(defs)); flash('Saved as the default for new copies of this indicator.'); }
      return true;
    }
    if (b.getAttribute('data-ptab')) { S.pineTab = b.getAttribute('data-ptab'); openSheet('pinein'); return true; }
    if (b.getAttribute('data-pline')) {
      var ta = $('pineCode'), lines = ta.value.split('\n'), pos = 0, ln = +b.getAttribute('data-pline');
      for (var i = 0; i < ln - 1 && i < lines.length; i++) pos += lines[i].length + 1;
      pos += Math.max(0, +b.getAttribute('data-pcol') - 1);
      ta.focus(); try { ta.setSelectionRange(pos, pos); } catch (e) { /* keep the cursor */ }
      return true;
    }
    if (b.getAttribute('data-pinest')) { S.pineSt = b.getAttribute('data-pinest'); S.stTab = 'overview'; openSheet('pinest'); return true; }
    if (b.getAttribute('data-pinpick')) { S.pickFor = 'pine:' + S.pineIn + ':' + b.getAttribute('data-pinpick'); closeSheet(); go('searchView'); return true; }   // choose the symbol from search
    if (b.getAttribute('data-pinein')) { S.pineIn = b.getAttribute('data-pinein'); S.pineTab = 'inputs'; openSheet('pinein'); return true; }
    if (b.getAttribute('data-pinevis')) {   // On / Off: the legend eye's switch, from the Indicators list
      var vid = b.getAttribute('data-pinevis'), vl = pineChart();
      vl.forEach(function (x) { if (String(x.id) === vid) x.hidden = !x.hidden; });
      pineChartSave(vl); scheduleIndicators(); openSheet('ind'); return true;
    }
    if (b.getAttribute('data-pinerm')) {
      var id = b.getAttribute('data-pinerm');
      pineChartSave(pineChart().filter(function (x) { return String(x.id) !== id; }));
      if (S.chart && S.chart.pine) delete S.chart.pine[id];
      scheduleIndicators(); openSheet('ind'); return true;
    }
    return false;
  }
  window.__cdTf = function () { var c = S.chart; return c ? { name: tfName(c), times: barsFor(c).map(function (b) { return b.time; }) } : null; };   // for the app's own tests
  window.__cdPine = { draws: function () { var c = S.chart; return c ? { items: (c.pineDrawList || []).map(function (x) { return x.type; }), shapes: (c.pineDrawList || []).filter(function (x) { return x.type === 'ppoly'; }).map(function (x) { return [x.pts.length, x.fill || null, x.color || null]; }), tables: (c.pineTables || []).length } : null; }, dump: function () {
    var c = S.chart;
    return { scripts: pineScripts().map(function (x) { return x.name; }), chart: pineChart().map(function (x) { return pineName(x); }),
      state: c && c.pine ? Object.keys(c.pine).map(function (k) { var st = c.pine[k]; return { name: st.name, err: st.err, plots: st.out ? st.out.plots.length : null, lasts: st.out ? st.out.plots.map(function (p) { for (var i = p.values.length - 1; i >= 0; i--) if (isFinite(p.values[i]) && p.values[i] != null) return p.values[i]; return null; }) : null }; }) : null, sheet: S.sheet, oi: c && c.oiH ? Object.keys(c.oiH).map(function (k) { var e = c.oiH[k]; return { k: k, n: e.pts.length, from: e.from, busy: e.busy, ver: e.ver, first: e.pts[0] || null }; }) : null, key: c && c.key, bars: c && c.pineN, tf: c && [c.tf, c.ticks, c.tickSecs, c.replay ? 'replay' : '', (c.m1 || []).length, c.m1 && c.m1[0] && c.m1[0].time] };
  }, last: function (name) {   // for the app's own tests: the script's latest plotted value
    var c = S.chart, r = null;
    if (c && c.pine) Object.keys(c.pine).forEach(function (k) {
      var st = c.pine[k], v = st.name === name && st.out && st.out.plots[0] ? st.out.plots[0].values : [];
      for (var i = v.length - 1; i >= 0; i--) if (v[i] === v[i]) { r = v[i]; break; }
    });
    return r;
  } };

  /* ---------- indicator settings: Inputs, Style and Visibility (rules in indstyle.js) ---------- */
  function pineDefaults() { try { return JSON.parse(LS.getItem('cd_pinedef') || '{}') || {}; } catch (e) { return {}; } }
  function pineNewEntry(list, sid) {   // a new chart entry starts from that script's saved defaults
    var d = pineDefaults()[sid] || {};
    return { id: pineId(list), sid: sid, inputs: d.inputs || {}, style: d.style || {}, vis: d.vis || {} };
  }
  function pineTfMin(c) { return c.ticks && c.tickSecs ? c.ticks / 60 : c.tf; }
  function colorCtl(path, value) {   // a palette choice and an opacity slider, as in chart settings
    var m = /^#([0-9A-F]{6})([0-9A-F]{2})?$/i.exec(value || ''), base = m ? '#' + m[1].toUpperCase() : '#2962FF', al = m && m[2] ? Math.round(parseInt(m[2], 16) / 2.55) : 100;
    var pal = CHARTCFG.PALETTE.indexOf(base) >= 0 ? CHARTCFG.PALETTE : CHARTCFG.PALETTE.concat([base]);
    return '<select data-pstyle="' + path + '" data-pcolor="1">' + pal.map(function (x) { return '<option value="' + x + '"' + (x === base ? ' selected' : '') + ' style="background:' + x + '">' + x + '</option>'; }).join('') +
      '</select><input type="range" data-palpha="' + path + '" min="10" max="100" step="10" value="' + Math.round(al / 10) * 10 + '" aria-label="Opacity">';
  }
  function pineDefScale(cs, title) { return /^b:/.test(String(cs.sid)) && window.PINELIB && PINELIB.plotScale ? PINELIB.plotScale(String(cs.sid).slice(2), title, cs.inputs) : undefined; }
  var PINE_TABS = [['inputs', 'Inputs'], ['style', 'Style'], ['vis', 'Visibility'], ['logs', 'Logs']];
  function pineSettingsHtml(cs, st) {
    var tab = S.pineTab || 'inputs', sty = INDSTYLE.clean(cs.style), vis = INDSTYLE.cleanVis(cs.vis), out = st && st.out;
    var h = '<div class="tabs">' + PINE_TABS.map(function (t) { return '<button type="button" data-ptab="' + t[0] + '"' + (t[0] === tab ? ' class="on"' : '') + '>' + t[1] + '</button>'; }).join('') + '</div>';
    if (tab === 'logs') {   // Pine Logs: log.info / warning / error, newest last, and notes about data ChartDesk cannot get
      var lg = (out && out.logs) || [], wn = (out && out.warnings) || [], tm = function (t) { return isFinite(t) ? new Date(t + 19800000).toISOString().slice(5, 19).replace('T', ' ') : ''; };
      return h + wn.map(function (w) { return '<p class="note plog warning">' + esc(w) + '</p>'; }).join('') +
        (lg.length ? '<div class="plogs">' + lg.slice(-300).map(function (l) { return '<div class="plog ' + l.level + '"><span>' + tm(l.time) + '</span> <b>' + l.level + '</b> ' + esc(l.message) + '</div>'; }).join('') + '</div>' +
          (lg.length > 300 ? '<p class="note">Showing the last 300 of ' + lg.length + ' messages.</p>' : '')
          : '<p class="note">' + (st && st.err ? 'The script stopped: ' + esc(st.err.message) : 'No log messages. Use log.info(), log.warning() or log.error() in the script.') + '</p>');
    }
    if (tab === 'style') {
      if (!out) return h + '<p class="note">Style shows once the script runs without an error.</p>';
      var r = INDSTYLE.rows(out), num = function (path, v, lo, hi) { var o = ''; for (var k = lo; k <= hi; k++) o += '<option' + (k === v ? ' selected' : '') + '>' + k + '</option>'; return '<select data-pstyle="' + path + '">' + o + '</select>'; };
      h += r.plots.map(function (p) {
        var o = sty.plots[p.id] || {}, show = o.show !== false;
        return '<div class="srow"><label class="chk"><input type="checkbox" data-pstyle="plots.' + p.id + '.show"' + (show ? ' checked' : '') + '> ' + esc(p.title) + '</label>' + colorCtl('plots.' + p.id + '.color', o.color || p.color) +
          num('plots.' + p.id + '.width', o.width || p.width, 1, 4) + '<select data-pstyle="plots.' + p.id + '.type">' + INDSTYLE.TYPES.map(function (t) { return '<option value="' + t[0] + '"' + (t[0] === (o.type || p.type) ? ' selected' : '') + '>' + t[1] + '</option>'; }).join('') + '</select>' +
          '<select data-pstyle="plots.' + p.id + '.scale" aria-label="Price scale">' + [['right', 'Shared scale'], ['own', 'Own scale']].map(function (x) { return '<option value="' + x[0] + '"' + (x[0] === String(o.scale || pineDefScale(cs, p.title) || 'right').replace('own2', 'own') ? ' selected' : '') + '>' + x[1] + '</option>'; }).join('') + '</select></div>';
      }).join('') + r.hlines.map(function (l) {
        var o = sty.hlines[l.id] || {};
        return '<div class="srow"><label class="chk"><input type="checkbox" data-pstyle="hlines.' + l.id + '.show"' + (o.show !== false ? ' checked' : '') + '> ' + esc(l.title) + '</label><input type="number" step="any" data-pstyle="hlines.' + l.id + '.price" value="' + (o.price != null ? o.price : l.price) + '">' +
          colorCtl('hlines.' + l.id + '.color', o.color || l.color) + '<select data-pstyle="hlines.' + l.id + '.style">' + INDSTYLE.LINE_STYLES.map(function (s) { return '<option' + (s === (o.style || l.style) ? ' selected' : '') + '>' + s + '</option>'; }).join('') + '</select>' + num('hlines.' + l.id + '.width', o.width || l.width, 1, 4) + '</div>';
      }).join('') + r.fills.map(function (f) {
        var o = sty.fills[f.id] || {};
        return '<div class="srow"><label class="chk"><input type="checkbox" data-pstyle="fills.' + f.id + '.show"' + (o.show !== false ? ' checked' : '') + '> ' + esc(f.title) + '</label>' + colorCtl('fills.' + f.id + '.color', o.color || f.color) + '</div>';
      }).join('') + '<p class="note">General</p><label>Precision <select data-pstyle="precision"><option value="default">Default</option>' + [0, 1, 2, 3, 4, 5, 6, 7, 8].map(function (k) { return '<option' + (sty.precision === k ? ' selected' : '') + '>' + k + '</option>'; }).join('') + '</select></label>' +
        [['tables', 'Tables / HUD on the chart'], ['labels', 'Labels on price scale'], ['priceLine', 'Price line'], ['inputsInStatus', 'Inputs in status line'], ['statusValues', 'Values in status line']].map(function (x) { return '<label class="chk"><input type="checkbox" data-pstyle="' + x[0] + '"' + (sty[x[0]] ? ' checked' : '') + '> ' + x[1] + '</label>'; }).join('');
    } else if (tab === 'vis') {
      var nb = function (k, lo, hi) { return '<input type="number" data-pvis="' + k + '" min="' + lo + '" max="' + hi + '" value="' + vis[k] + '">'; };
      h += '<label class="chk"><input type="checkbox" data-pvis="ticks"' + (vis.ticks ? ' checked' : '') + '> Ticks</label>' +
        '<div class="srow"><label class="chk"><input type="checkbox" data-pvis="seconds"' + (vis.seconds ? ' checked' : '') + '> Seconds</label>' + nb('secFrom', 1, 59) + ' to ' + nb('secTo', 1, 59) + '</div>' +
        '<div class="srow"><label class="chk"><input type="checkbox" data-pvis="minutes"' + (vis.minutes ? ' checked' : '') + '> Minutes</label>' + nb('minFrom', 1, 59) + ' to ' + nb('minTo', 1, 59) + '</div>' +
        '<div class="srow"><label class="chk"><input type="checkbox" data-pvis="hours"' + (vis.hours ? ' checked' : '') + '> Hours</label>' + nb('hourFrom', 1, 24) + ' to ' + nb('hourTo', 24, 24) + '</div>' +
        [['days', 'Days', 'day', 366], ['weeks', 'Weeks', 'wk', 52], ['months', 'Months', 'mo', 12]].map(function (x) {
          return '<div class="srow"><label class="chk"><input type="checkbox" data-pvis="' + x[0] + '"' + (vis[x[0]] ? ' checked' : '') + '> ' + x[1] + '</label>' + nb(x[2] + 'From', 1, x[3]) + ' to ' + nb(x[2] + 'To', 1, x[3]) + '</div>';
        }).join('');
    } else return null;   // inputs: the existing sheet
    return h;
  }
  function pineStyleChanged(el) {
    var list = pineChart(), cs = list.filter(function (x) { return String(x.id) === String(S.pineIn); })[0];
    if (!cs) return;
    var vk = el.getAttribute('data-pvis');
    if (vk) { cs.vis = cs.vis || {}; cs.vis[vk] = el.type === 'checkbox' ? el.checked : +el.value; cs.vis = INDSTYLE.cleanVis(cs.vis); }
    else {
      var path = el.getAttribute('data-pstyle') || el.getAttribute('data-palpha'), parts = path.split('.'), o = cs.style = cs.style || {}, v;
      if (el.getAttribute('data-pcolor') || el.getAttribute('data-palpha')) {
        var sel = $('sheetBody').querySelector('select[data-pstyle="' + path + '"]'), rng = $('sheetBody').querySelector('input[data-palpha="' + path + '"]'), al = rng ? +rng.value / 100 : 1;
        v = al >= 1 ? sel.value : CHARTCFG.rgba(sel.value, al);
        var mm = /^rgba\((\d+),(\d+),(\d+),([\d.]+)\)$/.exec(v);
        if (mm) v = '#' + [mm[1], mm[2], mm[3]].map(function (x) { return ('0' + (+x).toString(16)).slice(-2); }).join('').toUpperCase() + ('0' + Math.round(+mm[4] * 255).toString(16)).slice(-2).toUpperCase();
      } else v = el.type === 'checkbox' ? el.checked : el.type === 'number' ? +el.value : /width$/.test(path) ? +el.value : path === 'precision' && el.value !== 'default' ? +el.value : el.value;
      for (var i = 0; i < parts.length - 1; i++) o = o[parts[i]] = o[parts[i]] || {};
      o[parts[parts.length - 1]] = v;
      cs.style = INDSTYLE.clean(cs.style);
    }
    pineChartSave(list); scheduleIndicators();
  }

  /* ---------- chart settings, TradingView's settings dialog (logic in chartcfg.js) ---------- */
  function theme() { return LS.getItem('cd_theme') === 'light' ? 'light' : 'dark'; }
  function applyTheme() {
    var t = theme();
    document.body.classList.toggle('light', t === 'light');
    var m = document.querySelector('meta[name="theme-color"]'); if (m) m.setAttribute('content', t === 'light' ? '#F4F6FA' : '#0D1016');
  }
  function ink() { return theme() === 'light' ? '#131722' : '#D1D4DC'; }   // line, area and step charts, and your own position line
  function chartCfg() { var c; try { c = CHARTCFG.clean(JSON.parse(LS.getItem('cd_chartcfg') || 'null')); } catch (e) { c = CHARTCFG.defaults(); } return CHARTCFG.themed(c, theme()); }
  function applyChartCfg(c) {
    if (!c || !c.api || !c.api.chart) return;
    var cfg = chartCfg(), o = CHARTCFG.chartOptions(cfg), t = chartType(), s = c.api.candles;
    o.localization = { timeFormatter: function (x) { return CHARTCFG.formatStamp(x, cfg); } };   // the crosshair's label: date and time
    o.timeScale.tickMarkFormatter = function (x, kind) { return kind >= 3 ? CHARTCFG.formatTime(x, cfg) : null; };
    try { c.api.chart.applyOptions(o); } catch (e) { /* older library */ }
    if (s) {
      var k = CHARTCFG.candleOptions(cfg), keepLook = { lastValueVisible: k.lastValueVisible, priceLineVisible: k.priceLineVisible, priceScaleId: k.priceScaleId };
      if (k.priceFormat) keepLook.priceFormat = k.priceFormat;
      if (t === 'bars') { keepLook.upColor = k.upColor; keepLook.downColor = k.downColor; }
      try { s.applyOptions(t === 'candles' ? k : keepLook); } catch (e) { /* this type keeps its own look */ }
      try { s.priceScale().applyOptions(CHARTCFG.priceScaleOptions(cfg)); } catch (e) { /* older library */ }
    }
    S.priceOnly = !!cfg.priceOnly; S.lockRatio = cfg.lockRatio ? cfg.ratio : 0;
    applyRatioLock(c);
    if (!cfg.plusBtn && $('pxPlus')) $('pxPlus').hidden = true;
    if ($('bsBar')) $('bsBar').hidden = !cfg.bsButtons;
    if (s) { try { s.applyOptions({ title: cfg.symLabel ? label(c.inst) : '' }); } catch (e) { /* older library */ } }
    if ($('legend')) $('legend').classList.toggle('lgbg', !!cfg.lgBg);
    if ($('paneBtns')) $('paneBtns').hidden = cfg.paneButtons === 'Hidden';
    var L = window.LightweightCharts;
    if (c.wm) { try { c.wm.detach(); } catch (e) { /* gone */ } c.wm = null; }
    if (cfg.watermark && L && L.createTextWatermark) {
      try { c.wm = L.createTextWatermark(c.api.chart.panes()[0], { horzAlign: 'center', vertAlign: 'center', lines: [{ text: $('chartTitle').textContent, color: 'rgba(142,163,169,0.13)', fontSize: 34 }] }); } catch (e) { c.wm = null; }
    }
  }
  function chartCfgChanged() { var c = S.chart; if (c) { applyChartCfg(c); redraw(c); scheduleIndicators(); } if (S.chart2 && S.chart2.api) applyCfg2(S.chart2); chartExtras(); }
  function applyCfg2(c2) {   // the second chart takes the same canvas, colours and scale
    var cfg = chartCfg(), o = CHARTCFG.chartOptions(cfg);
    o.localization = { timeFormatter: function (x) { return CHARTCFG.formatStamp(x, cfg); } };   // the crosshair's label: date and time
    try { c2.api.chart.applyOptions(o); } catch (e) { /* older library */ }
    try { c2.api.candles.applyOptions(CHARTCFG.candleOptions(cfg)); c2.api.candles.priceScale().applyOptions(CHARTCFG.priceScaleOptions(cfg)); } catch (e) { /* older library */ }
  }
  function prevCloseColours(pts) {
    var cfg = chartCfg();
    if (!cfg.prevClose || chartType() !== 'candles') return pts;
    return pts.map(function (p, i) {
      var pc = i > 0 ? pts[i - 1].close : p.open, col = p.close >= pc ? cfg.upBody : cfg.downBody;
      return p.close == null ? p : Object.assign({}, p, { color: col, borderColor: col, wickColor: col });
    });
  }
  function studyLegendHtml(c, cfg) {   // each built-in indicator on the chart: its name and values, with ✕ to close it
    if (!cfg.lgInd || c !== S.chart) return '';
    return studies().map(function (st) {
      var def = STUDY.find(st.type);
      if (!def) return '';
      var vals = def.params.map(function (p) { return st.p[p[0]]; }).join(', ');
      return '<div class="lgi"><span>' + esc(def.name + (vals ? ' ' + vals : '')) + '</span><button type="button" data-lgsx="' + esc(st.id) + '" aria-label="Remove ' + esc(def.name) + '">✕</button></div>';
    }).join('');
  }
  function ownLegendHtml(c, cfg) {   // volume and ChartDesk's own indicators, each with ✕ to take it off the chart
    if (!cfg.lgInd || c !== S.chart) return '';
    var ic = indCfg(), row = function (name, attr, gear) {
      return '<div class="lgi"><span>' + esc(name) + '</span>' + (gear ? '<button type="button" data-lgset="' + gear + '" aria-label="Settings">⚙</button>' : '') + '<button type="button" ' + attr + ' aria-label="Remove ' + esc(name) + '">✕</button></div>';
    };
    return IND_CHIPS.filter(function (x) { return ic[x[0]] !== false && ic[x[0]]; }).map(function (x) {
      var nm = x[1];
      if (x[0] === 'mood') nm = 'Mood today' + (c.moodNote ? ' · ' + c.moodNote : '');
      if (x[0] === 'mpp') nm = 'Max pain & PCR' + (c.mppSpan > 1 ? ' (continuous, ' + c.mppSpan + ' days)' : '') + (c.mppLast && c.mppNote ? ' · ' + c.mppNote : '') + (c.mppLast ? ' · Max pain ' + fmtInt(c.mppLast.mp) + ' · PCR ' + (c.mppLast.pcr != null ? c.mppLast.pcr.toFixed(2) : '—') : c.mppNote ? ' · ' + c.mppNote : '');
      return row(nm, x[0] === 'vol' ? 'data-lgx-vol="1"' : 'data-lgind="' + x[0] + '"', x[0] === 'mpp' ? 'mpp' : '');
    }).join('');
  }
  function legendShow(c, d, v) {
    var cfg = chartCfg(), el = $('legend');
    if (!el) return;
    if (!cfg.legend || !d) { el.innerHTML = ''; return; }
    var parts = [];
    if (cfg.lgSymbol && c.inst) {
      var tk = c.inst.name || c.inst.symbol, ds = label(c.inst);
      parts.push((cfg.lgTitle === 'Description' ? ds : cfg.lgTitle === 'Ticker and description' ? tk + ' · ' + ds : tk) + ' · ' + tfName(c));
    }
    if (cfg.lgOhlc) parts.push(d.open != null ? 'O ' + fmt(d.open) + '  H ' + fmt(d.high) + '  L ' + fmt(d.low) + '  C ' + fmt(d.close) : 'C ' + fmt(d.value));
    if (cfg.lgChange && d.open != null && d.open) { var ch = d.close - d.open; parts.push((ch >= 0 ? '+' : '') + fmt(ch) + ' (' + (ch / d.open * 100).toFixed(2) + '%)'); }
    if (cfg.lgVolume && v && v.value != null) parts.push('V ' + fmtInt(v.value));
    if (cfg.lgInd && c.lgInd) parts.push(c.lgInd);
    el.innerHTML = '<div class="lgmain">' + esc(parts.join('  ')) + '</div>' + ownLegendHtml(c, cfg) + studyLegendHtml(c, cfg) + (cfg.lgInd ? (c.pineLeg || []).map(function (r) {   // one row per script: eye, settings, remove
      return '<div class="lgi' + (r.hidden ? ' off' : '') + '"><span>' + esc(r.text) + '</span><button type="button" data-lgeye="' + r.id + '" aria-label="' + (r.hidden ? 'Show' : 'Hide') + '">' + (r.hidden ? '○' : '◉') +
        '</button><button type="button" data-lggear="' + r.id + '" aria-label="Settings">⚙</button><button type="button" data-lgx="' + r.id + '" aria-label="Remove">✕</button></div>';
    }).join('') + (c.botLeg || []).map(function (r) {   // the bot's strategy: eye to show or hide it, ⚙ for the Bot panel
      return '<div class="lgi' + (r.hidden ? ' off' : '') + '"><span>' + esc(r.text) + '</span><button type="button" data-lgbot="' + r.slot + '" aria-label="' + (r.hidden ? 'Show' : 'Hide') + '">' + (r.hidden ? '○' : '◉') +
        '</button><button type="button" data-lgbotgear="' + r.slot + '" aria-label="Bot settings">⚙</button></div>';
    }).join('') : '');
  }
  function legendLatest(c) {
    var bl = c && c.api ? barsFor(c) : null, b = bl && bl[bl.length - 1];
    if (b) legendShow(c, { open: b.open, high: b.high, low: b.low, close: b.close }, b.volume != null ? { value: b.volume } : null);
  }
  /* Once a second: the countdown and the extra price lines on the main chart. */
  function chartExtras() {
    if (document.hidden || S.view !== 'chartView') return;
    bsUpdate();
    var c = S.chart;
    if (!c || !c.api || !c.api.candles) return;
    if (S.lockRatio) applyRatioLock(c);
    var bars = barsFor(c);
    if (!bars || !bars.length) return;
    var cfg = chartCfg(), s = c.api.candles, last = bars[bars.length - 1], want = {};
    var dayOf = function (b) { return Math.floor((b.time + 19800) / 86400); };
    if (cfg.countdown && typeof c.tf === 'number' && !c.replay && (!c.ticks || c.tickSecs)) {   // a tick candle has no clock to count down
      var left = Math.max(0, last.time + (c.tickSecs ? c.ticks : c.tf * 60) - Math.floor(Date.now() / 1000)), mm = ('0' + Math.floor(left % 3600 / 60)).slice(-2) + ':' + ('0' + left % 60).slice(-2);
      want.cd = { price: last.close, title: left >= 3600 ? Math.floor(left / 3600) + ':' + mm : mm, color: 'rgba(0,0,0,0)', lineVisible: false, axisLabelVisible: false };
    }
    if (cfg.prevLine || cfg.hlLines) {
      var todayD = dayOf(last), xc = c._xStat;
      if (!xc || xc.day !== todayD || xc.len !== bars.length) {
        var prev = null, hi = -Infinity, lo = Infinity;
        for (var bi = 0; bi < bars.length; bi++) {
          var bb = bars[bi], bd = dayOf(bb);
          if (bd < todayD) prev = bb.close;
          else if (bd === todayD) { if (bb.high > hi) hi = bb.high; if (bb.low < lo) lo = bb.low; }
        }
        xc = c._xStat = { day: todayD, len: bars.length, prev: prev, hi: hi, lo: lo };
      } else {
        if (last.high > xc.hi) xc.hi = last.high;
        if (last.low < xc.lo) xc.lo = last.low;
      }
      if (cfg.prevLine && xc.prev != null) want.pc = { price: xc.prev, color: '#787B86', lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: 'Prev close' };
      if (cfg.hlLines && isFinite(xc.hi)) { want.hi = { price: xc.hi, color: '#26A69A', lineWidth: 1, lineStyle: 1, axisLabelVisible: true, title: 'High' }; want.lo = { price: xc.lo, color: '#EF5350', lineWidth: 1, lineStyle: 1, axisLabelVisible: true, title: 'Low' }; }
    }
    var tk = cfg.baLines && S.ticks && S.ticks[c.key], dp = tk && tk.depth;
    if (dp && dp.bids && dp.bids[0] && dp.asks && dp.asks[0]) {
      want.bid = { price: dp.bids[0].price, color: '#26A69A', lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: 'Bid' };
      want.ask = { price: dp.asks[0].price, color: '#EF5350', lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: 'Offer' };
    }
    if (cfg.alertLines) alerts().forEach(function (al, ai) {   // your price alerts as lines on the chart
      if (al.on && al.kind === 'price' && al.inst && keyOf(al.inst) === c.key && al.price > 0) want['al' + ai] = { price: al.price, color: cfg.alertColor, lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: 'Alert' };
    });
    c.xLines = c.xLines || {}; c.xVals = c.xVals || {};
    Object.keys(c.xLines).forEach(function (k) { if (!want[k]) { try { s.removePriceLine(c.xLines[k]); } catch (e) { /* gone */ } delete c.xLines[k]; delete c.xVals[k]; } });
    Object.keys(want).forEach(function (k) {
      var sig = want[k].price + '|' + want[k].title + '|' + want[k].color;
      if (c.xLines[k]) {
        if (c.xVals[k] !== sig) { c.xVals[k] = sig; try { c.xLines[k].applyOptions(want[k]); } catch (e) { /* gone */ } }
      } else if (s.createPriceLine) { c.xVals[k] = sig; try { c.xLines[k] = s.createPriceLine(want[k]); } catch (e) { /* not now */ } }
    });
  }

  /* ---------- pane options: every layer takes its pane from the saved layout (logic in panes.js) ---------- */
  var PANE_ITEMS = { 0: 'price', 1: 'vol', 2: 'pct' };
  function paneLoad() { try { return PANES.clean(JSON.parse(LS.getItem('cd_panes') || 'null')); } catch (e) { return PANES.clean(null); } }
  function paneSave(l) { LS.setItem('cd_panes', JSON.stringify(l)); }
  function paneItems(l) { return [].concat.apply([], l.panes); }
  function panePins() { try { return JSON.parse(LS.getItem('cd_panepins') || '{}') || {}; } catch (e) { return {}; } }
  function paneIndexFor(c, ref) {
    var item = typeof ref === 'string' ? ref : PANE_ITEMS[ref];
    if (!item) return ref;
    (c.drawItems = c.drawItems || {})[item] = 1;
    if (!c.paneLayout) c.paneLayout = paneLoad();
    if (PANES.index(c.paneLayout, item) < 0) c.paneLayout = PANES.sync(c.paneLayout, paneItems(c.paneLayout).concat([item]), Object.keys(c.onPrice || {}));
    return PANES.index(c.paneLayout, item);
  }
  /* After a draw: keep the layout in step with what was drawn, move the candles with 'price', size and label the panes. */
  function paneFinish(c) {
    if (!c || !c.api) return;
    var items = Object.keys(c.drawItems || {}).concat(volOn() ? ['price', 'vol'] : ['price']), nl = PANES.sync(c.paneLayout || paneLoad(), items, Object.keys(c.onPrice || {}));
    var changed = JSON.stringify(nl) !== JSON.stringify(c.paneLayout);
    c.paneLayout = nl;
    if (changed) { paneSave(nl); scheduleIndicators(); }
    paneApply(c);
    c.drawItems = {}; c.onPrice = {};
  }
  /* The layout on screen now: candles in the price pane, stretch for maximize and collapse, the ⋮ buttons. */
  function paneApply(c) {
    var nl = c.paneLayout, pi = PANES.index(nl, 'price');
    if (c.api.candles && (c.pricePane || 0) !== pi) { try { c.api.candles.moveToPane(pi); } catch (e) { /* the library keeps it where it was */ } c.pricePane = pi; }
    /* The chart library drops a pane as soon as it is empty (a replay turns off indicators that need live data) and renumbers
       the panes below, so a series can end up in another pane, even the price pane, squeezing the candles off the screen.
       Put every series back where the layout says it belongs. */
    var actual = function (sr) { try { return sr.getPane().paneIndex(); } catch (e) { return null; } };
    if (c.api.candles) { var ca = actual(c.api.candles); if (ca != null && ca !== pi) { try { c.api.candles.moveToPane(pi); } catch (e) { /* stays */ } } }
    Object.keys(c.layers || {}).forEach(function (id) {
      var sr = c.layers[id], want = c.layerPane[id], at = sr ? actual(sr) : null;
      if (at != null && want != null && at !== want) { try { sr.moveToPane(want); } catch (e) { /* stays */ } }
    });
    var panes = [];
    try { panes = c.api.chart.panes(); } catch (e) { panes = []; }
    panes.forEach(function (p, i) {
      var f = nl.max ? (PANES.isMax(nl, i) ? 10 : 0.05) : PANES.isCollapsed(nl, i) ? 0.05 : i === pi ? 3 : 1;
      try { p.setStretchFactor(f); } catch (e) { /* older library */ }
    });
    var box = $('paneBtns'), y = 0;
    if (box) box.innerHTML = nl.panes.map(function (p, i) {
      var top = y; y += (panes[i] && panes[i].getHeight ? panes[i].getHeight() : 0) + 1;
      return '<button type="button" class="panemenu" data-pane="' + i + '" style="top:' + (top + 4) + 'px" aria-label="Pane menu">⋮</button>';
    }).join('');
  }
  function paneItemName(id) {
    if (id === 'price') return 'Price'; if (id === 'vol') return 'Volume'; if (id === 'pct') return 'Apex % pane'; if (id === 'flow') return 'Order flow'; if (id === 'mood') return 'Mood today'; if (id === 'mpp') return 'Max pain & PCR'; if (id === 'mood') return 'Mood today';
    if (/^p\d+$/.test(id)) { var pc = pineChart().filter(function (x) { return 'p' + x.id === id; })[0]; return pc ? pineName(pc) : 'Pine script'; }
    var st = studies().filter(function (x) { return 's' + x.id === id; })[0], d = st && STUDY.find(st.type);
    return d ? d.name + ' ' + Object.keys(st.p || {}).map(function (k) { return st.p[k]; }).join(', ') : id;
  }
  function paneDeleteItems(ids) {
    ids.forEach(function (id) {
      if (/^s\d+$/.test(id)) saveStudies(studies().filter(function (x) { return 's' + x.id !== id; }));
      if (id === 'pct') setIndCfg({ pct: false });
      if (/^p\d+$/.test(id)) pineChartSave(pineChart().filter(function (x) { return 'p' + x.id !== id; }));
      if (id === 'flow') setIndCfg({ flow: false });
      if (id === 'vol') setIndCfg({ vol: false });
      if (id === 'mpp') setIndCfg({ mpp: false });
      if (id === 'mood') setIndCfg({ mood: false, moodg: false });
    });
  }
  window.__cdMarkerTimes = function () {   // for the app's own tests: the markers on the candles, and the last candle's time
    var c = S.chart; if (!c || !c.api) return null;
    var bl = barsFor(c), m = [];
    try { m = c.markers && c.markers.markers ? c.markers.markers() : []; } catch (e) { m = []; }
    return { last: bl.length ? CD.toChartTime(bl[bl.length - 1].time) : null, times: m.map(function (x) { return x.time; }) };
  };
  window.__cdPaperOrder = function (key, side, qty) {   // for the app's own tests: a market order on a contract the paper account has traded
    var p = paper().pos[key]; if (!p) return null;
    return paperPlace({ key: key, inst: p.inst, side: side, qty: qty, type: 'MARKET', product: p.product || 'MIS' });
  };
  window.__cdScale = function (bs) {   // for the app's own tests: the price scale's range, auto scaling and price-to-bar ratio; bs zooms the time scale
    var c = S.chart; if (!c || !c.api) return null;
    if (bs) { try { c.api.chart.timeScale().applyOptions({ barSpacing: bs }); } catch (e) { /* older library */ } }
    return { range: scaleRange(c), auto: autoOn(c), ratio: curRatio(c), bs: barSpacing(c), h: pricePaneH(c) };
  };
  window.__cdLiveRefresh = function () { return liveRefresh('funds'); };   // for the app's own tests: the 30-second account refresh
  window.__cdBreakBar = function () {   // for the app's own tests: a candle with an empty price, as bad data would bring
    var c = S.chart; if (!c || !c.m1 || c.m1.length < 3) return;
    var shown = viewM1(c), k = c.m1.indexOf(shown[shown.length - 1]); if (k < 0) return;
    c.m1[k] = Object.assign({}, c.m1[k], { close: null });
    redraw(c, true);
  };
  window.__cdPriceY = function () {   // for the app's own tests: where the last candle sits in its pane
    var c = S.chart; if (!c || !c.api || !c.api.candles) return null;
    var bl = barsFor(c), b = bl[bl.length - 1], y = null, h = null;
    var x = null, w = null;
    try { y = c.api.candles.priceToCoordinate(b.close); h = c.api.candles.getPane().getHeight(); } catch (e) { /* no pane */ }
    try { x = c.api.chart.timeScale().timeToCoordinate(CD.toChartTime(b.time)); w = c.api.chart.timeScale().width(); } catch (e) { /* no scale */ }
    return { y: y, h: h, x: x, w: w, close: b && b.close };
  };
  window.__cdLayers = function () {   // for the app's own tests: each layer's pane and last value
    var c = S.chart; if (!c) return null;
    return Object.keys(c.layers || {}).map(function (id) { var sr = c.layers[id], ld = null; try { ld = sr.lastData ? sr.lastData() : null; } catch (e) { ld = null; }
      var act = null; try { act = sr.getPane().paneIndex(); } catch (e) { act = null; }
      if (!ld) { try { ld = sr.data().slice(-1)[0]; } catch (e) { ld = null; } }
      var days = {}, pts = 0; try { sr.data().forEach(function (d) { if (d.value != null) { pts++; days[CD.istDateStr(d.time * 1000)] = 1; } }); } catch (e) { /* no data */ }
      return { id: id, pane: c.layerPane[id], actual: act, last: ld && ld.value, points: pts, days: Object.keys(days).length }; });
  };
  window.__cdPanes = { layout: function () { return S.chart && S.chart.paneLayout ? JSON.parse(JSON.stringify(S.chart.paneLayout)) : null; } };   // for the app's own tests
  function setLayer(id, kind, pane, points, opts) {
    var c = S.chart, L = window.LightweightCharts;
    if (!c || !c.api || !L) return;
    var item = typeof pane === 'string' ? pane : PANE_ITEMS[pane], pin = item && panePins()[item];
    pane = paneIndexFor(c, pane);
    if (pin && opts !== undefined) opts = Object.assign({}, opts, { priceScaleId: pin === 'left' ? 'left' : pin === 'none' ? 'pin_' + item : 'right' });
    if (c.layers[id] && c.layerPane[id] !== undefined && c.layerPane[id] !== pane) {
      try { c.layers[id].moveToPane(pane); } catch (e) { try { c.api.chart.removeSeries(c.layers[id]); } catch (e2) { /* gone */ } delete c.layers[id]; }
    }
    c.layerPane[id] = pane;
    if (c.layers[id] && opts) { try { c.layers[id].applyOptions(opts); } catch (e) { /* keep old look */ } }
    c.layerKinds = c.layerKinds || {};
    if (c.layers[id] && c.layerKinds[id] && c.layerKinds[id] !== kind) clearLayer(id);   // a new plot type needs a new series
    if (!c.layers[id]) {
      c.layers[id] = c.api.chart.addSeries(kind === 'candle' ? L.CandlestickSeries : kind === 'bar' ? L.BarSeries : kind === 'histogram' ? L.HistogramSeries : kind === 'area' ? L.AreaSeries : L.LineSeries,
        Object.assign(kind === 'candle' || kind === 'bar' ? {} : kind === 'histogram' ? { priceFormat: { type: 'volume' } } : { lineWidth: 2, crosshairMarkerVisible: false },
          { lastValueVisible: false, priceLineVisible: false, autoscaleInfoProvider: function (orig) { return S.priceOnly && c.layerPane[id] === 0 ? null : orig(); } }, opts || {}), pane);   // Scale price chart only: price-pane indicators do not stretch the scale
      c.layerKinds[id] = kind;
    }
    if (kind === 'candle' || kind === 'bar') {   // Pine plotcandle and plotbar: na in a price leaves a gap
      c.layers[id].setData(points.map(function (p) {
        var t = CD.toChartTime(p.time);
        if (![p.open, p.high, p.low, p.close].every(function (v) { return v != null && isFinite(v); })) return { time: t };
        var o = { time: t, open: p.open, high: p.high, low: p.low, close: p.close };
        if (p.color) o.color = p.color; if (p.wick) o.wickColor = p.wick; if (p.border) o.borderColor = p.border; return o;
      }));
      return;
    }
    c.layers[id].setData(points.map(function (p) {
      if (p.value == null || !isFinite(p.value)) return { time: CD.toChartTime(p.time) };
      var o = { time: CD.toChartTime(p.time), value: p.value }; if (p.color && kind !== 'area') o.color = p.color; return o;
    }));
  }
  function volOn() { return indCfg().vol !== false; }
  function dropVolume(c) {   // volume removed from the chart: its series goes, and with it the pane
    if (!c || !c.layers || !c.layers.volume) return;
    try { c.api.chart.removeSeries(c.layers.volume); } catch (e) { /* gone */ }
    delete c.layers.volume; delete c.layerPane.volume; if (c.layerKinds) delete c.layerKinds.volume;
  }
  function clearLayer(id) {
    var c = S.chart;
    if (c && c.layers[id] && id !== 'volume') { try { c.api.chart.removeSeries(c.layers[id]); } catch (e) { /* gone */ } delete c.layers[id]; if (c.layerKinds) delete c.layerKinds[id]; }
  }
  window.ChartDesk = { setLayer: setLayer, clearLayer: clearLayer, loadM1: loadM1, atmRecord: function (u, expiry, day) { return DB.get('atm', u + ':' + expiry + ':' + day); } };

  function todayStartSec() { return dayStartMs(today()) / 1000; }
  function barsFor(c) {
    var g = CD.goodBars(baseBarsFor(c)), base = g.bars, t = chartType();
    if (g.bad) {   // say once a minute where it came from, so the source can be fixed
      var gk = c.key + ':' + c.tf;
      if (!S.badBarLog || S.badBarLog.k !== gk || Date.now() - S.badBarLog.at > 60000) {
        S.badBarLog = { k: gk, at: Date.now() };
        log('Skipped ' + g.bad + ' candle' + (g.bad > 1 ? 's' : '') + ' with a missing price on ' + c.inst.symbol + ' (' + tfName(c) + ', first at ' + new Date((g.firstBad + 19800) * 1000).toISOString().slice(0, 16).replace('T', ' ') + ')');
      }
    }
    if (!CTYPE.TRANSFORM[t] || !base.length) return base;
    c.ctBox = +LS.getItem('cd_box') > 0 ? +LS.getItem('cd_box') : CTYPE.autoBox(base);
    return CTYPE.transform(t, base, c.ctBox);
  }
  function baseBarsFor(c) {
    if (c.ticks) return c.tickSecs ? CD.secBars(tickList(c.key, c.tickDay), c.ticks) : CD.tickBars(tickList(c.key, c.tickDay), c.ticks);
    if (c.tf === 1440) {
      var now = CD.aggregate(c.m1.filter(function (x) { return x.time >= todayStartSec(); }), 1440, c.inst.exch);
      return CD.mergeHistory(c.d1 || [], now, now.length ? now[now.length - 1].time : null);
    }
    var m1 = viewM1(c);
    return c.tf === 1 ? m1 : CD.aggregate(m1, c.tf, c.inst.exch);
  }
  function viewM1(c) { if (!c.replay) return c.m1; var cut = c.replay.cut; return c.m1.filter(function (x) { return x.time <= cut; }); }
  function toSeries(b) { return { time: CD.toChartTime(b.time), open: b.open, high: b.high, low: b.low, close: b.close }; }
  function volColor(b) { return b.close >= b.open ? 'rgba(56,211,159,0.45)' : 'rgba(255,107,94,0.45)'; }
  function trimMarkers(c, bars) {
    if (!c.markers || !c.markers.markers || !bars.length) return;
    var lastT = CD.toChartTime(bars[bars.length - 1].time), m = [];
    try { m = c.markers.markers(); } catch (e) { return; }
    if (m.some(function (x) { return x.time > lastT; })) { try { c.markers.setMarkers(m.filter(function (x) { return x.time <= lastT; })); } catch (e) { /* kept */ } }
  }
  function redraw(c, keepRange) {
    if (!c.api) return;
    var bars = barsFor(c), range = null;
    try { if (keepRange) range = c.api.chart.timeScale().getVisibleRange(); } catch (e) { range = null; }
    c.api.candles.setData(prevCloseColours(mainPoints(c, bars)));
    c.times = bars.map(function (b) { return b.time; });
    trimMarkers(c, bars);   // a replay cuts the candles: markers after the cut would pile up on the last candle and crush the price scale
    refreshTypeData(c, bars);
    if (c.draw.prim) updateDrawPrims(c);
    if (S.chart2) scheduleChart2();
    if (volOn()) setLayer('volume', 'histogram', 1, bars.map(function (b) { return { time: b.time, value: b.volume, color: volColor(b) }; })); else dropVolume(c);
    try { if (range) c.api.chart.timeScale().setVisibleRange(range); } catch (e) { /* keep default */ }
    $('chartMsg').hidden = bars.length > 0;
    if (!bars.length) $('chartMsg').textContent = c.ticks ? 'Collecting ticks. ' + c.ticks + '-tick candles appear as live updates arrive; Angel One has no tick history, so today starts from when ChartDesk began collecting.' : 'No candles yet for this contract.';
    scheduleIndicators();
  }
  /* Bring the chart up to date in place: update the last shown candle and append new ones. Nothing touches the zoom or
     scroll position, so live tick candles and replay steps keep whatever view you set. Falls back to a full redraw
     only when the shown candles no longer match the data. */
  function appendBars(c, bars, live) {
    var n = c.times.length;
    if (!c.api || !n || bars.length < n || bars[n - 1].time !== c.times[n - 1]) { redraw(c); return; }
    try {
      for (var i = n - 1; i < bars.length; i++) {
        var mp = mainPoint(c, bars[i], i, bars), pcf = chartCfg();
        if (pcf.prevClose && chartType() === 'candles' && i > 0 && mp && mp.close != null) {   // the forming candle keeps the previous-close colours
          var pcol = mp.close >= bars[i - 1].close ? pcf.upBody : pcf.downBody;
          mp = Object.assign({}, mp, { color: pcol, borderColor: pcol, wickColor: pcol });
        }
        c.api.candles.update(mp);
        if (c.layers.volume) c.layers.volume.update({ time: CD.toChartTime(bars[i].time), value: bars[i].volume, color: volColor(bars[i]) });
        if (i >= n) c.times.push(bars[i].time);
      }
    } catch (e) {
      if (!S.chartErrAt || Date.now() - S.chartErrAt > 60000) { S.chartErrAt = Date.now(); log('Chart update error: ' + e.message); }
      redraw(c); return;
    }
    $('chartMsg').hidden = true;
    refreshTypeData(c, bars);
    if (c.draw.prim) updateDrawPrims(c);
    if (S.chart2) scheduleChart2();
    scheduleIndicators(live);
  }
  function setTf(tf) {
    var c = S.chart;
    if (!c) return;
    c.tf = tf; c.ticks = 0; c.tickSecs = false;
    markTfBar(c);
    if (LAYOUT.extra(layoutGet().kind)) setTimeout(applyLayout, 0);   // synced and following charts take the new interval
    if (tf === 1440) loadDaily(c); else redraw(c);
  }
  function loadDaily(c) {
    DB.get('d1', c.key).then(function (rec) {
      if (rec && rec.day === today()) { c.d1 = rec.c; dailyLoaded(c); return; }
      if (S.chart === c) { $('chartMsg').hidden = false; $('chartMsg').textContent = 'Loading daily history…'; }
      return fetchCandles(c.inst, 'ONE_DAY', dayStartMs(CD.shiftDate(today(), 0, 2)), Date.now()).then(function (h) {
        c.d1 = h; DB.put('d1', { k: c.key, day: today(), c: h });
        dailyLoaded(c);
      });
    }).catch(function (e) { handleApiError('Daily history', e); dailyLoaded(c); });
  }
  function dailyLoaded(c) { if (S.chart === c) redraw(c); else if (S.chart2 === c) scheduleChart2(); }
  function upsertM1(c, candle) {
    var last = c.m1[c.m1.length - 1];
    if (last && last.time === candle.time) c.m1[c.m1.length - 1] = candle;
    else if (!last || candle.time > last.time) c.m1.push(candle);
  }
  var chartPending = false, chartPaintAt = 0;
  function chartTick(ups) {
    var c = S.chart;
    ups.forEach(function (u) { upsertM1(c, u.candle); });
    if (document.hidden || S.view !== 'chartView' || chartPending) return;
    chartPending = true;
    var wait = Math.max(0, 120 - (Date.now() - chartPaintAt));
    var paint = function () {
      chartPending = false;
      if (document.hidden || S.chart !== c || !c.api || !c.m1.length || c.replay || c.ticks) return;
      chartPaintAt = Date.now();
      appendBars(c, barsFor(c), true);
    };
    if (wait > 16) setTimeout(function () { requestAnimationFrame(paint); }, wait);
    else requestAnimationFrame(paint);
  }
  function refillAfterReconnect() { if (S.chart && S.chart.api) fillGap(S.chart); }
  /* Scroll through the watchlist from a chart: the arrows beside the title, or a swipe along the header bar. The timeframe stays. */
  function watchStep(dir) {
    if (!S.chart) return;
    var k = CD.stepKey(S.watch.map(keyOf), S.chart.key, dir), nx = k && S.watch.filter(function (i) { return keyOf(i) === k; })[0];
    if (!nx) return;
    var tf = S.chart.tf;
    openChart(nx);
    if (tf && tf !== 1 && S.chart && S.chart.tf !== tf) setTf(tf);
  }
  function watchNavShow() {
    var on = !!S.chart && S.watch.length > 1 && S.watch.some(function (i) { return keyOf(i) === S.chart.key; });
    $('chartPrev').hidden = $('chartNext').hidden = !on;
  }
  function renderChartHeader() {
    if (document.hidden || S.view !== 'chartView') return;
    watchNavShow();
    if (!S.chart) return;
    var t = S.ticks[S.chart.key];
    setHtml($('chartPx'), t ? '<b>' + fmt(t.ltp) + '</b> ' + changeHtml(t) : '');
  }

  /* ---------- chart look and switchable chart type ---------- */
  function chartLook() {   // TradingView's dark or light canvas, as the theme says
    var T = CHARTCFG.THEME[theme()];
    return { autoSize: true, layout: { attributionLogo: false, background: { type: 'solid', color: T.bg }, textColor: T.scaleText, fontSize: 11, panes: { separatorColor: T.sepColor } },
      grid: { vertLines: { color: T.gridColor }, horzLines: { color: T.gridColor } },
      timeScale: { timeVisible: true, secondsVisible: false, rightOffset: 4, borderColor: T.scaleLines }, rightPriceScale: { borderColor: T.scaleLines },
      crosshair: { mode: 0, vertLine: { color: '#F2A93B', labelBackgroundColor: '#F2A93B' }, horzLine: { color: '#F2A93B', labelBackgroundColor: '#F2A93B' } } };
  }
  var CTYPES = CTYPE.TYPES.map(function (x) { return [x[0], x[1], x[2]]; });
  function chartType() { var t = LS.getItem('cd_ctype'); return CTYPES.some(function (x) { return x[0] === t; }) ? t : 'candles'; }
  function makeMain(c) {
    var L = window.LightweightCharts, t = chartType(), up = '#26A69A', dn = '#EF5350', ch = c.api.chart, s, clear = 'rgba(0,0,0,0)';
    if (t === 'line') s = ch.addSeries(L.LineSeries, { color: ink(), lineWidth: 2 }, 0);
    else if (t === 'linemarkers') s = ch.addSeries(L.LineSeries, { color: ink(), lineWidth: 2, pointMarkersVisible: true, pointMarkersRadius: 2.5 }, 0);
    else if (t === 'step' || t === 'kagi') s = ch.addSeries(L.LineSeries, { color: ink(), lineWidth: 2, lineType: 1 }, 0);
    else if (t === 'baseline') s = ch.addSeries(L.BaselineSeries, { baseValue: { type: 'price', price: 0 }, lineWidth: 2, topLineColor: up, topFillColor1: 'rgba(56,211,159,0.28)',
      topFillColor2: 'rgba(56,211,159,0.04)', bottomLineColor: dn, bottomFillColor1: 'rgba(255,107,94,0.04)', bottomFillColor2: 'rgba(255,107,94,0.28)' }, 0);
    else if (t === 'columns') s = ch.addSeries(L.HistogramSeries, { color: up, base: 0, priceFormat: { type: 'price', precision: 2, minMove: 0.01 } }, 0);
    else if (t === 'renko' || t === 'linebreak') s = ch.addSeries(L.CandlestickSeries, { upColor: up, downColor: dn, borderVisible: false, wickVisible: false }, 0);
    else if (CTYPE.DRAWN[t] && t !== 'svp') s = ch.addSeries(L.CandlestickSeries, { upColor: clear, downColor: clear, borderVisible: false, wickVisible: false }, 0);
    else if (t === 'area') s = ch.addSeries(L.AreaSeries, { lineColor: ink(), topColor: 'rgba(209,212,220,0.12)', bottomColor: 'rgba(209,212,220,0.01)', lineWidth: 2 }, 0);
    else if (t === 'bars') s = ch.addSeries(L.BarSeries, { upColor: up, downColor: dn }, 0);
    else if (t === 'hollow') s = ch.addSeries(L.CandlestickSeries, { upColor: 'rgba(0,0,0,0)', downColor: dn, borderVisible: true, borderUpColor: up, borderDownColor: dn, wickUpColor: up, wickDownColor: dn }, 0);
    else s = ch.addSeries(L.CandlestickSeries, { upColor: up, downColor: dn, borderVisible: false, wickUpColor: up, wickDownColor: dn }, 0);
    c.api.candles = s; c.markers = null; c.pricePane = 0; c.xLines = {};   // a new main series starts in pane 0; the layout moves it
    applyChartCfg(c);
    c.fillPrim = CTYPE.fillPrimitive(function () { var st = typeState(c); st.fills = c.fills || []; st.boxes = c.fillBoxes || []; return st; });
    if (s.attachPrimitive) s.attachPrimitive(c.fillPrim);
    c.draw.prim = DRAW.primitive(function () { return drawState(c); });
    if (s.attachPrimitive) s.attachPrimitive(c.draw.prim);
    c.typePrim = null;
    if (CTYPE.DRAWN[t]) { c.typePrim = CTYPE.primitive(function () { return typeState(c); }); if (s.attachPrimitive) s.attachPrimitive(c.typePrim); }
  }
  /* What the chart-type layer needs to paint: the shown bars, their screen positions and the type's extra data. */
  function typeState(c) {
    var ts = c.api.chart.timeScale(), bars = c.shown || [], vr = null;
    try { vr = ts.getVisibleLogicalRange(); } catch (e) { vr = null; }
    var x0 = ts.logicalToCoordinate(0), x1 = ts.logicalToCoordinate(1);
    return { type: chartType(), bars: bars, data: c.typeData || {}, spacing: x0 != null && x1 != null ? x1 - x0 : 6,
      from: vr ? Math.floor(vr.from) : 0, to: vr ? Math.ceil(vr.to) : bars.length - 1,
      xOf: function (i) { return ts.logicalToCoordinate(i); }, yOf: function (p) { return c.api.candles.priceToCoordinate(p); },
      indexOf: function (t) {
        var lo = 0, hi = bars.length - 1;
        if (hi < 0) return null;
        if (t < bars[0].time) return 0;
        while (lo < hi) { var mid = (lo + hi + 1) >> 1; if (bars[mid].time <= t) lo = mid; else hi = mid - 1; }
        return lo;
      } };
  }
  function refreshTypeData(c, bars) {
    var t = chartType();
    c.shown = bars;
    if (!CTYPE.DRAWN[t]) { c.typeData = null; return; }
    var d = { box: c.ctBox || 1 };
    if (t === 'footprint') d.fp = CTYPE.footprint(bars, tickList(c.key), CTYPE.niceStep(CTYPE.autoBox(bars) / 3));
    if (t === 'tpo' || t === 'svp') {
      var m1 = viewM1(c), row = CTYPE.niceStep(CTYPE.autoBox(m1) / 2), r = c.relInfo || {}, vb = {};
      if (r.fut && keyOf(r.fut) !== c.key) seriesOf(c, r.fut).forEach(function (x) { vb[x.time] = x.volume; });
      d.profiles = t === 'tpo' ? CTYPE.tpo(m1, row, c.inst.exch === 'MCX' ? 540 : 555, 30) : CTYPE.sessionProfiles(m1, row, vb);
    }
    c.typeData = d;
    if (c.typePrim) c.typePrim.update();
  }
  function baselineOf(bars) {
    var lastDay = dayOf(bars[bars.length - 1].time);
    for (var i = bars.length - 1; i >= 0; i--) if (dayOf(bars[i].time) !== lastDay) return bars[i].close;
    return bars[0].open;
  }
  function columnsBase(bars) { var lo = Infinity, hi = -Infinity; bars.forEach(function (b) { lo = Math.min(lo, b.low); hi = Math.max(hi, b.high); }); return lo - (hi - lo) * 0.05; }
  var VALUE_TYPES = { line: 1, linemarkers: 1, step: 1, area: 1, baseline: 1, kagi: 1, columns: 1 };
  function valuePoint(t, b, prev) {
    var p = { time: CD.toChartTime(b.time), value: b.close };
    if (t === 'kagi') p.color = b.yang ? '#26A69A' : '#EF5350';
    if (t === 'columns') p.color = prev && b.close < prev.close ? 'rgba(255,107,94,0.7)' : 'rgba(56,211,159,0.7)';
    return p;
  }
  function setChartType(t) {
    LS.setItem('cd_ctype', t);
    var c = S.chart;
    if (c && c.api) { var old = c.api.candles; makeMain(c); try { c.api.chart.removeSeries(old); } catch (e) { /* gone */ } c.priceLines = []; redraw(c, true); }
    renderToolBar();
  }
  function heikin(bars) {
    var out = [];
    bars.forEach(function (b, i) {
      var cl = (b.open + b.high + b.low + b.close) / 4, op = i ? (out[i - 1].open + out[i - 1].close) / 2 : (b.open + b.close) / 2;
      out.push({ time: b.time, open: op, high: Math.max(b.high, op, cl), low: Math.min(b.low, op, cl), close: cl });
    });
    return out;
  }
  function mainPoints(c, bars) {
    var t = chartType();
    if (t === 'baseline' && bars.length) { try { c.api.candles.applyOptions({ baseValue: { type: 'price', price: baselineOf(bars) } }); } catch (e) { /* older API */ } }
    if (t === 'columns' && bars.length) { try { c.api.candles.applyOptions({ base: columnsBase(bars) }); } catch (e) { /* older API */ } }
    if (VALUE_TYPES[t]) return bars.map(function (b, i) { return valuePoint(t, b, bars[i - 1]); });
    if (t === 'ha') { c.ha = heikin(bars); return c.ha.map(toSeries); }
    return bars.map(toSeries);
  }
  function mainPoint(c, bar, i, bars) {
    var t = chartType();
    if (VALUE_TYPES[t]) return valuePoint(t, bar, bars && i > 0 ? bars[i - 1] : null);
    if (t !== 'ha') return toSeries(bar);
    var ha = c.ha || (c.ha = []), same = ha.length && ha[ha.length - 1].time === bar.time, prev = same ? ha[ha.length - 2] : ha[ha.length - 1];
    var cl = (bar.open + bar.high + bar.low + bar.close) / 4, op = prev ? (prev.open + prev.close) / 2 : (bar.open + bar.close) / 2;
    var h = { time: bar.time, open: op, high: Math.max(bar.high, op, cl), low: Math.min(bar.low, op, cl), close: cl };
    if (same) ha[ha.length - 1] = h; else ha.push(h);
    return toSeries(h);
  }

  /* ---------- drawing tools ---------- */
  function loadDrawings(k) { try { return JSON.parse(LS.getItem('cd_draw:' + k) || '[]').map(DRAW.normalize); } catch (e) { return []; } }
  function saveDrawings(c) {
    c.draw.list = c.draw.list.map(DRAW.normalize);
    var h = c.draw.hist, now = JSON.stringify(c.draw.list);
    if (h && now !== h.last) { h.past.push(h.last); if (h.past.length > 100) h.past.shift(); h.future = []; h.last = now; }   // every saved change can be undone
    LS.setItem('cd_draw:' + c.key, now);
    histButtons(c);
  }
  function drawInit(key) {
    var list = loadDrawings(key);
    return { list: list, sel: null, tool: null, pending: null, prim: null, panePrims: {}, hist: { past: [], future: [], last: JSON.stringify(list.map(DRAW.normalize)) } };
  }
  /* Line icons in TradingView's style (24 px grid, 1.7 px stroke, colour from the text). */
  var ICONS = {
    claude: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
    trade: '<path d="M7 4v16M4 7l3-3 3 3M17 20V4M14 17l3 3 3-3"/>',
    options: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M12 9v11"/>',
    ind: '<path d="M4 18c3 0 3-12 7-12M7 11h5"/><path d="M14 10l6 8M20 10l-6 8"/>',
    draw: '<path d="M4 20l4-1L19 8a2.1 2.1 0 0 0-3-3L5 16z"/><path d="M14 7l3 3"/>',
    type: '<path d="M7 4v3M7 17v3M17 3v4M17 15v5"/><rect x="5" y="7" width="4" height="10" rx="1"/><rect x="15" y="7" width="4" height="8" rx="1"/>',
    replay: '<path d="M4 12a8 8 0 1 0 2.3-5.7M4 4v4h4"/><path d="M10.5 9.5v5l4-2.5z"/>',
    alert: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
    export: '<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19h14"/>',
    bot: '<rect x="5" y="8" width="14" height="11" rx="3"/><path d="M12 8V4M9 13h.01M15 13h.01M9.5 16.5h5"/>',
    layout: '<rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="4" width="7" height="7" rx="1"/><rect x="4" y="13" width="7" height="7" rx="1"/><rect x="13" y="13" width="7" height="7" rx="1"/>',
    start: '<path d="M6 5v14M18 6l-8 6 8 6z"/>', end: '<path d="M18 5v14M6 6l8 6-8 6z"/>',
    pine: '<path d="M9 7l-5 5 5 5M15 7l5 5-5 5"/>',
    chartcfg: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/>',
    trend: '<path d="M5 19L19 5"/><circle cx="5" cy="19" r="1.8"/><circle cx="19" cy="5" r="1.8"/>',
    ray: '<path d="M5 19L21 3"/><circle cx="5" cy="19" r="1.8"/><circle cx="12" cy="12" r="1.8"/>',
    extended: '<path d="M2 22L22 2"/><circle cx="8" cy="16" r="1.8"/><circle cx="16" cy="8" r="1.8"/>',
    hline: '<path d="M3 12h18"/><circle cx="12" cy="12" r="1.8"/>', hray: '<path d="M8 12h13"/><circle cx="8" cy="12" r="1.8"/>',
    vline: '<path d="M12 3v18"/><circle cx="12" cy="12" r="1.8"/>', crossline: '<path d="M12 3v18M3 12h18"/>',
    rect: '<rect x="4" y="6" width="16" height="12" rx="1"/>', circle: '<circle cx="12" cy="12" r="8"/>', ellipse: '<ellipse cx="12" cy="12" rx="9" ry="6"/>',
    triangle: '<path d="M12 4l9 16H3z"/>', arrow: '<path d="M5 19L19 5M11 5h8v8"/>', text: '<path d="M5 6V4h14v2M12 4v16M9 20h6"/>',
    fib: '<path d="M3 5h18M3 10h18M3 14h18M3 19h18"/><path d="M5 19L19 5" stroke-dasharray="2 2"/>',
    parallel: '<path d="M3 15L15 3M9 21L21 9"/>', pitchfork: '<path d="M4 20l6-6M10 14l10-4M10 14l4 6M10 14l10 0"/>',
    longpos: '<rect x="4" y="5" width="16" height="7" rx="1"/><rect x="4" y="12" width="16" height="7" rx="1" stroke-dasharray="2 2"/>',
    shortpos: '<rect x="4" y="5" width="16" height="7" rx="1" stroke-dasharray="2 2"/><rect x="4" y="12" width="16" height="7" rx="1"/>',
    tools: '<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><path d="M17 14v6M14 17h6"/>',
    magnet: '<path d="M6 4v8a6 6 0 0 0 12 0V4h-4v8a2 2 0 0 1-4 0V4z"/><path d="M6 8h4M14 8h4"/>',
    keep: '<path d="M4 20l4-1L17 10l-3-3-9 9z"/><path d="M17 3v6M14 6h6"/>',
    lockall: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    hideall: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    clear: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
    done: '<path d="M5 12.5l4.5 4.5L19 7"/>',
    more: '<circle cx="5" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.6" fill="currentColor" stroke="none"/>',
    quant: '<path d="M12 2v4M12 18v4M4.9 4.9l2.8 2.8M16.3 16.3l2.8 2.8M2 12h4M18 12h4M4.9 19.1l2.8-2.8M16.3 7.7l2.8-2.8"/><circle cx="12" cy="12" r="3"/>'
  };
  function ic(name) { return ICONS[name] ? '<svg class="i" viewBox="0 0 24 24" aria-hidden="true">' + ICONS[name] + '</svg>' : ''; }
  var HIST_SVG = {   // curved arrows, as TradingView shows them
    undo: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>',
    redo: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M15 14l5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/></svg>'
  };
  function histBtns() { return '<button type="button" class="hist" data-hist="undo" aria-label="Undo" title="Undo">' + HIST_SVG.undo + '</button><button type="button" class="hist" data-hist="redo" aria-label="Redo" title="Redo">' + HIST_SVG.redo + '</button>'; }
  function histButtons(c) {   // greys out Undo or Redo when there is nothing to take back or put back
    var h = c && c.draw && c.draw.hist;
    document.querySelectorAll('[data-hist="undo"]').forEach(function (b) { b.disabled = !(h && h.past.length); });
    document.querySelectorAll('[data-hist="redo"]').forEach(function (b) { b.disabled = !(h && h.future.length); });
  }
  function drawStep(c, dir) {   // dir -1 undoes the last drawing change, +1 redoes it
    var h = c.draw.hist;
    if (!h) return;
    var from = dir < 0 ? h.past : h.future, to = dir < 0 ? h.future : h.past;
    if (!from.length) return;
    to.push(h.last); h.last = from.pop();
    c.draw.list = JSON.parse(h.last); c.draw.sel = null; c.draw.pending = null;
    LS.setItem('cd_draw:' + c.key, h.last);
    refreshDrawings(c);
  }
  function drawId(c) { var id = Date.now(); c.draw.list.forEach(function (x) { if (x.id >= id) id = x.id + 1; }); return id; }   // never shared, even within one millisecond
  function drawMagnet() { return LS.getItem('cd_drawmag') === '1'; }
  function drawKeep() { return LS.getItem('cd_drawkeep') === '1'; }
  function drawRecent() { try { return JSON.parse(LS.getItem('cd_drawrecent') || '[]'); } catch (e) { return []; } }
  function drawRecentAdd(k) { var r = drawRecent().filter(function (x) { return x !== k; }); r.unshift(k); LS.setItem('cd_drawrecent', JSON.stringify(r.slice(0, 6))); }
  /* The magnet: a point near the bar's open, high, low or close snaps to it. */
  function drawSnap(c, pt, key) {
    if (key || !drawMagnet() || !pt || !c.api || !c.api.candles) return pt;   // lower panes have no candles to snap to
    var bars = barsFor(c), b = null, bt = Infinity, y0 = c.api.candles.priceToCoordinate(pt.p), best = null, bd = Infinity;
    bars.forEach(function (x) { var dd = Math.abs(x.time - pt.t); if (dd < bt) { bt = dd; b = x; } });
    if (!b || y0 == null) return pt;
    [b.open, b.high, b.low, b.close].forEach(function (v) { var y = c.api.candles.priceToCoordinate(v); if (y != null && Math.abs(y - y0) < bd) { bd = Math.abs(y - y0); best = v; } });
    return best != null && bd < 40 ? { t: b.time, p: best } : pt;
  }
  /* The series a drawing's price is read from: the candles for price drawings, or any series in the lower pane it was drawn on. */
  function anchorFor(c, key) {
    if (!key || key === 'price') return c.api ? c.api.candles : null;
    var idx = c.paneLayout ? PANES.index(c.paneLayout, key) : -1;
    if (idx < 0 || !c.layerPane) return null;
    var id = Object.keys(c.layers || {}).filter(function (k) { return c.layerPane[k] === idx && c.layers[k]; })[0];
    return id ? c.layers[id] : null;
  }
  /* The pane (its first item) under a tap at height y, or null for the price pane. */
  function paneKeyAt(c, y) {
    if (!c.api || !c.paneLayout) return null;
    var panes = []; try { panes = c.api.chart.panes(); } catch (e) { return null; }
    var i = DRAW.paneAt(panes.map(function (p) { return p.getHeight ? p.getHeight() : 0; }), y), key = i < 0 ? null : (c.paneLayout.panes[i] || [])[0] || null;
    return key && key !== 'price' ? key : null;
  }
  function updateDrawPrims(c) { if (c.draw.prim) c.draw.prim.update(); syncPanePrims(c); }
  /* A drawing layer on each lower pane that has drawings, attached to a series in that pane. */
  function syncPanePrims(c) {
    var keys = {};
    c.draw.list.forEach(function (d) { if (d.pane) keys[d.pane] = 1; });
    if (c.draw.pending && c.draw.pending.key) keys[c.draw.pending.key] = 1;
    c.draw.panePrims = c.draw.panePrims || {};
    Object.keys(keys).forEach(function (k) {
      var ser = anchorFor(c, k), have = c.draw.panePrims[k];
      if (!ser) return;
      if (!have || have.series !== ser) {
        if (have) { try { have.series.detachPrimitive(have.prim); } catch (e) { /* the old series is gone */ } }
        var pr = DRAW.primitive(function () { return drawState(c, k); });
        try { ser.attachPrimitive(pr); } catch (e) { return; }
        have = c.draw.panePrims[k] = { prim: pr, series: ser };
      }
      have.prim.update();
    });
    Object.keys(c.draw.panePrims).forEach(function (k) { if (!keys[k] && c.draw.panePrims[k]) c.draw.panePrims[k].prim.update(); });
  }
  function toXY(c, pt, key) {
    if (!c.api || !c.times.length) return null;
    var ser = anchorFor(c, key); if (!ser) return null;
    var x = c.api.chart.timeScale().logicalToCoordinate(DRAW.timeToLogical(c.times, c.tf * 60, pt.t)), y = ser.priceToCoordinate(pt.p);
    return x == null || y == null ? null : { x: x, y: y };
  }
  function fromXY(c, x, y, key) {
    if (!c.api || !c.times.length) return null;
    var ser = anchorFor(c, key); if (!ser) return null;
    var l = c.api.chart.timeScale().coordinateToLogical(x), p = ser.coordinateToPrice(y);
    return l == null || p == null ? null : { t: DRAW.logicalToTime(c.times, c.tf * 60, l), p: p };
  }
  function drawState(c, key) {   // the price layer (no key) or one lower pane's layer: only the drawings that belong to it
    key = key || null;
    var p = c.draw.pending, pend = p && (p.key || null) === key ? Object.assign({}, p, { pts: p.pts.concat(p.hover ? [p.hover] : []) }) : null;
    if (c.draw.barsN !== c.times.length) { c.draw.bars = barsFor(c); c.draw.barsN = c.times.length; }   // for regression, anchored VWAP and volume profile
    return { list: c.draw.list.filter(function (d) { return (d.pane || null) === key; }), script: key ? [] : (c.pineDrawList || []), sel: c.draw.sel, pending: pend, bars: c.draw.bars || [], tfSec: c.ticks && c.tickSecs ? c.ticks : c.tf * 60,
      xy: function (pt) { return toXY(c, pt, key); }, fmt: fmt };
  }
  function selectedDrawing(c) { return c.draw.list.filter(function (d) { return d.id === c.draw.sel; })[0] || null; }
  function lockChart(c) {
    var lock = !!(c.draw.tool || c.draw.sel != null || c.pickReplay || c.dragTrade);
    try { c.api.chart.applyOptions({ handleScroll: !lock, handleScale: !lock }); } catch (e) { /* not ready */ }
    $('chartWrap').style.touchAction = lock ? 'none' : '';
  }
  function refreshDrawings(c) { if (c.draw.prim) updateDrawPrims(c); if (c.api) lockChart(c); renderDrawBar(); histButtons(c); }
  function onChartTap(c, x, y) {
    var pk = paneKeyAt(c, y), pt = fromXY(c, x, y, (c.draw.pending && c.draw.pending.key) || pk || undefined);
    if (c.pickReplay) { c.pickReplay = false; lockChart(c); if (pt) startReplay(c, pt.t); else hint(''); return; }
    if (c.draw.tool) {
      if (!pt) return;
      var need = DRAW.points(c.draw.tool), pend = c.draw.pending || { type: c.draw.tool, pts: [], key: pk || null };
      pend.pts.push(drawSnap(c, pt, pend.key)); pend.hover = null;
      if (pend.pts.length >= need) {   // the last point places the drawing
        var d = DRAW.normalize({ id: drawId(c), type: pend.type, pts: pend.pts, color: c.draw.lastColor || DRAW.COLORS[0], width: 1.5, pane: pend.key || undefined });
        c.draw.list.push(d); c.draw.pending = null; c.draw.sel = d.id;
        if (!drawKeep()) c.draw.tool = null;
        saveDrawings(c);
        if (/^(text|note|callout)$/.test(d.type)) openSheet('drawtext');
      } else c.draw.pending = pend;
      refreshDrawings(c); return;
    }
    var w = $('chart').clientWidth, h = $('chart').clientHeight, found = null;
    for (var i = c.draw.list.length - 1; i >= 0 && !found; i--) { var dh = c.draw.list[i]; if (DRAW.hit(dh, { x: x, y: y }, function (q) { return toXY(c, q, dh.pane); }, w, h)) found = dh; }
    if (!found && c.draw.sel == null) return;
    c.draw.sel = found ? found.id : null;
    if (found && S.mode !== 'draw') setMode('draw', true);
    refreshDrawings(c);
  }
  /* ---------- price scale menu (TradingView's: hold the price scale) ---------- */
  function mainScale(c) { try { return c.api.candles.priceScale(); } catch (e) { return null; } }
  function scaleWidth(c) { var ps = mainScale(c), w = 0; try { w = ps.width(); } catch (e) { w = 0; } return w > 0 ? w : 60; }
  function onPriceScale(c, x) { var w = $('chart').clientWidth, sw = scaleWidth(c); return chartCfg().side === 'Left' ? x <= sw : x >= w - sw; }
  function pricePaneH(c) { try { return c.api.chart.panes()[0].getHeight(); } catch (e) { return 0; } }
  function barSpacing(c) { try { return c.api.chart.timeScale().options().barSpacing; } catch (e) { return 0; } }
  function scaleRange(c) { var ps = mainScale(c); try { return ps.getVisibleRange(); } catch (e) { return null; } }
  function curRatio(c) { return CHARTCFG.barRatio(scaleRange(c), pricePaneH(c), barSpacing(c)); }
  function autoOn(c) { var ps = mainScale(c); try { return ps.options().autoScale !== false; } catch (e) { return true; } }
  /* With the ratio locked, the price range follows the zoom: the same price per bar width, centred where it was. */
  function applyRatioLock(c) {
    if (!S.lockRatio || !c || !c.api) return;
    var r = scaleRange(c), h = pricePaneH(c), bs = barSpacing(c), ps = mainScale(c);
    if (!r || !(h > 0) || !(bs > 0) || !ps) return;
    var nr = CHARTCFG.ratioRange(S.lockRatio, h, bs, (r.from + r.to) / 2);
    try { if (ps.options().autoScale !== false) ps.setAutoScale(false); } catch (e) { /* older library */ }   // auto scaling would undo the lock
    if (Math.abs(nr.from - r.from) + Math.abs(nr.to - r.to) < Math.abs(r.to - r.from) * 1e-6) return;
    try { ps.setVisibleRange(nr); } catch (e) { /* older library */ }
  }
  function setCfg(patch) { LS.setItem('cd_chartcfg', JSON.stringify(CHARTCFG.clean(Object.assign(chartCfg(), patch)))); chartCfgChanged(); }
  function psAct(a) {
    var c = S.chart, cfg = chartCfg(), ps = c && mainScale(c);
    if (a === 'reset') { setCfg({ lockRatio: false }); try { ps.setAutoScale(true); } catch (e) { /* older library */ } }
    else if (a === 'auto') { var on = !autoOn(c); if (on) setCfg({ lockRatio: false }); try { ps.setAutoScale(on); } catch (e) { /* older library */ } }
    else if (a === 'lock') { if (cfg.lockRatio) setCfg({ lockRatio: false }); else setCfg({ lockRatio: true, ratio: (c && curRatio(c)) || cfg.ratio }); }
    else if (a === 'labels' || a === 'lines' || a === 'back') { openSheet(a === 'back' ? 'pscale' : 'ps' + a); return; }
    else if (/^mode:/.test(a)) setCfg({ scaleMode: a.slice(5) });
    else if (a === 'side') setCfg({ side: cfg.side === 'Left' ? 'Right' : 'Left' });
    else if (a === 'plusBtn' || a === 'priceOnly' || a === 'invert' || /^(lastLabel|symLabel|indLabels|countdown|lastLine|prevLine|hlLines|baLines)$/.test(a)) { var pt = {}; pt[a] = !cfg[a]; setCfg(pt); }
    renderSheet();
  }
  function psRow(act, text, on, extra) {
    return '<button type="button" class="psrow" data-ps="' + act + '"><span class="pk">' + (on === true ? '✓' : on === 'reset' ? '↺' : '') + '</span><span>' + esc(text) + '</span>' + (extra ? '<span class="pv">' + esc(extra) + '</span>' : '') + '</button>';
  }
  function pscaleHtml(k) {
    var c = S.chart, cfg = chartCfg(), sep = '<div class="pssep"></div>';
    if (k === 'pslabels') return psRow('back', '‹ Price scale') + sep + psRow('lastLabel', 'Symbol last price label', cfg.lastLabel) + psRow('symLabel', 'Symbol name label', cfg.symLabel) +
      psRow('indLabels', 'Indicator value labels', cfg.indLabels) + psRow('countdown', 'Countdown to bar close', cfg.countdown);
    if (k === 'pslines') return psRow('back', '‹ Price scale') + sep + psRow('lastLine', 'Symbol last price line', cfg.lastLine) + psRow('prevLine', 'Previous day close line', cfg.prevLine) +
      psRow('hlLines', 'Today’s high and low lines', cfg.hlLines) + psRow('baLines', 'Bid and ask lines', cfg.baLines);
    var ratio = cfg.lockRatio ? cfg.ratio : c && curRatio(c);
    return psRow('reset', 'Reset price scale', 'reset') + sep +
      psRow('auto', 'Auto (fits data to screen)', !cfg.lockRatio && (!c || autoOn(c))) + psRow('lock', 'Lock price to bar ratio', cfg.lockRatio, ratio ? String(+(+ratio).toPrecision(5)) : '') +
      psRow('priceOnly', 'Scale price chart only', cfg.priceOnly) + psRow('invert', 'Invert scale', cfg.invert) + sep +
      [['Regular', 'Regular'], ['Percent', 'Percent'], ['Indexed to 100', 'Indexed to 100'], ['Log', 'Logarithmic']].map(function (m) { return psRow('mode:' + m[0], m[1], cfg.scaleMode === m[0]); }).join('') + sep +
      psRow('side', cfg.side === 'Left' ? 'Move scale to right' : 'Move scale to left') + sep +
      psRow('labels', 'Labels', null, '›') + psRow('lines', 'Lines', null, '›') + psRow('plusBtn', 'Plus button', cfg.plusBtn);
  }
  /* The plus button: on the price scale at the crosshair's price; tap for an alert or a line there. */
  function plusMove(c, p) {
    var el = $('pxPlus'); if (!el) return;
    if (!chartCfg().plusBtn || !p || !p.point || (p.paneIndex != null && p.paneIndex !== 0) || !c.api.candles) { el.hidden = true; return; }
    var px = null; try { px = c.api.candles.coordinateToPrice(p.point.y); } catch (e) { px = null; }
    if (px == null || !isFinite(px)) { el.hidden = true; return; }
    var w = $('chart').clientWidth, sw = scaleWidth(c), left = chartCfg().side === 'Left';
    el.style.left = (left ? sw + 2 : w - sw - 26) + 'px'; el.style.top = Math.max(0, p.point.y - 12) + 'px';
    el.hidden = false; S.plusPx = PAPER.roundTick(px, c.inst.tick || 0.05);
  }
  function plusAct(a) {
    var c = S.chart, px = S.plusPx;
    if (!c || !(px > 0)) { closeSheet(); return; }
    if (a === 'alert') addAlert({ kind: 'price', op: 'cross', price: px }, c.inst);
    if (a === 'hline') {
      var d = DRAW.normalize({ id: drawId(c), type: 'hline', pts: [{ t: (c.times && c.times[c.times.length - 1]) || Math.floor(Date.now() / 1000), p: px }], color: c.draw.lastColor || DRAW.COLORS[0], width: 1.5 });
      c.draw.list.push(d); saveDrawings(c); refreshDrawings(c);
    }
    if (a === 'copy') copyText(String(px));
    closeSheet(); flash(a === 'alert' ? 'Alert added at ' + fmt(px) + '.' : a === 'hline' ? 'Horizontal line at ' + fmt(px) + '.' : 'Copied ' + fmt(px) + '.');
  }
  function chartPointer() {
    var wrap = $('chartWrap'), ptr = null;
    if ($('pxPlus')) $('pxPlus').addEventListener('click', function () { if (S.chart && S.plusPx > 0) openSheet('plus'); });
    function pos(e) { var r = $('chart').getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
    wrap.addEventListener('pointerdown', function (e) {
      var c = S.chart;
      if (e.target && e.target.closest && e.target.closest('#drawBar, #pxPlus')) { ptr = null; return; }   // the drawing rail sits over the chart: its taps are not chart taps
      if (!c || !c.api) return;
      var p = pos(e), d = selectedDrawing(c);
      ptr = { x0: p.x, y0: p.y, t0: Date.now(), moved: false, drag: null };
      if (onPriceScale(c, p.x)) {   // hold on the price scale: its menu, as in TradingView
        var me = ptr;
        setTimeout(function () { if (ptr === me && !me.moved) { me.long = true; openSheet('pscale'); } }, 550);
      }
      if (!c.draw.tool && !c.pickReplay && c.draw.sel == null) {
        var hitLine = tradeLineAt(c, p.y);
        if (hitLine) { ptr.trade = { spec: hitLine, price: hitLine.price }; c.dragTrade = true; lockChart(c); return; }
      }
      if (d && !c.draw.tool) {
        var xyf = function (q) { return toXY(c, q, d.pane); };
        var part = DRAW.hitHandle(d, p, xyf) || (DRAW.hit(d, p, xyf, $('chart').clientWidth, $('chart').clientHeight) ? 'body' : null);
        if (part) ptr.drag = { part: part, start: fromXY(c, p.x, p.y, d.pane), orig: JSON.parse(JSON.stringify(d)) };
      }
    }, true);
    wrap.addEventListener('pointermove', function (e) {
      var c = S.chart;
      if (!ptr || !c || !c.api) return;
      var p = pos(e);
      if (Math.hypot(p.x - ptr.x0, p.y - ptr.y0) > 8) ptr.moved = true;
      if (!ptr.moved) return;
      if (ptr.trade) {
        var sp = ptr.trade.spec, raw = c.api.candles.coordinateToPrice(p.y);
        if (sp.kind === 'pos' || sp.kind === 'opos' || sp.kind === 'rpos' || sp.kind === 'ropos' || raw == null) return;
        ptr.trade.price = PAPER.roundTick(raw, c.inst.tick || 0.05);
        try { sp.line.applyOptions({ price: ptr.trade.price, title: LINE_NAMES_T[sp.kind] + ' ' + fmt(ptr.trade.price) }); } catch (e2) { /* gone */ }
        hint('Release to move the ' + LINE_NAMES_T[sp.kind].toLowerCase() + ' to ' + fmt(ptr.trade.price) + '.');
        return;
      }
      var sd = selectedDrawing(c), mk = ptr && ptr.drag && sd ? sd.pane : (c.draw.pending ? c.draw.pending.key : null), now = fromXY(c, p.x, p.y, mk || undefined);
      if (!now) return;
      if (ptr.drag && ptr.drag.start) {
        var d = selectedDrawing(c), o = ptr.drag.orig;
        if (!d) return;
        if (d.locked) return;
        if (ptr.drag.part === 'body') {
          var dt = now.t - ptr.drag.start.t, dp = now.p - ptr.drag.start.p;
          d.pts = (o.pts || [o.a, o.b].filter(Boolean)).map(function (q) { return { t: q.t + dt, p: q.p + dp }; });
        } else d.pts[+String(ptr.drag.part).slice(1)] = drawSnap(c, now, d.pane);
        d.a = d.pts[0]; if (d.pts[1]) d.b = d.pts[1];
        updateDrawPrims(c);
      } else if (c.draw.pending) { c.draw.pending.hover = drawSnap(c, now, c.draw.pending.key); updateDrawPrims(c); }
    }, true);
    wrap.addEventListener('pointerup', function (e) {
      var c = S.chart, was = ptr;
      ptr = null;
      if (!was || !c || !c.api) return;
      var p = pos(e);
      if (was.trade) {
        c.dragTrade = false; lockChart(c); hint('');
        var wk = was.trade.spec.kind;
        if (was.trade.spec.real) {   // a real position, order or watched level
          if (was.moved && wk !== 'rpos' && wk !== 'ropos') realMove(c, was.trade.spec, was.trade.price);
          else if (!was.moved) { S.rline = was.trade.spec; openSheet('rline'); }
          return;
        }
        if (was.moved && wk !== 'pos' && wk !== 'opos') commitTradeMove(c, was.trade.spec, was.trade.price);
        else if (!was.moved && (wk === 'opos' || wk === 'ssl' || wk === 'stp')) { S.spotKey = was.trade.spec.key; openSheet('spotlv'); }
        else if (!was.moved) { S.tline = was.trade.spec; openSheet('tline'); }
        return;
      }
      if (was.long) return;
      if (was.drag && was.moved) { saveDrawings(c); return; }
      if (!was.moved && Date.now() - was.t0 < 700) onChartTap(c, p.x, p.y);
      else if (c.draw.pending && was.moved) onChartTap(c, p.x, p.y);
    }, true);
    wrap.addEventListener('pointercancel', function () { ptr = null; }, true);
  }

  /* ---------- toolbar, draw bar, panels ---------- */
  function hint(t) { $('hint').textContent = t || ''; $('hint').hidden = !t; }
  function renderToolBar() {
    $('toolBar').innerHTML = histBtns() + [['quant', 'Quant'], ['trade', 'Trade'], ['ind', 'Indicators'], ['draw', 'Draw'], ['options', 'Options'], ['replay', 'Replay'], ['more', 'More']]
      .map(function (x) { return '<button type="button" data-tool="' + x[0] + '">' + ic(x[0]) + '<span class="lbl">' + x[1] + '</span></button>'; }).join('');
    histButtons(S.chart);
  }
  function moreToolsHtml() {
    var ct = CTYPES.filter(function (x) { return x[0] === chartType(); })[0];
    var list = [['alert', 'Alerts'], ['bot', botBtnText(1)], ['type', ct[1]], ['layout', 'Layout ' + (LAYOUT.extra(layoutGet().kind) + 1)],
      ['pine', 'Pine scripts'], ['claude', 'Claude'], ['export', 'Export CSV'], ['start', 'Jump to start'], ['end', 'Jump to latest'], ['chartcfg', 'Chart settings']];
    return '<div class="moregrid">' + list.map(function (x) {
      var on = x[0] === 'bot' && x[1] !== 'Bot off';
      return '<button type="button" data-mtool="' + x[0] + '"' + (x[0] === 'bot' ? ' id="botBtn1"' : '') + (on ? ' class="on"' : '') + '>' + ic(x[0]) + '<span class="lbl">' + esc(x[1]) + '</span></button>';
    }).join('') + '</div>';
  }
  function setMode(m, keepSel) {
    var c = S.chart;
    S.mode = m;
    $('toolBar').hidden = !!m && m !== 'draw'; $('drawBar').hidden = m !== 'draw';   // drawing keeps the toolbar: the rail sits on the chart
    $('replayBar').hidden = m !== 'replay';
    document.body.classList.toggle('m-draw', m === 'draw');
    var dbtn = document.querySelector('#toolBar [data-tool="draw"]'); if (dbtn) dbtn.classList.toggle('on', m === 'draw');
    if (c && m !== 'draw') { c.draw.tool = null; c.draw.pending = null; c.draw.sel = null; if (c.api) refreshDrawings(c); }
    if (c && m === 'draw' && !keepSel) c.draw.sel = null;
    if (m === 'draw') renderDrawBar();
    if (m !== 'draw' && m !== 'replay' && !(c && c.pickReplay)) hint('');
  }
  window.__cdDraw = function () { var c = S.chart; return c ? { sel: c.draw.sel, tool: c.draw.tool, mode: S.mode, list: c.draw.list.map(function (d) { return [d.type, d.id, d.width, !!d.locked]; }) } : null; };   // for the app's own tests
  var DRAW_QUICK = ['trend', 'ray', 'hline', 'vline', 'rect', 'fib'];
  var DRAW_FILL = { rect: 1, circle: 1, ellipse: 1, triangle: 1 };
  function renderDrawBar() {
    var c = S.chart;
    if (!c || S.mode !== 'draw') return;
    var d = selectedDrawing(c), props = '', b = function (act, label, on) { return '<button type="button" data-da="' + act + '"' + (on ? ' class="on"' : '') + '>' + label + '</button>'; },
      r = function (act, label, cls) { return '<button type="button" data-da="' + act + '" title="' + esc(label) + '" aria-label="' + esc(label) + '"' + (cls ? ' class="' + cls + '"' : '') + '>' + ic(act) + '</button>'; },
      abbr = function (name) { return esc(name.split(/[\s()/-]+/).filter(Boolean).slice(0, 2).map(function (w) { return w[0].toUpperCase(); }).join('')); };
    if (d) {
      props = b('color', 'Colour') + b('width', 'Width ' + (d.width || 1.5)) + b('style', (d.style || 'solid').replace(/^./, function (x) { return x.toUpperCase(); })) +
        (DRAW_FILL[d.type] ? b('fill', 'Fill ' + (d.fill === false ? 'off' : 'on')) : '') + b('text', 'Text') + (d.type === 'trend' ? b('extend', 'Extend ' + (d.extend || 'none')) : '') +
        b('lock', d.locked ? 'Unlock' : 'Lock', d.locked) + b('clone', 'Clone') + b('hide', 'Hide') +
        (d.type === 'hline' ? b('alert', 'Alert at line') : '') + b('delete', 'Delete');
    }
    var quick = DRAW_QUICK.concat(drawRecent().filter(function (k) { return DRAW_QUICK.indexOf(k) < 0 && DRAW.tool(k); })).slice(0, 9);
    if (c.draw.tool && quick.indexOf(c.draw.tool) < 0) quick.push(c.draw.tool);
    var rail = r('tools', 'All tools') + '<span class="sep"></span>' + quick.map(function (k) {
      var name = DRAW.tool(k)[1];
      return '<button type="button" data-dt="' + k + '" title="' + esc(name) + '" aria-label="' + esc(name) + '"' + (c.draw.tool === k ? ' class="on"' : '') + '>' + (ic(k) || abbr(name)) + '</button>';
    }).join('') + '<span class="sep"></span>' + r('magnet', 'Magnet', drawMagnet() ? 'on' : '') + r('keep', 'Keep drawing', drawKeep() ? 'on' : '');
    if (c.draw.list.length) rail += r('lockall', c.draw.list.every(function (x) { return x.locked; }) ? 'Unlock all' : 'Lock all', c.draw.list.every(function (x) { return x.locked; }) ? 'on' : '') +
      r('hideall', c.draw.list.some(function (x) { return !x.hidden; }) ? 'Hide all' : 'Show all', c.draw.list.some(function (x) { return !x.hidden; }) ? '' : 'on') +
      r('clear', c.draw.clearArmed ? 'Tap again to clear' : 'Clear all', c.draw.clearArmed ? 'armed' : '');
    $('drawBar').innerHTML = '<div class="rail">' + histBtns() + '<span class="sep"></span>' + rail + '<span class="sep"></span>' + r('done', 'Done') + '</div>' + (props ? '<div class="props">' + props + '</div>' : '');
    histButtons(c);
    var need = c.draw.tool ? DRAW.points(c.draw.tool) : 0, have = c.draw.pending ? c.draw.pending.pts.length : 0;
    hint(c.draw.tool ? (need === 1 ? 'Tap the chart to place it.' : need === 2 ? (have ? 'Tap the second point.' : 'Tap the first point.') : 'Tap point ' + (have + 1) + ' of ' + need + '.')
      : d ? (d.locked ? 'Locked: unlock it to move it.' : 'Drag a point or the drawing to adjust it.') : 'Pick a tool, or tap a drawing to select it.');
  }
  function openSheet(kind) { S.sheet = kind; S.acctDirty = false; renderSheet(); $('sheet').hidden = false; }
  function acctSheetRefresh() { if (S.sheet === 'acct' && !S.acctDirty) renderSheet(); }   // new funds, but never over what you are typing
  function closeSheet() { if ($('sheet')) $('sheet').classList.remove('full'); chainStop(); var pv = S.rulePreviewOn; S.sheet = null; S.rulePreviewOn = false; if ($('sheet')) $('sheet').hidden = true; if (pv && S.chart) drawIndicators(S.chart); }
  function studies() {
    var l = [];
    try { l = JSON.parse(LS.getItem('cd_studies') || '[]'); } catch (e) { l = []; }
    return l.filter(function (s) { return STUDY.find(s.type); }).map(function (s) { s.p = STUDY.clean(s.type, s.p); return s; });
  }
  function saveStudies(l) { LS.setItem('cd_studies', JSON.stringify(l)); scheduleIndicators(); if (S.chart) legendLatest(S.chart); }
  function renderSheet() {
    var c = S.chart, k = S.sheet, html = '';
    if (k === 'ind') {
      var cfg = indCfg(), list = studies();
      $('sheetTitle').textContent = 'Indicators';
      html += pineIndHtml();
      html += '<p class="note">Your scripts</p>' + IND_CHIPS.map(function (x) {
        return '<label class="check"><input type="checkbox" data-script="' + x[0] + '"' + (cfg[x[0]] ? ' checked' : '') + '><span>' + x[1] + '</span>' +
          (x[0] === 'vst' ? '<button type="button" data-act="vsSet" style="margin-left:auto">Settings</button>' : x[0] === 'mpp' ? '<button type="button" data-act="mppSet" style="margin-left:auto">Settings</button>' : '') + '</label>';
      }).join('');
      html += '<label class="check"><input type="checkbox" id="oiChk"' + (pineChart().some(function (x) { return x.sid === 'b:oi'; }) ? ' checked' : '') + '><span>Open Interest + Moving Average</span><button type="button" data-act="oiSet" style="margin-left:auto">Settings</button></label>' +
        '<p class="note">OI with its average, in its own pane. Futures and options use their own OI; Nifty, Bank Nifty and Sensex use their near future.</p>';
      html += '<p class="note">On the chart</p>' + (list.length ? list.map(function (st) {
        var def = STUDY.find(st.type);
        return '<div class="srow" data-sid="' + st.id + '"><button type="button" class="swatch" data-act="color" style="background:' + esc(st.color || def.colors[0]) + '" aria-label="Change colour"></button><div class="grow"><b>' + esc(def.name) + '</b>' +
          (def.params.length ? '<small>' + esc(def.params.map(function (p, i) { return i ? p[1].toLowerCase() : p[1]; }).join(', ')) + '</small>' : '') + '</div>' +
          def.params.map(function (p) { return '<input inputmode="decimal" data-param="' + p[0] + '" value="' + esc(st.p[p[0]]) + '" aria-label="' + esc(p[1]) + '" title="' + esc(p[1]) + '">'; }).join('') +
          '<button type="button" data-act="remove" aria-label="Remove ' + esc(def.name) + '">✕</button></div>';
      }).join('') : '<p class="note">Nothing added yet.</p>');
      html += '<p class="note">Add</p><div class="grid">' + STUDY.CATALOG.map(function (st) { return '<button type="button" data-add="' + st.type + '">' + esc(st.name) + '</button>'; }).join('') + '</div>';
    } else if (k === 'ticks') {
      $('sheetTitle').textContent = 'Seconds and ticks';
      setTimeout(function () { populateTickDays(c); }, 0);
      html = '<p class="note">Seconds</p><div class="grid">' + [1, 5, 10, 15, 30, 45].map(function (n) { return '<button type="button" data-secs="' + n + '"' + (c && c.tickSecs && c.ticks === n ? ' class="on"' : '') + '>' + n + 's</button>'; }).join('') + '</div>' +
        '<p class="note">Ticks</p><div class="grid">' + [10, 25, 50, 100, 250, 500, 1000].map(function (n) { return '<button type="button" data-ticks="' + n + '"' + (c && !c.tickSecs && c.ticks === n ? ' class="on"' : '') + '>' + n + ' ticks</button>'; }).join('') + '</div>' +
        '<p class="note">Day (saved ticks)</p><div class="row"><select id="tickDaySel"><option value="">Today</option></select></div>' +
        '<p class="note">Or type any number of ticks, from 2 to 100000</p><div class="row"><input id="tickIn" type="number" inputmode="numeric" min="2" max="100000" step="1" placeholder="e.g. 37"><button type="button" id="tickGo" data-tickgo="1">Set</button></div><p id="tickMsg" class="note" role="status"></p>' +
        '<p class="note">Or type any number of seconds, from 1 to 59</p><div class="row"><input id="secIn" type="number" inputmode="numeric" min="1" max="59" step="1" placeholder="e.g. 37"><button type="button" id="secGo" data-secgo="1">Set</button></div><p id="secMsg" class="note" role="status"></p>' +
        '<p class="note">Or type any number of minutes, from 1 to 1439</p><div class="row"><input id="minIn" type="number" inputmode="numeric" min="1" max="1439" step="1" placeholder="e.g. 37"><button type="button" id="minGo" data-mingo="1">Set</button></div><p id="minMsg" class="note" role="status"></p>' +
        '<p class="note">A seconds candle holds every tick in that many seconds, on the clock; a tick candle holds that many ticks. A tick is a live update from Angel One with a new price or a new trade. Angel One has no tick history, so today’s tick chart starts from when ChartDesk began collecting. Ticks are collected for your watchlist and open charts while ChartDesk runs, and kept for today only.</p>';
    } else if (k === 'trade') {
      var ti = tradeInst(c), T = S.ticket = S.ticket || { side: 'BUY', lots: 1, type: 'MARKET', product: 'MIS', price: 0, trigger: 0 };
      var inReplay = !!(c && c.replay && S.rp), acctT = inReplay ? S.rp.acct : paper();
      $('sheetTitle').textContent = inReplay ? 'Replay order' : acctReal() ? 'Real order' : 'Paper order';
      if (!ti) html = '<p class="note">Open a futures, option or stock chart to place a paper order.</p>';
      else {
        var tq = inReplay ? replayQuote(c, ti) : paperQuote(keyOf(ti), ti.exch), ltp = tq ? tq.ltp : 0, lot = ti.lot || 1, tick = ti.tick || 0.05;
        var need = PAPER.margin(instLite(ti), T.product, (T.side === 'BUY' ? 1 : -1) * T.lots * lot, T.price || ltp, acctT.settings), fd = PAPER.funds(acctT, inReplay ? replayQuotes(c) : paperQuotes());
        var opt = function (v, l, cur) { return '<option value="' + v + '"' + (cur === v ? ' selected' : '') + '>' + l + '</option>'; };
        html = '<p class="note">' + esc(ti.symbol) + ', lot ' + lot + ', last ' + fmt(ltp) + (tq && tq.bid ? ', bid ' + fmt(tq.bid) + ' / ask ' + fmt(tq.ask) : '') + (tq && !tq.open ? '. Market closed: orders wait for the open.' : '') + '</p>' +
          '<div class="grid"><button type="button" data-tk-side="BUY"' + (T.side === 'BUY' ? ' class="on"' : '') + '>Buy</button><button type="button" data-tk-side="SELL"' + (T.side === 'SELL' ? ' class="on"' : '') + '>Sell</button></div>' +
          '<label for="tkLots">Lots (' + lot + ' each)</label><input id="tkLots" inputmode="numeric" value="' + T.lots + '">' +
          '<label for="tkType">Order type</label><select id="tkType">' + opt('MARKET', 'Market', T.type) + opt('LIMIT', 'Limit', T.type) + opt('SL', 'Stop-loss limit (SL)', T.type) + opt('SLM', 'Stop-loss market (SL-M)', T.type) + '</select>' +
          (T.type === 'LIMIT' || T.type === 'SL' ? '<label for="tkPrice">Limit price</label><input id="tkPrice" inputmode="decimal" value="' + (T.price || PAPER.roundTick(ltp, tick)) + '">' : '') +
          (T.type === 'SL' || T.type === 'SLM' ? '<label for="tkTrig">Trigger price</label><input id="tkTrig" inputmode="decimal" value="' + (T.trigger || '') + '">' : '') +
          '<label for="tkProd">Product</label><select id="tkProd">' + opt('MIS', 'Intraday (MIS), squared off before the close', T.product) + opt('NRML', 'Carry forward (NRML)', T.product) + '</select>' +
          '<label for="tkSl">Stop-loss price (optional)</label><input id="tkSl" inputmode="decimal" value="' + (T.sl || '') + '">' +
          '<label for="tkTp">Target price (optional)</label><input id="tkTp" inputmode="decimal" value="' + (T.tp || '') + '">' +
          '<p class="note">Margin needed about ₹' + fmt(need) + '; available ₹' + fmt(fd.available) + '. Entry, stop-loss and target show on the chart as lines you can drag.</p>' +
          (inReplay ? '<p class="note">Replay orders fill on the replayed candles in a separate practice account; your paper account is not touched.</p>' : '') +
          '<button type="button" class="primary" data-act="tkPlace">' + (T.side === 'BUY' ? 'Buy ' : 'Sell ') + T.lots * lot + (inReplay ? ' (replay)' : acctReal() ? ' (real)' : ' (paper)') + '</button>';
      }
    } else if (k === 'pine') {
      var pls = pineScripts(), pcur = pls.filter(function (x) { return String(x.id) === String(S.pineEd); })[0], pcode = pcur ? pcur.code : PINE_NEW;
      $('sheetTitle').textContent = 'Pine Editor';
      html = '<label>Script <select id="pineSel"><option value="">New script</option>' + pls.map(function (x) { return '<option value="' + x.id + '"' + (pcur && pcur.id === x.id ? ' selected' : '') + '>' + esc(x.name) + '</option>'; }).join('') + '</select></label>' +
        '<label>Name <input id="pineName" value="' + esc(pcur ? pcur.name : 'My script') + '"></label>' +
        '<div class="pinewrap"><pre id="pineGut">' + pineGutter(pcode) + '</pre><textarea id="pineCode" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" wrap="off">' + esc(pcode) + '</textarea></div>' +
        '<div class="grid"><button type="button" data-act="pineSave">Save</button><button type="button" class="primary" data-act="pineAdd">Add to chart</button><button type="button" data-act="pinePaste">Paste</button>' +
        '<button type="button" data-act="pineNew">New</button>' + (pcur ? '<button type="button" data-act="pineDel">Delete</button>' : '') + '</div>' +
        '<div id="pineErrs"></div><p class="note">Pine Script v6: indicators and strategies, your own types and methods, arrays and maps, lines, labels, boxes, tables, linefill and polyline, other symbols and timeframes, enums, matrices, and libraries: save a library (it starts with library("Name")) as a script, then import user/Name/1 as x in another. log.info() messages show in the script’s Logs tab.</p>';
    } else if (k === 'drawtools') {
      var ctool = S.chart && S.chart.draw.tool;
      $('sheetTitle').textContent = 'Drawing tools';
      html = DRAW.GROUPS.map(function (g) {
        return '<p class="note">' + esc(g) + '</p><div class="grid">' + DRAW.TOOLS.filter(function (t) { return t[2] === g; }).map(function (t) {
          return '<button type="button" data-dtool="' + t[0] + '"' + (ctool === t[0] ? ' class="on"' : '') + '>' + esc(t[1]) + '</button>';
        }).join('') + '</div>';
      }).join('');
    } else if (k === 'drawtext') {
      var dsel = S.chart && selectedDrawing(S.chart);
      $('sheetTitle').textContent = 'Text';
      html = dsel ? '<label>Text <textarea id="drawTextIn" rows="3">' + esc(dsel.text || '') + '</textarea></label><div class="grid"><button type="button" class="primary" data-act="drawTextSave">Save</button></div>'
        : '<p class="note">Select a drawing first.</p>';
    } else if (k === 'mppset') {
      var mc = indCfg();
      $('sheetTitle').textContent = 'Max pain & PCR';
      html = '<label for="mppSpan">Span</label><select id="mppSpan"><option value="session"' + (mc.mppSpan !== 'rolling' ? ' selected' : '') + '>Session (today, starts fresh each morning)</option><option value="rolling"' + (mc.mppSpan === 'rolling' ? ' selected' : '') + '>Continuous over the last 5 days</option></select>' +
        '<label for="mppSide">Strikes with full-day OI history, each side of the money (1 to 40)</label><input id="mppSide" type="number" min="1" max="40" inputmode="numeric" value="' + (mc.mppSide || 15) + '">' +
        '<label for="mppExp">Expiry</label><select id="mppExp"><option value="near"' + (mc.mppExp !== 'next' ? ' selected' : '') + '>Nearest</option><option value="next"' + (mc.mppExp === 'next' ? ' selected' : '') + '>Next (after rollover)</option></select>' +
        '<label class="check"><input type="checkbox" id="mppShowMp"' + (mc.mppMax !== false ? ' checked' : '') + '><span>Max pain line on the price chart</span></label>' +
        '<label class="check"><input type="checkbox" id="mppShowPcr"' + (mc.mppPcr !== false ? ' checked' : '') + '><span>PCR pane</span></label>' +
        '<p class="note">Every strike of the expiry counts, as in the option chain. Strikes near the money get their OI through the day (one request each to Angel One: ' + ((mc.mppSide || 15) * 2 + 1) * 2 + ' now); the far ones start from their current OI, which moves little in a day, and all of them follow the live OI. More history strikes makes the earlier part of the day more exact but takes longer to load.</p>';
    } else if (k === 'layout') {
      var lyo = layoutGet();
      $('sheetTitle').textContent = 'Layout';
      html = '<div class="grid">' + LAYOUT.KINDS.map(function (x) { return '<button type="button" data-lay="' + x.key + '"' + (x.key === lyo.kind ? ' class="on"' : '') + '>' + esc(x.name) + '</button>'; }).join('') + '</div>' +
        '<p class="note">Sync across charts</p>' + [['symbol', 'Symbol'], ['interval', 'Interval'], ['crosshair', 'Crosshair'], ['time', 'Time (scroll and zoom)']].map(function (x) {
          return '<label class="chk"><input type="checkbox" data-laysync="' + x[0] + '"' + (lyo.sync[x[0]] ? ' checked' : '') + '> ' + x[1] + '</label>';
        }).join('') + '<p class="note">⇄ on a chart makes it the main chart, with every tool. Chart 2 keeps its Apex signals and bot and follows the main chart’s interval; the other charts show candles and volume at their own interval.</p>' +
        '<h3 class="cchead">Saved layouts</h3><p class="note">A layout keeps your indicators, panes, chart settings, chart type, charts on screen, and this chart with its interval.</p>' +
        '<div class="srow"><input id="layName" placeholder="Layout name" aria-label="Layout name" style="flex:1;width:auto"><button type="button" class="primary" data-laysave="1" style="width:auto;padding:10px 16px">Save</button></div>' +
        (savedLayouts().length ? savedLayouts().map(function (x, i) {
          var ch = x.snap.chart;
          return '<div class="srow"><span class="grow"><b>' + esc(x.name) + '</b><small>' + (ch ? esc(label(ch.inst)) + (ch.tf ? ' · ' + tfName({ tf: ch.tf }) : '') + ' · ' : '') + 'saved ' + new Date(x.saved).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + '</small></span>' +
            '<button type="button" data-layload="' + i + '">Load</button><button type="button" data-laydel="' + i + '" aria-label="Delete layout">✕</button></div>';
        }).join('') : '<p class="note">No saved layouts yet.</p>');
    } else if (k === 'pinelib') {
      $('sheetTitle').textContent = 'Built-in indicators';
      var lastCat = null;
      var sortedLib = PINELIB.list.slice().sort(function (x, y) { return x.cat < y.cat ? -1 : x.cat > y.cat ? 1 : x.name < y.name ? -1 : 1; });
      var namesByCat = [], curCat = null;
      sortedLib.forEach(function (x) { if (x.cat !== curCat) { curCat = x.cat; namesByCat.push({ cat: x.cat, names: [] }); } namesByCat[namesByCat.length - 1].names.push({ name: x.name, key: x.key }); });
      html = '<div class="plibnames"><p class="note">All ' + PINELIB.list.length + ' built-in indicators</p>' + namesByCat.map(function (g) {
        return '<p class="plibgrp">' + esc(g.cat) + ' (' + g.names.length + ')</p><ul>' + g.names.map(function (n) { return '<li class="plibn" data-plib="' + n.key + '">' + esc(n.name) + '</li>'; }).join('') + '</ul>';
      }).join('') + '</div>' + '<label><input type="search" id="plibQ" placeholder="Search ' + PINELIB.list.length + ' indicators" autocomplete="off"></label>' + sortedLib.map(function (x) {
        var head = x.cat !== lastCat ? '<p class="note plibcat">' + esc(x.cat) + '</p>' : '';
        lastCat = x.cat;
        return head + '<div class="row plibrow" data-plibrow="' + x.key + '" data-q="' + esc((x.name + ' ' + x.key + ' ' + x.cat).toLowerCase()) + '"><div class="name"><b>' + esc(x.name) + '</b></div>' +
          '<button type="button" class="primary" data-plib="' + x.key + '">Add</button><button type="button" data-plibcopy="' + x.key + '">Copy to editor</button></div>';
      }).join('') + '<p class="note">Each built-in is a Pine script: tap Copy to editor to change one and keep it as your own.</p>';
    } else if (k === 'pinest') {
      var scs = pineChart().filter(function (x) { return String(x.id) === String(S.pineSt); })[0], sst = scs && S.chart && S.chart.pine && S.chart.pine[scs.id], sr = sst && sst.out && sst.out.strategy;
      $('sheetTitle').textContent = (scs ? pineName(scs) : 'Strategy') + ': Strategy Tester';
      if (!sr) html = '<p class="note">No results yet. A strategy runs on the bars loaded on this chart.</p>';
      else html = strategyTesterHtml(sr, barsFor(S.chart), S.stTab || 'overview');
    } else if (k === 'pinein') {
      var pcs = pineChart().filter(function (x) { return String(x.id) === String(S.pineIn); })[0], pst = pcs && S.chart && S.chart.pine && S.chart.pine[pcs.id], pins = pst && pst.out ? pst.out.inputs : [], pgrp = null;
      $('sheetTitle').textContent = pcs ? pineName(pcs) + ': settings' : 'Settings';
      var tabHtml = pcs ? pineSettingsHtml(pcs, pst) : null, defBtns = '<div class="grid"><button type="button" data-act="pineInReset">Reset settings</button><button type="button" data-act="pineDefSave">Save as default</button></div>';
      html = pins.length ? pins.map(function (inp) {
        var v = pcs.inputs && pcs.inputs[inp.id] != null ? pcs.inputs[inp.id] : inp.defval, h = '', at = ' data-pin="' + inp.id + '" data-ptype="' + inp.type + '"';
        if (inp.group && inp.group !== pgrp) { pgrp = inp.group; h = '<h3 class="cchead">' + esc(pgrp) + '</h3>'; }
        if (inp.type === 'bool') return h + '<label class="chk"><input type="checkbox"' + at + (v ? ' checked' : '') + '> ' + esc(inp.title) + '</label>';
        var po = inp.options || (inp.type === 'source' ? ['open', 'high', 'low', 'close', 'hl2', 'hlc3', 'ohlc4', 'hlcc4', 'volume'] : inp.type === 'timeframe' ? ['1', '3', '5', '10', '15', '30', '60', 'D'] : null);
        if (po) return h + '<label>' + esc(inp.title) + ' <select' + at + '>' + po.map(function (o) { return '<option' + (String(o) === String(v) ? ' selected' : '') + '>' + esc(String(o)) + '</option>'; }).join('') + '</select></label>';
        if (inp.type === 'int' || inp.type === 'float') return h + '<label>' + esc(inp.title) + ' <input type="number"' + at + (inp.min != null ? ' min="' + inp.min + '"' : '') + (inp.max != null ? ' max="' + inp.max + '"' : '') +
          ' step="' + (inp.step || (inp.type === 'int' ? 1 : 'any')) + '" value="' + esc(String(v)) + '"></label>';
        if (inp.type === 'symbol') return h + '<label>' + esc(inp.title) + ' <span class="pinsym"><input type="text"' + at + ' value="' + esc(String(v)) + '" placeholder="Pick a symbol"><button type="button" data-pinpick="' + inp.id + '">Pick</button></span></label>';
        return h + '<label>' + esc(inp.title) + ' <input type="text"' + at + ' value="' + esc(String(v)) + '"></label>';
      }).join('') + '<div class="grid"><button type="button" data-act="pineInReset">Reset inputs</button></div>'
        : '<p class="note">' + (pst && pst.err ? 'Inputs show once the script runs without an error.' : 'This script has no inputs.') + '</p>';
      if (pcs) html = tabHtml != null ? tabHtml + defBtns
        : '<div class="tabs">' + PINE_TABS.map(function (t) { return '<button type="button" data-ptab="' + t[0] + '"' + (t[0] === 'inputs' ? ' class="on"' : '') + '>' + t[1] + '</button>'; }).join('') + '</div>' +
          html.replace('<div class="grid"><button type="button" data-act="pineInReset">Reset inputs</button></div>', '') + defBtns;
    } else if (k === 'acct') {
      $('sheetTitle').textContent = 'Account';
      html = acctSheetHtml();
    } else if (k === 'mood') {
      html = moodHtml();
    } else if (k === 'restore') {
      html = restoreHtml();
    } else if (k === 'claude') {
      html = claudeHtml();
    } else if (k === 'moodstats') {
      html = moodStatsHtml();
    } else if (k === 'ons') {
      html = onsHtml();
    } else if (k === 'moodsig') {
      html = moodSigHtml();
    } else if (k === 'quant') {
      html = quantSheetHtml();
    } else if (k === 'moodwarn') {
      html = hybridWarnHtml();
    } else if (k === 'rmod') {
      $('sheetTitle').textContent = 'Move real order';
      html = liveModifyHtml();
    } else if (k === 'rline') {
      html = realLineHtml();
    } else if (k === 'liveconf') {
      $('sheetTitle').textContent = 'Confirm real order';
      html = liveConfHtml();
    } else if (k === 'spotlv') {
      $('sheetTitle').textContent = 'Spot stop-loss & target';
      html = spotLevelsHtml();
    } else if (k === 'more') {
      $('sheetTitle').textContent = 'More tools';
      html = moreToolsHtml();
    } else if (k === 'pnlrep') {
      $('sheetTitle').textContent = 'P&L report';
      html = pnlReportHtml();
    } else if (k === 'pscale' || k === 'pslabels' || k === 'pslines') {
      $('sheetTitle').textContent = k === 'pslabels' ? 'Labels' : k === 'pslines' ? 'Lines' : 'Price scale';
      html = pscaleHtml(k);
    } else if (k === 'plus') {
      $('sheetTitle').textContent = 'At ' + fmt(S.plusPx);
      html = '<div class="grid"><button type="button" data-plus="alert">Add alert at ' + fmt(S.plusPx) + '</button><button type="button" data-plus="hline">Draw horizontal line at ' + fmt(S.plusPx) + '</button><button type="button" data-plus="copy">Copy price</button></div>';
    } else if (k === 'chartcfg') {
      $('sheetTitle').textContent = 'Chart settings';
      var cc = chartCfg(), hex2 = function (v) { var m = String(v).match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/); return m ? '#' + [m[1], m[2], m[3]].map(function (x) { return ('0' + (+x).toString(16)).slice(-2); }).join('').toUpperCase() : String(v).toUpperCase(); };
      html = '<div class="grid"><button type="button" data-act="psMenu">Price scale menu</button></div>' + CHARTCFG.SCHEMA.map(function (g) {
        return '<h3 class="cchead">' + esc(g[0]) + '</h3>' + g[1].map(function (f) {
          var key = f[0], v = cc[key];
          if (f[2] === 'bool') return '<label class="chk"><input type="checkbox" data-cc="' + key + '"' + (v ? ' checked' : '') + '> ' + esc(f[1]) + '</label>';
          if (f[2] === 'select') return '<label>' + esc(f[1]) + ' <select data-cc="' + key + '">' + f[4].map(function (x) { return '<option' + (x === v ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join('') + '</select></label>';
          if (f[2] === 'int') return '<label>' + esc(f[1]) + ' <input type="number" data-cc="' + key + '" min="' + f[4] + '" max="' + f[5] + '" value="' + v + '"></label>';
          if (f[2] === 'num') return '<label>' + esc(f[1]) + ' <input type="number" step="any" inputmode="decimal" data-cc="' + key + '" value="' + v + '"></label>';
          var base = hex2(v), al = /^#/.test(v) ? 1 : +((String(v).match(/,\s*([\d.]+)\s*\)$/) || [0, 1])[1]), pal = CHARTCFG.PALETTE.indexOf(base) >= 0 ? CHARTCFG.PALETTE : CHARTCFG.PALETTE.concat([base]);
          return '<label>' + esc(f[1]) + ' <select data-cc="' + key + '">' + pal.map(function (x) { return '<option value="' + x + '"' + (x === base ? ' selected' : '') + ' style="background:' + x + '">' + x + '</option>'; }).join('') +
            '</select> <input type="range" data-ccalpha="' + key + '" min="10" max="100" step="10" value="' + Math.round(al * 100) + '" aria-label="' + esc(f[1]) + ' opacity"></label>';
        }).join('');
      }).join('') + '<div class="grid"><button type="button" data-act="ccSaveDef">Save as my default</button><button type="button" data-act="ccApplyDef"' + (LS.getItem('cd_chartcfg_def') ? '' : ' disabled') + '>Apply my default</button><button type="button" data-act="ccReset">Reset to defaults</button></div>' +
        '<p class="note">Dividends, splits, earnings and financial labels are not shown: Angel One does not provide that data.</p>';
    } else if (k === 'pane') {
      var lp = S.chart && S.chart.paneLayout, px = S.paneSel, pn = lp && lp.panes[px];
      $('sheetTitle').textContent = 'Pane';
      if (!pn) html = '<p class="note">This pane is no longer there.</p>';
      else {
        var fixed = pn.indexOf('price') >= 0, pb = function (act, label, on) { return '<button type="button" data-pact="' + act + '"' + (on === false ? ' disabled' : '') + '>' + label + '</button>'; };
        var ib = function (id, act, label, on) { return '<button type="button" data-pitem="' + id + '" data-pact="' + act + '"' + (on === false ? ' disabled' : '') + '>' + label + '</button>'; };
        html = '<p class="note">' + pn.map(paneItemName).map(esc).join(', ') + '</p><div class="grid">' + pb('up', 'Move up', px > 0) + pb('down', 'Move down', px < lp.panes.length - 1) +
          pb('max', PANES.isMax(lp, px) ? 'Restore' : 'Maximize') + pb('collapse', PANES.isCollapsed(lp, px) ? 'Expand' : 'Collapse') +
          (pn.indexOf('price') >= 0 ? pb('mergeall', 'Merge all panes') : '') + (fixed ? '' : pb('delete', 'Delete pane')) + '</div>' +
          pn.filter(function (id) { return id !== 'price'; }).map(function (id) {
            return '<p class="note"><b>' + esc(paneItemName(id)) + '</b></p><div class="grid">' + ib(id, 'newpane', 'New pane below', pn.length > 1) + ib(id, 'above', 'Into the pane above', px > 0) +
              ib(id, 'below', 'Into the pane below', px < lp.panes.length - 1) + (pn.indexOf('price') >= 0 ? '' : ib(id, 'price', 'Onto the price chart')) +
              (/^s\d+$/.test(id) ? ib(id, 'pinright', 'Right scale') + ib(id, 'pinleft', 'Left scale') + ib(id, 'pinnone', 'No scale') : '') + '</div>';
          }).join('');
      }
    } else if (k === 'rules') {
      $('sheetTitle').textContent = 'Rules';
      html = rulesSheet();
    } else if (k === 'ruleEdit') {
      $('sheetTitle').textContent = 'Edit rule';
      html = ruleEditSheet();
    } else if (k === 'bot') {
      $('sheetTitle').textContent = 'Trading bot';
      html = botSheet();
    } else if (k === 'vst') {
      var vc = vstCfg();
      $('sheetTitle').textContent = 'Apex volume Supertrend';
      html = VOLST.SCHEMA.map(function (g) {
        return '<p class="note"><b>' + esc(g[0]) + '</b></p>' + g[1].map(function (f) {
          var id = 'vs_' + f[0], v = vc[f[0]];
          if (f[2] === 'bool') return '<label class="check"><input type="checkbox" id="' + id + '" data-vs="' + f[0] + '"' + (v ? ' checked' : '') + '><span>' + esc(f[1]) + '</span></label>';
          if (f[2] === 'select') return '<label for="' + id + '">' + esc(f[1]) + '</label><select id="' + id + '" data-vs="' + f[0] + '">' + f[4].map(function (o) { return '<option' + (o === v ? ' selected' : '') + '>' + esc(o) + '</option>'; }).join('') + '</select>';
          var extra = f[2] === 'int' || f[2] === 'float' ? ' (' + f[4] + ' to ' + f[5] + ')' : f[2] === 'session' ? ' (HHMM-HHMM, IST)' : '';
          return '<label for="' + id + '">' + esc(f[1] + extra) + '</label><input id="' + id + '" data-vs="' + f[0] + '" value="' + esc(v) + '"' + (f[2] === 'int' || f[2] === 'float' ? ' inputmode="decimal"' : '') + '>';
        }).join('');
      }).join('') + '<button type="button" data-act="vsReset" style="margin-top:12px">Reset to the script’s defaults</button>';
    } else if (k === 'strat') {
      var su = stratUnderlying(c), ST = S.strat = S.strat || { id: null, exp: 0, width: 2, lots: 1, product: 'MIS' };
      $('sheetTitle').textContent = 'Option strategies';
      ST.tab = ST.tab || 'strategies';
      $('sheet').classList.toggle('full', !!su && ST.tab !== 'strategies');
      if (ST.tab === 'open') html = stTabs(ST) + openStratsHtml();
      else if (su && ST.tab !== 'strategies') html = stTabs(ST) + (ST.tab === 'chain' ? chainHtml(su, ST) : cartHtml(su));
      else if (!su) html = '<p class="note">' + esc(S.stratNote || 'Open an index, futures or options chart with listed options and a live price.') + '</p>';
      else {
        var so = function (v, l, cur) { return '<option value="' + v + '"' + (String(cur) === String(v) ? ' selected' : '') + '>' + l + '</option>'; };
        html = stTabs(ST) + '<p class="note">' + esc(su.name) + ' at ' + fmt(su.und) + (su.replay ? '. <b>Replay ' + new Date(sctx().now - 59000 + 19800000).toISOString().slice(0, 16).replace('T', ' ') + '</b>: strikes and prices are that day\'s real option prices at the replayed minute; trades go to the replay account.</p>' : '. Strikes and prices are picked for you from live quotes.</p>') +
          '<div class="srow"><select id="stExp" aria-label="Expiry">' + su.expiries.map(function (e, i) { return so(i, 'Expiry ' + e, ST.exp); }).join('') + '</select>' +
          '<select id="stProd" aria-label="Product">' + so('MIS', 'Intraday', ST.product) + so('NRML', 'Carry forward', ST.product) + '</select></div>' +
          '<div class="srow"><span class="grow">Lots</span><input id="stLots" inputmode="numeric" value="' + ST.lots + '" aria-label="Lots">' +
          '<span class="grow">Strikes away</span><input id="stWidth" inputmode="numeric" value="' + ST.width + '" aria-label="Strikes away for out-of-the-money legs and wings"></div>';
        var sg = {};
        PAPER.STRATEGIES.forEach(function (x) { (sg[x[2]] = sg[x[2]] || []).push(x); });
        html += Object.keys(sg).map(function (g) { return '<p class="note">' + g + '</p><div class="grid">' + sg[g].map(function (x) { return '<button type="button" data-st="' + x[0] + '"' + (ST.id === x[0] ? ' class="on"' : '') + '>' + x[1] + '</button>'; }).join('') + '</div>'; }).join('');
        if (ST.id) {
          var bs = stratBuild(su);
          if (bs.error) html += '<p class="error">' + esc(bs.error) + '</p>';
          else {
            var lim = function (v, plus) { return v === Infinity || v === -Infinity ? 'Unlimited' : (plus && v > 0 ? '+' : '') + '₹' + fmt(v); };
            html += '<p class="note"><b>' + esc(bs.name) + '</b>, ' + esc(bs.exp) + ', at-the-money ' + bs.atm + '</p>' +
              bs.legs.map(function (l, i) {
                var cls = l.side === 'BUY' ? 'up' : 'down', n = l.ratio * bs.qty1;
                return '<div class="srow" data-leg="' + l.side + ' ' + n + ' ' + l.strike + ' ' + l.type + '"><span class="' + cls + '">' + l.side + ' ' + n + '</span>' +
                  '<span class="stk grow"><button type="button" data-stk="' + i + ':-1" aria-label="One strike lower">−</button><select data-stsel="' + i + '" aria-label="Strike">' +
                  bs.strikes.map(function (k) { return '<option value="' + k + '"' + (k === l.strike ? ' selected' : '') + '>' + k + '</option>'; }).join('') +
                  '</select><button type="button" data-stk="' + i + ':1" aria-label="One strike higher">+</button></span>' +
                  '<span class="' + cls + '">' + l.type + '</span><span>' + (l.px > 0 ? fmt(l.px) : 'waiting…') + '</span></div>';
              }).join('') + (bs.edited ? '<button type="button" data-act="stReset">Reset strikes</button>' : '') +
              (bs.stats ? '<div class="cards" style="margin-top:8px"><div class="card"><div><span>Net premium</span><span class="' + (bs.stats.net >= 0 ? 'up' : 'down') + '">' + (bs.stats.net >= 0 ? 'Credit ₹' : 'Debit ₹') + fmt(Math.abs(bs.stats.net)) + '</span></div>' +
                '<div><span>Max profit</span><span>' + lim(bs.stats.maxProfit) + '</span></div><div><span>Max loss</span><span>' + lim(bs.stats.maxLoss) + '</span></div></div>' +
                '<div class="card"><div><span>Margin needed</span><span>₹' + fmt(bs.margin) + '</span></div><div><span>Available</span><span>₹' + fmt(PAPER.funds(sctx().A, sctx().quotes()).available) + '</span></div>' +
                '<div><span>Lot size</span><span>' + bs.lot + '</span></div></div></div>' +
                '<p class="note">' + (bs.stats.breakevens.length ? 'Breakevens ' + bs.stats.breakevens.map(fmt).join(' and ') : 'No breakeven') + ' at expiry.</p>' + payoffGraph(bs.pl.map(function (l) { return { type: l.type, strike: l.strike, qty: l.qty, avg: l.price, ltp: l.price, T: Math.max(0, CD.yearsToExpiry(sctx().now, bs.exp, su.ox)) }; }), su.und, { margin: bs.margin, id: 'pre' + Date.now() % 100000 }) : '') +
              '<button type="button" data-act="stCart">Add to cart</button> <button type="button" class="primary" data-act="stPlace"' + (bs.waiting ? ' disabled' : '') + '>' + (bs.waiting ? (su.replay ? 'Loading that day\'s option prices…' : 'Waiting for live prices on every leg…') : 'Place ' + esc(bs.name.toLowerCase()) + ' (paper, ' + bs.legs.length + ' leg' + (bs.legs.length > 1 ? 's' : '') + ')') + '</button>';
          }
        }
      }
    } else if (k === 'tline') {
      var sp = S.tline, A = c && tradeAcct(c), p0 = A && c ? A.pos[c.key] : null;
      var kids = A && c ? A.orders.filter(function (x) { return x.key === c.key && x.role && (x.status === 'OPEN' || x.status === 'TRIGGER'); }) : [];
      $('sheetTitle').textContent = sp && sp.kind === 'pos' ? 'Position' : 'Order';
      if (!sp || !A) html = '<p class="note">Nothing to change.</p>';
      else if (sp.kind === 'pos') {
        var ksl = kids.filter(function (x) { return x.role === 'sl'; })[0], ktp = kids.filter(function (x) { return x.role === 'tp'; })[0], tk = (c.inst && c.inst.tick) || 0.05;
        html = '<p class="note">' + esc(sp.title) + ' at ' + fmt(sp.price) + '. Type a stop-loss and target, or drag their lines on the chart.</p>' +
          '<div class="frm"><label>Stop-loss price <input type="number" id="tlSl" step="' + tk + '" inputmode="decimal" value="' + (ksl ? ksl.trigger : '') + '" placeholder="' + (sp.title.indexOf('Long') === 0 ? 'below' : 'above') + ' ' + fmt(sp.price) + '"></label>' +
          '<label>Target price <input type="number" id="tlTp" step="' + tk + '" inputmode="decimal" value="' + (ktp ? ktp.price : '') + '" placeholder="' + (sp.title.indexOf('Long') === 0 ? 'above' : 'below') + ' ' + fmt(sp.price) + '"></label></div>' +
          '<div class="grid"><button type="button" class="primary" data-tl="setlv">Set stop-loss &amp; target</button></div><div class="grid">' +
          (kids.some(function (x) { return x.role === 'sl'; }) ? '<button type="button" data-tl="nosl">Remove stop-loss</button>' : '<button type="button" data-tl="addsl">Add stop-loss</button>') +
          (kids.some(function (x) { return x.role === 'tp'; }) ? '<button type="button" data-tl="notp">Remove target</button>' : '<button type="button" data-tl="addtp">Add target</button>') +
          '<button type="button" data-tl="exit">Exit position</button></div>';
      } else html = '<p class="note">' + esc(LINE_NAMES_T[sp.kind]) + ' at ' + fmt(sp.price) + '. Type a new price, or drag the line.</p>' +
        '<div class="frm"><label>' + esc(LINE_NAMES_T[sp.kind]) + ' price <input type="number" id="tlPx" step="' + ((c.inst && c.inst.tick) || 0.05) + '" inputmode="decimal" value="' + sp.price + '"></label></div>' +
        '<div class="grid"><button type="button" class="primary" data-tl="moveto">Move to this price</button></div><div class="grid">' +
        '<button type="button" data-tl="cancel">' + (sp.kind === 'psl' ? 'Remove stop-loss' : sp.kind === 'ptp' ? 'Remove target' : 'Cancel order') + '</button></div>';
    } else if (k === 'export') {
      var nt = c ? tickList(c.key).length : 0;
      $('sheetTitle').textContent = 'Export CSV';
      html = '<div class="grid"><button type="button" data-export="candles">Chart candles</button><button type="button" data-export="ticks"' + (nt ? '' : ' disabled') + '>Today’s ticks (' + nt + ')</button></div>' +
        '<p class="note">Chart candles saves this chart’s candles in its current timeframe (' + esc(c ? tfName(c) : '') + '), with a column for each indicator you added from the menu and one for your Apex signals. Today’s ticks saves every tick collected today with its time, price and day volume. Android then asks where to save the file, such as Downloads or Drive.</p>';
    } else if (k === 'type') {
      $('sheetTitle').textContent = 'Chart type';
      var groups = {};
      CTYPES.forEach(function (x) { (groups[x[2]] = groups[x[2]] || []).push(x); });
      html = Object.keys(groups).map(function (g) {
        return '<p class="note">' + g + '</p><div class="grid">' + groups[g].map(function (x) { return '<button type="button" data-ctype="' + x[0] + '"' + (chartType() === x[0] ? ' class="on"' : '') + '>' + x[1] + '</button>'; }).join('') + '</div>';
      }).join('') + '<label for="ctBox">Box size for Renko, Kagi reversal, Point & Figure box and Range size (blank: automatic, from ATR)</label>' +
        '<input id="ctBox" inputmode="decimal" placeholder="Automatic" value="' + esc(LS.getItem('cd_box') || '') + '">';
    } else if (k === 'alert') {
      var all = alerts(), syms = alertSymbols(), selK = S.alertSym && syms.some(function (i) { return keyOf(i) === S.alertSym; }) ? S.alertSym : (c ? c.key : (syms[0] ? keyOf(syms[0]) : '')),
        selI = syms.filter(function (i) { return keyOf(i) === selK; })[0], t = selK && S.ticks[selK], kind = S.alertKind === 'pct' ? 'pct' : 'price';
      $('sheetTitle').textContent = 'Alerts';
      if (selI) html += '<p class="note">New alert</p><div class="srow"><select id="alSym" aria-label="Symbol">' + syms.map(function (i) { var kk = keyOf(i); return '<option value="' + esc(kk) + '"' + (kk === selK ? ' selected' : '') + '>' + esc(label(i)) + '</option>'; }).join('') + '</select>' +
        '<select id="alKind" aria-label="Alert on"><option value="price"' + (kind === 'price' ? ' selected' : '') + '>Price</option><option value="pct"' + (kind === 'pct' ? ' selected' : '') + '>Day change %</option></select></div>' +
        '<div class="srow"><select id="alOp" aria-label="Condition"><option value="above">Crosses above</option><option value="below">Crosses below</option><option value="cross">Crosses either way</option></select>' +
        '<input id="alPx" inputmode="decimal" aria-label="' + (kind === 'pct' ? 'Percent' : 'Price') + '" value="' + (kind === 'pct' ? '1' : t ? esc(t.ltp) : '') + '"><button type="button" data-act="addAlert">Add</button></div>' +
        '<p class="note">' + (kind === 'pct' ? 'Day change from the previous close' + (t && t.prevClose > 0 ? ' (' + fmt(t.prevClose) + ')' : '') + '; use a minus for a fall, e.g. −1.5.' : (t ? 'Last price ' + fmt(t.ltp) : '')) + '</p>';
      if (c) html += '<label class="check"><input type="checkbox" id="alApex"' + (apexAlertFor(c.key) ? ' checked' : '') + '><span>Notify me on Apex buy and sell signals for this chart</span></label>';
      html += '<p class="note">All alerts</p>' + (all.length ? all.map(function (a) {
        return '<div class="srow" data-aid="' + a.id + '"><span class="grow">' + esc(alertText(a)) + (a.on ? '' : a.fired ? ' (fired ' + hhmm(Math.floor(a.fired / 1000)) + ')' : ' (off)') + '</span>' +
          (a.kind === 'apex' ? '' : '<button type="button" data-act="toggleAlert">' + (a.on ? 'Pause' : 'Turn on') + '</button>') + '<button type="button" data-act="delAlert" aria-label="Delete alert">✕</button></div>';
      }).join('') : '<p class="note">No alerts yet.</p>');
      html += '<p class="note">Alerts arrive as phone notifications while ChartDesk is open or minimised, with the “ChartDesk is live” notification showing, even with the screen off. Swiping ChartDesk away from recent apps, or tapping Stop on that notification, stops alerts until you open it again. Signal alerts follow the chart that is open.</p>';
    }
    $('sheetBody').innerHTML = html;
    if (S.sheet === 'strat' && S.strat && S.strat.tab === 'chain') chainAfterRender();
  }
  function wireChartTools() {
    chartPointer();
    $('toolBar').addEventListener('click', function (e) {
      var b = e.target.closest('button'), c = S.chart;
      if (!b || !c) return;
      if (b.getAttribute('data-hist')) { drawStep(c, b.getAttribute('data-hist') === 'undo' ? -1 : 1); return; }
      runTool(c, b.getAttribute('data-tool'));
    });
    function runTool(c, t) {
      if (!t || !c) return;
      if (t === 'quant') { openSheet('quant'); return; }
      if (t === 'more') { openSheet('more'); return; }
      if (t === 'trade') S.ticket = null;   // a fresh ticket every time: Buy, Market, 1 lot
      if (t === 'options') { S.strat = null; openSheet('strat'); return; }
      if (t === 'bot') { openSheet('bot'); return; }
      if (t === 'claude') { openSheet('claude'); return; }
      if (t === 'ind' || t === 'type' || t === 'alert' || t === 'export' || t === 'trade' || t === 'chartcfg' || t === 'pine') openSheet(t);
      else if (t === 'start' || t === 'end') { closeSheet(); jumpChart(c, t); }
      else if (t === 'draw') { closeSheet(); setMode('draw'); }
      else if (t === 'layout') openSheet('layout');
      else if (t === 'replay') {
        closeSheet();
        if (c.tf === 1440 || c.ticks || !c.api) { hint('Replay works on the minute timeframes.'); return; }
        c.pickReplay = true; lockChart(c); hint('Tap the candle where the replay should start.');
      }
    }
    $('drawBar').addEventListener('click', function (e) {
      var b = e.target.closest('button'), c = S.chart;
      if (!b || !c) return;
      if (b.getAttribute('data-hist')) { drawStep(c, b.getAttribute('data-hist') === 'undo' ? -1 : 1); return; }
      var tool = b.getAttribute('data-dt'), a = b.getAttribute('data-da'), d = selectedDrawing(c);
      if (a !== 'clear') c.draw.clearArmed = false;
      if (tool) { c.draw.tool = c.draw.tool === tool ? null : tool; c.draw.pending = null; c.draw.sel = null; if (c.draw.tool) drawRecentAdd(tool); }
      if (a === 'done') { setMode(null); return; }
      if (a === 'delete' && d) { c.draw.list = c.draw.list.filter(function (x) { return x !== d; }); c.draw.sel = null; saveDrawings(c); }
      if (a === 'clear') { if (c.draw.clearArmed) { c.draw.list = []; c.draw.sel = null; c.draw.clearArmed = false; saveDrawings(c); } else c.draw.clearArmed = true; }
      if (a === 'color' && d) { d.color = DRAW.COLORS[(DRAW.COLORS.indexOf(d.color) + 1) % DRAW.COLORS.length]; c.draw.lastColor = d.color; saveDrawings(c); }
      if (a === 'tools') { openSheet('drawtools'); return; }
      if (a === 'text' && d) { openSheet('drawtext'); return; }
      var cyc = function (list, v) { return list[(list.indexOf(v) + 1) % list.length]; };
      if (a === 'width' && d) { d.width = cyc([1, 1.5, 2, 3, 4], d.width || 1.5); saveDrawings(c); }
      if (a === 'style' && d) { d.style = cyc(['solid', 'dashed', 'dotted'], d.style || 'solid'); saveDrawings(c); }
      if (a === 'fill' && d) { d.fill = d.fill === false; saveDrawings(c); }
      if (a === 'extend' && d) { d.extend = cyc(['none', 'right', 'left', 'both'], d.extend || 'none'); saveDrawings(c); }
      if (a === 'lock' && d) { d.locked = !d.locked; saveDrawings(c); }
      if (a === 'hide' && d) { d.hidden = true; c.draw.sel = null; saveDrawings(c); }
      if (a === 'clone' && d) {
        var cl = DRAW.normalize(JSON.parse(JSON.stringify(d))), shift = 5 * (c.ticks && c.tickSecs ? c.ticks : c.tf * 60);
        cl.id = drawId(c); cl.pts = cl.pts.map(function (q) { return { t: q.t + shift, p: q.p }; });
        c.draw.list.push(DRAW.normalize(cl)); c.draw.sel = cl.id; saveDrawings(c);
      }
      if (a === 'magnet') LS.setItem('cd_drawmag', drawMagnet() ? '0' : '1');
      if (a === 'keep') LS.setItem('cd_drawkeep', drawKeep() ? '0' : '1');
      if (a === 'lockall') { var allL = c.draw.list.every(function (x) { return x.locked; }); c.draw.list.forEach(function (x) { x.locked = !allL; }); saveDrawings(c); }
      if (a === 'hideall') { var anyOn = c.draw.list.some(function (x) { return !x.hidden; }); c.draw.list.forEach(function (x) { x.hidden = anyOn; }); if (anyOn) c.draw.sel = null; saveDrawings(c); }
      if (a === 'alert' && d) addAlert({ kind: 'price', op: 'cross', price: d.a.p }, c.inst);
      refreshDrawings(c);
    });
    $('replayBar').addEventListener('click', function (e) {
      var b = e.target.closest('button'), c = S.chart;
      if (!b || !c || !c.replay) return;
      var a = b.getAttribute('data-rp'), r = c.replay;
      function play() { r.timer = setInterval(function () { if (S.chart === c && c.replay) replayStep(c); }, 1000 / r.speed); }
      if (a === 'exit') { stopReplay(c); return; }
      if (a === 'trade') { S.ticket = null; openSheet('trade'); return; }
      if (a === 'strats') { S.strat = S.strat || { id: null, exp: 0, width: 2, lots: 1, product: 'MIS' }; S.strat.tab = S.rp && (S.rp.acct.strategies || []).length ? 'open' : 'strategies'; openSheet('strat'); return; }
      if (a === 'step') replayStep(c);
      if (a === 'play') { if (r.timer) { clearInterval(r.timer); r.timer = null; } else play(); }
      if (c.replay) renderReplayBar();
    });
    $('replayBar').addEventListener('change', function (e) {   // the speed typed by hand: 0.25 to 60 steps a second
      var el = e.target, c = S.chart;
      if (!el.getAttribute || !el.getAttribute('data-rp-speed') || !c || !c.replay) return;
      var v = Number(el.value), r = c.replay;
      if (!(v >= 0.25 && v <= 60)) { el.value = r.speed; return; }
      r.speed = v;
      if (r.timer) { clearInterval(r.timer); r.timer = setInterval(function () { if (S.chart === c && c.replay) replayStep(c); }, 1000 / r.speed); }
      renderReplayBar();
    });
    $('sheetClose').addEventListener('click', closeSheet);
    $('sheetBody').addEventListener('click', function (e) {
      var cb = e.target.closest && e.target.closest('td[data-cbuy]');
      if (cb) { cartFormOpen(cb.getAttribute('data-cbuy')); return; }
      var pl = !e.target.closest('button') && e.target.closest('[data-plibrow], li.plibn');   // a tap on a built-in's name adds it, like Add
      if (pl) {
        var plKey = pl.getAttribute('data-plibrow') || pl.getAttribute('data-plib'), plList = pineChart();
        plList.push(pineNewEntry(plList, 'b:' + plKey)); pineChartSave(plList); closeSheet(); scheduleIndicators(); return;
      }
      var b = e.target.closest('button');
      if (!b) return;
      var add = b.getAttribute('data-add'), ct = b.getAttribute('data-ctype'), act = b.getAttribute('data-act'), row = b.closest('.srow');
      if (add) { var l = studies(), nid = l.reduce(function (m, st) { return Math.max(m, +st.id || 0); }, 0) + 1; l.push({ id: nid, type: add, p: STUDY.defaults(add) }); saveStudies(l); }
      if (ct) { setChartType(ct); closeSheet(); return; }
      if (b.getAttribute('data-secs')) { setTickTf(+b.getAttribute('data-secs'), true); closeSheet(); return; }
      if (b.getAttribute('data-ticks')) { setTickTf(+b.getAttribute('data-ticks')); closeSheet(); return; }
      if (b.getAttribute('data-secgo')) {
        var sraw = ($('secIn') ? $('secIn').value : '').trim(), sn = Number(sraw);
        if (!/^\d+$/.test(sraw) || sn < 1 || sn > 59) { if ($('secMsg')) $('secMsg').textContent = 'Enter a whole number of seconds from 1 to 59.'; return; }
        setTickTf(sn, true); closeSheet(); return;
      }
      if (b.getAttribute('data-mingo')) {
        var mraw = ($('minIn') ? $('minIn').value : '').trim(), mn = Number(mraw);
        if (!/^\d+$/.test(mraw) || mn < 1 || mn > 1439) { if ($('minMsg')) $('minMsg').textContent = 'Enter a whole number of minutes from 1 to 1439.'; return; }
        setTf(mn); closeSheet(); return;
      }
      if (b.getAttribute('data-tickgo')) {
        var raw = ($('tickIn') ? $('tickIn').value : '').trim(), tn = Number(raw);
        if (!/^\d+$/.test(raw) || tn < 2 || tn > 100000) { if ($('tickMsg')) $('tickMsg').textContent = 'Enter a whole number of ticks from 2 to 100000.'; return; }
        setTickTf(tn); closeSheet(); return;
      }
      if (b.getAttribute('data-export')) { closeSheet(); exportCsv(b.getAttribute('data-export')); return; }
      if (b.getAttribute('data-tl')) { tradeLineAction(b.getAttribute('data-tl')); return; }
      if (b.getAttribute('data-laysave')) {
        var lname = $('layName').value, snap = LAYOUT.snapshot(function (k) { return LS.getItem(k); }, S.chart ? { inst: S.chart.inst, tf: S.chart.tf } : null);
        if (!lname.trim()) { flash('Type a name for the layout first.'); return; }
        LS.setItem('cd_layouts', JSON.stringify(LAYOUT.savedAdd(savedLayouts(), lname, snap, Date.now()))); log('Layout saved: ' + lname.trim()); flash('Layout saved: ' + lname.trim()); openSheet('layout'); return;
      }
      if (b.getAttribute('data-laydel')) { var ld = savedLayouts(); ld.splice(+b.getAttribute('data-laydel'), 1); LS.setItem('cd_layouts', JSON.stringify(ld)); openSheet('layout'); return; }
      if (b.getAttribute('data-layload')) { loadSavedLayout(savedLayouts()[+b.getAttribute('data-layload')]); return; }
      if (b.getAttribute('data-lay')) { var lyk = layoutGet(); layoutSave(Object.assign({}, lyk, { kind: b.getAttribute('data-lay') })); applyLayout(); openSheet('layout'); return; }
      if (b.getAttribute('data-dtool') && S.chart) {
        var dc = S.chart;
        dc.draw.tool = b.getAttribute('data-dtool'); dc.draw.pending = null; dc.draw.sel = null; drawRecentAdd(dc.draw.tool);
        closeSheet(); if (S.mode !== 'draw') setMode('draw', true); refreshDrawings(dc); return;
      }
      if (b.getAttribute('data-act') === 'drawTextSave' && S.chart) {
        var dts = selectedDrawing(S.chart);
        if (dts) { dts.text = ($('drawTextIn').value || '').slice(0, 300); saveDrawings(S.chart); }
        closeSheet(); refreshDrawings(S.chart); return;
      }
      if (pineAct(b)) return;
      if (b.getAttribute('data-q')) { quantAct(b.getAttribute('data-q'), b.getAttribute('data-qv')); return; }
      if (b.getAttribute('data-mtool') && S.chart) { runTool(S.chart, b.getAttribute('data-mtool')); return; }
      if (b.getAttribute('data-act') === 'psMenu') { openSheet('pscale'); return; }
      if (b.getAttribute('data-rp')) { rptAct(b.getAttribute('data-rp'), b.getAttribute('data-rpv')); return; }
      if (b.getAttribute('data-spv')) { spotAct(b.getAttribute('data-spv')); return; }
      if (b.getAttribute('data-bk')) { if (b.getAttribute('data-bk') === 'go') restoreApply(); else { S.restore = null; closeSheet(); } return; }
      if (b.getAttribute('data-aiq')) { var qq = CLAUDE.QUICK.filter(function (x) { return x[0] === b.getAttribute('data-aiq'); })[0]; if (qq) claudeAsk(qq[1]); return; }
      if (b.getAttribute('data-ai')) {
        var aa = b.getAttribute('data-ai'), ach = claudeChat();
        if (aa === 'save') {
          var key = ($('aiKey').value || '').trim(), md = $('aiModel').value;
          if (!/^sk-ant-/.test(key)) { flash('A Claude API key starts with sk-ant-'); return; }
          LS.setItem('cd_claude', JSON.stringify({ key: key, model: md })); S.aiSetup = false; flash('Claude is ready'); renderSheet(); return;
        }
        if (aa === 'setup') { S.aiSetup = true; renderSheet(); return; }
        if (aa === 'clear') { S.ai = null; renderSheet(); return; }
        if (aa === 'send') { var qv = $('aiQ').value; ach.retry = ''; claudeAsk(qv); return; }
      }
      if (b.getAttribute('data-msrc')) { S.moodSrc = b.getAttribute('data-msrc'); renderSheet(); return; }
      if (b.getAttribute('data-mh')) { S.moodH = +b.getAttribute('data-mh'); renderSheet(); return; }
      if (b.getAttribute('data-msh')) { S.msH = +b.getAttribute('data-msh'); renderSheet(); return; }
      if (b.getAttribute('data-msmode')) { S.msMode = b.getAttribute('data-msmode'); renderSheet(); return; }
      if (b.getAttribute('data-msm')) { S.msHold = b.getAttribute('data-msm') === 'hold'; renderSheet(); return; }
      if (b.getAttribute('data-ons') === 'csv') { saveCsv('chartdesk-overnight-straddle-' + today() + '.csv', onsCsv()); return; }
      if (b.getAttribute('data-mood')) {
        var mv = b.getAttribute('data-mood');
        if (mv === 'go') { var gofn = S.moodGo; S.moodGo = null; closeSheet(); log('Traded against the market mood: ' + (S.moodMsg || '')); if (gofn) gofn(); return; }
        if (mv === 'stop') { S.moodGo = null; closeSheet(); flash('Not traded'); return; }
        if (mv === 'news') { loadNews().then(function () { if (S.sheet === 'mood') renderSheet(); moodRender(); }); flash('Loading headlines…'); return; }
        if (mv === 'stats') { openSheet('moodstats'); return; }
        if (mv === 'sig') { openSheet('moodsig'); return; }
        if (mv === 'gtsave') { var gr = S.gtLast; if (gr) saveCsv('neondesk-mood-trades-' + gr.u + '-' + today() + '.csv', moodGtCsv(gr)); return; }
        if (mv === 'sigsave') { var sr = S.msLast; if (sr) saveCsv('neondesk-mood-signals-' + sr.u + '-' + today() + '.csv', moodSigCsv(sr)); return; }
        if (mv === 'arcsave') { moodAllDataCsv().then(function (ac) { if (ac.n) saveCsv('neondesk-mood-all-data-' + today() + '.csv', ac.text); else flash('Nothing saved yet'); }); return; }
        if (mv === 'btall') { moodBacktestAll(); return; }
        if (mv === 'btallsave') { var ac = moodBtAllCsv(); if (ac.n) saveCsv('neondesk-mood-backtest-all-' + today() + '.csv', ac.text); else flash('Run the backtest first'); return; }
        if (mv === 'bt') { var bu = S.chart && S.chart.inst ? moodUnd(S.chart.inst) : null; if (bu) { if (S.moodBt && S.moodBt[bu]) S.moodBt[bu].rows = null; moodBacktest(bu); renderSheet(); } return; }
        if (mv === 'btsave') {
          var su = S.chart && S.chart.inst ? moodUnd(S.chart.inst) : null, sb = su && S.moodBt && S.moodBt[su], mm = {};
          if (sb && sb.rows) { mm[su] = sb.rows; saveCsv('neondesk-mood-backtest-' + su + '-' + today() + '.csv', rowsCsv(mm).text); }
          return;
        }
        if (mv === 'tuneok' || mv === 'tunereset') { var tu = S.chart && S.chart.inst ? moodUnd(S.chart.inst) : null; if (tu) { tuneApprove(tu, mv === 'tuneok' ? moodTuneRun(tu, true).w : null); flash(mv === 'tuneok' ? 'Weights approved for ' + tu : 'Back to the default weights'); renderSheet(); moodRender(); } return; }
        if (mv === 'csv' || mv === 'save') {
          var csv = moodCsv();
          if (mv === 'save') saveCsv('neondesk-mood-journal-' + today() + '.csv', csv.text); else { copyText(csv.text); flash(csv.n + ' rows copied'); }
          return;
        }
        if (mv === 'clear') { var ku = S.chart && S.chart.inst ? moodUnd(S.chart.inst) : null; if (ku) { delete moodLog()[ku]; LS.setItem('cd_mood_log', JSON.stringify(moodLog())); } renderSheet(); return; }
        if (mv === 'off') { LS.setItem('cd_mood', '0'); closeSheet(); moodRender(); syncSubscriptions(); flash('Market mood hidden (Settings → Market mood brings it back)'); return; }
        return;
      }
      if (b.getAttribute('data-rmod')) { closeSheet(); if (b.getAttribute('data-rmod') === 'send') liveModifySend(); else S.rmod = null; return; }
      if (b.getAttribute('data-rl')) { realLineAction(b.getAttribute('data-rl')); return; }
      if (b.getAttribute('data-live')) { if (b.getAttribute('data-live') === 'send') { closeSheet(); liveSend(); } else { S.liveReq = null; closeSheet(); } return; }
      if (b.getAttribute('data-acct')) {
        var av = b.getAttribute('data-acct');
        S.kiteErr = ''; S.acctDirty = false;
        if ((av === 'real' || av === 'kite') && acctMode() !== av) S.acctAsk = av;
        else if (av === 'kiteok') { S.acctAsk = false; LS.setItem('cd_acct', 'kite'); S.live = null; log('Account set to REAL (Zerodha Kite)'); acctApply(); liveRefresh('funds'); }
        else if (av === 'kitesave') {
          var kk = ($('kiteKey').value || '').trim(), ks = ($('kiteSecret').value || '').trim();
          if (!kk || !ks) { flash('Enter both the API key and the API secret.'); return; }
          LS.setItem('cd_kite', JSON.stringify({ key: kk, secret: ks })); LS.removeItem('cd_kite_sess'); S.kiteIdx = null;
        }
        else if (av === 'kiteforget') { LS.removeItem('cd_kite'); LS.removeItem('cd_kite_sess'); }
        else if (av === 'pxsave' || av === 'pxtest') {
          var pcfg = { host: ($('pxHost').value || '').trim(), port: ($('pxPort').value || '').trim(), user: ($('pxUser').value || '').trim(), pass: $('pxPass').value || '',
            kite: $('pxKite').checked, angel: $('pxAngel').checked };
          if (!pcfg.host || !/^\d+$/.test(pcfg.port)) { S.pxMsg = 'Enter the proxy host and port.'; renderSheet(); return; }
          LS.setItem('cd_proxy', JSON.stringify(pcfg)); LS.removeItem('cd_proxy_draft'); log('Static IP proxy saved: ' + pcfg.host + ':' + pcfg.port);
          S.pxMsg = av === 'pxsave' ? 'Saved. Orders' + (pcfg.kite ? ' to Kite' : '') + (pcfg.angel ? (pcfg.kite ? ' and Angel One' : ' to Angel One') : '') + ' go through ' + pcfg.host + '.' : 'Testing…';
          if (av === 'pxtest') {
            proxyHttp('GET', 'https://api64.ipify.org', null, {}, pcfg).then(function (r) {
              S.pxMsg = r.status === 200 ? 'Through the proxy the world sees: ' + r.text.trim() + '. This is the IP to register with your broker.' : 'The test site answered HTTP ' + r.status + '.';
            }).catch(function (e) { S.pxMsg = 'Test failed: ' + e.message; }).then(function () { log('Proxy test: ' + S.pxMsg); if (S.sheet === 'acct') renderSheet(); });
          }
        }
        else if (av === 'pxoff') { LS.removeItem('cd_proxy'); LS.removeItem('cd_proxy_draft'); S.pxMsg = 'Proxy removed: orders go directly.'; }
        else if (av === 'kitelogout') { LS.removeItem('cd_kite_sess'); S.live = null; acctFundsShow(); log('Kite: logged out'); }
        else if (av === 'kitetoken') {
          kiteLogin($('kiteRedir').value).then(function () { if (S.sheet === 'acct') renderSheet(); })
            .catch(function (e) { S.kiteErr = e.message; log('Kite login failed: ' + e.message); if (S.sheet === 'acct') renderSheet(); });
          flash('Logging in to Kite…'); return;
        }
        else if (av === 'realok') { S.acctAsk = false; S.live = null; LS.setItem('cd_acct', 'real'); log('Account set to REAL (Angel One)'); acctApply(); liveRefresh('funds'); }
        else if (av === 'paper') { S.acctAsk = false; S.live = null; LS.setItem('cd_acct', 'paper'); log('Account set to paper'); acctApply(); if (!$('paperView').hidden) { $('realBox').hidden = true; renderPaper(); } }
        else if (av === 'refresh') liveRefresh('funds');
        else if (av === 'open') { closeSheet(); $('openPaper').click(); return; }
        renderSheet(); return;
      }
      if (b.getAttribute('data-ps')) { psAct(b.getAttribute('data-ps'), b.getAttribute('data-psv')); return; }
      if (b.getAttribute('data-plus')) { plusAct(b.getAttribute('data-plus')); return; }
      if (b.getAttribute('data-act') === 'ccSaveDef') { LS.setItem('cd_chartcfg_def', JSON.stringify(chartCfg())); flash('Saved as your default chart settings.'); openSheet('chartcfg'); return; }
      if (b.getAttribute('data-act') === 'ccApplyDef') { var cdef = LS.getItem('cd_chartcfg_def'); if (cdef) { LS.setItem('cd_chartcfg', cdef); chartCfgChanged(); openSheet('chartcfg'); } return; }
      if (b.getAttribute('data-act') === 'ccReset') { LS.removeItem('cd_chartcfg'); chartCfgChanged(); openSheet('chartcfg'); return; }
      if (b.getAttribute('data-pact') && S.chart && S.chart.paneLayout) {
        var pc = S.chart, l2 = pc.paneLayout, pidx = S.paneSel, pact = b.getAttribute('data-pact'), pit = b.getAttribute('data-pitem'), head = (l2.panes[pidx] || [])[0], n2 = l2;
        if (pact === 'up') n2 = PANES.moveUp(l2, head); if (pact === 'down') n2 = PANES.moveDown(l2, head);
        if (pact === 'max') n2 = PANES.toggleMax(l2, pidx); if (pact === 'collapse') n2 = PANES.toggleCollapse(l2, pidx);
        if (pact === 'mergeall') n2 = PANES.mergeAll(l2);
        if (pact === 'newpane') n2 = PANES.toNewPane(l2, pit); if (pact === 'above') n2 = PANES.toPane(l2, pit, -1); if (pact === 'below') n2 = PANES.toPane(l2, pit, 1);
        if (pact === 'price') n2 = PANES.toPrice(l2, pit);
        if (pact === 'delete') { var rr = PANES.remove(l2, pidx); n2 = rr.layout; paneDeleteItems(rr.removed); }
        if (/^pin/.test(pact)) { var pins = panePins(); pins[pit] = pact.slice(3); LS.setItem('cd_panepins', JSON.stringify(pins)); }
        pc.paneLayout = n2; paneSave(n2); paneApply(pc); closeSheet(); redraw(pc); scheduleIndicators(); return;
      }
      if (b.getAttribute('data-stt')) { S.stTab = b.getAttribute('data-stt'); renderSheet(); return; }
      if (b.getAttribute('data-sttab') && S.strat) {
        S.strat.tab = b.getAttribute('data-sttab');
        if (S.strat.tab !== 'chain') chainStop();
        S.cartForm = null; S.cartMsg = '';
        renderSheet(); syncSubscriptions(); return;
      }
      if (b.getAttribute('data-oexit') || b.getAttribute('data-ostrat') || b.getAttribute('data-olv') || b.getAttribute('data-ospot')) {
        var OX = sctx(), OA = OX.A, oqs = OX.quotes(), ex = function (k) { var n = OA.trades.length, o5 = PAPER.exitPosition(OA, k, oqs[k], OX.now); OA.trades.slice(n).forEach(OX.fill); return o5; };
        if (b.getAttribute('data-ospot')) { S.spotKey = b.getAttribute('data-ospot'); openSheet('spotlv'); return; }
        if (b.getAttribute('data-oexit')) { var ok5 = b.getAttribute('data-oexit'); if (!OX.replay && botOwns(ok5)) botExitFor(botOwns(ok5), 'you closed it in Option strategies'); else ex(ok5); }
        var sid = b.getAttribute('data-ostrat') || b.getAttribute('data-olv'), st5 = sid && (OA.strategies || []).filter(function (x) { return x.id === sid; })[0];
        if (st5 && b.getAttribute('data-ostrat')) st5.keys.slice().reverse().forEach(function (k) { if (OA.pos[k] && OA.pos[k].qty) ex(k); });
        if (st5 && b.getAttribute('data-olv')) {
          var tg = parseFloat((document.querySelector('[data-otgt="' + sid + '"]') || {}).value) || 0, sp5 = parseFloat((document.querySelector('[data-ostp="' + sid + '"]') || {}).value) || 0;
          st5.target = Math.abs(tg); st5.stop = Math.abs(sp5); st5.done = null;
          flash(st5.target || st5.stop ? 'Exit levels set: ' + (st5.target ? '+₹' + fmt(st5.target) : '—') + ' / ' + (st5.stop ? '−₹' + fmt(st5.stop) : '—') : 'Exit levels removed');
        }
        OX.done(); renderSheet(); return;
      }
      if (act === 'cartAdd' || act === 'cartClearAdd') { cartAddFromForm(act === 'cartClearAdd'); return; }
      if (act === 'cartFormClose') { S.cartForm = null; if ($('cartFormBox')) $('cartFormBox').innerHTML = ''; return; }
      if (act === 'stCart') { stratToCart(); return; }
      if (act === 'cartExec') { cartExecute(); return; }
      if (act === 'cartClear') { cartSave([]); S.cartMsg = ''; renderSheet(); syncSubscriptions(); return; }
      if (b.getAttribute('data-clrm')) { var cr = cartLoad(); cr.splice(+b.getAttribute('data-clrm'), 1); cartSave(cr); renderSheet(); syncSubscriptions(); return; }
      if (b.getAttribute('data-stk') && S.strat && S.stratLast) {   // − / +: one strike lower or higher for that leg
        var sk = b.getAttribute('data-stk').split(':'), lg = S.stratLast.legs[+sk[0]];
        if (lg) { S.strat.over = S.strat.over || {}; S.strat.over[+sk[0]] = PAPER.stepStrike(S.stratLast.strikes, lg.strike, +sk[1]); }
        renderSheet(); return;
      }
      if (act === 'stReset' && S.strat) { S.strat.over = {}; renderSheet(); return; }
      if (b.getAttribute('data-st')) { S.strat.id = b.getAttribute('data-st'); S.strat.over = {}; renderSheet(); return; }
      if (act === 'vsSet') { openSheet('vst'); return; }
      if (act === 'mppSet') { openSheet('mppset'); return; }
      if (act === 'stExport') {
        var exs = pineChart().filter(function (x) { return String(x.id) === String(S.pineSt); })[0], exst = exs && S.chart && S.chart.pine && S.chart.pine[exs.id], exsr = exst && exst.out && exst.out.strategy;
        if (exsr) saveCsv(String(pineName(exs)).replace(/[^A-Za-z0-9._-]+/g, '_') + '_trades_' + today() + '.csv', strategyCsv(exsr, barsFor(S.chart)));
        return;
      }
      if (act === 'rules') { S.ruleDraft = null; S.rulePreviewOn = false; S.ruleMsg = ''; openSheet('rules'); rulePreviewRedraw(); return; }
      if (act === 'botPanel') { openSheet('bot'); return; }
      if (act === 'ruleNew') { S.ruleDraft = newRule(); S.ruleMsg = ''; openSheet('ruleEdit'); return; }
      if (b.getAttribute('data-rule-copy') || b.getAttribute('data-rule-edit')) {
        var srcRule = ruleById(b.getAttribute('data-rule-copy') || b.getAttribute('data-rule-edit'));
        if (!srcRule) return;
        S.ruleDraft = RULES.copy(srcRule); S.ruleMsg = '';
        if (b.getAttribute('data-rule-copy')) { S.ruleDraft.id = ''; S.ruleDraft.name = srcRule.name + ' (copy)'; }
        openSheet('ruleEdit'); return;
      }
      if (b.getAttribute('data-rule-del')) {
        var delId = b.getAttribute('data-rule-del');
        LS.setItem('cd_rules', JSON.stringify(userRules().filter(function (r) { return r.id !== delId; })));
        flash('Rule deleted'); renderSheet(); return;
      }
      if (act === 'ruleAdd') { S.ruleDraft[b.getAttribute('data-side')].conds.push(newRule().buy.conds[0]); renderSheet(); rulePreviewRedraw(); return; }
      if (b.getAttribute('data-rdel')) { var rd = b.getAttribute('data-rdel').split(':'); S.ruleDraft[rd[0]].conds.splice(+rd[1], 1); renderSheet(); rulePreviewRedraw(); return; }
      if (act === 'ruleFlip') { S.ruleDraft.sell = RULES.flip(S.ruleDraft.buy); renderSheet(); rulePreviewRedraw(); return; }
      if (act === 'ruleSave') {
        var dr = S.ruleDraft, why = RULES.validate(dr);
        if (why) { S.ruleMsg = why; renderSheet(); return; }
        if (!dr.id) dr.id = 'u' + Date.now().toString(36);
        var mineR = userRules().filter(function (r) { return r.id !== dr.id; });
        mineR.push(dr); LS.setItem('cd_rules', JSON.stringify(mineR));
        S.ruleDraft = null; S.rulePreviewOn = false; S.ruleMsg = '';
        flash('Saved ' + dr.name); openSheet('rules'); rulePreviewRedraw(); return;
      }
      if (act === 'botGo' || act === 'botStop' || act === 'botExit') {
        var bslot = +b.getAttribute('data-slot') || 1, BB = botFor(bslot);
        if (act === 'botGo') { LS.setItem('cd_botarmed_' + bslot, today()); BB.lastBar = 0; BB.eng.st.fundsPaused = false; BB.eng.note('Started for today'); }
        if (act === 'botStop') { LS.removeItem('cd_botarmed_' + bslot); BB.eng.st.next = null; BB.eng.note('Stopped taking signals for today'); }
        if (act === 'botExit') { BB.eng.exitNow('you pressed Exit the trade now'); BB.lastStep = -1e9; botKick(bslot); }
        syncSubscriptions(); renderBotButtons(); renderSheet(); return;
      }
      if (act === 'vsReset') { LS.removeItem('cd_vst'); renderSheet(); scheduleIndicators(); if (S.chart) loadRelated(S.chart); return; }
      if (act === 'stPlace') { placeStrategy(); return; }
      if (b.getAttribute('data-tk-side')) { S.ticket.side = b.getAttribute('data-tk-side'); renderSheet(); return; }
      if (act === 'tkPlace') {
        var ti2 = tradeInst(S.chart), T2 = S.ticket;
        if (!ti2) return;
        var req2 = { key: keyOf(ti2), inst: instLite(ti2), side: T2.side, qty: Math.round(T2.lots) * (ti2.lot || 1), type: T2.type, product: T2.product,
          price: T2.type === 'LIMIT' || T2.type === 'SL' ? T2.price || +($('tkPrice') ? $('tkPrice').value : 0) : 0, trigger: T2.type === 'SL' || T2.type === 'SLM' ? T2.trigger : 0,
          sl: T2.sl || 0, tp: T2.tp || 0 }, rp2 = S.chart.replay && S.rp;
        closeSheet();
        var go2 = function () { (rp2 ? replayPlace : acctReal() ? liveSubmit : paperPlace)(req2); };
        if (rp2) go2(); else moodGuard(req2, go2);
        return;
      }
      if (act === 'remove' && row) saveStudies(studies().filter(function (st) { return String(st.id) !== row.getAttribute('data-sid'); }));
      if (act === 'color' && row) {
        var l2 = studies();
        l2.forEach(function (st) { if (String(st.id) === row.getAttribute('data-sid')) { var cur = st.color || STUDY.find(st.type).colors[0]; st.color = DRAW.COLORS[(DRAW.COLORS.indexOf(cur) + 1) % DRAW.COLORS.length]; } });
        saveStudies(l2);
      }
      if (act === 'addAlert') {
        var asym = alertSymbols().filter(function (i) { return keyOf(i) === ($('alSym') ? $('alSym').value : ''); })[0], av = parseFloat(String($('alPx').value).replace('−', '-'));
        if (asym && isFinite(av)) {
          if ($('alKind').value === 'pct') { if (av !== 0) addAlert({ kind: 'pct', op: $('alOp').value, pct: av }, asym); }
          else if (av > 0) addAlert({ kind: 'price', op: $('alOp').value, price: av }, asym);
        }
      }
      if (act === 'toggleAlert' && row) { alerts().forEach(function (a) { if (String(a.id) === row.getAttribute('data-aid')) { a.on = !a.on; if (a.on) delete a.fired; } }); saveAlerts(alerts()); syncSubscriptions(); renderSheet(); }
      if (act === 'delAlert' && row) { saveAlerts(alerts().filter(function (a) { return String(a.id) !== row.getAttribute('data-aid'); })); syncSubscriptions(); }
      renderSheet();
    });
    $('sheetBody').addEventListener('change', function (e) {
      var el = e.target, row = el.closest('.srow');
      if (el.getAttribute('data-script')) { var p = {}; p[el.getAttribute('data-script')] = el.checked; setIndCfg(p); }
      if (el.id === 'liveProt') { var pv = parseFloat(el.value); if (pv >= 0.1 && pv <= 10) LS.setItem('cd_live_prot', String(pv)); renderSheet(); return; }
      if (el.id === 'liveConf') { LS.setItem('cd_live_confirm', el.checked ? '1' : '0'); return; }
      if (el.id === 'rpFrom' || el.id === 'rpTo') { var rs = rptState(); rs[el.id === 'rpFrom' ? 'from' : 'to'] = el.value; renderSheet(); return; }
      if (el.id === 'oiChk') {
        var oiL = pineChart().filter(function (x) { return x.sid !== 'b:oi'; });
        if (el.checked) oiL.push(pineNewEntry(oiL, 'b:oi'));
        pineChartSave(oiL); scheduleIndicators();
      }
      if (el.getAttribute('data-param') && row) {
        var l = studies();
        l.forEach(function (st) { if (String(st.id) === row.getAttribute('data-sid')) st.p[el.getAttribute('data-param')] = el.value; });
        saveStudies(l); renderSheet();
      }
      if (el.id === 'alApex' && S.chart) setApexAlert(S.chart.inst, el.checked);
      if (el.id === 'mppSpan') setIndCfg({ mppSpan: el.value === 'rolling' ? 'rolling' : 'session' });
      if (el.id === 'mppExp') setIndCfg({ mppExp: el.value === 'next' ? 'next' : 'near' });
      if (el.id === 'mppSide') { var sd = Math.round(+el.value); if (sd >= 1 && sd <= 40) setIndCfg({ mppSide: sd }); else el.value = indCfg().mppSide || 15; }
      if (el.id === 'mppShowMp') setIndCfg({ mppMax: el.checked });
      if (el.id === 'mppShowPcr') setIndCfg({ mppPcr: el.checked });
      if (el.id === 'alSym' || el.id === 'alKind') { S.alertSym = $('alSym').value; S.alertKind = $('alKind').value; renderSheet(); }
      if (el.getAttribute('data-bottrade')) {
        var tsl = +el.getAttribute('data-bottrade');
        if (S.bots[tsl] && S.bots[tsl].eng.st.pos) { flash('Close the bot’s open trade first'); renderSheet(); return; }
        LS.setItem('cd_bottrade_' + tsl, el.value); if (S.bots[tsl]) { S.bots[tsl].lastBar = 0; S.bots[tsl].candKey = ''; }
        botCands(tsl); renderSheet(); return;
      }
      if (el.getAttribute('data-botshort')) { LS.setItem('cd_botshort_' + el.getAttribute('data-botshort'), el.checked ? '1' : '0'); renderSheet(); return; }
      if (el.getAttribute('data-botshow')) { LS.setItem('cd_botshow_' + el.getAttribute('data-botshow'), el.checked ? '1' : '0'); scheduleIndicators(); return; }
      if (el.getAttribute('data-botsrc')) {
        var sslot = +el.getAttribute('data-botsrc');
        LS.setItem('cd_botsrc_' + sslot, el.value);
        if (S.bots[sslot]) S.bots[sslot].lastBar = 0;   // the new source starts with the next closed candle
        scheduleIndicators();
        if (sslot === 2 && el.value === 'vst' && S.chart2 && !S.chart2.d1) loadDaily(S.chart2);
        renderSheet(); return;
      }
      if (S.sheet === 'ruleEdit' && S.ruleDraft) {
        var ra, rv = el.value;
        if (el.id === 'ruleName') S.ruleDraft.name = rv;
        else if (el.id === 'rulePreview') S.rulePreviewOn = el.checked;
        else if (el.id === 'ruleExit') { S.ruleDraft.exit.method = rv; renderSheet(); }
        else if (el.id === 'ruleLen') S.ruleDraft.exit.len = +rv;
        else if (el.getAttribute('data-rexit')) S.ruleDraft.exit[el.getAttribute('data-rexit')] = +rv;
        else if (el.getAttribute('data-rmode')) S.ruleDraft[el.getAttribute('data-rmode')].mode = rv;
        else if (el.getAttribute('data-rcmp')) { ra = ruleAt(el.getAttribute('data-rcmp')); ra.c.op = rv; }
        else if (el.getAttribute('data-rop')) { ra = ruleAt(el.getAttribute('data-rop')); ra.c[ra.pos] = operandFromKey(rv, ra.c[ra.pos]); renderSheet(); }
        else if (el.getAttribute('data-rnum')) { ra = ruleAt(el.getAttribute('data-rnum')); ra.c[ra.pos].value = rv === '' ? '' : +rv; }
        else if (el.getAttribute('data-rparam')) { ra = ruleAt(el.getAttribute('data-rparam')); ra.c[ra.pos].params[ra.key] = +rv; }
        else return;
        S.ruleMsg = ''; rulePreviewRedraw(); return;
      }
      if (el.id === 'rpBotOn') {
        if (el.checked) LS.setItem('cd_rpbot', '1'); else LS.removeItem('cd_rpbot');
        if (S.chart && S.chart.replay && S.rp) { if (el.checked) rpBotsStart(); else { S.rpBots = null; S.rpBusy = false; } }
        renderSheet(); return;
      }
      if (el.getAttribute('data-bot') && el.getAttribute('data-bot-slot')) {
        var bsl = +el.getAttribute('data-bot-slot'), bk = el.getAttribute('data-bot'), bp = botCfg(bsl), typed = el.type === 'checkbox' ? el.checked : el.value;
        bp[bk] = typed;
        var bs = BOT.clean(bp);
        LS.setItem('cd_bot_' + bsl, JSON.stringify(bs));
        if (S.bots[bsl]) S.bots[bsl].eng.cfg = bs;
        if (String(bs[bk]) !== String(typed)) renderSheet();   // show the cleaned value
        return;
      }
      if (el.getAttribute('data-vs')) {
        var vk = el.getAttribute('data-vs'), vp = vstCfg(), before = vp.useBreadth;
        vp[vk] = el.type === 'checkbox' ? el.checked : el.value;
        var saved = saveVst(vp);
        if (String(saved[vk]) !== String(el.type === 'checkbox' ? el.checked : el.value)) renderSheet();   // show the clamped or restored value
        if (saved.useBreadth !== before && S.chart) loadRelated(S.chart);
        scheduleIndicators();
      }
      if (el.id === 'cartTgt' || el.id === 'cartStop') {
        var cx = cartExitLoad();
        cx[el.id === 'cartTgt' ? 'target' : 'stop'] = Math.max(0, +el.value || 0);
        LS.setItem('cd_cartexit', JSON.stringify(cx)); return;
      }
      if (el.getAttribute('data-clside') || el.getAttribute('data-cllots') || el.getAttribute('data-cltype') || el.getAttribute('data-clprice') || el.getAttribute('data-clsl') || el.getAttribute('data-cltp')) {
        var ce = cartLoad(), ci = +(el.getAttribute('data-clside') || el.getAttribute('data-cllots') || el.getAttribute('data-cltype') || el.getAttribute('data-clprice') || el.getAttribute('data-clsl') || el.getAttribute('data-cltp')), cl = ce[ci];
        if (!cl) return;
        if (el.getAttribute('data-clside')) cl.side = el.value;
        if (el.getAttribute('data-cllots')) cl.lots = Math.max(1, parseInt(el.value, 10) || 1);
        if (el.getAttribute('data-cltype')) cl.type = el.value;
        if (el.getAttribute('data-clprice')) cl.price = +el.value || 0;
        if (el.getAttribute('data-clsl')) cl.sl = +el.value || 0;
        if (el.getAttribute('data-cltp')) cl.tp = +el.value || 0;
        cartSave(ce); S.cartMsg = ''; renderSheet(); return;
      }
      if (el.getAttribute('data-stsel') && S.strat) { S.strat.over = S.strat.over || {}; S.strat.over[+el.getAttribute('data-stsel')] = +el.value; renderSheet(); return; }
      if (/^st/.test(el.id) && S.strat) {
        if (el.id === 'stExp' || el.id === 'stWidth') S.strat.over = {};   // a new expiry or width starts from the automatic strikes
        if (el.id === 'stExp') S.strat.exp = +el.value;
        if (el.id === 'stProd') S.strat.product = el.value;
        if (el.id === 'stLots') S.strat.lots = Math.max(1, parseInt(el.value, 10) || 1);
        if (el.id === 'stWidth') S.strat.width = Math.max(1, Math.min(10, parseInt(el.value, 10) || 1));
        renderSheet();
      }
      if (/^tk/.test(el.id) && S.ticket) {
        if (el.id === 'tkLots') S.ticket.lots = Math.max(1, parseInt(el.value, 10) || 1);
        if (el.id === 'tkType') { S.ticket.type = el.value; S.ticket.price = 0; S.ticket.trigger = 0; }
        if (el.id === 'tkPrice') S.ticket.price = parseFloat(el.value) || 0;
        if (el.id === 'tkTrig') S.ticket.trigger = parseFloat(el.value) || 0;
        if (el.id === 'tkProd') S.ticket.product = el.value;
        if (el.id === 'tkSl') S.ticket.sl = parseFloat(el.value) || 0;
        if (el.id === 'tkTp') S.ticket.tp = parseFloat(el.value) || 0;
        renderSheet();
      }
      if (el.id === 'ctBox') { var bx = parseFloat(el.value); if (bx > 0) LS.setItem('cd_box', String(bx)); else LS.removeItem('cd_box'); if (S.chart && S.chart.api) redraw(S.chart); }
    });
    $('chart2Change').addEventListener('click', function () { S.pickFor = 'chart2'; go('searchView'); });
  }

  /* ---------- bar replay ---------- */
  function replayCut(c, bar) {
    var end = bar.time + c.tf * 60 - 60, cut = bar.time;
    for (var i = 0; i < c.m1.length && c.m1[i].time <= end; i++) if (c.m1[i].time >= bar.time) cut = c.m1[i].time;
    return cut;
  }
  function fullBars(c) { return c.tf === 1 ? c.m1 : CD.aggregate(c.m1, c.tf, c.inst.exch); }
  /* A line in the Log on where every series really is: which pane the layout wants, which pane the chart library has
     it in, and its last value, for the series in the price pane and any out of place. */
  function paneReport(c, when) {
    if (!c || !c.api || S.chart !== c) return;
    var pi = c.paneLayout ? PANES.index(c.paneLayout, 'price') : 0, n = 0, act = function (sr) { try { return sr.getPane().paneIndex(); } catch (e) { return null; } };
    try { n = c.api.chart.panes().length; } catch (e) { n = 0; }
    var inPrice = [], off = [], val = function (sr) { try { var d = sr.lastData ? sr.lastData() : (sr.data ? sr.data().slice(-1)[0] : null); return d && d.value != null ? +(+d.value).toFixed(2) : '—'; } catch (e) { return '?'; } };
    Object.keys(c.layers || {}).forEach(function (id) {
      var sr = c.layers[id], a = act(sr), w = c.layerPane[id], name = id + (layerName(c, id) ? ' ' + layerName(c, id) : '');
      if (a === pi || (a == null && w === pi)) inPrice.push(name + '=' + val(sr));
      if (a != null && w != null && a !== w) off.push(name + ' wants ' + w + ' is in ' + a);
    });
    log('Replay panes (chart has ' + n + '): price pane ' + pi + ', candles in ' + (c.api.candles ? act(c.api.candles) : '?') + ' [' + when + ']; in the price pane: ' + (inPrice.join(', ') || 'only candles') +
      (off.length ? '; out of place: ' + off.join(', ') : '') + '; layout ' + JSON.stringify(c.paneLayout ? c.paneLayout.panes : null));
  }
  function layerName(c, id) {   // a Pine plot's title, for the report
    var m = /^pn(\d+)_(\d+)$/.exec(id), st = m && c.pine && c.pine[m[1]];
    var p = st && st.out && st.out.plots && st.out.plots.filter(function (x) { return String(x.id) === m[2]; })[0];
    return p ? '(' + p.title + ')' : '';
  }
  function startReplay(c, t) {
    var full = fullBars(c), bar = full[0];
    for (var i = 0; i < full.length && full[i].time <= t; i++) bar = full[i];
    if (!bar) { hint(''); return; }
    c.replay = { cut: replayCut(c, bar), timer: null, speed: 1 };
    startReplayAccount(c);
    c.draw.tool = null; c.draw.pending = null; c.draw.sel = null;
    setMode('replay'); hint(''); renderReplayBar(); redraw(c, true);
    drawIndicators(c);   // at once, so no indicator line from the full chart runs past the replay candle
    c.replay.steps = 0;
    setTimeout(function () { if (c.replay) paneReport(c, 'start'); }, 2000);
  }
  function replayStep(c) {
    if (S.rpBusy) return;   // a replay bot is still working through the last step (or loading an option's prices)
    var full = fullBars(c), next = null;
    for (var i = 0; i < full.length; i++) if (full[i].time > c.replay.cut) { next = full[i]; break; }
    if (!next) { stopReplay(c); hint('Replay reached the live candle.'); return; }
    var oldCut = c.replay.cut;
    c.replay.cut = replayCut(c, next);
    replayTrade(c, oldCut, c.replay.cut);
    appendBars(c, barsFor(c), false); renderReplayBar();
    if (S.sheet === 'strat' && S.strat && (S.strat.tab === 'chain' || S.strat.tab === 'open')) rpSheetRefresh();
    if (++c.replay.steps === 5) setTimeout(function () { if (c.replay) paneReport(c, 'after 5 steps'); }, 1500);
    if (S.rpBots) rpBotsStep(c, oldCut, c.replay.cut);
  }
  /* One line on the replay bar: whether the bots trade this replay, and what they did last. */
  function rpBotLine() {
    if (!S.rpBots) return LS.getItem('cd_rpbot') === '1' ? 'Bot: nothing on this chart it can trade' : 'Bot: off in replay (Bot → Use the bots in this replay)';
    var ks = Object.keys(S.rpBots);
    if (!ks.length) return 'Bot: nothing on this chart it can trade';
    return ks.map(function (sl) {
      var R = S.rpBots[sl], st = R.eng.st, last = st.log.length ? st.log[st.log.length - 1][1] : '', src = botSource(+sl), rr = src.indexOf('rule:') === 0 ? ruleById(src.slice(5)) : null;
      var what = st.pos ? 'in a trade, ' + st.pos.inst.symbol : R.noDay && R.noDay === dayOf(R.minute) ? 'no real option prices for ' + R.noDay + ' (only days since the last expiry)' : 'waiting for ' + (rr ? rr.name : src === 'vst' ? 'Apex volume Supertrend' : 'Apex signals');
      return rpLabel(R) + ': ' + what + (last && !st.pos ? '. Last: ' + last : '');
    }).join(' · ');
  }
  function stopReplay(c) { if (c.replay && c.replay.timer) clearInterval(c.replay.timer); endReplayAccount(c); c.replay = null; S.rpMood = null; setMode(null); redraw(c, true); moodRender(); }
  /* Start and End: the view jumps to the first candle, keeping its width, or to the latest candle. */
  function jumpChart(c, where) {
    if (!c || !c.api || !c.times || !c.times.length) return;
    var ts = c.api.chart.timeScale();
    if (where === 'end') { try { ts.scrollToRealTime(); } catch (e) { /* not ready */ } return; }
    var r = null; try { r = ts.getVisibleRange(); } catch (e) { r = null; }
    var from = CD.toChartTime(c.times[0]), to = r && r.to > r.from ? from + (r.to - r.from) : CD.toChartTime(c.times[Math.min(c.times.length - 1, 60)]);
    try { ts.setVisibleRange({ from: from, to: to }); } catch (e) { /* not ready */ }
  }
  function renderReplayBar() {
    var c = S.chart, r = c && c.replay;
    if (!r) return;
    $('replayBar').innerHTML = '<button type="button" data-rp="strats">Options</button><button type="button" data-rp="exit">Exit replay</button><button type="button" data-rp="play" class="on">' + (r.timer ? 'Pause' : 'Play') + '</button>' +
      '<button type="button" data-rp="step">Step</button><label class="rpspeed">Speed <input type="number" inputmode="decimal" min="0.25" max="60" step="0.25" data-rp-speed="1" value="' + r.speed + '"> steps/s</label><button type="button" data-rp="trade">Trade</button>' +
      '<span class="note">Replaying to ' + esc(dayOf(r.cut)) + ' ' + hhmm(r.cut) + (S.rp && S.rp.acct.trades.length + S.rp.acct.orders.length ? ' · ' + esc(replayStatus(c)) : '') + '</span>' +
      '<span class="note" id="rpBotLine">' + esc(rpBotLine()) + '</span>';
    moodRender();   // the chip follows the replay
  }
  function hhmm(sec) { return new Date((sec + 19800) * 1000).toISOString().slice(11, 16); }

  /* ---------- alerts: phone notifications through the app's notification bridge ---------- */
  S.alertPrev = {}; S.alertCache = null;
  function alerts() { if (!S.alertCache) { try { S.alertCache = JSON.parse(LS.getItem('cd_alerts') || '[]'); } catch (e) { S.alertCache = []; } } return S.alertCache; }
  function saveAlerts(l) { S.alertCache = l; LS.setItem('cd_alerts', JSON.stringify(l)); }
  var OPS = { above: 'crosses above', below: 'crosses below', cross: 'crosses' };
  function alertText(a) {
    return label(a.inst) + (a.kind === 'apex' ? ': Apex buy and sell signals' : a.kind === 'pct' ? ' day change ' + OPS[a.op] + ' ' + (a.pct > 0 ? '+' : '') + a.pct.toFixed(2) + '%' : ' ' + OPS[a.op] + ' ' + fmt(a.price));
  }
  function alertSymbols() {   // the chart's symbol, the watchlist, and any symbol that already has an alert
    var seen = {}, out = [];
    [S.chart ? [S.chart.inst] : [], S.watch, alerts().map(function (a) { return a.inst; })].forEach(function (l) { l.forEach(function (i) { var k = i && keyOf(i); if (k && !seen[k]) { seen[k] = 1; out.push(i); } }); });
    return out;
  }
  function addAlert(spec, inst) {
    var a = Object.assign({ id: Date.now(), inst: inst, key: keyOf(inst), on: true, created: Date.now() }, spec);
    saveAlerts(alerts().concat([a])); syncSubscriptions(); log('Alert added: ' + alertText(a)); flash('Alert added: ' + alertText(a));
    if (S.sheet === 'alert') renderSheet();
  }
  function apexAlertFor(k) { return alerts().filter(function (a) { return a.kind === 'apex' && a.key === k && a.on; })[0] || null; }
  function setApexAlert(inst, on) {
    var l = alerts().filter(function (a) { return !(a.kind === 'apex' && a.key === keyOf(inst)); });
    if (on) l.push({ id: Date.now(), kind: 'apex', inst: inst, key: keyOf(inst), on: true, created: Date.now(), last: Math.floor(Date.now() / 1000) });
    saveAlerts(l); scheduleIndicators();
  }
  var flashTimer = null;
  function flash(msg) { $('alertBanner').textContent = msg; $('alertBanner').hidden = false; clearTimeout(flashTimer); flashTimer = setTimeout(function () { $('alertBanner').hidden = true; }, 8000); }
  function fireAlert(title, body) {
    log('Alert: ' + title + '. ' + body); flash(title + '. ' + body);
    try { window.prompt(title, body); } catch (e) { /* no notification bridge */ }
  }
  /* ---------- Max pain & PCR (session): the nearest expiry, 15 strikes either side of the money, OI from Angel One's
     OI history for the session (5-minute steps) and then from the live feed ---------- */
  var MPP_SIDE = 15;
  function mppUnderlying(c) {
    var i = c && c.inst; if (!i) return null;
    var u = i.kind === 'INDEX' ? (INDEXES.filter(function (x) { return x.token === i.token; })[0] || i).name : i.name;
    var probe = S.insts.filter(function (x) { return x.kind === 'OPTION' && x.name === u; })[0];
    return probe ? { u: u, exch: probe.exch } : null;
  }
  function mppData(c, bars) {
    if (!bars.length) return { note: '' };
    var und = mppUnderlying(c);
    if (!und) return { note: 'no options for ' + label(c.inst) };
    var day = dayOf(bars[bars.length - 1].time), rolling = indCfg().mppSpan === 'rolling', days = [day];
    if (rolling) { var dset = {}; bars.forEach(function (b) { dset[dayOf(b.time)] = 1; }); days = Object.keys(dset).sort().slice(-5); }   // Continuous: the last 5 days on the chart
    var mcf = indCfg(), side = mcf.mppSide >= 1 && mcf.mppSide <= 40 ? mcf.mppSide : 15, nextExp = mcf.mppExp === 'next';
    var key = c.key + '|' + days.join(',') + '|' + side + '|' + (nextExp ? 'next' : 'near');
    if (!S.mpp || S.mpp.key !== key) mppSetup(c, und, day, key, bars, days[0], side, nextExp);
    var M = S.mpp;
    if (!M || !M.legs.length) return { note: M && M.note || 'no option strikes' };
    if (M.pending) return { note: 'loading OI, ' + M.pending + ' requests to go' };   // drawn once every option's OI is in: half a chain gives a wrong PCR
    var inSpan = {}; days.forEach(function (d) { inSpan[d] = 1; });
    var times = bars.filter(function (b) { return inSpan[dayOf(b.time)]; }).map(function (b) { return b.time + (c.tf || 1) * 60 - 1; });   // OI known by each candle's close
    var series = CHAIN.sessionSeries(M.legs.map(function (l) { return { strike: l.strike, ce: l.ceOi, pe: l.peOi }; }), times);
    return { span: days.length, times: times.map(function (t) { return t - (c.tf || 1) * 60 + 1; }), series: series, note: '' };
  }
  function mppSetup(c, und, day, key, bars, firstDay, side, nextExp) {
    var exps = CD.optionExpiries(S.insts, und.u, und.exch, day).filter(function (e) { return e >= day; });
    var M = S.mpp = { key: key, day: day, u: und.u, exch: und.exch, expiry: (nextExp && exps[1]) || exps[0] || null, legs: [], byKey: {}, pending: 0, note: '' };
    if (!M.expiry) { M.note = 'no option expiry'; return; }
    var strikes = CD.strikesFor(S.insts, und.u, und.exch, M.expiry), t = S.ticks[c.key], ref = t && t.ltp > 0 && day === today() ? t.ltp : bars[bars.length - 1].close;
    if (!strikes.length) { M.note = 'no option strikes'; return; }
    var mid = 0; strikes.forEach(function (k, i) { if (Math.abs(k - ref) < Math.abs(strikes[mid] - ref)) mid = i; });
    side = side || MPP_SIDE;
    /* Every strike of the expiry counts, as in the option chain. Those near the money get their full-day OI history;
       the far ones, whose OI moves little in a day, start from their current OI (Angel One's quote, 50 at a time). */
    strikes.forEach(function (k, si) {
      var ce = CD.findOption(S.insts, und.u, und.exch, M.expiry, k, 'CE'), pe = CD.findOption(S.insts, und.u, und.exch, M.expiry, k, 'PE');
      if (!ce && !pe) return;
      var leg = { strike: k, ce: ce, pe: pe, ceOi: [], peOi: [], hist: Math.abs(si - mid) <= side };
      M.legs.push(leg);
      if (ce) M.byKey[keyOf(ce)] = { leg: leg, side: 'ceOi' };
      if (pe) M.byKey[keyOf(pe)] = { leg: leg, side: 'peOi' };
    });
    var nHist = M.legs.filter(function (l) { return l.hist; }).length;
    log('Max pain & PCR: ' + und.u + ' ' + M.expiry + ', all ' + M.legs.length + ' strikes, ' + nHist + ' with full-day OI history, around ' + fmt(ref) + ', loading their OI ' + (firstDay && firstDay !== day ? 'from ' + firstDay + ' to ' + day : 'for ' + day));
    var from = dayStartMs(CD.shiftDate(firstDay || day, 4)), to = Math.min(Date.now(), dayStartMs(day) + 86400000 - 1000);   // from a few days back: the last OI before the open carries in
    var done = function () { if (S.mpp !== M) return; M.pending--; if (!M.pending) { scheduleIndicators(); if (M.failed) log('Max pain & PCR: ' + M.failed + ' options had no OI'); } else if (M.pending % 10 === 0 && S.chart) legendLatest(S.chart); };
    var far = Object.keys(M.byKey).filter(function (k) { return !M.byKey[k].leg.hist; }), startSec = Math.floor(dayStartMs(firstDay || day) / 1000);
    CHAIN.batches(far, 50).forEach(function (part) {
      M.pending++;
      var byEx = {}; part.forEach(function (k) { var e = M.byKey[k], i = e.leg[e.side === 'ceOi' ? 'ce' : 'pe']; (byEx[i.exch] = byEx[i.exch] || []).push(i.token); });
      queued(function () { return api('POST', '/rest/secure/angelbroking/market/v1/quote', { mode: 'FULL', exchangeTokens: byEx }, true); })
        .then(function (d) {
          if (S.mpp !== M) return;
          var got = {};
          ((d && d.fetched) || []).forEach(function (q) { var kk = (q.exchange || '') + ':' + (q.symbolToken || q.symboltoken || ''), e = M.byKey[kk], oi = +(q.opnInterest || q.openInterest || 0);
            if (e && oi >= 0) { got[kk] = 1; e.leg[e.side] = [{ time: startSec, oi: oi }].concat(e.leg[e.side]); } });
          part.forEach(function (k) { if (!got[k]) M.failed = (M.failed || 0) + 1; });
        })
        .catch(function (e) { if (S.mpp === M) M.failed = (M.failed || 0) + part.length; handleApiError('Max pain & PCR quotes', e); })
        .then(done);
    });
    Object.keys(M.byKey).filter(function (k) { return M.byKey[k].leg.hist; }).forEach(function (k) {
      var ent = M.byKey[k], inst = ent.leg[ent.side === 'ceOi' ? 'ce' : 'pe'];
      M.pending++;
      var fetchOi = function () { return queued(function () { return api('POST', OI_PATH, { exchange: inst.exch, symboltoken: inst.token, interval: 'FIVE_MINUTE', fromdate: istFmt(from), todate: istFmt(to) }, true); }); };
      fetchOi().catch(function () { return new Promise(function (ok) { setTimeout(ok, 2000); }).then(fetchOi); })   // one more try: a missing strike skews max pain
        .then(function (rows) { if (S.mpp !== M) return; ent.leg[ent.side] = CD.parseOiRows(rows).concat(ent.leg[ent.side]).sort(function (a, b) { return a.time - b.time; }); })
        .catch(function (e) { if (S.mpp === M) M.failed = (M.failed || 0) + 1; handleApiError('Max pain & PCR OI', e); })
        .then(done);
    });
    syncSubscriptions();
  }
  function mppTick(k, t) {   // live OI moves the latest point
    var M = S.mpp, ent = M && M.byKey[k];
    if (!ent || !(t.oi > 0) || M.day !== today()) return;
    var arr = ent.leg[ent.side], sec = Math.floor((t.timeMs || Date.now()) / 1000), last = arr[arr.length - 1];
    if (last && last.oi === t.oi) return;
    if (last && sec - last.time < 60) last.oi = t.oi; else arr.push({ time: sec, oi: t.oi });
    if (!M.pending) scheduleIndicators(true);
  }
  function checkPriceAlerts(k, ltp) {
    var prev = S.alertPrev[k], changed = false, tk = S.ticks[k], pc = tk ? tk.prevClose : 0;
    S.alertPrev[k] = ltp;
    if (prev == null || !(ltp > 0)) return;
    alerts().forEach(function (a) {
      if (a.key !== k) return;
      var hit = CD.alertHit(a, prev, ltp, pc);
      if (!hit) return;
      a.on = false; a.fired = Date.now(); changed = true;
      var when = 'Last price ' + fmt(ltp) + ' at ' + hhmm(Math.floor(Date.now() / 1000));
      if (a.kind === 'pct') fireAlert(label(a.inst) + (hit === 'up' ? ' up ' : ' down ') + Math.abs(a.pct).toFixed(2) + '% on the day', when + ', previous close ' + fmt(pc));
      else fireAlert(label(a.inst) + (hit === 'up' ? ' above ' : ' below ') + fmt(a.price), when);
    });
    if (changed) { saveAlerts(alerts()); syncSubscriptions(); if (S.sheet === 'alert') renderSheet(); }
  }
  function apexAlerts(c, trades, bars) {
    if (c.replay || !bars.length) return;
    var lastBar = bars[bars.length - 1].time, dirty = false;
    alerts().forEach(function (al) {
      if (!al.on || al.kind !== 'apex' || al.key !== c.key) return;
      trades.forEach(function (t) {   // closed bars only, so a signal that vanishes before its candle closes never alerts
        if (t.time > (al.last || 0) && t.time < lastBar) {
          al.last = t.time; dirty = true;
          fireAlert((t.side === 'long' ? 'BUY ' : 'SELL ') + t.setup + ' ' + label(c.inst) + ' ' + hhmm(t.time), 'Entry ' + fmt(t.entry) + ', SL ' + fmt(t.sl) + ', TP1 ' + fmt(t.tp1) + ', TP2 ' + fmt(t.tp2));
        }
      });
    });
    if (dirty) saveAlerts(alerts());
  }

  /* ---------- second chart ---------- */
  /* ---------- multi-chart layouts (rules in layout.js) ----------
     The main chart keeps every tool; chart 2 (Apex signals, its bot) is the first extra chart; the rest are light charts. */
  S.cells = [];
  S.layout = null;
  function layoutGet() {   // read again whenever the saved text changes
    var txt = LS.getItem('cd_layout'), raw = null;
    if (S.layout && S.layoutTxt === txt) return S.layout;
    try { raw = JSON.parse(txt || 'null'); } catch (e) { raw = null; }
    if (!raw && LS.getItem('cd_split') === '1') raw = { kind: '2' };   // two charts from before layouts existed
    S.layoutTxt = txt;
    return (S.layout = LAYOUT.clean(raw));
  }
  function savedLayouts() { try { var l = JSON.parse(LS.getItem('cd_layouts') || '[]'); return Array.isArray(l) ? l.filter(function (x) { return x && x.name && x.snap; }) : []; } catch (e) { return []; } }
  function loadSavedLayout(x) {
    if (!x) return;
    closeSheet();
    LAYOUT.restore(x.snap, LS);
    S.layout = null; S.layoutTxt = null;
    var ch = x.snap.chart, inst = ch && ch.inst && ch.inst.token ? ch.inst : S.chart && S.chart.inst;
    applyLayout();
    if (inst) { openChart(inst); if (ch && ch.tf && S.chart && S.chart.tf !== ch.tf) setTf(ch.tf); }
    log('Layout loaded: ' + x.name); flash('Layout loaded: ' + x.name);
  }
  function layoutSave(l) { S.layout = LAYOUT.clean(l); S.layoutTxt = JSON.stringify(S.layout); LS.setItem('cd_layout', S.layoutTxt); }
  function layoutDefaults() { return INDEXES.concat(S.watch || []).filter(function (i) { return i && i.token; }); }
  function applyLayout() {
    var lay = layoutGet(), n = LAYOUT.extra(lay.kind), c = S.chart;
    LAYOUT.KINDS.forEach(function (k) { document.body.classList.toggle('lay-' + k.key, n > 0 && k.key === lay.kind); });
    document.body.classList.toggle('split', n > 0);
    if (!c || !c.api) { renderToolBar(); return; }
    lay = LAYOUT.fill(lay, c.inst, [chart2Inst(c.inst, true)].concat(layoutDefaults()));   // chart 2 keeps its own default first
    layoutSave(lay);
    if (n >= 1) {
      var v0 = LAYOUT.view(lay, 0, c.inst, c.tf);
      if (!S.chart2 || S.chart2.key !== keyOf(v0.inst) || S.chart2.tf !== c.tf) openChart2(c);
      $('cellsGrid').insertBefore($('chart2Wrap'), $('cellsGrid').firstChild);
      $('chart2Wrap').classList.add('cell');
    } else { closeChart2(); $('chart2Wrap').classList.remove('cell'); }
    var mainTf = c.ticks ? 1 : c.tf, want = [];
    for (var i = 1; i < n; i++) want.push(LAYOUT.view(lay, i, c.inst, mainTf));
    while (S.cells.length > want.length) closeCell(S.cells.pop());
    want.forEach(function (v, j) {
      var cur = S.cells[j];
      if (cur && cur.key === keyOf(v.inst) && cur.tf === v.tf) return;
      if (cur) closeCell(cur);
      S.cells[j] = openCell(j + 1, v.inst, v.tf);
    });
    S.cells.forEach(function (cl) { var sel = cl.el.querySelector('select'); if (sel) sel.disabled = lay.sync.interval; });
    syncSubscriptions(); renderToolBar();
  }
  function openCell(idx, inst, tf) {
    var L = window.LightweightCharts, box = document.createElement('div'), cell = { idx: idx, inst: inst, key: keyOf(inst), tf: tf, m1: [], el: box, api: null, timer: null };
    box.className = 'cell'; box.setAttribute('data-cell', idx);
    box.innerHTML = '<div class="cbar"><b class="ctitle"></b><select data-celltf="' + idx + '" aria-label="Interval">' + LAYOUT.TFS.map(function (m) { return '<option value="' + m + '"' + (m === tf ? ' selected' : '') + '>' + (m < 60 ? m + 'm' : m / 60 + 'h') + '</option>'; }).join('') +
      '</select><button type="button" data-cellpick="' + idx + '">Change</button><button type="button" data-cellswap="' + idx + '" aria-label="Make this the main chart">⇄</button></div><div class="cbody"><div></div></div>';
    box.querySelector('.ctitle').textContent = label(inst);
    $('cellsGrid').appendChild(box);
    if (!L) return cell;
    var ch = L.createChart(box.querySelector('.cbody > div'), chartLook());
    cell.api = { chart: ch, candles: ch.addSeries(L.CandlestickSeries, { upColor: '#26A69A', downColor: '#EF5350', borderVisible: false, wickUpColor: '#26A69A', wickDownColor: '#EF5350' }),
      vol: ch.addSeries(L.HistogramSeries, { priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false }, 1) };
    try { var cfg = chartCfg(); ch.applyOptions(CHARTCFG.chartOptions(cfg)); cell.api.candles.applyOptions(CHARTCFG.candleOptions(cfg)); } catch (e) { /* defaults */ }
    try { var pn = ch.panes(); pn[0].setStretchFactor(4); pn[1].setStretchFactor(1); } catch (e) { /* older pane API */ }
    layoutHook(cell.api);
    var hb = S.builders[cell.key];
    if (hb && hb.b.cur) cell.m1 = [hb.b.forming()];
    loadM1(inst, CD.shiftDate(today(), 5), today()).then(function (saved) {
      if (S.cells.indexOf(cell) < 0) return;
      var b0 = S.builders[cell.key], cur = b0 && b0.b.cur ? b0.b.cur.time : null;
      cell.m1 = CD.mergeHistory(saved, cell.m1, cur); drawCell(cell);
      var fromMs = histFrom(inst, cell.m1.filter(function (x) { return x.time !== cur; }));
      return fetchCandles(inst, 'ONE_MINUTE', fromMs, Date.now()).then(function (h) {
        if (S.cells.indexOf(cell) < 0) return;
        var b1 = S.builders[cell.key];
        saveM1(inst, h); cell.m1 = CD.mergeHistory(h, cell.m1, b1 && b1.b.cur ? b1.b.cur.time : null); drawCell(cell);
      });
    }).catch(function (e) { handleApiError('Chart ' + (idx + 1), e); });
    return cell;
  }
  function drawCell(cell) {
    if (!cell.api) return;
    var bars = CD.goodBars(tfBars(cell, cell.m1, cell.inst.exch)).bars;   // a candle with an empty price would break the chart
    cell.closeAt = {};
    try {
      cell.api.candles.setData(bars.map(function (b) { var t = CD.toChartTime(b.time); cell.closeAt[t] = b.close; return { time: t, open: b.open, high: b.high, low: b.low, close: b.close }; }));
      cell.api.vol.setData(bars.map(function (b) { return { time: CD.toChartTime(b.time), value: b.volume || 0, color: b.close >= b.open ? 'rgba(56,211,159,0.35)' : 'rgba(255,107,94,0.35)' }; }));
    } catch (e) { /* this chart is closing */ }
  }
  function scheduleCell(cell) { if (cell.timer) return; cell.timer = setTimeout(function () { cell.timer = null; drawCell(cell); }, 400); }
  function closeCell(cell) {
    if (cell.timer) clearTimeout(cell.timer);
    if (cell.api) { try { cell.api.chart.remove(); } catch (e) { /* gone */ } }
    if (cell.el && cell.el.parentNode) cell.el.parentNode.removeChild(cell.el);
  }
  function closeCells() { while (S.cells.length) closeCell(S.cells.pop()); }
  /* Crosshair and time sync across every chart on screen. */
  var layoutBusy = false;
  function layoutApis() {
    var l = [];
    if (S.chart && S.chart.api) l.push(S.chart.api);
    if (S.chart2 && S.chart2.api) l.push(S.chart2.api);
    S.cells.forEach(function (c) { if (c.api) l.push(c.api); });
    return l;
  }
  function syncCrosshair(src, time) {
    if (layoutBusy || !layoutGet().sync.crosshair || LAYOUT.extra(layoutGet().kind) < 1) return;
    layoutBusy = true;
    layoutApis().forEach(function (o) {
      if (o === src || !o.candles) return;
      try { if (time == null) o.chart.clearCrosshairPosition(); else o.chart.setCrosshairPosition(o.closeAt && o.closeAt[time] != null ? o.closeAt[time] : 0, time, o.candles); } catch (e) { /* not ready */ }
    });
    layoutBusy = false;
  }
  function layoutHook(api) {
    try { api.chart.subscribeCrosshairMove(function (p) { syncCrosshair(api, p && p.time != null ? p.time : null); }); } catch (e) { /* older library */ }
    try {
      api.chart.timeScale().subscribeVisibleTimeRangeChange(function (r) {
        if (layoutBusy || !r || !layoutGet().sync.time || LAYOUT.extra(layoutGet().kind) < 1) return;
        layoutBusy = true;
        layoutApis().forEach(function (o) { if (o !== api) { try { o.chart.timeScale().setVisibleRange(r); } catch (e) { /* not ready */ } } });
        layoutBusy = false;
      });
    } catch (e) { /* older library */ }
  }
  /* A chart of the layout becomes the main chart; the main chart takes its place. */
  function layoutSwap(idx) {
    var c = S.chart;
    if (!c) return;
    var r = LAYOUT.swap(layoutGet(), idx, c.inst, c.ticks ? 1 : c.tf);
    layoutSave(r.layout);
    if (idx === 0) LS.setItem('cd_chart2', JSON.stringify(c.inst));
    openChart(r.main.inst);
    if (r.main.tf && S.chart && S.chart.tf !== r.main.tf) setTf(r.main.tf);
  }
  window.__cdLayout = { state: function () {   // for the app's own tests
    var l = layoutGet();
    return { kind: l.kind, sync: l.sync, chart2: S.chart2 ? { key: S.chart2.key, n: S.chart2.m1.length } : null, cells: S.cells.map(function (c) { return { key: c.key, name: label(c.inst), tf: c.tf, n: c.m1.length }; }) };
  }, crosshair: function (t) { syncCrosshair(S.chart && S.chart.api, t); } };

  function splitOn() { return LAYOUT.extra(layoutGet().kind) >= 1; }
  function setSplit(on) {
    var lay = layoutGet();
    layoutSave(Object.assign({}, lay, { kind: on ? (LAYOUT.extra(lay.kind) ? lay.kind : '2') : '1' }));
    applyLayout();
  }
  function chart2Inst(main, ownDefault) {
    var lay = layoutGet(), lv = !ownDefault && LAYOUT.extra(lay.kind) && LAYOUT.view(lay, 0, main, null);
    if (lv && lv.inst && (lay.sync.symbol || keyOf(lv.inst) !== keyOf(main))) return lv.inst;
    var saved = null;
    try { saved = JSON.parse(LS.getItem('cd_chart2') || 'null'); } catch (e) { saved = null; }
    if (saved && saved.token && keyOf(saved) !== keyOf(main)) return saved;
    var dexch = main.exch === 'MCX' ? 'MCX' : 'NFO';
    if (main.kind === 'INDEX') return CD.nearestFuture(S.insts, main.name, dexch, today()) || INDEXES[0];
    if (main.kind === 'FUTURE') return INDEXES.filter(function (i) { return i.name === main.name; })[0] || INDEXES[0];
    return keyOf(INDEXES[0]) === keyOf(main) ? INDEXES[1] : INDEXES[0];
  }
  function openChart2(main) {
    closeChart2();
    var inst = chart2Inst(main.inst), L = window.LightweightCharts;
    if (!inst || !L) return;
    var c2 = S.chart2 = { inst: inst, key: keyOf(inst), m1: [], api: null, rel: {}, relInfo: null, tf: main.tf, ticks: main.ticks, tickSecs: main.tickSecs, replay: main.replay, apex: null, markerList: [] };
    document.body.classList.add('split'); $('chart2Wrap').hidden = false;
    $('chart2Title').textContent = label(inst) + (inst.expiry ? ' · ' + inst.expiry : '');
    var el = $('chart2'); el.innerHTML = '';
    var ch = L.createChart(el, chartLook());
    c2.api = { chart: ch, candles: ch.addSeries(L.CandlestickSeries, { upColor: '#26A69A', downColor: '#EF5350', borderVisible: false, wickUpColor: '#26A69A', wickDownColor: '#EF5350' }),
      vol: ch.addSeries(L.HistogramSeries, { priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false }, 1) };
    applyCfg2(c2);
    layoutHook(c2.api);
    try { var panes = ch.panes(); panes[0].setStretchFactor(3); panes[1].setStretchFactor(1); } catch (e) { /* older pane API */ }
    syncSubscriptions();
    var hb = S.builders[c2.key];
    if (hb && hb.b.cur) c2.m1 = [hb.b.forming()];
    loadM1(inst, CD.shiftDate(today(), 5), today()).then(function (saved) {
      if (S.chart2 !== c2) return;
      c2.m1 = CD.mergeHistory(saved, c2.m1, hb && hb.b.cur ? hb.b.cur.time : null); drawChart2();
      var fromMs = histFrom(inst, c2.m1.filter(function (x) { return !(hb && hb.b.cur && x.time === hb.b.cur.time); }));
      return fetchCandles(inst, 'ONE_MINUTE', fromMs, Date.now()).then(function (h) {
        if (S.chart2 !== c2) return;
        saveM1(inst, h); c2.m1 = CD.mergeHistory(h, c2.m1, hb && hb.b.cur ? hb.b.cur.time : null); drawChart2();
      });
    }).then(function () { if (S.chart2 === c2) return loadRelated(c2); }).catch(function (e) { handleApiError('Second chart', e); });
  }
  function closeChart2() {
    if (S.chart2 && S.chart2.api) { try { S.chart2.api.chart.remove(); } catch (e) { /* gone */ } }
    S.chart2 = null; document.body.classList.remove('split');
    if ($('chart2Wrap')) $('chart2Wrap').hidden = true;
  }
  var c2Timer = null;
  function scheduleChart2() { if (c2Timer) return; c2Timer = setTimeout(function () { c2Timer = null; drawChart2(); }, 400); }
  window.__cdChart2 = function () {   // for the app's own tests
    var c2 = S.chart2;
    return c2 ? { symbol: c2.inst.symbol || label(c2.inst), fut: c2.relInfo && c2.relInfo.fut ? c2.relInfo.fut.symbol : null,
      trades: c2.apex ? c2.apex.trades.length : -1, markers: (c2.markerList || []).length } : null;
  };
  function drawChart2() {
    var c2 = S.chart2, main = S.chart;
    if (!c2 || !c2.api || !main) return;
    c2.tf = main.tf; c2.ticks = main.ticks; c2.tickSecs = main.tickSecs; c2.replay = main.replay;   // the second chart follows the main chart's timeframe and replay
    var src = main.replay ? c2.m1.filter(function (x) { return x.time <= main.replay.cut; }) : c2.m1;
    var bars = main.ticks ? (main.tickSecs ? CD.secBars(tickList(c2.key, c2.tickDay), main.ticks) : CD.tickBars(tickList(c2.key, c2.tickDay), main.ticks)) : [];
    if (!bars.length) bars = main.tf === 1 ? src : CD.aggregate(src, main.tf, c2.inst.exch);
    bars = CD.goodBars(bars).bars;
    c2.api.candles.setData(bars.map(toSeries));
    c2.api.vol.setData(bars.map(function (b) { return { time: CD.toChartTime(b.time), value: b.volume, color: volColor(b) }; }));
    var list = [];
    c2.apex = null;
    if (indCfg().sig && main.tf !== 1440) {
      var inp = apexInputs(c2);
      if (inp.bars.length) { c2.apex = apexFor(c2, inp.bars, inp.volBy); list = apexMarkerList(c2.apex); }
    }
    list = list.concat(botMarkers(2, c2, bars)).sort(function (x, y) { return x.time - y.time; });
    c2.markerList = list;
    if (!c2.markersApi && window.LightweightCharts && window.LightweightCharts.createSeriesMarkers) c2.markersApi = window.LightweightCharts.createSeriesMarkers(c2.api.candles, []);
    if (c2.markersApi) c2.markersApi.setMarkers(list);
  }

  /* ---------- tick collection for tick-interval charts ---------- */
  S.tickMem = {}; S.tickKeys = {}; S.moodTickKeys = {}; S.book = {}; S.tickPast = {};
  function tickKeySet() {
    var s = {};
    S.watch.forEach(function (i) { s[keyOf(i)] = 1; });
    if (S.chart) { s[S.chart.key] = 1; if (S.chart.relInfo && S.chart.relInfo.fut) s[keyOf(S.chart.relInfo.fut)] = 1; }
    if (S.chart2) s[S.chart2.key] = 1;
    return s;
  }
  /* The ticks of a day: today's live list, or a saved past day loaded by loadTickDay. */
  function tickList(k, day) {
    if (day && day !== today()) return S.tickPast[k + '|' + day] || [];
    var L = S.tickMem[k]; return L && L.day === today() ? L.list : [];
  }
  function loadTickDay(k, day) {
    if (day === today()) return loadTicks(k);
    return DB.range('ticks', k + '|' + day + '|', k + '|' + day + '|~').then(function (recs) { S.tickPast[k + '|' + day] = CD.decodeTickRecords(recs); })
      .catch(function (e) { log('Loading saved ticks failed: ' + e.message); });
  }
  /* Fills the day list of the Seconds and ticks sheet with the days that have saved ticks for the chart's instrument. */
  function populateTickDays(c) {
    var sel = $('tickDaySel');
    if (!sel || !c) return;
    DB.range('ticks', c.key + '|', c.key + '|~').then(function (recs) {
      var days = CD.tickDaysFrom(recs).filter(function (d) { return d !== today(); });
      sel.innerHTML = '<option value="">Today</option>' + days.map(function (d) { return '<option value="' + d + '">' + d + '</option>'; }).join('');
      sel.value = c.tickDay || '';
      sel.onchange = function () {
        var v = sel.value;
        c.tickDay = v && v !== today() ? v : null;
        loadTickDay(c.key, c.tickDay || today()).then(function () { if (S.chart === c && c.ticks) redraw(c); });
      };
    }).catch(function (e) { log('Listing saved tick days failed: ' + e.message); });
  }
  function recordTick(k, t, holder) {
    if (!(S.tickKeys[k] || S.moodTickKeys[k]) || !holder || !CD.tradingTime(holder.inst.exch, t.timeMs, Date.now())) return false;
    var day = CD.istDateStr(t.timeMs), L = S.tickMem[k];
    if (!L || L.day !== day) L = S.tickMem[k] = { day: day, list: [], saved: 0, loaded: false };
    var last = L.list[L.list.length - 1], e = { ms: t.timeMs, p: t.ltp, v: t.dayVolume || 0, bid: t.bid, ask: t.ask };
    if (!CD.isNewTick(last, e)) return false;
    e.s = CD.classifyTrade(last, e); delete e.bid; delete e.ask;
    L.list.push(e);
    if (L.list.length > 200000) { L.list.splice(0, 50000); L.saved = Math.max(0, L.saved - 50000); }
    return true;
  }
  function putTicks(k, day, ticks) {
    var flat = [];
    ticks.forEach(function (e) { flat.push(e.ms, e.p, e.v, e.s || 0); });
    DB.put('ticks', { k: k + '|' + day + '|' + ticks[0].ms + '|' + ticks.length, key: k, day: day, w: 4, d: flat }).catch(function (e) { log('Saving ticks failed: ' + e.message); });
  }
  function saveTicks() {
    Object.keys(S.tickMem).forEach(function (k) {
      var L = S.tickMem[k], fresh = L.list.slice(L.saved);
      if (!fresh.length) return;
      putTicks(k, L.day, fresh); L.saved = L.list.length;
    });
  }
  function loadTicks(k) {
    var day = today(), L = S.tickMem[k];
    if (L && L.day === day && L.loaded) return Promise.resolve();
    return DB.range('ticks', k + '|' + day + '|', k + '|' + day + '|~').then(function (recs) {
      var stored = [];
      (recs || []).sort(function (x, y) { return x.k < y.k ? -1 : x.k > y.k ? 1 : 0; }).forEach(function (r) {
        var w = r.w || 3;   // 1.3 saved [time, price, volume]; 1.5 adds the aggressor side
        for (var i = 0; i + w - 1 < r.d.length; i += w) stored.push({ ms: r.d[i], p: r.d[i + 1], v: r.d[i + 2], s: w === 4 ? r.d[i + 3] : 0 });
      });
      // Merge in time order and drop repeats: after a restart the feed resends its last snapshot, which can be older
      // than ticks already saved, so memory is not simply newer than storage.
      var cur = S.tickMem[k], mem = cur && cur.day === day ? cur.list : [], unsaved = cur && cur.day === day ? cur.list.slice(cur.saved) : [];
      var all = stored.concat(mem).sort(function (x, y) { return x.ms - y.ms; }), list = [];
      all.forEach(function (e) { if (CD.isNewTick(list[list.length - 1], e)) list.push(e); });
      S.tickMem[k] = { day: day, list: list, saved: list.length, loaded: true };
      if (unsaved.length) putTicks(k, day, unsaved);
    }).catch(function (e) { log('Loading saved ticks failed: ' + e.message); });
  }
  function markTfBar(c) {
    Array.prototype.forEach.call($('tfBar').querySelectorAll('button'), function (b) {
      var v = b.getAttribute('data-tf');
      if (v === 'ticks') { b.className = c.ticks ? 'on' : ''; b.textContent = c.ticks ? c.ticks + (c.tickSecs ? 's' : 'T') : 'Ticks'; }
      else b.className = !c.ticks && +v === c.tf ? 'on' : '';
    });
    var fb = document.querySelector('#fullCtl [data-fc="tf"]');
    if (fb) fb.textContent = tfName(c);
  }
  function setTickTf(n, secs) {   // secs: n is seconds per candle, else ticks per candle
    var c = S.chart;
    if (!c) return;
    if (c.replay) stopReplay(c);
    c.ticks = n; c.tickSecs = !!secs; c.tf = 1;
    markTfBar(c); redraw(c);
    if (LAYOUT.extra(layoutGet().kind)) setTimeout(applyLayout, 0);
    loadTicks(c.key).then(function () { if (S.chart === c && c.ticks) redraw(c); });
    if (S.chart2) loadTicks(S.chart2.key).then(scheduleChart2);
  }
  var tickTimer = null;
  function scheduleTickRedraw() {
    if (tickTimer) return;
    tickTimer = setTimeout(function () { tickTimer = null; var c = S.chart; if (c && c.ticks && c.api) appendBars(c, barsFor(c), true); }, 400);
  }

  /* Institutional order flow: trades classified as buys or sells (quote rule, else tick rule) give delta and CVD per bar;
     index charts use their futures. Big trades are prints well above the day's median size; OI build-up compares the
     last two bars with open interest; book pressure is the share of pending quantity on the bid side. */
  function flowSource(c) { var r = c.relInfo || {}; return c.inst.kind === 'INDEX' && r.fut ? r.fut : c.inst; }
  function shortQty(q) { return q >= 1e5 ? (q / 1e5).toFixed(1).replace(/\.0$/, '') + 'L' : q >= 1000 ? (q / 1000).toFixed(1).replace(/\.0$/, '') + 'K' : String(q); }
  function orderFlow(c, bars, volBy, cfg) {
    var src = flowSource(c), k = keyOf(src), ticks = tickList(k), fl = CD.flowBars(bars, ticks, { volBy: volBy });
    var starts = bars.map(function (b) { return b.startMs != null ? b.startMs : b.time * 1000; });
    var big = CD.bigTrades(ticks, cfg.bigMult || 10, 20).map(function (t) {
      var lo = 0, hi = starts.length - 1;
      if (hi < 0 || t.ms < starts[0]) return null;
      while (lo < hi) { var mid = (lo + hi + 1) >> 1; if (starts[mid] <= t.ms) lo = mid; else hi = mid - 1; }
      return { bar: bars[lo].time, q: t.q, side: t.side };
    }).filter(Boolean);
    var withOi = tfBars(c, seriesOf(c, src), src.exch).filter(function (b) { return b.oi > 0; });
    var build = withOi.length > 1 ? CD.oiBuildup(withOi[withOi.length - 2], withOi[withOi.length - 1]) : null;
    var last = fl[fl.length - 1], book = S.book[k], parts = [];
    if (last) parts.push('Order flow Δ ' + (last.delta >= 0 ? '+' : '') + fmtInt(Math.round(last.delta)) + ', CVD ' + (last.cvd >= 0 ? '+' : '') + fmtInt(Math.round(last.cvd)) + (last.est ? ' (estimated)' : ''));
    if (book) parts.push('book ' + Math.round(100 * book.buy / (book.buy + book.sell)) + '% bids');
    if (build) parts.push('OI ' + build);
    return { bars: fl, big: big, text: parts.join(' · ') };
  }

  /* ---------- Apex volume Supertrend (the user's strategy, ported in volst.js) ---------- */
  function vstCfg() { var o = {}; try { o = JSON.parse(LS.getItem('cd_vst') || '{}'); } catch (e) { o = {}; } return VOLST.clean(o); }
  function saveVst(p) { var cl = VOLST.clean(p); LS.setItem('cd_vst', JSON.stringify(cl)); return cl; }
  function vstLeaderInsts(name, exch) {
    var vc = vstCfg();
    return VOLST.leadersFor(VOLST.segmentFor(vc, name, exch), vc).map(function (s) {
      if (/^MCX:/.test(s)) return CD.nearestFuture(S.insts, s.slice(4), 'MCX', today());
      if (/^NFO:/.test(s)) return CD.nearestFuture(S.insts, s.slice(4), 'NFO', today());
      if (/^INDEX:/.test(s)) return INDEXES.filter(function (i) { return i.name === s.slice(6); })[0] || INDEXES[0];
      return bySymbol('NSE', s + '-EQ');
    }).filter(Boolean);
  }
  /* Daily high/low/close by day (daily candles, overridden by the 1-minute days loaded) and the daily ATR(14). */
  function vstDays(m1, d1) {
    var days = {}, fromM1 = {};
    (d1 || []).forEach(function (d) { days[IND.dayIndex(d.time)] = { h: d.high, l: d.low, c: d.close }; });
    m1.forEach(function (x) {
      var k = IND.dayIndex(x.time), d = fromM1[k];
      if (!d) fromM1[k] = { h: x.high, l: x.low, c: x.close }; else { d.h = Math.max(d.h, x.high); d.l = Math.min(d.l, x.low); d.c = x.close; }
    });
    Object.keys(fromM1).forEach(function (k) { days[k] = fromM1[k]; });
    var ks = Object.keys(days).map(Number).sort(function (x, y) { return x - y; }), da = IND.ta.atr(ks.map(function (k) { return { high: days[k].h, low: days[k].l, close: days[k].c }; }), 14), dailyAtr = {};
    ks.forEach(function (k, i) { if (da[i] != null) dailyAtr[k] = da[i]; });
    return { days: days, dailyAtr: dailyAtr };
  }
  function vstRun(c, bars, volBy) {
    var vc = vstCfg(), r = c.relInfo || {}, dd = vstDays(viewM1(c), c.d1);
    var leaders = vc.useBreadth ? (r.vstLeaders || []).map(function (li) { return IND.leaderFlow(tfBars(c, seriesOf(c, li), li.exch)); }) : [];
    return { cfg: vc, res: VOLST.compute(bars, vc, { exch: c.inst.exch, name: c.inst.name, symbol: c.inst.symbol || label(c.inst), tick: c.inst.tick || 0.05, intraday: true,
      lastConfirmed: c.replay ? true : !marketOpenNow(), volBy: volBy, days: dd.days, dailyAtr: dd.dailyAtr, leaders: leaders }) };
  }
  function drawVst(c, bars, volBy, line, markers, keep) {
    var run = vstRun(c, bars, volBy), vc = run.cfg, res = run.res, L = res.lines;
    var W = function (hex, al) { return rgba(hex, al); };
    line('vs_stUp', 0, L.stBullLine, { color: '#00E676', lineWidth: 2 }); line('vs_stDn', 0, L.stBearLine, { color: '#F23645', lineWidth: 2 });
    if (vc.stPriceMode === 'Kalman core line (anchor)') line('vs_core', 0, L.anchor, { color: W('#00BCD4', 0.8), lineWidth: 2 });
    if (vc.showVwap) {
      line('vs_vwap', 0, L.vwap, { color: '#FF9800', lineWidth: 2 });
      line('vs_u1', 0, L.up1, { color: W('#FF9800', 0.45), lineWidth: 1 }); line('vs_d1', 0, L.dn1, { color: W('#FF9800', 0.45), lineWidth: 1 });
      line('vs_u2', 0, L.up2, { color: W('#F23645', 0.65), lineWidth: 1 }); line('vs_u25', 0, L.up25, { color: W('#F23645', 0.35), lineWidth: 1 });
      line('vs_d2', 0, L.dn2, { color: W('#089981', 0.65), lineWidth: 1 }); line('vs_d25', 0, L.dn25, { color: W('#089981', 0.35), lineWidth: 1 });
      c.fills.push({ top: L.up25, bot: L.up2, color: W('#F23645', 0.12) }, { top: L.dn2, bot: L.dn25, color: W('#089981', 0.12) });
    }
    if (vc.showZones && vc.useSupplyDemand) {
      line('vs_supT', 0, L.supTop, { color: W('#F23645', 0.6), lineWidth: 1 }); line('vs_supB', 0, L.supBot, { color: W('#F23645', 0.6), lineWidth: 1 });
      line('vs_demT', 0, L.demTop, { color: W('#00E676', 0.6), lineWidth: 1 }); line('vs_demB', 0, L.demBot, { color: W('#00E676', 0.6), lineWidth: 1 });
      c.fills.push({ top: L.supTop, bot: L.supBot, color: W('#F23645', 0.15) }, { top: L.demTop, bot: L.demBot, color: W('#00E676', 0.15) });
    }
    if (vc.showCpr) {
      line('vs_cprT', 0, L.cprTop, { color: W('#E040FB', 0.65), lineWidth: 1, lineType: 1 }); line('vs_cprP', 0, L.cprP, { color: W('#E040FB', 0.9), lineWidth: 2, lineType: 1 });
      line('vs_cprB', 0, L.cprBot, { color: W('#E040FB', 0.65), lineWidth: 1, lineType: 1 });
      c.fills.push({ top: L.cprTop, bot: L.cprBot, colors: L.cprNarrow.map(function (nw) { return nw ? W('#00E676', 0.14) : W('#9C27B0', 0.12); }) });
    }
    if (vc.showVcpr) line('vs_vcpr', 0, L.vcpr, { color: '#FFEB3B', lineVisible: false, pointMarkersVisible: true, pointMarkersRadius: 2 });
    if (vc.showOrb) {
      line('vs_orbH', 0, L.orbH, { color: W('#00BCD4', 0.8), lineWidth: 2 }); line('vs_orbL', 0, L.orbL, { color: W('#00BCD4', 0.8), lineWidth: 2 });
      line('vs_orbM', 0, L.orbM, { color: W('#00BCD4', 0.4), lineVisible: false, pointMarkersVisible: true, pointMarkersRadius: 1.5 });
      c.fills.push({ top: L.orbH, bot: L.orbL, color: W('#2962FF', 0.10) });
    }
    if (vc.showOrbSd) [['vs_ou1', L.orbUp1, 0.5], ['vs_od1', L.orbDn1, 0.5], ['vs_ou2', L.orbUp2, 0.6], ['vs_od2', L.orbDn2, 0.6]].forEach(function (x) {
      line(x[0], 0, x[1], { color: W('#00BCD4', x[2]), lineVisible: false, pointMarkersVisible: true, pointMarkersRadius: 2 });
    });
    if (vc.showPdh) { line('vs_pdh', 0, L.pdh, { color: W('#FFEB3B', 0.65), lineVisible: false, pointMarkersVisible: true, pointMarkersRadius: 1.5 }); line('vs_pdl', 0, L.pdl, { color: W('#FFEB3B', 0.65), lineVisible: false, pointMarkersVisible: true, pointMarkersRadius: 1.5 }); }
    if (vc.showTargets) {
      line('vs_entry', 0, L.sigEntry, { color: W('#FFFFFF', 0.7), lineWidth: 1 });
      keep.vs_sl = 1;
      setLayer('vs_sl', 'line', 0, bars.map(function (b, i) { return { time: b.time, value: L.sigSl[i], color: L.slColor[i] || undefined }; }), { color: '#F23645', lineWidth: 2 });
      line('vs_tp1', 0, L.sigTp1, { color: '#FFEB3B', lineWidth: 2 }); line('vs_tp2', 0, L.sigTp2, { color: W('#00E676', 0.9), lineWidth: 2 });
      c.fillBoxes = res.boxes.map(function (bx) { return { i0: bx.i0, i1: bx.i1 || bx.i0 + 6, top: bx.top, bot: bx.bot, color: bx.risk ? W('#F23645', 0.12) : W('#00E676', 0.12) }; });
    }
    var MK = { buy: ['belowBar', '#00E676', 'arrowUp'], sell: ['aboveBar', '#F23645', 'arrowDown'], tp1: ['aboveBar', '#FFEB3B', 'circle'], tp2: ['aboveBar', '#00E676', 'circle'], sl: ['belowBar', '#F23645', 'circle'] };
    res.markers.forEach(function (m) { var s = MK[m.kind]; markers.push({ time: CD.toChartTime(bars[m.i].time), position: s[0], color: s[1], shape: s[2], text: m.text }); });
    var h = res.hud;
    if (vc.showHud && h) {
      var rows = [['Segment ' + h.segment, h.bull ? 'Volume Supertrend bullish' : 'Volume Supertrend bearish', h.bull ? 'up' : 'down'],
        ['Smart TP1 win rate', h.winRate.toFixed(1) + '% (' + h.stats.tp1 + 'W / ' + h.stats.sl + 'L, TP2 ' + h.stats.tp2 + ')'],
        ['Volume Supertrend', 'RVOL ' + h.rvol.toFixed(2) + '×, mult ' + (+h.mult || 0).toFixed(2) + '×, ΔZ ' + h.cvdZ.toFixed(1) + 'σ'],
        ['Supply / demand', (isNaN(h.supBot) ? 'Supply none' : 'Supply ' + fmt(h.supBot)) + ', ' + (isNaN(h.demTop) ? 'demand none' : 'demand ' + fmt(h.demTop)) + (h.vActive ? ', vCPR' : '')],
        ['CPR, ORB RVOL', (h.narrow ? 'Narrow trend ' : h.wide ? 'Wide range ' : 'Normal ') + h.cprW.toFixed(2) + '%, ORB ' + h.orbRvol.toFixed(1) + '×'],
        ['Breadth triad, VWAP Z', h.breadth + ' / 6, Z ' + h.z.toFixed(2) + 'σ'],
        ['Signals today', h.daily + ' / ' + (h.cap || 'unlimited') + (h.lull ? ' (midday lull)' : '')],
        ['ATM, option SL / TP1 / TP2 points', h.atm + ', −' + h.optSl.toFixed(1) + ' / +' + h.optTp1.toFixed(1) + ' / +' + h.optTp2.toFixed(1)],
        ['Score, buy / sell (min ' + h.gate + ')', h.bullScore + ' / ' + h.bearScore]];
      $('vsHud').innerHTML = rows.map(function (rw) { return '<div><span>' + esc(rw[0]) + '</span><span' + (rw[2] ? ' class="' + rw[2] + '"' : '') + '>' + esc(rw[1]) + '</span></div>'; }).join('');
      $('vsHud').hidden = false;
    } else $('vsHud').hidden = true;
    // phone notification for each new confirmed signal (never for history already on the chart)
    var sigs = res.markers.filter(function (m) { return m.kind === 'buy' || m.kind === 'sell'; }), lastT = sigs.length ? bars[sigs[sigs.length - 1].i].time : 0;
    var closedT = bars.length ? bars[bars.length - (c.replay || !marketOpenNow() ? 1 : 2)].time : 0;
    if (c.replay) c.vsAlertT = Math.max(c.vsAlertT || 0, lastT);   // replay never alerts
    else if (vc.alerts) CD.alertsDue(sigs.map(function (m) { return { t: bars[m.i].time, m: m }; }), closedT, c.vsAlertT).forEach(function (x) {
      var m = x.m, t = x.t;
      c.vsAlertT = t;
      fireAlert(m.text + ' ' + label(c.inst) + ' ' + hhmm(t), 'Price ' + fmt(m.price) + ', SL ' + fmt(m.sl) + ', TP1 ' + fmt(m.tp1) + ', TP2 ' + fmt(m.tp2) + '. ' + (m.kind === 'buy' ? 'CE' : 'PE') + ' option points: SL ' + m.optSl.toFixed(1) + ', TP1 ' + m.optTp1.toFixed(1) + ', TP2 ' + m.optTp2.toFixed(1) + '. Score ' + m.score + ', RVOL ' + m.rvol.toFixed(2));
    });
  }

  /* ---------- trading bots: one per chart, trading that chart's Apex signals in the paper account (engine in bot.js) ---------- */
  var BOT_NAMES = { BANKNIFTY: 'Bank Nifty', NIFTY: 'Nifty' };
  S.bots = {};
  function botCfg(slot) { var o = {}; try { o = JSON.parse(LS.getItem('cd_bot_' + slot) || '{}'); } catch (e) { o = {}; } return BOT.clean(o); }
  function botArmed(slot) { return LS.getItem('cd_botarmed_' + slot) === today(); }
  function botQuote(inst) { var q = paperQuote(keyOf(inst), inst.exch); return q && q.ltp > 0 ? q : null; }
  /* The bots trade the user's paper trading account (the one in Paper trading), labelling their orders Bot Bank Nifty or
     Bot Nifty. Fills come from paperTick, which runs on every tick before botTick. */
  function paperExec(tagFn) {
    var map = { OPEN: 'open', TRIGGER: 'trigger', COMPLETE: 'complete', REJECTED: 'rejected', CANCELLED: 'cancelled' };
    function find(id) { return paper().orders.filter(function (o) { return o.id === id; })[0]; }
    return {
      quote: botQuote,
      place: function (o) {
        var k = keyOf(o.inst), r = PAPER.place(paper(), { key: k, inst: instLite(o.inst), side: o.side, qty: o.qty, type: o.type, price: o.price, trigger: o.trigger || 0, product: 'MIS', tag: tagFn() }, paperQuote(k, o.inst.exch), Date.now(), paperQuotes());
        paperChanged();
        return r.status === 'REJECTED' ? Promise.reject(new Error(r.reason)) : Promise.resolve(r.id);
      },
      modify: function (id, ch) {
        var o = find(id), r = o ? PAPER.modify(paper(), id, ch, paperQuote(o.key, o.inst.exch), Date.now()) : { ok: false, reason: 'order not found' };
        paperChanged();
        return r.ok ? Promise.resolve() : Promise.reject(new Error(r.reason));
      },
      cancel: function (id) { PAPER.cancel(paper(), id, 'Cancelled by the bot'); paperChanged(); return Promise.resolve(); },
      status: function (id) {
        var o = find(id);
        return Promise.resolve(o ? { state: map[o.status] || 'open', filled: o.status === 'COMPLETE' ? o.qty : 0, avg: o.avgPrice || 0, reason: o.reason || '' } : { state: 'rejected', filled: 0, avg: 0, reason: 'order not found' });
      }
    };
  }
  function isBotOrder(o) { return !!o && /^bot\b/i.test(o.tag || ''); }   // a bot's own orders: only that bot touches them
  function botChart(slot) { return slot === 1 ? S.chart : S.chart2; }
  /* What a bot trades: 'chart' (default) is the chart's own instrument, an index chart's near future; 'option' is the ATM
     call on Buy and put on Sell of Bank Nifty or Nifty. On the chart's own instrument a Sell only closes the buy. */
  function botMode(slot) { return LS.getItem('cd_bottrade_' + slot) === 'option' ? 'option' : 'chart'; }
  function botShort(slot) { return LS.getItem('cd_botshort_' + slot) !== '0'; }   // on by default: Sell goes short, Buy covers
  function botTarget(c) { if (!c || !c.inst) return null; var r = c.relInfo || {}; return c.inst.kind === 'INDEX' ? r.fut || null : c.inst; }
  function botName(slot, c) { var t = botTarget(c); return botMode(slot) === 'option' ? BOT_NAMES[botIndex(c)] || 'chart ' + slot : t ? label(t) : 'chart ' + slot; }
  /* Where a chart's bot takes its signals: 'apex', 'vst' (Apex volume Supertrend) or 'rule:<id>'. */
  function botSource(slot) { return LS.getItem('cd_botsrc_' + slot) || 'apex'; }
  function userRules() { try { var r = JSON.parse(LS.getItem('cd_rules') || '[]'); return Array.isArray(r) ? r : []; } catch (e) { return []; } }
  function ruleById(id) { return RULES.STARTERS.concat(userRules()).filter(function (r) { return r.id === id; })[0] || null; }
  /* The chart's signal on candle i from its bot's source: a bot signal, a rule conflict ({ conflict, time }) or null. */
  function sourceSignal(slot, c, bars, inp, i) {
    var src = botSource(slot), lbl = BOT_NAMES[botIndex(c)] || '', b = bars[i];
    if (!b) return null;
    if (src === 'vst') {
      if (c.tf === 1440) return null;
      var m = vstRun(c, bars, inp.volBy).res.markers.filter(function (x) { return (x.kind === 'buy' || x.kind === 'sell') && x.i === i; }).pop();
      return m ? { kind: m.kind, time: b.time, price: m.price, sl: m.sl, tp1: m.tp1, tp2: m.tp2, text: 'Apex volume Supertrend ' + lbl + (m.kind === 'buy' ? ' BUY' : ' SELL') } : null;
    }
    if (src.indexOf('rule:') === 0) {
      var r = ruleById(src.slice(5)), s = r ? RULES.signalAt(r, bars, { volBy: inp.volBy }, i) : null;
      if (s && !s.conflict) s.text = r.name + ' ' + lbl + (s.kind === 'buy' ? ' BUY' : ' SELL');
      return s;
    }
    var tr = apexFor(c, bars, inp.volBy).trades.filter(function (t) { return t.time === b.time; }).pop();
    return tr ? BOT.fromApex(tr, 'Apex ' + lbl) : null;
  }
  /* The index a chart's bot trades: Bank Nifty or Nifty, shown as the index or its future; null for anything else. */
  function botIndex(c) {
    var i = c && c.inst;
    return i && (i.kind === 'INDEX' || (i.kind === 'FUTURE' && i.exch === 'NFO')) && BOT_NAMES[i.name] ? i.name : null;
  }
  /* Why a chart's bot takes no new signals right now ('' when it does). An open trade is managed either way. */
  function botPaused(slot) {
    var c = botChart(slot), ix = botIndex(c);
    if (!c) return slot === 1 ? 'no chart is open' : 'the second chart is closed';
    if (botMode(slot) === 'chart') {
      var tg = botTarget(c);
      if (!tg) return 'an index cannot be traded and its future is not loaded yet';
      if (S.chart && S.chart.replay) return 'bar replay is running';
      if (slot === 2 && botMode(1) === 'chart' && botTarget(S.chart) && keyOf(botTarget(S.chart)) === keyOf(tg)) return 'chart 1 already trades ' + label(tg);
    } else {
      if (!ix) return 'the chart shows ' + label(c.inst) + ' (ATM options need Bank Nifty or Nifty)';
      if (S.chart && S.chart.replay) return 'bar replay is running';
      if (slot === 2 && botIndex(S.chart) === ix) return 'chart 1 already trades ' + ix;
    }
    var src = botSource(slot);
    if (src.indexOf('rule:') === 0 && !ruleById(src.slice(5))) return 'its rule was deleted';
    if (src === 'vst' && c.tf === 1440) return 'Apex volume Supertrend does not run on daily charts';
    return '';
  }
  function botTradeIx(B) { var p = B.eng.st.pos; return p ? String(p.inst.name || '').toUpperCase() : B.ix; }
  function botIndexInst(ix) { return INDEXES.filter(function (i) { return i.name === ix; })[0] || null; }
  function botIndexTick(B) { var ii = botIndexInst(botTradeIx(B)); return ii ? S.ticks[keyOf(ii)] : null; }
  /* The price a trade's stop and targets are watched on: the chart's own instrument when the signal came (index or future). */
  function botRefInst(B) { var st = B.eng.st, s = st.pos ? st.pos.sig : st.next; return s && s.ref ? s.ref : botIndexInst(botTradeIx(B)); }
  function botRefTick(B) { var ri = botRefInst(B); return ri ? S.ticks[keyOf(ri)] : null; }
  function botLabel(B) { var p = B.eng && B.eng.st.pos; if (botMode(B.slot) === 'chart') return 'Bot ' + (p ? label(p.inst) : botName(B.slot, botChart(B.slot))); return 'Bot ' + (BOT_NAMES[botTradeIx(B)] || 'chart ' + B.slot); }
  function botNotify(title, text) {
    flash(title + ': ' + text);
    try { window.prompt(title, text); } catch (e) { /* no notification bridge */ }
  }
  /* The ATM option: strike nearest the index, nearest expiry but never one expiring today. */
  function botOption(name, dir, und, day, itmSteps) {
    day = day || today();
    var ex = /^(SENSEX|BANKEX)$/.test(name) ? 'BFO' : 'NFO';
    var exp = BOT.pickExpiry(CD.optionExpiries(S.insts, name, ex, day), day);
    if (!exp || !(und > 0)) return null;
    var strikes = CD.strikesFor(S.insts, name, ex, exp), i = 0;
    if (!strikes.length) return null;
    strikes.forEach(function (k, j) { if (Math.abs(k - und) < Math.abs(strikes[i] - und)) i = j; });
    var steps = Math.max(0, Math.round(itmSteps || 0));
    var idx = dir === 'buy' ? Math.max(0, i - steps) : Math.min(strikes.length - 1, i + steps);
    return CD.findOption(S.insts, name, ex, exp, strikes[idx], dir === 'buy' ? 'CE' : 'PE');
  }
  function botFor(slot) {
    var B = S.bots[slot];
    if (B) return B;
    var saved = null;
    try { saved = JSON.parse(LS.getItem('cd_botstate_' + slot) || 'null'); } catch (e) { saved = null; }
    B = S.bots[slot] = { slot: slot, ix: botIndex(botChart(slot)), lastBar: 0, lastStep: -1e9, cands: [], candKey: '', why: '' };
    var hooks = {
      now: function () { return Date.now(); },
      ref: function () { var t = botRefTick(B); return t && t.ltp > 0 ? t.ltp : 0; },
      fresh: function () { var t = botRefTick(B); return !!(t && t.seenAt && Date.now() - t.seenAt < 120000); },
      pickInst: function (dir, sig) {
        if (botMode(slot) === 'chart') { var tg = sig.trade || botTarget(botChart(slot)); return tg ? { inst: tg, lot: tg.lot || 1, tick: tg.tick || 0.05, side: dir === 'sell' ? 'SELL' : 'BUY', option: tg.kind === 'OPTION', future: tg.kind === 'FUTURE' } : null; }
        var t = botIndexTick(B), o = botOption(botTradeIx(B), dir, t && t.ltp > 0 ? t.ltp : sig.price);
        return o ? { inst: o, lot: o.lot || 1, tick: o.tick || 0.05, side: 'BUY', option: true } : null;
      },
      log: function (text, important) {
        log(botLabel(B) + ': ' + text);
        if (important) botNotify(botLabel(B), text);
        if (S.sheet === 'bot' && !S.botSheetT) S.botSheetT = setTimeout(function () { S.botSheetT = null; if (S.sheet === 'bot') renderSheet(); }, 300);
      },
      save: function (st) { try { LS.setItem('cd_botstate_' + slot, JSON.stringify(st)); } catch (e) { /* storage full: keeps running */ } },
      mood: function () {   // the traded index's mood gate (Nifty-filtered for Bank Nifty and Sensex), read at most every 5 seconds
        if (!moodOn()) return null;
        var c = botChart(slot), u = botTradeIx(B) || (c && c.inst ? moodUnd(c.inst) : null), mc = B.moodC, now = Date.now();
        if (!u) return null;
        if (mc && mc.u === u && now - mc.at < 5000) return mc.g;
        var m = moodNow(u);
        B.moodC = { u: u, at: now, g: m && m.gate ? { long: !!m.gate.long, short: !!m.gate.short } : null };
        return B.moodC.g;
      }
    };
    B.eng = new BOT.Engine(botCfg(slot), saved, paperExec(function () { return botLabel(B); }), hooks);
    if (saved && (saved.pos || saved.next)) setTimeout(syncSubscriptions, 0);   // restored mid-trade: get its prices flowing at once
    return B;
  }
  /* On each new candle of the chart, the candle that just closed may hold an Apex signal: hand it to the chart's bot. */
  function botScan(slot) {
    var B = botFor(slot), c = botChart(slot), why = B.why = botPaused(slot);
    if (why || !botArmed(slot) || c.tf === 1440) { B.lastBar = 0; return; }
    var ix = botIndex(c), tg = botTarget(c), cm = botMode(slot) === 'chart';
    if (B.eng.st.pos && (cm ? keyOf(B.eng.st.pos.inst) !== keyOf(tg) : botTradeIx(B) !== ix)) return;   // signals of another chart never touch the open trade
    if (!B.eng.st.pos) B.ix = ix;
    var inp = apexInputs(c), bars = inp.bars, n = bars.length;
    if (n < 2) return;
    var last = bars[n - 1].time;
    if (!B.lastBar) { B.lastBar = last; return; }   // armed or reopened mid-candle: wait for the next close
    if (last === B.lastBar) return;
    B.lastBar = last;
    var sg = sourceSignal(slot, c, bars, inp, n - 2);
    if (sg && sg.conflict) { B.eng.note('Buy and Sell were both true at ' + hhmm(sg.time) + ': no trade'); return; }
    if (sg) { sg.ref = instLite(c.inst); if (cm) { sg.trade = instLite(tg); sg.close = sg.kind === 'sell' && !botShort(slot); } }   // the chart's own instrument: Sell goes short (or only closes the buy)
    if (sg && B.eng.signal(sg)) { syncSubscriptions(); B.lastStep = -1e9; botKick(slot); }
  }
  /* The ATM call and put are kept subscribed while a bot waits for a signal, so an entry has a price at once. */
  function botCands(slot) {
    var B = S.bots[slot];
    if (!B) return;
    var t = botIndexTick(B), und = t && t.ltp > 0 ? t.ltp : 0;
    var cs = !botArmed(slot) || B.why || B.eng.st.pos ? [] : botMode(slot) === 'chart' ? [botTarget(botChart(slot))].filter(Boolean) : !und ? [] : [botOption(B.ix, 'buy', und), botOption(B.ix, 'sell', und)].filter(Boolean);
    var key = cs.map(keyOf).join();
    if (key !== B.candKey) { B.candKey = key; B.cands = cs; syncSubscriptions(); }
  }
  function botKick(slot) {
    var B = S.bots[slot], tnow = performance.now();   // monotonic: unaffected by the phone's clock being changed
    if (!B || B.eng.busy || !(B.eng.st.pos || B.eng.st.next) || tnow - B.lastStep < 1000) return;
    B.lastStep = tnow;
    var hadNext = !!B.eng.st.next;
    B.eng.step().then(function () {
      if (hadNext || !B.eng.st.pos) syncSubscriptions();
      var nf = (B.eng.st.fills || []).length;
      if (nf !== B.nFills) { B.nFills = nf; if (slot === 1) scheduleIndicators(); else scheduleChart2(); }   // new fill: redraw its marks
      renderBotButtons();
    });
  }
  function botTick(k) {
    [1, 2].forEach(function (slot) {
      var B = S.bots[slot], p = B && B.eng.st.pos, ri = B && botRefInst(B);
      if (p && (keyOf(p.inst) === k || (ri && keyOf(ri) === k))) botKick(slot);
    });
  }
  function botTimer() {
    [1, 2].forEach(function (slot) {
      try {
        if (!S.bots[slot] && !botArmed(slot) && !LS.getItem('cd_botstate_' + slot)) return;   // never used: nothing to do
        botScan(slot); botCands(slot); botKick(slot);
      } catch (e) { log('Bot ' + slot + ': ' + e.message); }
    });
    renderBotButtons();
  }
  function botOwns(k) { var s = 0; [1, 2].forEach(function (slot) { var B = S.bots[slot], p = B && B.eng.st.pos; if (p && keyOf(p.inst) === k) s = slot; }); return s; }
  /* Closing a bot's trade from Paper trading (or at the square-off time) goes through that bot, which cancels its stop
     first: closing the position behind its back would leave the stop working, able to open a new position. */
  function botExitFor(slot, why) {
    var B = S.bots[slot], p = B && B.eng.st.pos;
    if (!p || p.stage === 'exiting') return;
    B.eng.exitNow(why); B.lastStep = -1e9; botKick(slot); flash(botLabel(B) + ' is closing its trade');
  }
  function botBtnText(slot) {
    var B = S.bots[slot];
    if (B && B.eng.st.pos) return 'Bot in trade';
    if (!botArmed(slot)) return 'Bot off';
    return botPaused(slot) ? 'Bot paused' : 'Bot armed';
  }
  function renderBotButtons() {
    [1, 2].forEach(function (slot) {
      var el = $('botBtn' + slot), tx = botBtnText(slot);
      if (!el) return;
      var lb = el.querySelector('.lbl') || el;
      if (lb.textContent !== tx) lb.textContent = tx;
      el.classList.toggle('on', tx !== 'Bot off');
    });
  }
  /* A bot's fills on its chart: the entry, then each exit with its reason. */
  function botMarkers(slot, c, bars) {
    var B = S.bots[slot], ix = botIndex(c), tg = botTarget(c);
    if (!B || !bars.length) return [];
    var re = ix ? new RegExp('^' + ix + '\\d') : null;
    return (B.eng.st.fills || []).filter(function (f) { return (re && re.test(f.sym)) || (tg && f.sym === tg.symbol); }).map(function (f) {
      var t = Math.floor(f.t / 1000), i = bars.length - 1;
      while (i > 0 && bars[i].time > t) i--;
      var entry = f.kind === 'entry', short = f.side === 'SELL';
      return { time: CD.toChartTime(bars[i].time), position: entry && !short ? 'belowBar' : 'aboveBar', color: entry ? (short ? '#FF8A65' : '#FFC24B') : f.kind === 'stop' ? '#EF5350' : '#26A69A',
        shape: entry ? (short ? 'arrowDown' : 'arrowUp') : 'circle', text: entry ? (short ? 'Bot SHORT' : 'Bot BUY' + (/(CE|PE)$/.test(f.sym) ? ' ' + f.sym.slice(-2) : '')) : 'Bot ' + f.kind };
    });
  }
  /* A bot whose signals come from a rule shows that strategy on its chart: the rule's price-pane lines and its Buy and Sell
     marks, with an eye in the status line to switch it on or off (on by default). */
  function botShow(slot) { return LS.getItem('cd_botshow_' + slot) !== '0'; }
  var BOTST_COLORS = ['#00BCD4', '#FF9800', '#E040FB', '#8BC34A'];
  function botStrategyDraw(slot, c, bars, keep, markers) {
    var src = botSource(slot), r = src.indexOf('rule:') === 0 ? ruleById(src.slice(5)) : null;
    if (!r) return;
    var on = botShow(slot);
    c.botLeg.push({ slot: slot, text: 'Strategy: ' + r.name, hidden: !on });
    if (!on) return;
    var seen = {}, k = 0, ctx = { volBy: volByFor(c) };
    (r.buy.conds || []).concat(r.sell.conds || []).forEach(function (cd) {
      [cd.left, cd.right].forEach(function (o) {
        if (!o || o.kind !== 'study') return;
        var d = STUDY.find(o.type), key = JSON.stringify([o.type, o.params, o.line || 0]);
        if (!d || d.pane !== 'price' || seen[key]) return;
        seen[key] = 1;
        var id = 'bs' + slot + '_' + k, col = BOTST_COLORS[k % BOTST_COLORS.length], vals = RULES.series(o, bars, ctx);
        k++; keep[id] = 1;
        setLayer(id, 'line', 0, bars.map(function (b, i) { return { time: b.time, value: vals[i] }; }), { color: col, lineWidth: 2, title: RULES.describe(o) });
      });
    });
    RULES.signals(r, bars, ctx).forEach(function (sg) {
      var buy = sg.kind === 'buy';
      markers.push({ time: CD.toChartTime(sg.time), position: buy ? 'belowBar' : 'aboveBar', color: buy ? '#26A69A' : '#EF5350', shape: buy ? 'arrowUp' : 'arrowDown', text: buy ? 'BUY' : 'SELL' });
    });
  }
  function botSheet() {
    var day = BOT.istDay(Date.now());
    var rp = '<label class="check"><input type="checkbox" id="rpBotOn"' + (LS.getItem('cd_rpbot') === '1' ? ' checked' : '') + '><span>Use the bots in this replay: the practice account, with that day’s real option prices</span></label>';
    if (S.rpBots) Object.keys(S.rpBots).forEach(function (sl) {
      var R = S.rpBots[sl], st = R.eng.st;
      rp += '<p class="note"><b>Replay, ' + esc(rpLabel(R)) + '</b>, ' + esc(st.pos ? 'in a trade: ' + st.pos.inst.symbol : R.noDay === dayOf(R.minute) ? 'no real option prices for ' + R.noDay : 'waiting for a signal') +
        ', ' + st.trades + ' trade' + (st.trades === 1 ? '' : 's') + ', P&L ' + BOT.money(st.realized) + '</p>' +
        (st.log.length ? '<div class="botlog">' + st.log.slice(-8).map(function (l) { return '<div>' + hhmm(Math.floor(l[0] / 1000)) + ' ' + esc(l[1]) + '</div>'; }).join('') + '</div>' : '');
    });
    return '<section class="botslot">' + rp + '</section>' + [1, 2].map(function (slot) {
      var B = S.bots[slot], st = B ? B.eng.st : null, why = botPaused(slot), armed = botArmed(slot), cfg = botCfg(slot), c0 = botChart(slot);
      var td = st && st.day === day ? st : null, n = td ? td.trades : 0;
      var status = st && st.pos ? 'in a trade: ' + st.pos.inst.symbol : !armed ? 'off' : why ? 'paused: ' + why : 'armed for today';
      var h = '<p class="note"><b>' + (slot === 1 ? 'Chart 1' : 'Chart 2') + '</b>, ' + esc(status) + '</p><p>' +
        (armed ? '<button type="button" data-act="botStop" data-slot="' + slot + '">Stop for today</button>' : '<button type="button" data-act="botGo" data-slot="' + slot + '">Start for today</button>') +
        (st && st.pos ? ' <button type="button" data-act="botExit" data-slot="' + slot + '">Exit the trade now</button>' : '') + '</p>';
      h += '<label for="bottrade' + slot + '">Trade</label><select id="bottrade' + slot + '" data-bottrade="' + slot + '"><option value="chart"' + (botMode(slot) === 'chart' ? ' selected' : '') + '>This chart: ' + esc(c0 ? botName(slot, c0) : '—') + '</option>' +
        '<option value="option"' + (botMode(slot) === 'option' ? ' selected' : '') + '>ATM call on Buy, ATM put on Sell (Bank Nifty or Nifty)</option></select>';
      if (botMode(slot) === 'chart') h += '<label class="check"><input type="checkbox" data-botshort="' + slot + '"' + (botShort(slot) ? ' checked' : '') + '><span>Long and short: Sell closes the long and goes short, Buy covers the short and goes long</span></label>';
      h += '<label for="botsrc' + slot + '">Signals from</label><select id="botsrc' + slot + '" data-botsrc="' + slot + '">' +
        [['apex', 'Apex signals'], ['vst', 'Apex volume Supertrend']].concat(RULES.STARTERS.concat(userRules()).map(function (r) { return ['rule:' + r.id, 'Rule: ' + r.name]; }))
          .map(function (o) { return '<option value="' + esc(o[0]) + '"' + (o[0] === botSource(slot) ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select>';
      if (botSource(slot).indexOf('rule:') === 0) h += '<label class="check"><input type="checkbox" data-botshow="' + slot + '"' + (botShow(slot) ? ' checked' : '') + '><span>Show this strategy on the chart (its lines and Buy / Sell marks)</span></label>';
      h += '<p class="note">Today: ' + n + ' trade' + (n === 1 ? '' : 's') + ', P&L ' + BOT.money(td ? td.realized : 0) + (td && td.halted ? ' (stopped: ' + esc(td.halted) + ')' : '') + '</p>';
      if (td && td.log.length) h += '<div class="botlog">' + td.log.slice(-20).map(function (l) { return '<div>' + hhmm(Math.floor(l[0] / 1000)) + ' ' + esc(l[1]) + '</div>'; }).join('') + '</div>';
      h += BOT.SCHEMA.map(function (g) {
        return '<p class="note"><b>' + esc(g[0]) + '</b></p>' + g[1].map(function (f) {
          var id = 'bot' + slot + '_' + f[0], v = cfg[f[0]], at = ' id="' + id + '" data-bot-slot="' + slot + '" data-bot="' + f[0] + '"';
          if (f[2] === 'bool') return '<label class="check"><input type="checkbox"' + at + (v ? ' checked' : '') + '><span>' + esc(f[1]) + '</span></label>';
          if (f[2] === 'select') { var lbl = { both: 'Both: longs and shorts', buy: 'Buy only: longs', sell: 'Sell only: shorts' }; return '<label for="' + id + '">' + esc(f[1]) + '</label><select' + at + '>' + f[4].map(function (o) { return '<option value="' + esc(o) + '"' + (o === v ? ' selected' : '') + '>' + esc(lbl[o] || o) + '</option>'; }).join('') + '</select>'; }
          var range = f[2] === 'int' || f[2] === 'float' ? ' (' + f[4] + ' to ' + f[5] + ')' : '';
          return '<label for="' + id + '">' + esc(f[1] + range) + '</label><input' + at + ' value="' + esc(v) + '"' + (f[2] === 'time' ? '' : ' inputmode="decimal"') + '>';
        }).join('');
      }).join('');
      return '<section class="botslot">' + h + '</section>';
    }).join('') + '<p><button type="button" data-act="rules">Rules</button></p><p class="note">Paper trading only: the bots never send orders to Angel One.</p>';
  }
  /* ---------- the Rules screen and the tap-to-build editor (logic in rules.js) ---------- */
  function sideText(s) { return (s.conds || []).map(function (c) { return RULES.describe(c.left) + ' ' + RULES.OPS[c.op] + ' ' + RULES.describe(c.right); }).join(s.mode === 'any' ? ' or ' : ' and '); }
  function rulesSheet() {
    function row(r, mine) {
      return '<div class="rulerow"><div><b>' + esc(r.name) + '</b><div class="note">Buy: ' + esc(sideText(r.buy)) + '<br>Sell: ' + esc(sideText(r.sell)) + '</div></div><div class="rulebtns">' +
        (mine ? '<button type="button" data-rule-edit="' + esc(r.id) + '">Edit</button>' : '') + '<button type="button" data-rule-copy="' + esc(r.id) + '">Copy</button>' +
        (mine ? '<button type="button" data-rule-del="' + esc(r.id) + '">Delete</button>' : '') + '</div></div>';
    }
    var mine = userRules();
    return '<p><button type="button" data-act="ruleNew">New rule</button> <button type="button" data-act="botPanel">Back to the Bot panel</button></p>' +
      '<p class="note"><b>Starters</b>: copy one to make it yours</p>' + RULES.STARTERS.map(function (r) { return row(r, false); }).join('') +
      '<p class="note"><b>Your rules</b></p>' + (mine.length ? mine.map(function (r) { return row(r, true); }).join('') : '<p class="note">None yet.</p>');
  }
  function newRule() {
    return { id: '', name: '', buy: { mode: 'all', conds: [{ left: { kind: 'price', field: 'close' }, op: 'xa', right: { kind: 'study', type: 'ema', params: STUDY.defaults('ema'), line: 0 } }] },
      sell: { mode: 'all', conds: [] }, exit: { method: 'atr', len: 14, sl: 1, tp1: 1, tp2: 2 } };
  }
  function operandChoices(allowNum) {
    var out = RULES.PRICES.map(function (f) { return ['price:' + f, f.charAt(0).toUpperCase() + f.slice(1)]; });
    STUDY.CATALOG.forEach(function (d) { (RULES.LINES[d.type] || [d.name]).forEach(function (ln, i, arr) { out.push(['study:' + d.type + ':' + i, d.name + (arr.length > 1 ? ', ' + ln : '')]); }); });
    if (allowNum) out.push(['num', 'Number']);
    return out;
  }
  function operandKey(o) { return !o ? '' : o.kind === 'num' ? 'num' : o.kind === 'price' ? 'price:' + o.field : 'study:' + o.type + ':' + (o.line || 0); }
  function operandFromKey(key, prev) {
    if (!key) return null;
    if (key === 'num') return { kind: 'num', value: prev && prev.kind === 'num' ? prev.value : 50 };
    var p = key.split(':');
    if (p[0] === 'price') return { kind: 'price', field: p[1] };
    return { kind: 'study', type: p[1], params: prev && prev.kind === 'study' && prev.type === p[1] ? prev.params : STUDY.defaults(p[1]), line: +p[2] || 0 };
  }
  function operandHtml(where, o, allowNum) {
    var h = '<select data-rop="' + where + '">' + (o ? '' : '<option value="">Choose…</option>') + operandChoices(allowNum).map(function (x) {
      return '<option value="' + x[0] + '"' + (x[0] === operandKey(o) ? ' selected' : '') + '>' + esc(x[1]) + '</option>';
    }).join('') + '</select>';
    if (o && o.kind === 'num') h += '<input data-rnum="' + where + '" inputmode="decimal" value="' + esc(o.value) + '">';
    if (o && o.kind === 'study') (STUDY.find(o.type).params || []).forEach(function (p) {
      h += '<label class="mini">' + esc(p[1]) + ' <input data-rparam="' + where + ':' + p[0] + '" inputmode="decimal" value="' + esc(o.params[p[0]]) + '"></label>';
    });
    return h;
  }
  function ruleEditSheet() {
    var r = S.ruleDraft, x = r.exit;
    function sideHtml(key, title) {
      var s = r[key];
      return '<p class="note"><b>' + title + '</b> <select data-rmode="' + key + '"><option value="all"' + (s.mode !== 'any' ? ' selected' : '') + '>All of these</option><option value="any"' + (s.mode === 'any' ? ' selected' : '') + '>Any of these</option></select></p>' +
        s.conds.map(function (c, i) {
          var w = key + ':' + i;
          return '<div class="cond" data-cond="' + w + '">' + operandHtml(w + ':left', c.left, false) + '<select data-rcmp="' + w + '">' + Object.keys(RULES.OPS).map(function (op) {
            return '<option value="' + op + '"' + (op === c.op ? ' selected' : '') + '>' + RULES.OPS[op] + '</option>';
          }).join('') + '</select>' + operandHtml(w + ':right', c.right, true) + '<button type="button" data-rdel="' + w + '">Remove</button></div>';
        }).join('') + (s.conds.length < RULES.MAX_CONDS ? '<button type="button" data-act="ruleAdd" data-side="' + key + '">Add condition</button>' : '') +
        (key === 'sell' ? ' <button type="button" data-act="ruleFlip">Copy from Buy, flipped</button>' : '');
    }
    return '<label for="ruleName">Name</label><input id="ruleName" value="' + esc(r.name) + '">' + sideHtml('buy', 'Buy when') + sideHtml('sell', 'Sell when') +
      '<p class="note"><b>Exits</b></p><select id="ruleExit"><option value="cross"' + (x.method === 'cross' ? ' selected' : '') + '>Buy only: Sell closes it (no stop or targets)</option><option value="atr"' + (x.method === 'atr' ? ' selected' : '') + '>Stop and targets in ATR multiples</option><option value="points"' + (x.method === 'points' ? ' selected' : '') + '>Stop and targets in index points</option></select>' +
      (x.method === 'cross' ? '<p class="note">Buy when buys the call. Sell when sells it, and never buys a put. Square-off time still closes it.</p>' : '') +
      (x.method === 'atr' ? '<label for="ruleLen">ATR length</label><input id="ruleLen" inputmode="decimal" value="' + esc(x.len) + '">' : '') +
      (x.method === 'cross' ? [] : ['sl', 'tp1', 'tp2']).map(function (f) {
        return '<label for="rule_' + f + '">' + { sl: 'Stop', tp1: 'TP1', tp2: 'TP2' }[f] + (x.method === 'points' ? ' (points)' : ' (× ATR)') + '</label><input id="rule_' + f + '" data-rexit="' + f + '" inputmode="decimal" value="' + esc(x[f]) + '">';
      }).join('') +
      '<label class="check"><input type="checkbox" id="rulePreview"' + (S.rulePreviewOn ? ' checked' : '') + '><span>Show on chart</span></label>' +
      '<p id="ruleMsg" class="note">' + esc(S.ruleMsg || '') + '</p><p><button type="button" data-act="ruleSave">Save</button> <button type="button" data-act="rules">Cancel</button></p>';
  }
  function rulePreviewRedraw() { if (S.chart) drawIndicators(S.chart); }
  function ruleAt(where) { var p = where.split(':'); return { side: S.ruleDraft[p[0]], c: S.ruleDraft[p[0]].conds[+p[1]], pos: p[2], key: p[3] }; }
  window.__cdBot = {   // for diagnostics and the app's own tests: signals go through the same arming and pause rules
    signal: function (slot, sig) {
      var B = botFor(slot);
      if (botPaused(slot) || !botArmed(slot)) return false;
      if (!B.eng.st.pos) B.ix = botIndex(botChart(slot));
      if (!sig.ref) sig.ref = instLite(botChart(slot).inst);
      if (botMode(slot) === 'chart') { sig.trade = instLite(botTarget(botChart(slot))); sig.close = sig.kind === 'sell' && !botShort(slot); }
      var r = B.eng.signal(sig);
      syncSubscriptions(); B.lastStep = -1e9; botKick(slot);
      return r;
    },
    state: function (slot) { var B = S.bots[slot]; return B ? JSON.parse(JSON.stringify(B.eng.st)) : null; },
    paused: function (slot) { return botPaused(slot); },
    source: function (slot) { return botSource(slot); },
    bars: function (slot) { var c = botChart(slot); return c ? apexInputs(c).bars.map(function (b) { return [b.time, b.close]; }) : []; },
    signalOn: function (slot, t) {
      var c = botChart(slot), inp = c ? apexInputs(c) : null, i = inp ? inp.bars.map(function (b) { return b.time; }).indexOf(t) : -1;
      return i < 0 ? null : sourceSignal(slot, c, inp.bars, inp, i);
    },
    rpState: function (slot) { var R = S.rpBots && S.rpBots[slot]; return R ? JSON.parse(JSON.stringify(R.eng.st)) : null; },
    rpOrders: function () { return S.rp && S.rp.acct ? JSON.parse(JSON.stringify(S.rp.acct.orders)) : []; },
    lineSpecs: function () { var c = S.chart; return c ? tradeLineSpecs(c, tradeAcct(c)).map(function (x) { return x.kind + ': ' + x.title + ' @ ' + x.price; }) : []; },
    rpAcct: function () { return S.rp && S.rp.acct ? JSON.parse(JSON.stringify({ strategies: S.rp.acct.strategies || [], pos: S.rp.acct.pos, trades: S.rp.acct.trades })) : null; },
    rpSignal: function (slot, sig) {   // a replay signal at the current replayed candle, through the same checks as Apex's
      if (!S.rpBots || !S.rpBots[slot] || S.rpBusy) return false;
      S.rpBusy = true;
      return rpBotSignal(slot, Object.assign({}, sig)).then(function (r) { S.rpBusy = false; renderReplayBar(); return r; }, function () { S.rpBusy = false; return false; });
    },
    ref: function (slot) { var B = S.bots[slot], t = B && botIndexTick(B); return t && t.ltp > 0 ? t.ltp : 0; }
  };

  /* Apex signals for a set of bars, with the same inputs the chart uses (futures volume, heavyweight breadth). */
  function volByFor(c) {
    var r = c.relInfo || {}, out = {};
    if (r.fut && keyOf(r.fut) !== c.key) tfBars(c, seriesOf(c, r.fut), r.fut.exch).forEach(function (x) { out[x.time] = x.volume; });
    return out;
  }
  /* The chart's Apex markers: one arrow per signal, plus its TP1 / TP2 / SL / breakeven events. */
  function apexMarkerList(sig) {
    var out = [];
    sig.trades.forEach(function (t) {
      var long = t.side === 'long';
      out.push({ time: CD.toChartTime(t.time), position: long ? 'belowBar' : 'aboveBar', color: long ? '#26A69A' : '#EF5350',
        shape: long ? 'arrowUp' : 'arrowDown', text: (long ? 'BUY ' : 'SELL ') + t.setup });
      t.events.forEach(function (e) {
        if (e.kind === 'TP1' || e.kind === 'TP2') out.push({ time: CD.toChartTime(e.time), position: long ? 'aboveBar' : 'belowBar', color: '#26A69A', shape: 'circle', text: '✔' + e.kind });
        if (e.kind === 'SL') out.push({ time: CD.toChartTime(e.time), position: long ? 'belowBar' : 'aboveBar', color: '#EF5350', shape: 'circle', text: '✖SL' });
        if (e.kind === 'BE') out.push({ time: CD.toChartTime(e.time), position: 'inBar', color: '#9E9E9E', shape: 'circle', text: 'BE' });
      });
    });
    return out;
  }
  /* The bars and futures volume Apex runs on for a chart: the main chart's drawn bars, or the second chart's candles. */
  function apexInputs(c) { return { bars: c.tf === 1440 ? [] : c === S.chart2 ? baseBarsFor(c) : barsFor(c), volBy: volByFor(c) }; }
  function apexFor(c, bars, volBy) {
    var cfg = indCfg(), r = c.relInfo || {}, breadthBy = {};
    (r.leaders || []).forEach(function (li) {
      var f = IND.leaderFlow(tfBars(c, seriesOf(c, li), li.exch));
      Object.keys(f).forEach(function (t) { breadthBy[t] = (breadthBy[t] || 0) + f[t]; });
    });
    return IND.apexSignals(bars, c.inst.exch, { profile: r.profile || IND.profileFor(c.inst.name, c.inst.exch), mode: cfg.mode, limitDaily: true, maxDaily: cfg.maxSig,
      cooldown: cfg.cooldown, tick: c.inst.tick || 0.05, volBy: volBy, useBreadth: cfg.breadth && (r.leaders || []).length > 0, breadthBy: breadthBy });
  }

  /* ---------- CSV export through Android's "Save to" screen ---------- */
  var LINE_NAMES = { bb: ['basis', 'upper', 'lower'], dc: ['upper', 'middle', 'lower'], st: ['up', 'down'], macd: ['macd', 'signal'], stoch: ['%K', '%D'], adx: ['ADX', '+DI', '-DI'] };
  function tfName(c) { return c.ticks ? c.ticks + (c.tickSecs ? 's' : 'T') : (TFS.filter(function (x) { return x[0] === c.tf; })[0] || [0, c.tf + 'm'])[1]; }
  function exportName(c, what) { return String(c.inst.symbol || c.inst.name || 'chart').replace(/[^A-Za-z0-9._-]+/g, '_') + '_' + what + '_' + today() + '.csv'; }
  function exportCsv(kind) {
    var c = S.chart;
    if (!c) return;
    if (kind === 'ticks') {
      var ticks = tickList(c.key, c.tickDay);
      if (!ticks.length) { flash('No ticks collected today for ' + label(c.inst)); return; }
      return saveCsv(exportName(c, 'ticks'), CD.csv(['date', 'time', 'price', 'day_volume', 'side'],
        CD.tickRows(ticks).map(function (r, i) { return r.concat([ticks[i].s > 0 ? 'buy' : ticks[i].s < 0 ? 'sell' : '']); })));
    }
    var bars = barsFor(c);
    if (!bars.length) { flash('No candles to export yet'); return; }
    var extra = [], volBy = volByFor(c);
    studies().forEach(function (st) {
      var def = STUDY.find(st.type), res = STUDY.compute(st.type, bars, st.p, { volBy: volBy });
      var tag = def.name + (def.params.length ? '(' + def.params.map(function (p) { return st.p[p[0]]; }).join(',') + ')' : '');
      res.lines.forEach(function (vals, j) { extra.push({ name: tag + (res.lines.length > 1 ? ' ' + ((LINE_NAMES[st.type] || [])[j] || 'line ' + (j + 1)) : ''), values: vals }); });
      if (res.hist) extra.push({ name: tag + ' histogram', values: res.hist });
    });
    if (indCfg().flow) {
      var ofx = orderFlow(c, bars, volBy, indCfg());
      extra.push({ name: 'Order flow delta', values: ofx.bars.map(function (x) { return x.delta; }) },
        { name: 'Order flow CVD', values: ofx.bars.map(function (x) { return x.cvd; }) },
        { name: 'Delta source', values: ofx.bars.map(function (x) { return x.est ? 'estimated' : 'trades'; }) });
    }
    if (indCfg().sig) {
      var sig = apexFor(c, bars, volBy);
      var marks = {};
      function add(t, s) { marks[t] = marks[t] ? marks[t] + ' / ' + s : s; }
      sig.trades.forEach(function (t) { add(t.time, (t.side === 'long' ? 'BUY ' : 'SELL ') + t.setup); t.events.forEach(function (e) { if (/TP1|TP2|SL|BE/.test(e.kind)) add(e.time, e.kind + ' hit'); }); });
      extra.push({ name: 'Apex signal', values: bars.map(function (b) { return marks[b.time] || null; }) });
    }
    var header = ['date', 'time', 'open', 'high', 'low', 'close', 'volume', 'oi'].concat(extra.map(function (x) { return x.name; }));
    saveCsv(exportName(c, tfName(c)), CD.csv(header, CD.candleRows(bars, extra, !!c.ticks)));
  }
  /* The text goes to the app's Android side in small pieces, which it writes straight into a file in the app's cache (so a
     screen rebuilt by Android while "Save to" is open loses nothing); after the user picks a place, that file is copied there.
     The Android side calls cdSaved(true or false) once the file is written or the user backs out. */
  /* ---------- Strategy Tester: Overview, Performance summary, List of trades and Properties, as TradingView's ---------- */
  function strategyTesterHtml(sr, bars, tab) {
    var R = PINEX.strategyReport(sr, bars), A = R.all, cap = R.capital || 0;
    var money = function (v) { return v == null || !isFinite(v) ? '—' : (v < 0 ? '−' : '') + '₹' + fmt(Math.abs(v)); };
    var pct = function (v) { return v == null || !isFinite(v) ? '—' : (v < 0 ? '−' : '') + Math.abs(v).toFixed(2) + '%'; };
    var col = function (v) { return v > 0 ? 'up' : v < 0 ? 'down' : ''; };
    var num2 = function (v) { return v == null || !isFinite(v) ? '—' : v.toFixed(v >= 100 ? 0 : 2); };
    var tm = function (t) { return new Date((t + 19800) * 1000).toISOString().slice(0, 16).replace('T', ' '); };
    var tabs = '<div class="sttabs">' + [['overview', 'Overview'], ['perf', 'Performance'], ['trades', 'List of trades'], ['props', 'Properties']].map(function (x) {
      return '<button type="button" data-stt="' + x[0] + '"' + (tab === x[0] ? ' class="on"' : '') + '>' + x[1] + '</button>'; }).join('') + '</div>';
    var body = '';
    if (tab === 'overview') {
      var eq = sr.equity.map(function (v) { return v == null ? null : +v; }), n = eq.length, vals = eq.filter(function (v) { return v != null; });
      var b0 = bars.length ? bars[0].close : 0, bh = bars.map(function (bb) { return b0 ? cap * (bb.close / b0) : null; });
      var all = vals.concat(bh.filter(function (v) { return v != null; })), lo = Math.min.apply(null, all.length ? all : [0]), hi = Math.max.apply(null, all.length ? all : [1]);
      var y = function (v) { return (hi > lo ? 108 - (v - lo) / (hi - lo) * 104 : 56).toFixed(1); }, x = function (i) { return (n > 1 ? i / (n - 1) * 300 : 0).toFixed(1); };
      var line = function (arr) { return arr.map(function (v, i) { return v == null ? null : x(i) + ',' + y(v); }).filter(Boolean).join(' '); };
      var ddMax = Math.max.apply(null, R.drawdown.filter(function (v) { return v != null; }).concat([0])) || 1;
      var ddPath = 'M0,110 ' + R.drawdown.map(function (d, i) { return d == null ? '' : 'L' + x(i) + ',' + (110 + d / ddMax * 28).toFixed(1); }).join(' ') + ' L300,110 Z';
      var tile = function (label, val, sub, c) { return '<div class="sttile"><span>' + label + '</span><b class="' + (c || '') + '">' + val + '</b>' + (sub ? '<small class="' + (c || '') + '">' + sub + '</small>' : '') + '</div>'; };
      body = '<div class="sttiles">' + tile('Net profit', money(A.net), pct(A.netPct), col(A.net)) + tile('Total closed trades', fmtInt(A.trades)) + tile('Percent profitable', pct(A.winRate), A.wins + ' of ' + A.trades) +
        tile('Profit factor', num2(A.profitFactor)) + tile('Max drawdown', money(R.maxDrawdown), pct(R.maxDrawdownPct), 'down') + tile('Avg trade', money(A.avgTrade), '', col(A.avgTrade)) + tile('Avg # bars in trades', num2(A.avgBars)) + '</div>' +
        '<svg class="eqc" viewBox="0 0 300 140" preserveAspectRatio="none"><path d="' + ddPath + '" fill="rgba(239,83,80,0.25)"/>' +
        '<polyline fill="none" stroke="#787B86" stroke-width="1" stroke-dasharray="3 2" points="' + line(bh) + '"/>' +
        '<polyline fill="none" stroke="#26A69A" stroke-width="1.6" points="' + line(eq) + '"/></svg>' +
        '<p class="note stlegend"><span style="color:#26A69A">━ Equity</span> <span style="color:#787B86">┅ Buy &amp; hold (' + pct(R.buyHoldPct) + ')</span> <span style="color:#EF5350">▮ Drawdown</span></p>' +
        (sr.position && sr.position.size ? '<p class="note">Open position: ' + (sr.position.size > 0 ? 'Long ' : 'Short ') + Math.abs(sr.position.size) + ' at ' + fmt(sr.position.avg) + '</p>' : '');
    } else if (tab === 'perf') {
      var rows = [['Net profit', 'net', money, true], ['Gross profit', 'grossProfit', money], ['Gross loss', 'grossLoss', function (v) { return money(-v); }], ['Commission paid', 'commission', money],
        ['Buy & hold return', null, function () { return pct(R.buyHoldPct); }], ['Max run-up', null, function () { return money(R.maxRunup); }], ['Max drawdown', null, function () { return money(R.maxDrawdown) + ' (' + pct(R.maxDrawdownPct) + ')'; }],
        ['Profit factor', 'profitFactor', num2], ['Total closed trades', 'trades', fmtInt], ['Number winning trades', 'wins', fmtInt], ['Number losing trades', 'losses', fmtInt],
        ['Percent profitable', 'winRate', pct], ['Avg trade', 'avgTrade', money, true], ['Avg winning trade', 'avgWin', money], ['Avg losing trade', 'avgLoss', money],
        ['Ratio avg win / avg loss', 'ratio', num2], ['Largest winning trade', 'largestWin', money], ['Largest losing trade', 'largestLoss', money],
        ['Avg # bars in trades', 'avgBars', num2], ['Avg # bars in winning trades', 'avgBarsWin', num2], ['Avg # bars in losing trades', 'avgBarsLoss', num2],
        ['Max consecutive wins', 'maxWinStreak', fmtInt], ['Max consecutive losses', 'maxLossStreak', fmtInt]];
      body = '<div class="stperfwrap"><table class="stperf"><thead><tr><th></th><th>All</th><th>Long</th><th>Short</th></tr></thead><tbody>' + rows.map(function (r) {
        var cell = function (side) { if (!r[1]) return side === R.all ? r[2]() : ''; var v = side[r[1]]; return '<span class="' + (r[3] ? col(v) : '') + '">' + r[2](v) + '</span>'; };
        return '<tr><td>' + r[0] + '</td><td>' + cell(R.all) + '</td><td>' + cell(R.long) + '</td><td>' + cell(R.short) + '</td></tr>';
      }).join('') + '</tbody></table></div>';
    } else if (tab === 'trades') {
      body = '<div class="srow"><span class="grow note">' + R.list.length + ' trades, newest first</span><button type="button" data-act="stExport">Export CSV</button></div>' + R.list.slice().reverse().slice(0, 500).map(function (t) {
        return '<div class="sttrade"><div class="sthead"><b>#' + t.n + ' ' + (t.dir > 0 ? 'Long' : 'Short') + '</b><b class="' + col(t.pnl) + '">' + money(t.pnl) + ' (' + pct(t.pnlPct) + ')</b></div>' +
          '<div class="stleg"><span>Entry</span><span>' + esc(t.id) + (t.entryComment ? ' · ' + esc(t.entryComment) : '') + '</span><span>' + tm(t.entryTime) + '</span><span>' + fmt(t.entryPrice) + '</span></div>' +
          '<div class="stleg"><span>Exit</span><span>' + esc(t.exitComment || t.exitId || 'Close') + '</span><span>' + tm(t.exitTime) + '</span><span>' + fmt(t.exitPrice) + '</span></div>' +
          '<div class="stmeta">Qty ' + t.qty + ' · ' + t.bars + ' bars · Cum. profit <span class="' + col(t.cum) + '">' + money(t.cum) + '</span> · Run-up ' + money(t.runup) + ' · Drawdown ' + money(-t.drawdown) + '</div></div>';
      }).join('') + (R.list.length > 500 ? '<p class="note">Showing the newest 500; Export CSV has all ' + R.list.length + '.</p>' : '');
    } else {
      var c = sr.cfg || {}, first = bars[0], last = bars[bars.length - 1];
      body = [['Initial capital', money(cap)], ['Order size', (c.qtyValue != null ? c.qtyValue : 1) + ' ' + String(c.qtyType || 'fixed').replace(/^strategy\./, '').replace(/_/g, ' ')], ['Pyramiding', c.pyramiding || 0],
        ['Commission', c.commType ? c.commValue + ' ' + String(c.commType).replace(/_/g, ' ') : 'none'], ['Slippage', (c.slippage || 0) + ' ticks'], ['Orders filled on bar close', c.onClose ? 'yes' : 'no'],
        ['Symbol', esc(label(S.chart.inst)) + ' · ' + tfName(S.chart)], ['Range', first && last ? tm(first.time) + ' → ' + tm(last.time) + ' (' + fmtInt(bars.length) + ' bars)' : '—']].map(function (r) {
        return '<div class="row"><div class="name"><span>' + r[0] + '</span></div><b>' + r[1] + '</b></div>'; }).join('') +
        '<p class="note">Results cover the bars loaded on this chart. Orders fill as Pine’s backtester fills them: on the next bar’s open, or at a stop or limit price when the bar reaches it. Trailing stops are not applied yet.</p>';
    }
    return tabs + body;
  }
  function strategyCsv(sr, bars) {
    var R = PINEX.strategyReport(sr, bars), tm = function (t) { return new Date((t + 19800) * 1000).toISOString().slice(0, 19).replace('T', ' '); };
    return ['Trade #,Type,Entry signal,Entry time,Entry price,Exit signal,Exit time,Exit price,Qty,Profit,Profit %,Cum. profit,Run-up,Drawdown,Bars,Commission'].concat(R.list.map(function (t) {
      return [t.n, t.dir > 0 ? 'Long' : 'Short', JSON.stringify(t.id), tm(t.entryTime), t.entryPrice, JSON.stringify(t.exitComment || t.exitId || 'Close'), tm(t.exitTime), t.exitPrice, t.qty,
        t.pnl.toFixed(2), t.pnlPct.toFixed(2), t.cum.toFixed(2), (t.runup || 0).toFixed(2), (t.drawdown || 0).toFixed(2), t.bars, (t.commission || 0).toFixed(2)].join(',');
    })).join('\r\n') + '\r\n';
  }
  function saveCsv(name, text) {
    S.exportName = name;
    log('Exporting ' + name + ' (' + Math.max(1, Math.round(text.length / 1024)) + ' KB)');
    try {
      window.prompt('cdstart', '');
      for (var i = 0; i < text.length; i += 2000) window.prompt('cdchunk', text.slice(i, i + 2000));   // in the default value: prompt messages lose \r
      window.prompt('cdsave:' + name, '');
    } catch (e) { flash('Export failed: ' + e.message); log('Export failed: ' + e.message); }
  }
  window.cdSaved = function (ok) { var n = S.exportName || 'the file'; log(ok ? 'Saved ' + n : 'Export of ' + n + ' cancelled'); flash(ok ? 'Saved ' + n : 'Export cancelled'); };

  /* ---------- paper trading: a virtual account filled against live quotes (engine in paper.js) ---------- */
  function paper() {
    if (!S.paper) { try { S.paper = JSON.parse(LS.getItem('cd_paper') || 'null'); } catch (e) { S.paper = null; } }
    if (!S.paper) S.paper = PAPER.newAccount(1000000);
    PAPER.migrate(S.paper);   // accounts saved by older versions get the settings added since
    if (PAPER.rollover(S.paper, today())) {   // a new day: earlier days' fills already in the journal leave the account
      journalAcct(S.paper, false);
      var jn = S.paper.jN || 0, d = S.paper.day;
      S.paper.trades = S.paper.trades.filter(function (t) { return t.day === d || !(t.n <= jn); });
    }
    return S.paper;
  }
  /* The trade journal: every fill, kept for good in the phone's database (resetting the account loses nothing).
     acct.jN: the last fill (by its number) already written. */
  function journalAcct(acct, replay) {
    if (!acct || !acct.trades || !acct.trades.length) return;
    var last = acct.jN || 0, fresh = acct.trades.filter(function (t) { return (t.n || 0) > last; });
    if (!fresh.length) return;
    acct.jN = Math.max.apply(null, fresh.map(function (t) { return t.n; }));
    fresh.forEach(function (t) {
      if (!t.inst && acct.pos[t.key]) t = Object.assign({}, t, { inst: acct.pos[t.key].inst });   // fills saved before 9.6
      var pp = acct.pos[t.key];
      if (!replay && pp && pp.qty && !pp.undAt && t.inst && (t.inst.kind === 'OPTION' || t.inst.kind === 'FUTURE')) pp.undAt = undPrice(t.inst.name, t.inst.exch) || null;   // the spot when it opened
      DB.put('journal', REPORT.entry(t, acct, replay)).catch(function (e) { log('Saving a trade to the journal failed: ' + e.message); });
    });
  }
  var paperSaveT = null;
  function savePaper() { clearTimeout(paperSaveT); paperSaveT = setTimeout(function () { if (S.paper) { journalAcct(S.paper, false); LS.setItem('cd_paper', JSON.stringify(S.paper)); } }, 300); }
  function signedAmt(x) { return (x >= 0 ? '+' : '−') + fmt(Math.abs(x)); }
  function instLite(i) { return { symbol: i.symbol, name: i.name, exch: i.exch, token: i.token, kind: i.kind, lot: i.lot || 1, tick: i.tick || 0.05, strike: i.strike, expiry: i.expiry, opt: i.opt }; }
  function tradeInst(c) { if (!c) return null; return c.inst.kind === 'INDEX' ? (c.relInfo && c.relInfo.fut) || null : c.inst; }
  /* A quote counts as tradable when it is live, under 15 seconds old and inside the exchange's trading time. */
  function paperQuote(k, exch) {
    var t = S.ticks[k];
    return t ? { ltp: t.ltp, bid: t.bid, ask: t.ask, open: !!t.live && Date.now() - (t.seenAt || 0) < 15000 && CD.tradingTime(exch, t.timeMs, Date.now()) } : null;
  }
  function paperQuotes() {
    var a = paper(), out = {};
    Object.keys(a.pos).forEach(function (k) { out[k] = paperQuote(k, a.pos[k].inst.exch); });
    a.orders.forEach(function (o) { if (!(o.key in out)) out[o.key] = paperQuote(o.key, o.inst.exch); });
    out.__und = {};   // live underlying prices, for the hedge-aware option margin
    Object.keys(a.pos).forEach(function (k) { var p = a.pos[k]; if (p.qty && p.inst.kind === 'OPTION' && !out.__und[p.inst.name]) out.__und[p.inst.name] = undPrice(p.inst.name, p.inst.exch); });
    return out;
  }
  /* ---------- the account: paper, or real (Angel One) ---------- */
  var LIVE_API = { rms: '/rest/secure/angelbroking/user/v1/getRMS', place: '/rest/secure/angelbroking/order/v1/placeOrder', book: '/rest/secure/angelbroking/order/v1/getOrderBook',
    pos: '/rest/secure/angelbroking/order/v1/getPosition', cancel: '/rest/secure/angelbroking/order/v1/cancelOrder', modify: '/rest/secure/angelbroking/order/v1/modifyOrder' };
  function acctMode() { var v = LS.getItem('cd_acct'); return v === 'real' || v === 'kite' ? v : 'paper'; }   // real: Angel One; kite: Zerodha Kite
  function acctReal() { return acctMode() !== 'paper'; }
  function brokerName() { return acctMode() === 'kite' ? 'Kite' : 'Angel One'; }
  /* ---- Zerodha Kite Connect: the API key and secret stay on the phone; the access token lasts the trading day ---- */
  var KITE = 'https://api.kite.trade';
  function kiteCfg() { try { return JSON.parse(LS.getItem('cd_kite') || 'null') || null; } catch (e) { return null; } }
  function kiteSess() { var x; try { x = JSON.parse(LS.getItem('cd_kite_sess') || 'null'); } catch (e) { x = null; } return x && x.token && x.day === today() ? x : null; }
  function liveReady() { return acctMode() === 'kite' ? !!(kiteCfg() && kiteSess()) : !!(S.session && S.session.jwt); }
  function kiteLoginUrl() { var c = kiteCfg(); return c ? 'https://kite.zerodha.com/connect/login?v=3&api_key=' + encodeURIComponent(c.key) : ''; }
  function kiteApi(method, path, form, noAuth) {
    var c = kiteCfg(), ss = kiteSess(), h = { 'X-Kite-Version': '3' };
    if (!c) return Promise.reject(new Error('No Kite API key'));
    if (!noAuth) { if (!ss) { var g = new Error('Not logged in to Kite'); g.loggedOut = true; return Promise.reject(g); } h.Authorization = 'token ' + c.key + ':' + ss.token; }
    if (form) h['Content-Type'] = 'application/x-www-form-urlencoded';
    return http(method, KITE + path, form ? LIVE.formBody(form) : null, h).then(function (r) {
      var j; try { j = JSON.parse(r.text); } catch (e) { throw new Error('Unexpected reply from Kite (HTTP ' + r.status + ')'); }
      if (j.status !== 'success') {
        if (j.error_type === 'TokenException') { LS.removeItem('cd_kite_sess'); acctFundsShow(); }
        throw new Error((j.message || 'Kite refused the request (HTTP ' + r.status + ')') + (j.error_type === 'TokenException' ? ' (log in to Kite again)' : ''));
      }
      return j.data;
    });
  }
  function kiteLogin(pasted) {
    var c = kiteCfg(), rt = LIVE.requestToken(pasted);
    if (!c) return Promise.reject(new Error('Save the API key and secret first'));
    if (!rt) return Promise.reject(new Error('No request_token in that address. Paste the whole address from the browser after logging in.'));
    return kiteApi('POST', '/session/token', { api_key: c.key, request_token: rt, checksum: LIVE.sha256(c.key + rt + c.secret) }, true).then(function (d) {
      LS.setItem('cd_kite_sess', JSON.stringify({ token: d.access_token, user: d.user_id, name: d.user_name || '', day: today() }));
      log('Kite: logged in as ' + (d.user_name || '') + ' (' + d.user_id + ')');
      S.live = {};
      return liveRefresh('funds');
    });
  }
  /* Kite's symbols for the app's contracts (prices stay on Angel One): weekly or monthly option names need every expiry of the underlying. */
  function kiteIndex() {
    if (S.kiteIdx && S.kiteIdx.src === S.insts) return S.kiteIdx;
    var last = {}, by = {};
    (S.insts || []).forEach(function (i) { if (i.kind === 'OPTION' && i.expiry) { var k = i.exch + ':' + i.name + ':' + i.expiry.slice(0, 7); if (!last[k] || i.expiry > last[k]) last[k] = i.expiry; } });
    var ix = { src: S.insts, last: last, by: by };
    (S.insts || []).forEach(function (i) { if (i.kind !== 'INDEX') by[i.exch + ':' + kiteSym(i, ix)] = i; });
    S.kiteIdx = ix;
    return ix;
  }
  function kiteSym(i, ix) {
    if (i.kind !== 'OPTION') return LIVE.kiteSymbol(i, true);
    ix = ix || kiteIndex();
    return LIVE.kiteSymbol(i, ix.last[i.exch + ':' + i.name + ':' + String(i.expiry).slice(0, 7)] === i.expiry);
  }
  function liveProtect() { var v = parseFloat(LS.getItem('cd_live_prot')); return v >= 0.1 && v <= 10 ? v : 1; }
  function liveConfirm() { return LS.getItem('cd_live_confirm') !== '0'; }
  function acctApply() {
    var m = acctMode(), real = m !== 'paper';
    document.body.classList.toggle('acct-real', real);
    $('acctMode').textContent = m === 'kite' ? 'Kite' : real ? 'Real' : 'Paper';
    var t = document.querySelector('#paperView .bar .title'); if (t) t.textContent = real ? 'Real account (' + brokerName() + ')' : 'Paper trading';
    acctFundsShow();
  }
  function acctFundsShow() {
    if (document.hidden) return;
    var t = '—';
    if (acctReal()) { var f = S.live && S.live.mode === acctMode() && S.live.funds; t = f ? '₹' + fmt(f.available) : liveReady() ? '…' : 'log in'; }
    else if (S.paper || LS.getItem('cd_paper')) { try { t = '₹' + fmt(PAPER.funds(paper(), paperQuotes()).available); } catch (e) { t = '—'; } }
    if ($('acctFunds').textContent !== t) $('acctFunds').textContent = t;
  }
  /* Real funds (and, with 'all', positions and the order book) from Angel One. */
  function liveRefresh(what) {
    var mode = acctMode();
    if (!S.live || S.live.mode !== mode) S.live = { mode: mode };
    if (!liveReady()) return Promise.resolve();
    if (mode === 'kite') return kiteRefresh(what);
    var L = S.live;   // answers land in this account's object, even if the account is switched meanwhile
    var jobs = [queued(function () { return api('GET', LIVE_API.rms, null, true); }).then(function (d) { L.funds = LIVE.funds(d); L.at = Date.now(); })];
    if (what === 'all') {
      jobs.push(queued(function () { return api('GET', LIVE_API.pos, null, true); }).then(function (d) { L.pos = LIVE.positions(d || []); if (acctMode() === 'real') { realLvPrune(); scheduleIndicators(); } }));
      jobs.push(queued(function () { return api('GET', LIVE_API.book, null, true); }).then(function (d) { L.orders = LIVE.orders(d || []); L.allAt = Date.now(); }));
    }
    L.err = '';
    return Promise.all(jobs.map(function (j) { return j.catch(function (e) { L.err = e.message; handleApiError('Real account', e); }); })).then(function () {
      acctFundsShow();
      if (acctReal() && !$('paperView').hidden) renderReal();
      acctSheetRefresh();
    });
  }
  function kiteRefresh(what) {
    var L = S.live, jobs = [kiteApi('GET', '/user/margins').then(function (d) { L.funds = LIVE.kiteFunds(d); L.at = Date.now(); })];
    if (what === 'all') {
      jobs.push(kiteApi('GET', '/portfolio/positions').then(function (d) {
        var ix = kiteIndex();
        L.pos = LIVE.kitePositions(d).map(function (p) {
          var i = ix.by[p.exch + ':' + p.symbol];
          if (i) { p.inst = instLite(i); p.appKey = keyOf(i); p.lot = i.lot || 1; }
          if (p.exch === 'MCX') p.qty = LIVE.kiteQtyToApp(p.qty, 'MCX', i ? i.lot : p.mult);   // Kite counts MCX in lots
          return p;
        });
      }));
      jobs.push(kiteApi('GET', '/orders').then(function (d) {
        var ix = kiteIndex();
        L.orders = LIVE.kiteOrders(d || []).map(function (o) {
          var i = ix.by[o.exch + ':' + o.symbol];
          if (i) o.appKey = keyOf(i);
          if (o.exch === 'MCX' && i) { o.qty = LIVE.kiteQtyToApp(o.qty, 'MCX', i.lot); o.filled = LIVE.kiteQtyToApp(o.filled, 'MCX', i.lot); }
          return o;
        });
        L.allAt = Date.now();
      }));
    }
    L.err = '';
    return Promise.all(jobs.map(function (j) { return j.catch(function (e) { L.err = e.message; log('Kite: ' + e.message); }); })).then(function () {
      acctFundsShow();
      if (what === 'all' && L.pos) { realLvPrune(); scheduleIndicators(); }   // real positions on the charts
      if (acctMode() === 'kite' && !$('paperView').hidden) renderReal();
      acctSheetRefresh();
    });
  }
  /* An order for the real account: checked, built as Angel One wants it, confirmed (unless turned off), then sent once. */
  function liveBuild(req) {   // the broker's request for an order, or why it cannot be sent
    var t = S.ticks[req.key], ltp = t && t.ltp ? t.ltp : req.ltp || 0, why = LIVE.check(req, ltp);
    if (why) return { err: why };
    if (acctMode() === 'kite') {
      if (!kiteSess()) return { err: 'log in to Kite first (tap the account chip).' };
      var ksym = kiteSym(req.inst);
      if (!ksym) return { err: 'no Kite symbol for ' + req.inst.symbol };
      try { return { x: { kite: true, req: req, body: LIVE.kiteBody(req, ltp, { protect: liveProtect() }, ksym), ltp: ltp } }; } catch (e) { return { err: e.message }; }
    }
    return { x: { req: req, body: LIVE.orderBody(req, ltp, { protect: liveProtect() }), ltp: ltp } };
  }
  function liveSubmit(req, now) {   // now: an exit the app itself decided on (a watched level): no confirmation
    if (req && CX.isCrypto(req.inst)) { flash('BTCUSD is for viewing only: ChartDesk cannot trade it'); return false; }
    var b = liveBuild(req);
    if (b.err) { flash('Real order not sent: ' + b.err); log('Real order not sent: ' + b.err); return false; }
    S.liveReq = b.x;
    if (liveConfirm() && !now) { openSheet('liveconf'); return true; }
    liveSend();
    return true;
  }
  function liveSend() {
    var x = S.liveReq; S.liveReq = null;
    if (!x) return;
    log('Real order: ' + JSON.stringify(x.body));
    if (x.kite) { kiteSend(x); return; }
    api('POST', LIVE_API.place, x.body, true).then(function (d) {   // straight to Angel One, never retried: a real order must not go twice
      var id = d && (d.orderid || d.uniqueorderid);
      realUndSet(x.body.tradingsymbol, x.req);
      if (x.req.slFor && id) realLvSet(x.req.slFor, { slId: String(id) });
      var msg = 'Real order sent' + (id ? ' #' + id : '') + ': ' + x.body.transactiontype + ' ' + x.body.quantity + ' ' + x.body.tradingsymbol + ' limit ' + x.body.price;
      flash(msg); log(msg);
      setTimeout(function () {
        liveRefresh('all').then(function () {
          var o = (S.live.orders || []).filter(function (r) { return r.id === String(id); })[0];
          if (o && o.status === 'REJECTED') { var m2 = 'Real order rejected: ' + (o.reason || 'no reason given'); flash(m2); log(m2); fireAlert('Real order rejected', o.symbol + ': ' + (o.reason || '')); }
          else if (o && o.status === 'COMPLETE') flash('Real order filled: ' + o.side + ' ' + o.qty + ' ' + o.symbol + ' at ' + fmt(o.avg));
        });
      }, 1500);
    }).catch(function (e) {
      var m = 'Real order failed: ' + e.message + (/\bip\b|static/i.test(e.message) ? ' (Angel One takes API orders only from the static IP registered in SmartAPI → My APIs)' : '');
      flash(m); log(m); handleApiError('Real order', e);
    });
  }
  function kiteSend(x) {
    if (acctMode() !== 'kite') { flash('Real order not sent: the account changed.'); return; }
    kiteApi('POST', '/orders/regular', x.body).then(function (d) {   // straight to Kite, never retried
      var id = d && d.order_id, b = x.body;
      realUndSet(b.tradingsymbol, x.req);
      if (x.req.slFor && id) realLvSet(x.req.slFor, { slId: String(id) });
      var msg = 'Real order sent to Kite' + (id ? ' #' + id : '') + ': ' + b.transaction_type + ' ' + b.quantity + ' ' + b.tradingsymbol + ' limit ' + b.price;
      flash(msg); log(msg);
      setTimeout(function () {
        liveRefresh('all').then(function () {
          var o = (S.live.orders || []).filter(function (r) { return r.id === String(id); })[0];
          if (o && o.status === 'REJECTED') { var m2 = 'Real order rejected: ' + (o.reason || 'no reason given'); flash(m2); log(m2); fireAlert('Real order rejected', o.symbol + ': ' + (o.reason || '')); }
          else if (o && o.status === 'COMPLETE') flash('Real order filled: ' + o.side + ' ' + o.qty + ' ' + o.symbol + ' at ' + fmt(o.avg));
        });
      }, 1500);
    }).catch(function (e) {
      var m = 'Real order failed: ' + e.message + (/\bip\b|static/i.test(e.message) ? ' (Kite takes API orders only from the static IP registered in your Kite Connect app)' : '');
      flash(m); log(m);
    });
  }
  function liveCancel(id) {
    var o = (S.live && S.live.orders || []).filter(function (r) { return r.id === id; })[0];
    if (!o) return Promise.resolve(false);
    var call = acctMode() === 'kite' ? kiteApi('DELETE', '/orders/' + (o.variety || 'regular') + '/' + encodeURIComponent(o.id))
      : api('POST', LIVE_API.cancel, { variety: o.variety || 'NORMAL', orderid: o.id }, true);
    return call.then(function () { flash('Cancel sent for order #' + id); log('Real order #' + id + ' cancelled'); setTimeout(function () { liveRefresh('all'); }, 1000); return true; })
      .catch(function (e) { flash('Cancel failed: ' + e.message); log('Real order cancel failed: ' + e.message); return false; });
  }
  /* Moving an open real order to a new price (a stop-loss moves its trigger; its limit follows by the protection %) */
  function liveModifyHtml() {
    var m = S.rmod;
    if (!m) return '<p class="note">Nothing to change.</p>';
    return '<p class="note" style="color:var(--down)"><b>Real money: this changes an order at ' + (acctMode() === 'kite' ? 'Zerodha Kite' : 'Angel One') + '.</b></p>' +
      '<p class="note">' + esc(m.o.side + ' ' + m.o.qty + ' ' + m.o.symbol + ' ' + m.o.type) + ': ' + (LIVE.isStop(m.o.type) ? 'trigger ' + fmt(m.o.trigger) : 'price ' + fmt(m.o.price)) + ' → <b>' + fmt(m.px) + '</b></p>' +
      '<div class="grid" style="margin-top:10px"><button type="button" class="primary" data-rmod="send">Move order (real)</button><button type="button" data-rmod="cancel">Keep it</button></div>';
  }
  function liveModify(o, px) {
    var inst = realOrderInst(o);
    if (!inst) { flash('Not moved: this contract is not in the app\'s list'); return; }
    S.rmod = { o: o, px: PAPER.roundTick(px, inst.tick || 0.05), inst: inst };
    if (liveConfirm()) { openSheet('rmod'); return; }
    liveModifySend();
  }
  function liveModifySend() {
    var m = S.rmod; S.rmod = null;
    if (!m) return;
    var opt = { protect: liveProtect() }, call;
    try {
      call = acctMode() === 'kite' ? kiteApi('PUT', '/orders/' + (m.o.variety || 'regular') + '/' + encodeURIComponent(m.o.id), LIVE.kiteModify(m.o, m.inst, m.px, opt))
        : api('POST', LIVE_API.modify, LIVE.angelModify(m.o, m.inst, m.px, opt), true);
    } catch (e) { flash('Not moved: ' + e.message); return; }
    call.then(function () { var t = 'Real order #' + m.o.id + ' moved to ' + fmt(m.px); flash(t); log(t); setTimeout(function () { liveRefresh('all'); }, 1000); })
      .catch(function (e) { flash('Not moved: ' + e.message); log('Real order move failed: ' + e.message); });
  }
  function realOrderInst(o) {
    if (o.appKey) { var hit = (S.insts || []).filter(function (i) { return keyOf(i) === o.appKey; })[0]; if (hit) return instLite(hit); }
    var i = (S.insts || []).filter(function (x) { return keyOf(x) === o.key; })[0];
    return i ? instLite(i) : null;
  }
  function liveInst(p) {   // a real position's contract, as the app knows it
    if (p.inst) return p.inst;
    var i = (S.insts || []).filter(function (x) { return x.exch === p.exch && String(x.token) === p.token; })[0];
    return i ? instLite(i) : { symbol: p.symbol, token: p.token, exch: p.exch, kind: /FUT$/.test(p.symbol) ? 'FUTURE' : /(CE|PE)$/.test(p.symbol) ? 'OPTION' : 'EQUITY', lot: p.lot || 1, tick: 0.05 };
  }
  function renderReal() {
    var L = S.live || {}, f = L.funds, card = function (l, v, cls) { return '<div><span>' + l + '</span><span' + (cls ? ' class="' + cls + '"' : '') + '>' + v + '</span></div>'; };
    if (L.mode !== acctMode()) { L = {}; f = null; }
    if (liveReady() && (!L.allAt || Date.now() - L.allAt > 15000) && !L.busy) { L.busy = true; L.mode = acctMode(); S.live = L; liveRefresh('all').then(function () { (S.live || {}).busy = false; }); }
    var bn = brokerName();
    var h = '<div class="strip"><div class="cards"><div class="card"><h3>Funds (' + bn + ')</h3>' + (f ? card('Available', '₹' + fmt(f.available)) + card('Margin used', '₹' + fmt(f.used)) + card('Cash', '₹' + fmt(f.cash)) : card('Available', liveReady() ? 'loading…' : 'log in')) + '</div>' +
      '<div class="card"><h3>Today</h3>' + (f ? card('Realized', signedAmt(f.realized), f.realized >= 0 ? 'up' : 'down') + card('Unrealized', signedAmt(f.unrealized), f.unrealized >= 0 ? 'up' : 'down') : '') + '</div></div></div>';
    var pos = (L.pos || []).filter(function (p) { return p.qty || p.realized; });
    h += '<div class="listhead"><b>Positions</b><button type="button" data-lrefresh="1">Refresh</button></div>' + (pos.length ? pos.map(function (p) {
      var t = S.ticks[p.appKey || p.key], ltp = t && t.ltp ? t.ltp : p.ltp, pnl = p.realized + (ltp - p.avg) * p.qty;
      return '<div class="row"><div class="name"><b>' + esc(p.symbol) + '</b><span>' + (p.qty ? (p.qty > 0 ? 'Long ' : 'Short ') + Math.abs(p.qty) + ' · avg ' + fmt(p.avg) + ' · last ' + fmt(ltp) : 'Closed') + ' · ' + p.product + '</span></div>' +
        '<div class="px"><b class="' + (pnl >= 0 ? 'up' : 'down') + '">' + signedAmt(pnl) + '</b></div>' + (p.qty ? '<button type="button" data-lexit="' + esc(p.key) + '">Exit</button>' : '') + '</div>';
    }).join('') : '<p class="note" style="padding:0 14px">' + (L.pos ? 'No positions today.' : 'Loading…') + '</p>');
    h += '<div class="listhead"><b>Orders</b></div>' + ((L.orders || []).length ? L.orders.map(function (o) {
      return '<div class="row"><div class="name"><b>' + o.side + ' ' + o.qty + ' ' + esc(o.symbol) + '</b><span>' + o.type + (o.price ? ' ' + fmt(o.price) : '') + (o.trigger ? ' trigger ' + fmt(o.trigger) : '') + ' · ' + o.status.toLowerCase() +
        (o.filled && o.avg ? ' · filled ' + o.filled + ' at ' + fmt(o.avg) : '') + (o.reason ? ' · ' + esc(o.reason) : '') + '</span></div>' + (o.open ? '<button type="button" data-lcancel="' + esc(o.id) + '">Cancel</button>' : '') + '</div>';
    }).join('') : '<p class="note" style="padding:0 14px">' + (L.orders ? 'No orders today.' : 'Loading…') + '</p>');
    h += (L.err ? '<p class="note" style="padding:0 14px">' + bn + ': ' + esc(L.err) + '</p>' : '') +
      '<p class="note" style="padding:0 14px">Real money. The order ticket and the one-tap B / S buttons send here while the account is set to ' + bn + ' (tap the account chip at the top to switch). Bots, strategies, the cart, spot stop-loss and target, and replay stay on paper.</p>';
    if ($('realBox').innerHTML !== h) $('realBox').innerHTML = h;
    $('realBox').hidden = false;
  }
  function proxyDraft() { try { return JSON.parse(LS.getItem('cd_proxy_draft') || 'null'); } catch (e) { return null; } }
  function proxyInput(t) {   // typing in the proxy fields: a pasted proxy URL fills all four, and a draft survives leaving the app
    if (t.id === 'pxHost') {
      var u = LIVE.parseProxyUrl(t.value);
      if (u) { $('pxHost').value = u.host; $('pxPort').value = u.port; if (u.user) $('pxUser').value = u.user; if (u.pass) $('pxPass').value = u.pass; }
    }
    try { LS.setItem('cd_proxy_draft', JSON.stringify({ host: $('pxHost').value, port: $('pxPort').value, user: $('pxUser').value, pass: $('pxPass').value, kite: $('pxKite').checked, angel: $('pxAngel').checked })); } catch (e) { /* storage full */ }
  }
  function proxyHtml() {
    var c = proxyDraft() || proxyCfg() || { kite: true, angel: false }, v = function (x) { return esc(x || ''); };
    return '<h3 style="margin:14px 0 4px">Static IP proxy</h3><p class="note">Brokers take API orders only from your registered static IP. With an HTTP proxy that has a login (TrueIP and similar), ' +
      'the app sends order calls through it; prices, funds and positions do not need it. Register the address that <b>Test proxy</b> shows in your broker\'s API settings.</p>' +
      '<label>Host <input type="text" id="pxHost" autocomplete="off" autocapitalize="off" value="' + v(c.host) + '" placeholder="ipv6-mumbai.trueip.in"></label>' +
      '<label>Port <input type="number" id="pxPort" inputmode="numeric" value="' + v(c.port) + '"></label>' +
      '<label>Username <input type="text" id="pxUser" autocomplete="off" autocapitalize="off" value="' + v(c.user) + '"></label>' +
      '<label>Password <input type="password" id="pxPass" autocomplete="off" value="' + v(c.pass) + '"></label>' +
      '<label class="check"><input type="checkbox" id="pxKite"' + (c.kite !== false ? ' checked' : '') + '><span>Kite orders</span></label>' +
      '<label class="check"><input type="checkbox" id="pxAngel"' + (c.angel ? ' checked' : '') + '><span>Angel One orders (only if Angel One accepts this IP)</span></label>' +
      (S.pxMsg ? '<p class="note">' + esc(S.pxMsg) + '</p>' : '') +
      '<div class="grid"><button type="button" class="primary" data-acct="pxsave">Save proxy</button><button type="button" data-acct="pxtest">Test proxy</button></div>' +
      (proxyCfg() ? '<div class="grid"><button type="button" data-acct="pxoff">Remove proxy</button></div>' : '');
  }
  function acctSheetHtml() {
    var m = acctMode(), f = S.live && S.live.mode === m && S.live.funds, pf = null;
    try { pf = PAPER.funds(paper(), paperQuotes()); } catch (e) { pf = null; }
    var seg = function (v, l) { return '<button type="button" data-acct="' + v + '" class="' + (v !== 'paper' ? 'real' : '') + (m === v ? ' on' : '') + '">' + l + '</button>'; };
    var h = '<div class="acctseg">' + seg('paper', 'Paper') + seg('real', 'Angel One') + seg('kite', 'Kite') + '</div>';
    if (S.acctAsk && S.acctAsk !== m) {
      var kite = S.acctAsk === 'kite', bn = kite ? 'Zerodha Kite' : 'Angel One';
      return h + '<p class="note"><b>Use your real ' + bn + ' account?</b> Orders from the order ticket and the one-tap B / S buttons will then go to ' + bn + ' with real money (after a confirmation, unless you turn that off).' + (kite ? ' Charts and prices still come from Angel One.' : '') + '</p>' +
        '<p class="note">' + (kite ? 'Under the SEBI rules for API trading, Kite Connect also takes orders only from the static IP registered in your Kite Connect app, so they are refused from a phone without one. A free Kite Connect Personal app is enough for orders, positions and funds.'
          : 'Since 1 April 2026 Angel One accepts API orders only from the static IP registered in your SmartAPI profile (My APIs), so they are refused from a phone without one.') +
        ' Market orders go as a limit order ' + liveProtect() + '% beyond the last price.</p>' +
        '<div class="grid"><button type="button" class="primary" data-acct="' + (kite ? 'kiteok' : 'realok') + '">Yes, use my real account</button><button type="button" data-acct="paper">Stay on paper</button></div>';
    }
    if (m === 'paper') return h + '<p class="note">Paper account: available <b>₹' + (pf ? fmt(pf.available) : '—') + '</b>' + (pf ? ' · margin used ₹' + fmt(pf.used) : '') + '. Every order is simulated against live prices.</p>';
    if (m === 'kite') {
      var c = kiteCfg(), ss = kiteSess();
      if (!c) return h + '<p class="note"><b>Connect Zerodha Kite.</b> Create a Kite Connect app at developers.kite.trade (the free Personal plan is enough). Set its redirect URL to <b>https://127.0.0.1/</b>, then enter its API key and secret here. They stay on this phone.</p>' +
        '<label>API key <input type="text" id="kiteKey" autocomplete="off" autocapitalize="off"></label><label>API secret <input type="password" id="kiteSecret" autocomplete="off"></label>' +
        '<div class="grid"><button type="button" class="primary" data-acct="kitesave">Save</button></div>';
      if (!ss) return h + '<p class="note"><b>Log in to Kite</b> (once a day; the session ends early next morning).</p>' +
        '<p class="note">1. <a data-kitelogin="1" href="' + esc(kiteLoginUrl()) + '" target="_blank" rel="noopener">Open the Kite login page</a> and log in.<br>2. The browser then lands on a page that does not load (127.0.0.1). Copy its whole address and paste it here.</p>' +
        '<label>Address after login <input type="text" id="kiteRedir" autocomplete="off" autocapitalize="off" placeholder="https://127.0.0.1/?...request_token=..."></label>' +
        (S.kiteErr ? '<p class="note" style="color:var(--down)">' + esc(S.kiteErr) + '</p>' : '') +
        '<div class="grid"><button type="button" class="primary" data-acct="kitetoken">Log in</button><button type="button" data-acct="kiteforget">Change API key</button></div>';
      h += '<p class="note">Kite: <b>' + esc(ss.name || ss.user) + '</b> (' + esc(ss.user) + ') · available <b>' + (f ? '₹' + fmt(f.available) : 'loading…') + '</b>' + (f ? ' · margin used ₹' + fmt(f.used) + ' · cash ₹' + fmt(f.cash) : '') + (S.live && S.live.err ? '<br>' + esc(S.live.err) : '') + '</p>';
    } else h += '<p class="note">Angel One funds: available <b>' + (f ? '₹' + fmt(f.available) : S.session && S.session.jwt ? 'loading…' : 'log in first') + '</b>' + (f ? ' · margin used ₹' + fmt(f.used) + ' · cash ₹' + fmt(f.cash) : '') + (S.live && S.live.err ? '<br>' + esc(S.live.err) : '') + '</p>';
    return h + '<label>Market order protection (% beyond the last price) <input type="number" id="liveProt" step="0.1" min="0.1" max="10" value="' + liveProtect() + '"></label>' +
      '<label class="check"><input type="checkbox" id="liveConf"' + (liveConfirm() ? ' checked' : '') + '><span>Confirm every real order before it is sent</span></label>' +
      '<div class="grid"><button type="button" data-acct="refresh">Refresh funds</button><button type="button" data-acct="open">Positions and orders</button></div>' +
      (m === 'kite' ? '<div class="grid"><button type="button" data-acct="kitelogout">Log out of Kite</button></div>' : '') + proxyHtml() +
      '<p class="note">Real orders come from the order ticket and the one-tap B / S buttons. Bots, strategies, the cart, spot stop-loss and target, and replay stay on paper. ' + brokerName() + ' takes API orders only from your registered static IP.</p>';
  }
  function liveConfHtml() {
    var x = S.liveReq;
    if (!x) return '<p class="note">Nothing to send.</p>';
    var b0 = x.body, row = function (k, v) { return '<tr><td>' + k + '</td><td><b>' + v + '</b></td></tr>'; };
    var b = x.kite ? { tradingsymbol: b0.tradingsymbol, exchange: b0.exchange, transactiontype: b0.transaction_type, quantity: b0.exchange === 'MCX' ? b0.quantity + ' lot' + (b0.quantity === '1' ? '' : 's') + ' (' + x.req.qty + ' units)' : b0.quantity, ordertype: b0.order_type, price: b0.price, triggerprice: b0.trigger_price, producttype: b0.product } : b0;
    return '<p class="note" style="color:var(--down)"><b>Real money: this goes to your ' + (x.kite ? 'Zerodha Kite' : 'Angel One') + ' account.</b></p><table class="liveconf">' + row('Contract', esc(b.tradingsymbol) + ' (' + b.exchange + ')') + row('Side', b.transactiontype) + row('Quantity', b.quantity) +
      row('Order', b.ordertype + (x.req.type === 'MARKET' ? ' (market, protected ' + liveProtect() + '%)' : '')) + row('Price', b.price) + (b.triggerprice !== '0' ? row('Trigger', b.triggerprice) : '') + row('Product', b.producttype) + row('Last price', x.ltp ? fmt(x.ltp) : '—') + '</table>' +
      '<div class="grid" style="margin-top:10px"><button type="button" class="primary" data-live="send">' + (b.transactiontype === 'BUY' ? 'Buy ' : 'Sell ') + b.quantity + ' (real)</button><button type="button" data-live="cancel">Cancel</button></div>';
  }
  /* ---------- one-tap options from an index chart: B / S buy or sell the at-the-money CE or PE at market ---------- */
  function bsJson(k) { try { return JSON.parse(LS.getItem(k) || '{}') || {}; } catch (e) { return {}; } }
  function bsCtx(c) {   // an index chart (not replay) whose underlying has options: what B and S will trade
    if (!c || c.replay || !c.inst || c.inst.kind !== 'INDEX' || !S.insts) return null;
    var name = c.inst.name, probe = S.insts.filter(function (i) { return i.kind === 'OPTION' && i.name === name; })[0];
    if (!probe) return null;
    var mode = bsJson('cd_bsmode')[name] || 'CE', lots = Math.max(1, Math.min(999, +bsJson('cd_bslots')[name] || 1));
    var spot = (S.ticks[c.key] && S.ticks[c.key].ltp) || 0, opt = mode === 'FUT' ? null : CD.atmOption(S.insts, name, probe.exch, spot, mode, today(), Date.now());
    return { name: name, exch: probe.exch, mode: mode, lots: lots, spot: spot, opt: opt,
      pair: spot ? ['CE', 'PE'].map(function (t) { return CD.atmOption(S.insts, name, probe.exch, spot, t, today(), Date.now()); }).filter(Boolean) : [] };
  }
  function bsUpdate() {
    var el = $('bsOpt'); if (!el) return;
    var c = S.chart, x = bsCtx(c);
    el.hidden = !x; $('bsInfo').hidden = !x;
    if (!x) return;
    [].forEach.call(el.querySelectorAll('[data-bso]'), function (b) { b.classList.toggle('on', b.getAttribute('data-bso') === x.mode); });
    if (document.activeElement !== $('bsLots')) $('bsLots').value = x.lots;
    var info;
    if (x.mode === 'FUT') info = 'B / S: future ticket';
    else if (!x.opt) info = x.spot ? 'No ' + x.mode + ' contract found' : 'Waiting for ' + x.name + ' price';
    else { var q = S.ticks[keyOf(x.opt)]; info = 'ATM ' + String(x.opt.strike).replace(/\.0+$/, '') + ' ' + x.mode + ' · ' + x.lots * (x.opt.lot || 1) + ' qty' + (q && q.ltp ? ' · ₹' + fmt(q.ltp) : ''); }
    $('bsInfo').textContent = info;
    var sig = x.pair.map(keyOf).join(',');
    if (sig !== S.bsPairSig) { S.bsPairSig = sig; syncSubscriptions(); }   // the ATM strike moved: watch the new pair
  }
  function bsOneTap(side) {
    var x = bsCtx(S.chart);
    if (!x || !x.opt) { flash(x && !x.spot ? 'No ' + x.name + ' price yet.' : 'No at-the-money ' + (x ? x.mode : '') + ' contract found.'); return; }
    var o = x.opt, req = { key: keyOf(o), inst: instLite(o), side: side, qty: x.lots * (o.lot || 1), type: 'MARKET', product: 'MIS' };
    moodGuard(req, function () {
      (acctReal() ? liveSubmit : paperPlace)(req);
      log('One tap: ' + side + ' ' + x.lots + ' lot ' + o.symbol + ' at market (spot ' + fmt(x.spot) + ')');
    });
  }
  /* ---------- the overnight straddle (paper): the ATM call and put of each chosen index bought at 15:29 on the nearest expiry
     after today, sold at the next trading day's 09:15:05; kept in cd_ons with its record. Timing and sums: onstr.js. ---------- */
  var ONS_US = ['NIFTY', 'BANKNIFTY', 'SENSEX'], ONS_NAME = { NIFTY: 'Nifty', BANKNIFTY: 'Bank Nifty', SENSEX: 'Sensex' };
  function onsState() {
    if (!S.ons) { try { S.ons = JSON.parse(LS.getItem('cd_ons') || 'null'); } catch (e) { S.ons = null; } }
    if (!S.ons) S.ons = { on: true, us: { NIFTY: 1, BANKNIFTY: 1, SENSEX: 1 }, lots: { NIFTY: 1, BANKNIFTY: 1, SENSEX: 1 }, done: {}, trades: [] };
    return S.ons;
  }
  function onsSave() { try { LS.setItem('cd_ons', JSON.stringify(S.ons)); } catch (e) { log('Overnight straddle: could not save (' + e.message + ')'); } }
  function onsPlan(u) {
    var probe = S.insts.filter(function (i) { return i.name === u && i.kind === 'OPTION'; })[0];
    if (!probe) return null;
    var exch = probe.exch, expiry = ONS.pickExpiry(CD.optionExpiries(S.insts, u, exch, today()), today());
    if (!expiry) return null;
    var idx = INDEXES.filter(function (i) { return i.name === u; })[0], ref = idx || CD.nearestFuture(S.insts, u, exch, today()), rt = ref && S.ticks[keyOf(ref)];
    var strike = rt && rt.ltp > 0 ? ONS.atmStrike(CD.strikesFor(S.insts, u, exch, expiry), rt.ltp) : null;
    var ce = strike != null ? CD.findOption(S.insts, u, exch, expiry, strike, 'CE') : null, pe = strike != null ? CD.findOption(S.insts, u, exch, expiry, strike, 'PE') : null;
    return { u: u, exch: exch, expiry: expiry, ref: ref, strike: strike, ce: ce, pe: pe, spot: rt && rt.ltp };
  }
  function onsInsts() {   // what the feed must carry: the index (for the ATM) and the planned legs, from 15:20 to the entry
    var st = onsState(), out = [];
    if (!st.on || !ONS.prepDue(Date.now())) return out;
    ONS_US.forEach(function (u) { if (!st.us[u]) return; var p = (S.onsPlan || {})[u]; if (p) [p.ref, p.ce, p.pe].forEach(function (i) { if (i) out.push(i); }); else { var r = INDEXES.filter(function (i) { return i.name === u; })[0]; if (r) out.push(r); } });
    return out;
  }
  function onsFresh(inst) { var t = inst && S.ticks[keyOf(inst)]; return !!(t && t.ltp > 0 && Date.now() - (t.seenAt || 0) < 15000); }
  function onsTick() {
    var st = onsState(), now = Date.now(), openToday = CD.isOpen('NSE', now) || CD.isOpen('NSE', now - 300000);
    if (!st.on || !S.session || !S.insts || !S.insts.length) return;
    var changed = false;
    if (ONS.prepDue(now)) {   // keep the ATM legs current until 15:29
      var plans = S.onsPlan || (S.onsPlan = {}), keys = JSON.stringify(Object.keys(plans).map(function (u) { var p = plans[u]; return p && [p.ce && keyOf(p.ce), p.pe && keyOf(p.pe)]; }));
      ONS_US.forEach(function (u) { if (st.us[u] && st.done[u] !== today()) plans[u] = onsPlan(u) || plans[u]; });
      if (JSON.stringify(Object.keys(plans).map(function (u) { var p = plans[u]; return p && [p.ce && keyOf(p.ce), p.pe && keyOf(p.pe)]; })) !== keys) syncSubscriptions();
    }
    ONS_US.forEach(function (u) {
      if (!st.us[u] || !ONS.entryDue(now, { lastEntry: st.done[u] }, openToday)) return;
      var p = (S.onsPlan || {})[u];
      if (!p || !p.ce || !p.pe || !onsFresh(p.ce) || !onsFresh(p.pe)) { if (ONS.istDay(now) && new Date(now + 19800000).getUTCSeconds() >= 45) { st.done[u] = today(); log('Overnight straddle ' + u + ': no live prices for the ATM legs at 15:29, skipped today'); changed = true; } return; }
      var lots = Math.max(1, +st.lots[u] || 1), tr = { id: now + ':' + u, day: today(), u: u, strike: p.strike, expiry: p.expiry, spot: p.spot, open: true, at: now, legs: [] };
      [['CE', p.ce], ['PE', p.pe]].forEach(function (x) {
        var qty = lots * (x[1].lot || 1), o = paperPlace({ key: keyOf(x[1]), inst: instLite(x[1]), side: 'BUY', qty: qty, type: 'MARKET', product: 'NRML', tag: 'Overnight straddle' });
        tr.legs.push({ type: x[0], key: keyOf(x[1]), inst: instLite(x[1]), qty: qty, entry: o && o.status === 'COMPLETE' ? o.avgPrice : null, chIn: o && o.charges || 0, status: o ? o.status : 'FAILED' });
      });
      st.done[u] = today(); st.trades.push(tr); changed = true;
      log('Overnight straddle ' + u + ' ' + p.strike + ' ' + p.expiry + ': bought the call at ' + tr.legs[0].entry + ' and the put at ' + tr.legs[1].entry);
    });
    st.trades.forEach(function (tr) {
      if (!ONS.exitDue(now, tr, openToday)) return;
      if (!tr.legs.every(function (l) { var t = S.ticks[l.key]; return l.exit != null || l.entry == null || (t && t.ltp > 0 && t.live && (t.seenAt || 0) >= Date.parse(today() + 'T09:15:00+05:30') && now - t.seenAt < 15000); })) return;   // wait for the day's first prices
      tr.legs.forEach(function (l) {
        if (l.exit != null || l.entry == null) return;
        var o = paperPlace({ key: l.key, inst: l.inst, side: 'SELL', qty: l.qty, type: 'MARKET', product: 'NRML', tag: 'Overnight straddle' });
        if (o && o.status === 'COMPLETE') { l.exit = o.avgPrice; l.chOut = o.charges || 0; }
      });
      var rt0 = INDEXES.filter(function (i) { return i.name === tr.u; })[0], rtk = rt0 && S.ticks[keyOf(rt0)];
      if (rtk && rtk.ltp > 0) tr.spotOut = rtk.ltp;   // the gap the trade rode
      if (tr.legs.every(function (l) { return l.exit != null || l.entry == null; })) {
        tr.open = false; tr.closedAt = now; tr.late = ONS.exitLate(now); tr.pnl = ONS.pnl(tr); changed = true;
        log('Overnight straddle ' + tr.u + ' ' + tr.strike + ': sold at the open, ' + (tr.pnl >= 0 ? '+' : '') + fmt(tr.pnl) + (tr.late ? ' (late: the app was not running at 09:15)' : ''));
      }
    });
    if (changed) { onsSave(); if (S.sheet === 'ons') renderSheet(); onsRender(); }
  }
  setInterval(function () { try { onsTick(); } catch (e) { log('Overnight straddle: ' + e.message); } }, 5000);
  window.__cdOns = function (fn) { if (fn) fn(onsState()); onsTick(); return onsState(); };   // for the app's own tests
  window.__cdOnsPlan = function (u) { var p = (S.onsPlan || {})[u]; return p ? { strike: p.strike, expiry: p.expiry, ce: p.ce && p.ce.token, pe: p.pe && p.pe.token } : null; };
  function onsRender() {
    var el = $('onsBox'), st = onsState();
    if (!el) return;
    var s = ONS.summary(st.trades), open = st.trades.filter(function (t) { return t.open; });
    el.innerHTML = '<label class="check"><input type="checkbox" id="onsOn"' + (st.on ? ' checked' : '') + '><span>Run it every trading day</span></label>' +
      ONS_US.map(function (u) { return '<div class="onsrow"><label class="check"><input type="checkbox" data-onsu="' + u + '"' + (st.us[u] ? ' checked' : '') + '><span>' + ONS_NAME[u] + '</span></label><label>Lots <input type="number" min="1" max="50" inputmode="numeric" data-onsl="' + u + '" value="' + (st.lots[u] || 1) + '"></label></div>'; }).join('') +
      '<p class="note">' + (open.length ? open.length + ' open, sold at the next opening' : 'Nothing open') + ' · so far ' + s.total.trades + ' trades, ' + (s.total.trades ? (s.total.pnl >= 0 ? '+' : '') + '₹' + fmt(s.total.pnl) : 'no result yet') + '</p>' +
      '<button type="button" id="onsOpen">Open the report</button>';
  }
  function onsHtml() {
    var st = onsState(), R = ONS.report(st.trades), s = ONS.summary(st.trades), hm = function (t) { return new Date(t + 19800000).toISOString().slice(11, 16); };
    $('sheetTitle').textContent = 'Overnight straddle report (paper)';
    var money = function (v) { return v == null ? '—' : '<b class="' + (v > 0 ? 'up' : v < 0 ? 'down' : '') + '">' + (v > 0 ? '+' : v < 0 ? '−' : '') + '₹' + fmt(Math.abs(v)) + '</b>'; };
    var live = function (tr) { return tr.legs.reduce(function (a, l) { var t = S.ticks[l.key]; return a + (l.entry != null && t && t.ltp > 0 ? (t.ltp - l.entry) * l.qty : 0); }, 0); };
    var open = st.trades.filter(function (t) { return t.open; }), card = function (t, b, sub, cls) { return '<div class="sigcard ' + (cls || '') + '"><i>' + t + '</i><b>' + b + '</b><span>' + sub + '</span></div>'; };
    var curve = '';
    if (R.curve.length > 1) {   // the net result trade by trade
      var W = 300, H = 70, vs = R.curve.map(function (c) { return c.net; }).concat([0]), lo = Math.min.apply(null, vs), hi = Math.max.apply(null, vs), rg = hi - lo || 1;
      var X = function (k) { return (k / (R.curve.length - 1) * W).toFixed(1); }, Y = function (v) { return (H - 4 - (v - lo) / rg * (H - 8)).toFixed(1); };
      curve = '<div class="mtoday"><div class="mthead"><b>Net result, trade by trade</b><span>' + R.curve[0].day.slice(5) + ' to ' + R.curve[R.curve.length - 1].day.slice(5) + '</span></div><svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" class="mtsvg" style="height:70px">' +
        '<line x1="0" x2="' + W + '" y1="' + Y(0) + '" y2="' + Y(0) + '" stroke="var(--line2)" stroke-dasharray="3 3" vector-effect="non-scaling-stroke"></line>' +
        '<polyline points="' + R.curve.map(function (c, k) { return X(k) + ',' + Y(c.net); }).join(' ') + '" style="stroke:' + (R.net >= 0 ? 'var(--up)' : 'var(--down)') + '"></polyline></svg></div>';
    }
    var out = '<p class="note">' + (st.on ? 'Running: buys the ATM call and put at 15:29 (' + ONS_US.filter(function (u) { return st.us[u]; }).map(function (u) { return ONS_NAME[u]; }).join(', ') + '), nearest expiry after the day, and sells both at the next opening (09:15:05).' : 'Switched off (Menu → Overnight straddle).') + ' Paper account only; kept apart from your other paper trades here.</p>' +
      '<div class="sigcards">' + card('Net after charges', R.trades ? money(R.net) : '—', R.trades + ' trades · gross ' + (R.trades ? (R.gross >= 0 ? '+' : '−') + '₹' + fmt(Math.abs(R.gross)) : '—'), 'agree') +
        card('Won', R.trades ? Math.round(R.winRate * 100) + '%' : '—', R.wins + ' of ' + R.trades) + card('Deepest drawdown', R.trades ? money(R.maxDD) : '—', 'charges ₹' + fmt(R.charges)) + '</div>' + curve +
      (open.length ? '<h3 class="msec">Open now</h3>' + open.map(function (tr) {
        return '<div class="sigrow allow"><span>' + tr.day.slice(5) + ' ' + hm(tr.at) + '</span><b>' + tr.u + '</b><span>' + tr.strike + ' · exp ' + tr.expiry.slice(5) + ' · CE ' + fmt(tr.legs[0].entry) + ' + PE ' + fmt(tr.legs[1].entry) + '</span><span>' + money(Math.round(live(tr))) + '</span></div>';
      }).join('') : '') +
      '<h3 class="msec">By index</h3><table class="kv sigdays"><tr><th></th><th>Trades</th><th>Won</th><th>Gross</th><th>Charges</th><th>Net</th></tr>' + ONS_US.map(function (u) {
        var b = R.by[u] || { trades: 0, wins: 0, gross: 0, charges: 0, net: 0 };
        return '<tr><td>' + ONS_NAME[u] + '</td><td>' + b.trades + '</td><td>' + (b.trades ? Math.round(b.wins / b.trades * 100) + '%' : '—') + '</td><td>' + (b.trades ? money(b.gross) : '—') + '</td><td>' + (b.trades ? '₹' + fmt(b.charges) : '—') + '</td><td>' + (b.trades ? money(b.net) : '—') + '</td></tr>';
      }).join('') + '</table>' +
      (R.trades ? '<table class="kv sigdays"><tr><td>Average win</td><td>' + money(R.avgWin) + '</td><td>Best</td><td>' + money(R.best) + '</td></tr><tr><td>Average loss</td><td>' + money(R.avgLoss) + '</td><td>Worst</td><td>' + money(R.worst) + '</td></tr></table>' : '') +
      '<h3 class="msec">Day by day (by entry day, gross)</h3>' + (s.days.length ? '<table class="kv sigdays"><tr><th>Entry day</th><th>Trades</th><th>Won</th><th>Gross</th></tr>' + s.days.slice().reverse().map(function (d) { return '<tr><td>' + d.day.slice(5) + '</td><td>' + d.trades + '</td><td>' + d.wins + '</td><td>' + money(d.pnl) + '</td></tr>'; }).join('') + '</table>' : '<p class="note">No completed trades yet: the first buy is at 15:29, the first sell at the next opening.</p>') +
      '<h3 class="msec">Trades</h3>' + (st.trades.length ? st.trades.slice(-40).reverse().map(function (tr) {
        var c = tr.legs[0] || {}, p = tr.legs[1] || {}, gap = tr.spot > 0 && tr.spotOut > 0 ? ' · gap ' + ((tr.spotOut / tr.spot - 1) * 100 >= 0 ? '+' : '') + ((tr.spotOut / tr.spot - 1) * 100).toFixed(2) + '%' : '';
        var net = tr.open ? null : ONS.pnl(tr) - (tr.legs || []).reduce(function (a, l) { return a + (l.chIn || 0) + (l.chOut || 0); }, 0);
        return '<div class="sigrow ' + (tr.open ? 'allow' : net > 0 ? 'agree' : 'against') + '"><span>' + tr.day.slice(5) + '</span><b>' + tr.u + '</b><span>' + tr.strike + ' · CE ' + fmt(c.entry) + '→' + (c.exit != null ? fmt(c.exit) : '…') + ' · PE ' + fmt(p.entry) + '→' + (p.exit != null ? fmt(p.exit) : '…') + gap + (tr.late ? ' · late' : '') + '</span><span>' + (tr.open ? 'open' : money(Math.round(net * 100) / 100)) + '</span></div>';
      }).join('') : '<p class="note">None yet.</p>') +
      '<div class="grid"><button type="button" class="primary" data-ons="csv">Save the report (CSV file)</button></div>' +
      '<p class="note">Gross is premium points × quantity; charges are what the paper account charged at each fill. Fills are at the ask when buying and the bid when selling. Each night the time decay works against the trade; the gap and the opening\'s volatility have to pay for it.</p>';
    return out;
  }
  function onsCsv() {
    return ['entry_day,underlying,strike,expiry,spot_in,spot_out,ce_qty,ce_entry,ce_exit,pe_qty,pe_entry,pe_exit,gross,charges,net,late,open'].concat(onsState().trades.map(function (t) {
      var c = t.legs[0] || {}, p = t.legs[1] || {}, ch = Math.round(((c.chIn || 0) + (c.chOut || 0) + (p.chIn || 0) + (p.chOut || 0)) * 100) / 100, g = t.open ? null : ONS.pnl(t);
      return [t.day, t.u, t.strike, t.expiry, t.spot, t.spotOut, c.qty, c.entry, c.exit, p.qty, p.entry, p.exit, g, ch, g == null ? null : Math.round((g - ch) * 100) / 100, t.late ? 1 : 0, t.open ? 1 : 0].map(function (v) { return v == null ? '' : v; }).join(',');
    })).join('\n');
  }
  function paperInsts() {
    var a = S.paper;
    if (!a) return [];
    var out = {};
    Object.keys(a.pos).forEach(function (k) { if (a.pos[k].qty) out[k] = a.pos[k].inst; });
    a.orders.forEach(function (o) { if (o.status === 'OPEN' || o.status === 'TRIGGER') out[o.key] = o.inst; });
    var bx = bsCtx(S.chart);
    if (bx) bx.pair.forEach(function (i) { out[keyOf(i)] = i; });   // the one-tap pair, so a market order fills at once
    spotPositions(a).forEach(function (p) {   // an underlying watched for spot levels
      if (!(p.spotSl || p.spotTp)) return;
      var u = spotInst(p.inst.name, p.inst.exch); if (u) out[keyOf(u)] = u;
    });
    (a.strategies || []).forEach(function (s) {   // the underlying of an open strategy, for its live price
      if (!s.keys.some(function (k) { return a.pos[k] && a.pos[k].qty; })) return;
      var u = stratUnd(a, s); if (u && u.inst) out[keyOf(u.inst)] = u.inst;
    });
    return Object.keys(out).map(function (k) { return out[k]; });
  }
  function announceFill(t) {
    var bo = S.paper && S.paper.orders.filter(function (x) { return x.id === t.id; })[0];
    if (isBotOrder(bo)) return;   // the bot sends its own notification for its trades
    fireAlert('Paper ' + t.side + ' ' + t.qty + ' ' + t.symbol, 'Filled at ' + fmt(t.price) + (t.realized ? ', P&L ' + signedAmt(t.realized) : '') + ', charges ' + fmt(t.charges));
  }
  function paperChanged() { savePaper(); syncSubscriptions(); schedulePaperRender(); scheduleIndicators(); }
  function paperPlace(req) {
    if (req && CX.isCrypto(req.inst)) { flash('BTCUSD is for viewing only: no paper orders on it'); return; }
    var a = paper(), o = PAPER.place(a, req, paperQuote(req.key, req.inst.exch), Date.now(), paperQuotes());
    if (o.status === 'REJECTED') flash('Paper order rejected: ' + o.reason);
    else if (o.status === 'COMPLETE') announceFill(a.trades[a.trades.length - 1]);
    else flash('Paper order placed: ' + o.side + ' ' + o.qty + ' ' + o.inst.symbol + (o.reason ? '. ' + o.reason : ''));
    log('Paper order ' + o.id + ' ' + o.side + ' ' + o.qty + ' ' + o.inst.symbol + ' ' + o.type + ': ' + o.status + (o.reason ? ' (' + o.reason + ')' : ''));
    paperChanged();
    return o;
  }
  function paperTick(k) {
    cartGroupsCheck();   // a cart's profit or loss level, checked as prices move
    var a = S.paper;
    if (!a) return;
    spotCheck(k);
    realCheck(k);
    var working = a.orders.some(function (o) { return o.key === k && (o.status === 'OPEN' || o.status === 'TRIGGER'); });
    if (working) {
      var o = a.orders.filter(function (x) { return x.key === k; })[0], fills = PAPER.onQuote(a, k, paperQuote(k, o.inst.exch), Date.now());
      fills.forEach(announceFill);
      if (fills.length) paperChanged();
    }
    if (working || (a.pos[k] && a.pos[k].qty)) schedulePaperRender();
  }
  /* Day rollover, and the intraday square-off 15 minutes before each exchange closes. */
  function paperHousekeeping() {
    var a = S.paper;
    if (!a) return;
    if (PAPER.rollover(a, today())) savePaper();
    var parts = today().split('-'), minute = Math.floor(((Date.now() / 1000 + 19800) % 86400) / 60), byEx = {}, botEx = {};
    Object.keys(a.pos).forEach(function (k) { var p = a.pos[k]; var bsl = botOwns(k); if (bsl) botEx[bsl] = p.inst.exch; else if (p.qty && p.product === 'MIS') (byEx[p.inst.exch] = byEx[p.inst.exch] || []).push(k); });
    a.orders.forEach(function (o) { if (!isBotOrder(o) && o.product === 'MIS' && (o.status === 'OPEN' || o.status === 'TRIGGER')) { var l = byEx[o.inst.exch] = byEx[o.inst.exch] || []; if (l.indexOf(o.key) < 0) l.push(o.key); } });
    Object.keys(botEx).forEach(function (sl) { var bclose = CD.session(botEx[sl], +parts[0], +parts[1], +parts[2]).closeMin; if (minute >= bclose - 15 && minute <= bclose + 60) botExitFor(+sl, 'the intraday square-off time came'); });
    Object.keys(byEx).forEach(function (ex) {
      var close = CD.session(ex, +parts[0], +parts[1], +parts[2]).closeMin;
      a.sqDone = a.sqDone || {};
      if (minute < close - 15 || minute > close + 60 || a.sqDone[ex] === today()) return;
      a.sqDone[ex] = today();
      var n = a.trades.length;
      PAPER.squareOffMis(a, byEx[ex], paperQuotes(), Date.now());
      a.trades.slice(n).forEach(announceFill);
      log('Paper trading: intraday square-off for ' + ex);
      paperChanged();
    });
  }
  var paperRT = null;
  function schedulePaperRender() { if (paperRT) return; paperRT = setTimeout(function () { paperRT = null; if (S.view === 'paperView') renderPaper(); }, 500); }
  /* ---------- spot levels: an option position's stop-loss and target set on the index (or, for MCX, the future) ---------- */
  function spotInst(name, exch) {   // remembered per day: it is looked up on every tick
    var ck = name + '|' + exch + '|' + today(), m = S.spotInstMemo = S.spotInstMemo || {};
    if (ck in m) return m[ck];
    var idx = INDEXES.filter(function (i) { return i.name === name; })[0];
    var r = idx || CD.nearestFuture(S.insts, name, exch === 'MCX' ? 'MCX' : exch === 'BFO' ? 'BFO' : 'NFO', today()) || null;
    if (r) m[ck] = r;   // not found (contracts still loading): try again next time
    return r;
  }
  function spotOf(p) { return p && p.inst ? sctx().und(p.inst.name, p.inst.exch) : 0; }
  function spotPositions(a, name) {
    return Object.keys(a.pos).map(function (k) { return a.pos[k]; }).filter(function (p) { return p.qty && p.inst && (p.inst.kind === 'OPTION' || p.inst.kind === 'FUTURE') && (!name || p.inst.name === name); });
  }
  /* What an option (or future) position would be worth with the underlying at "level": the option repriced at the
     volatility its live price implies now (Black-76 on the underlying), the future moved one for one. */
  function spotEst(p, level, spot, ltp, nowMs) {
    if (!(level > 0) || !(spot > 0)) return null;
    var i = p.inst, px;
    if (i.kind === 'OPTION') {
      var type = /PE$/.test(String(i.opt || i.symbol)) ? 'PE' : 'CE', T = Math.max(1 / (365 * 24 * 60), CD.yearsToExpiry(nowMs || Date.now(), i.expiry, i.exch));
      var iv = CHAIN.impliedVol(ltp, spot, +i.strike, T, type) || 0.15;
      px = CHAIN.black76(level, +i.strike, T, iv, type).price;
    } else px = ltp + level - spot;
    return { price: px, pnl: (px - p.avg) * p.qty };
  }
  function shortSym(i) { return i.kind === 'OPTION' ? String(i.strike).replace(/\.0+$/, '') + ' ' + (/PE$/.test(String(i.opt || i.symbol)) ? 'PE' : 'CE') : i.kind === 'FUTURE' ? 'FUT' : i.symbol; }
  /* Spot stop-loss or target reached: exit the position at market and say so. Runs on every tick of an underlying. */
  function spotCheck(k) {
    var a = S.paper;
    if (!a) return;
    var names = {}, hit = false;
    spotPositions(a).forEach(function (p) { if (p.spotSl || p.spotTp) { var u = spotInst(p.inst.name, p.inst.exch); if (u && keyOf(u) === k) names[p.inst.name] = 1; } });
    Object.keys(names).forEach(function (name) {
      var t = S.ticks[k], spot = t && t.ltp;
      if (!(spot > 0)) return;
      PAPER.spotHits(a, name, spot).forEach(function (h) {
        var p = a.pos[h.key], n = a.trades.length, what = h.kind === 'sl' ? 'Spot stop-loss' : 'Spot target';
        p.spotSl = null; p.spotTp = null;   // once only: the exit order is on its way
        var o = PAPER.exitPosition(a, h.key, paperQuote(h.key, p.inst.exch), Date.now(), null, what);
        a.trades.slice(n).forEach(announceFill);
        var msg = what + ' hit: ' + name + ' at ' + fmt(spot) + ' crossed ' + fmt(h.level) + ', exiting ' + p.inst.symbol + (o && o.status !== 'COMPLETE' ? ' (' + (o.reason || o.status.toLowerCase()) + ')' : '');
        log(msg); flash(msg); fireAlert(what + ' hit: ' + name + ' ' + fmt(h.level), 'Exited ' + (o ? o.qty : '') + ' ' + p.inst.symbol + (o && o.avgPrice ? ' at ' + fmt(o.avgPrice) : ''));
        hit = true;
      });
    });
    if (hit) paperChanged();
  }
  function spotLevelsHtml() {
    var X = sctx(), a = X.A, p = a.pos[S.spotKey];
    if (!p || !p.qty) return '<p class="note">This position is closed.</p>';
    var i = p.inst, q = X.quotes()[p.key], ltp = q ? q.ltp : p.avg, spot = spotOf(p), b = PAPER.spotBias(i, p.qty), u = X.replay ? rpSpotInst(X.c, i.name, i.exch, X.day) : spotInst(i.name, i.exch);
    var est = function (lv) { var e = spotEst(p, lv, spot, ltp, X.now); return e ? 'option ≈ ' + fmt(e.price) + ', P&amp;L ≈ <b class="' + (e.pnl >= 0 ? 'up' : 'down') + '">' + signedAmt(e.pnl) + '</b>' : ''; };
    var what = (p.qty > 0 ? 'long ' : 'short ') + (i.kind === 'OPTION' ? (/PE$/.test(String(i.opt || i.symbol)) ? 'put' : 'call') : 'future');
    return '<p class="note"><b>' + (p.qty > 0 ? 'Long ' : 'Short ') + Math.abs(p.qty) + ' ' + esc(i.symbol) + '</b><br>avg ' + fmt(p.avg) + ' · last ' + fmt(ltp) + ' · P&amp;L <b class="' + ((ltp - p.avg) * p.qty >= 0 ? 'up' : 'down') + '">' + signedAmt((ltp - p.avg) * p.qty) + '</b><br>' +
      esc(i.name) + ' now ' + (spot ? fmt(spot) : '—') + (p.undAt ? ' (at entry ' + fmt(p.undAt) + ')' : '') + '</p>' +
      '<div class="frm"><label>Stop-loss on ' + esc(i.name) + ' <input type="number" id="spSl" step="0.05" inputmode="decimal" value="' + (p.spotSl || '') + '" placeholder="' + (b > 0 ? 'below ' : 'above ') + (spot ? fmt(spot) : 'spot') + '"></label>' +
      (p.spotSl ? '<p class="note">At ' + fmt(p.spotSl) + ': ' + est(p.spotSl) + '</p>' : '') +
      '<label>Target on ' + esc(i.name) + ' <input type="number" id="spTp" step="0.05" inputmode="decimal" value="' + (p.spotTp || '') + '" placeholder="' + (b > 0 ? 'above ' : 'below ') + (spot ? fmt(spot) : 'spot') + '"></label>' +
      (p.spotTp ? '<p class="note">At ' + fmt(p.spotTp) + ': ' + est(p.spotTp) + '</p>' : '') + '</div>' +
      '<p class="note">For this ' + what + ', the stop-loss is ' + (b > 0 ? 'below' : 'above') + ' spot and the target ' + (b > 0 ? 'above' : 'below') + '. When ' + esc(i.name) + ' reaches either, the position is exited at market. The levels show as lines on the ' + esc(i.name) + ' chart, where you can drag them.</p>' +
      '<div class="grid"><button type="button" data-spv="save" class="primary">Save</button><button type="button" data-spv="suggest">Suggest (0.3% / 0.6%)</button>' +
      (p.spotSl || p.spotTp ? '<button type="button" data-spv="clear">Remove both</button>' : '') + '<button type="button" data-spv="exit">Exit now</button>' +
      (u && (!S.chart || S.chart.key !== keyOf(u) || $('chartView').hidden) ? '<button type="button" data-spv="chart">Open ' + esc(i.name) + ' chart</button>' : '') + '</div>';
  }
  function spotAct(act) {
    var X = sctx(), a = X.A, p = a.pos[S.spotKey];
    if (!p || !p.qty) { closeSheet(); return; }
    var spot = spotOf(p), b = PAPER.spotBias(p.inst, p.qty), r = { ok: true };
    if (act === 'save') {
      var sl = parseFloat($('spSl').value) || 0, tp = parseFloat($('spTp').value) || 0;
      r = PAPER.setSpotLevels(a, p.key, { sl: sl ? PAPER.roundTick(sl, 0.05) : 0, tp: tp ? PAPER.roundTick(tp, 0.05) : 0 }, spot);
      flash(r.ok ? (sl || tp ? 'Spot levels saved' + (sl ? ': stop-loss ' + fmt(sl) : '') + (tp ? (sl ? ', ' : ': ') + 'target ' + fmt(tp) : '') : 'Spot levels removed') : r.reason);
    } else if (act === 'suggest') {
      if (!spot) { flash('No live ' + p.inst.name + ' price yet.'); return; }
      $('spSl').value = PAPER.roundTick(spot * (1 - b * 0.003), 0.05); $('spTp').value = PAPER.roundTick(spot * (1 + b * 0.006), 0.05);
      return;
    } else if (act === 'clear') { PAPER.setSpotLevels(a, p.key, { sl: 0, tp: 0 }, spot); flash('Spot levels removed'); }
    else if (act === 'exit') {
      var n = a.trades.length, o = PAPER.exitPosition(a, p.key, X.quotes()[p.key], X.now);
      a.trades.slice(n).forEach(X.fill); if (o && o.status !== 'COMPLETE') flash('Exit order placed: ' + (o.reason || o.status.toLowerCase()));
      closeSheet(); X.done(); return;
    } else if (act === 'chart') { if (X.replay) { closeSheet(); return; } var u = spotInst(p.inst.name, p.inst.exch); closeSheet(); if (u) openChart(u); return; }
    X.done();
    if (r.ok) renderSheet();
  }
  /* ---------- P&L report from the trade journal ---------- */
  function rptState() {
    if (!S.rpt) { var src = {}; REPORT.SOURCES.forEach(function (x) { src[x] = x !== 'Replay'; }); S.rpt = { period: 'month', from: '', to: '', src: src, tab: 'summary' }; }
    return S.rpt;
  }
  function rptRange(st) {
    var t = today(), d = new Date(t + 'T00:00:00Z'), iso = function (x) { return x.toISOString().slice(0, 10); };
    if (st.period === 'today') return { from: t, to: t };
    if (st.period === 'week') { d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return { from: iso(d), to: t }; }
    if (st.period === 'month') return { from: t.slice(0, 8) + '01', to: t };
    if (st.period === 'custom') return { from: st.from || '', to: st.to || '' };
    return { from: '', to: '' };
  }
  function rptLoad() {   // the whole journal, read once per opening (fills arriving meanwhile are added by the next opening)
    if (S.rptBusy) return;
    S.rptBusy = true;
    if (S.paper) journalAcct(S.paper, false);
    setTimeout(function () {
      DB.range('journal', '0', '9').then(function (list) { S.rptData = list || []; }).catch(function (e) { log('Reading the trade journal failed: ' + e.message); S.rptData = []; })
        .then(function () { S.rptBusy = false; if (S.sheet === 'pnlrep') renderSheet(); });
    }, 50);
  }
  function rptAct(a, v) {
    var st = rptState();
    if (a === 'period') st.period = v;
    else if (a === 'src') st.src[v] = !st.src[v];
    else if (a === 'tab') st.tab = v;
    else if (a === 'csv') {
      var R = REPORT.report(S.rptData || [], rptOpts(st)), rg = rptRange(st);
      if (!R.trades.length) { flash('No trades in this period.'); return; }
      saveCsv('chartdesk-pnl-' + (rg.from || R.summary.from) + '-to-' + (rg.to || R.summary.to) + '.csv', REPORT.csv(R.trades)); return;
    }
    renderSheet();
  }
  function rptOpts(st) { var rg = rptRange(st); return { from: rg.from, to: rg.to, sources: REPORT.SOURCES.filter(function (x) { return st.src[x]; }) }; }
  function pnlReportHtml() {
    var st = rptState();
    if (!S.rptData) { rptLoad(); return '<p class="note">Reading the trade journal…</p>'; }
    var R = REPORT.report(S.rptData, rptOpts(st)), M = R.summary;
    var money = function (v) { return v == null || !isFinite(v) ? '—' : (v < 0 ? '−' : v > 0 ? '+' : '') + '₹' + fmt(Math.abs(v)); };
    var col = function (v) { return v > 0 ? 'up' : v < 0 ? 'down' : ''; };
    var chips = function (act, list, isOn) { return '<div class="rpchips">' + list.map(function (x) { return '<button type="button" data-rp="' + act + '" data-rpv="' + esc(x[0]) + '"' + (isOn(x[0]) ? ' class="on"' : '') + '>' + esc(x[1]) + '</button>'; }).join('') + '</div>'; };
    var h = chips('period', [['today', 'Today'], ['week', 'This week'], ['month', 'This month'], ['all', 'All time'], ['custom', 'Custom']], function (x) { return st.period === x; });
    if (st.period === 'custom') h += '<div class="rpdates"><input type="date" id="rpFrom" value="' + esc(st.from) + '" aria-label="From"><input type="date" id="rpTo" value="' + esc(st.to) + '" aria-label="To"></div>';
    h += chips('src', REPORT.SOURCES.map(function (x) { return [x, x]; }), function (x) { return st.src[x]; });
    h += '<div class="sttabs">' + [['summary', 'Summary'], ['days', 'Days'], ['split', 'Breakdown'], ['trades', 'Trades']].map(function (x) { return '<button type="button" data-rp="tab" data-rpv="' + x[0] + '"' + (st.tab === x[0] ? ' class="on"' : '') + '>' + x[1] + '</button>'; }).join('') + '</div>';
    if (!M.fills) return h + '<p class="note">No trades in this period' + (S.rptData.length ? '' : ' yet: every paper trade from now on is saved here, and kept when you reset the paper account') + '.</p>';
    var table = function (title, rows, head) { return '<h3 class="cchead">' + title + '</h3><div class="stperfwrap"><table class="stperf"><tr>' + head.map(function (x) { return '<th>' + x + '</th>'; }).join('') + '</tr>' + rows.join('') + '</table></div>'; };
    var grp = function (title, list) { return list.length ? table(title, list.map(function (g) { return '<tr><td>' + esc(g.name) + '</td><td>' + g.closed + '</td><td>' + (g.closed ? Math.round(g.winRate) + '%' : '—') + '</td><td class="' + col(g.gross) + '">' + money(g.gross) + '</td><td>₹' + fmt(g.charges) + '</td><td class="' + col(g.net) + '">' + money(g.net) + '</td></tr>'; }), ['', 'Trades', 'Win', 'Gross', 'Charges', 'Net']) : ''; };
    if (st.tab === 'summary') {
      var tile = function (label, val, cls, small) { return '<div class="sttile"><span>' + label + '</span><b class="' + (cls || '') + '">' + val + '</b>' + (small ? '<small>' + small + '</small>' : '') + '</div>'; };
      h += '<div class="sttiles" id="rpTiles">' + tile('Net P&amp;L', money(M.net), col(M.net), M.from + (M.to !== M.from ? ' to ' + M.to : '')) + tile('Gross P&amp;L', money(M.gross), col(M.gross), 'before charges') +
        tile('Charges', '₹' + fmt(M.charges), '', M.fills + ' fills') + tile('Win rate', M.closed ? M.winRate.toFixed(1) + '%' : '—', '', M.wins + ' won · ' + M.losses + ' lost of ' + M.closed) +
        tile('Profit factor', M.profitFactor == null ? '—' : M.profitFactor.toFixed(2), '', 'gross won ÷ gross lost') + tile('Avg win / loss', money(M.avgWin) + ' / ' + money(M.avgLoss), '', '') +
        tile('Max drawdown', money(M.maxDrawdown), col(M.maxDrawdown), 'from a high of the running total') + tile('Green days', M.greenDays + ' of ' + M.days, '', '') +
        tile('Best day', M.bestDay ? money(M.bestDay.net) : '—', M.bestDay ? col(M.bestDay.net) : '', M.bestDay ? M.bestDay.day : '') + tile('Worst day', M.worstDay ? money(M.worstDay.net) : '—', M.worstDay ? col(M.worstDay.net) : '', M.worstDay ? M.worstDay.day : '') + '</div>';
      h += rptGraph(R.byDay);
    } else if (st.tab === 'days') {
      h += table('By day', R.byDay.slice().reverse().map(function (d) { return '<tr><td>' + d.day + '</td><td>' + d.closed + '</td><td class="' + col(d.gross) + '">' + money(d.gross) + '</td><td>₹' + fmt(d.charges) + '</td><td class="' + col(d.net) + '">' + money(d.net) + '</td><td class="' + col(d.cum) + '">' + money(d.cum) + '</td></tr>'; }), ['Date', 'Trades', 'Gross', 'Charges', 'Net', 'Running']);
      h += grp('By month', R.byMonth.slice().reverse());
    } else if (st.tab === 'split') {
      h += grp('By underlying', R.byName) + grp('By segment', R.bySeg) + grp('By source', R.bySource) + grp('By option strategy', R.byStrat);
      var P = R.chargeParts;
      h += table('Charges', [['Brokerage', P.brokerage], ['STT / CTT', P.stt], ['Exchange fees', P.exch], ['SEBI fees', P.sebi], ['Stamp duty', P.stamp], ['GST', P.gst]].map(function (x) { return '<tr><td>' + x[0] + '</td><td>₹' + fmt(x[1]) + '</td></tr>'; }).concat(['<tr><td><b>Total</b></td><td><b>₹' + fmt(M.charges) + '</b></td></tr>']), ['', 'Amount']);
    } else {
      var shown = R.trades.slice().reverse().slice(0, 300);
      h += table('Trades' + (R.trades.length > 300 ? ' (latest 300 of ' + R.trades.length + '; the CSV has all)' : ''), shown.map(function (e) {
        var net = e.realized - e.charges;
        return '<tr><td>' + e.day.slice(5) + ' ' + new Date(e.time + 19800000).toISOString().slice(11, 16) + '</td><td>' + esc(e.symbol) + (e.strat ? '<br><small>' + esc(e.strat) + '</small>' : e.source !== 'Manual' ? '<br><small>' + esc(e.source) + '</small>' : '') + '</td><td>' + e.side + ' ' + e.qty + '<br><small>@ ' + fmt(e.price) + '</small></td><td class="' + col(e.realized) + '">' + (e.closeQty || e.realized ? money(e.realized) : 'open') + '</td><td class="' + col(net) + '">' + money(net) + '</td></tr>';
      }), ['Time', 'Symbol', 'Fill', 'P&amp;L', 'Net']);
    }
    return h + '<div class="grid" style="margin-top:10px"><button type="button" data-rp="csv">Export CSV (' + M.fills + ' fills)</button></div>' +
      '<p class="note">Every paper fill is kept in the trade journal on this phone, also after resetting the paper account. P&amp;L is realized (closed quantity); charges are each fill\'s own. Replay practice is left out unless you pick Replay.</p>';
  }
  /* The running total of net P&L by day (line), with each day's net as a bar. */
  function rptGraph(days) {
    if (!days.length) return '';
    var W = 320, H = 150, L = 4, Rr = 316, T = 10, B = 128, n = days.length;
    var vals = days.map(function (d) { return d.cum; }).concat(days.map(function (d) { return d.net; }), [0]), mn = Math.min.apply(null, vals), mx = Math.max.apply(null, vals), pad = (mx - mn) * 0.08 || 1;
    mn -= pad; mx += pad;
    var sy = function (v) { return B - (v - mn) / (mx - mn) * (B - T); }, bw = (Rr - L) / n, sx = function (i) { return L + bw * (i + 0.5); }, y0 = sy(0);
    var bars = days.map(function (d, i) { var y = sy(d.net); return '<rect x="' + (sx(i) - bw * 0.35).toFixed(1) + '" y="' + Math.min(y, y0).toFixed(1) + '" width="' + Math.max(1, bw * 0.7).toFixed(1) + '" height="' + Math.max(0.5, Math.abs(y - y0)).toFixed(1) + '" fill="' + (d.net >= 0 ? 'rgba(38,166,154,0.55)' : 'rgba(239,83,80,0.55)') + '"/>'; }).join('');
    var line = days.map(function (d, i) { return sx(i).toFixed(1) + ',' + sy(d.cum).toFixed(1); }).join(' ');
    return '<svg class="rpgraph" id="rpGraph" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Running net P&amp;L by day">' +
      '<line x1="' + L + '" x2="' + Rr + '" y1="' + y0.toFixed(1) + '" y2="' + y0.toFixed(1) + '" stroke="#787B86" stroke-dasharray="3 3"/>' + bars +
      (n > 1 ? '<polyline fill="none" stroke="#2962FF" stroke-width="2" points="' + line + '"/>' : '<circle cx="' + sx(0).toFixed(1) + '" cy="' + sy(days[0].cum).toFixed(1) + '" r="3" fill="#2962FF"/>') +
      '<text x="' + L + '" y="' + (H - 4) + '">' + days[0].day + '</text><text x="' + Rr + '" y="' + (H - 4) + '" text-anchor="end">' + days[n - 1].day + '</text>' +
      '<text x="' + Rr + '" y="' + (T + 2) + '" text-anchor="end">running ' + (days[n - 1].cum < 0 ? '−' : '+') + '₹' + fmt(Math.abs(days[n - 1].cum)) + '</text></svg>';
  }
  /* A paper strategy opened up: its underlying (now, and when the strategy was placed) and every leg with its own P&L. */
  function stratUnd(a, s, X) {
    var leg = s.keys.map(function (k) { return a.pos[k]; }).filter(function (p) { return p && p.inst; })[0];
    if (!leg) return null;
    var name = leg.inst.name, idx = INDEXES.filter(function (i) { return i.name === name; })[0];
    var inst = idx || CD.nearestFuture(S.insts, name, leg.inst.exch === 'MCX' ? 'MCX' : 'NFO', X ? X.day : today());
    return { name: name, inst: inst || null, ltp: X ? X.und(name, leg.inst.exch) : undPrice(name, leg.inst.exch) };
  }
  /* The strategy's graph: P&L at expiry (green above zero, red below), P&L today (blue, from each leg's implied
     volatility), the live underlying with today's P&L, and the breakevens. */
  function stratGraphHtml(a, qs, s, und, nowMs) {
    var legs = [], realized = 0, now = nowMs || Date.now();
    s.keys.forEach(function (k) {
      var p = a.pos[k]; if (!p) return;
      realized += p.realized || 0;
      if (!p.qty) return;
      var q = qs[k], ltp = q && q.ltp > 0 ? q.ltp : p.avg, i = p.inst;
      if (i.kind === 'OPTION') legs.push({ type: i.opt || (/PE$/.test(i.symbol) ? 'PE' : 'CE'), strike: +i.strike, qty: p.qty, avg: p.avg, ltp: ltp, T: Math.max(0, CD.yearsToExpiry(now, i.expiry, i.exch)) });
      else if (i.kind === 'FUTURE') legs.push({ type: 'FUT', qty: p.qty, avg: p.avg, ltp: ltp });
    });
    if (!legs.length) return '';
    return payoffGraph(legs, und, { realized: realized, margin: PAPER.strategyMargin(a, s.keys, qs), id: s.id });
  }
  /* The payoff graph for any set of legs ({ type CE/PE/FUT, strike, qty, avg, ltp, T }): P&L at expiry (green above zero, red below),
     P&L today (blue, from each leg's implied volatility), the underlying now with today's P&L, and the breakevens. */
  function payoffGraph(legs, und, o) {
    var margin = o.margin || 0, g = CHAIN.stratCurve(legs, und, { realized: o.realized || 0 }), W = 320, H = 180, L = 6, R = 314, Tp = 14, B = 146, s = { id: o.id || 'pre' };
    var all = g.expiry.concat(g.today, [0]), mn = Math.min.apply(null, all), mx = Math.max.apply(null, all), pad = (mx - mn) * 0.08 || 1;
    mn -= pad; mx += pad;
    var sx = function (x) { return L + (x - g.lo) / (g.hi - g.lo) * (R - L); }, sy = function (v) { return B - (v - mn) / (mx - mn) * (B - Tp); };
    var line = function (arr) { return arr.map(function (v, j) { return sx(g.xs[j]).toFixed(1) + ',' + sy(v).toFixed(1); }).join(' '); };
    var y0 = sy(0).toFixed(1), area = sx(g.lo).toFixed(1) + ',' + y0 + ' ' + line(g.expiry) + ' ' + sx(g.hi).toFixed(1) + ',' + y0, id = 'sg' + String(s.id).replace(/\W/g, '');
    var xu = sx(und), yn = sy(g.now), lim = function (v) { return v === Infinity || v === -Infinity ? 'Unlimited' : signedAmt(v); };
    var svg = '<svg class="stgraph" viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img" aria-label="Strategy payoff graph">' +
      '<defs><clipPath id="' + id + 'u"><rect x="0" y="0" width="' + W + '" height="' + y0 + '"/></clipPath><clipPath id="' + id + 'd"><rect x="0" y="' + y0 + '" width="' + W + '" height="' + H + '"/></clipPath></defs>' +
      '<polygon points="' + area + '" fill="rgba(38,166,154,0.25)" clip-path="url(#' + id + 'u)"/><polygon points="' + area + '" fill="rgba(239,83,80,0.25)" clip-path="url(#' + id + 'd)"/>' +
      '<line x1="' + L + '" x2="' + R + '" y1="' + y0 + '" y2="' + y0 + '" stroke="#787B86" stroke-dasharray="3 3"/>' +
      g.breakevens.filter(function (b) { return b > g.lo && b < g.hi; }).map(function (b, k, arr) {   // labels close together are staggered
        var x = sx(b).toFixed(1), near = k > 0 && sx(b) - sx(arr[k - 1]) < 56;
        return '<line x1="' + x + '" x2="' + x + '" y1="' + Tp + '" y2="' + B + '" stroke="#787B86" stroke-width="0.6" stroke-dasharray="2 3"/><text class="sgbe" x="' + x + '" y="' + (B + (near && k % 2 ? 19 : 10)) + '" text-anchor="middle">' + fmt(Math.round(b)) + '</text>'; }).join('') +
      '<polyline class="sgexp" fill="none" stroke="#F2A93B" stroke-width="2" points="' + line(g.expiry) + '"/>' +
      '<polyline class="sgtoday" fill="none" stroke="#2962FF" stroke-width="1.6" points="' + line(g.today) + '"/>' +
      '<line x1="' + xu.toFixed(1) + '" x2="' + xu.toFixed(1) + '" y1="' + Tp + '" y2="' + B + '" stroke="#B2B5BE" stroke-width="0.8"/>' +
      '<circle cx="' + xu.toFixed(1) + '" cy="' + yn.toFixed(1) + '" r="3.5" fill="' + (g.now >= 0 ? '#26A69A' : '#EF5350') + '"/>' +
      '<text class="sgnow" x="' + Math.min(R - 2, Math.max(L + 2, xu)).toFixed(1) + '" y="10" text-anchor="' + (xu > W * 0.7 ? 'end' : xu < W * 0.3 ? 'start' : 'middle') + '">' + fmt(und) + ' · ' + signedAmt(g.now) + '</text>' +
      '<text x="' + L + '" y="' + (H - 2) + '">' + fmt(Math.round(g.lo)) + '</text><text x="' + R + '" y="' + (H - 2) + '" text-anchor="end">' + fmt(Math.round(g.hi)) + '</text></svg>';
    return '<div class="stgwrap">' + svg + '<div class="stglegend"><span><i style="background:#F2A93B"></i>At expiry</span><span><i style="background:#2962FF"></i>Today</span></div>' +
      '<div class="stgstats"><span>Margin used <b class="stgmargin">₹' + fmt(margin) + '</b></span><span>P&amp;L on margin <b class="' + (g.now >= 0 ? 'up' : 'down') + '">' + (margin > 0 ? (g.now >= 0 ? '+' : '−') + Math.abs(g.now / margin * 100).toFixed(2) + '%' : '—') + '</b></span>' +
      '<span>Max profit <b>' + lim(g.maxProfit) + '</b></span><span>Max loss <b>' + lim(g.maxLoss) + '</b></span><span>Breakeven <b>' + (g.breakevens.length ? g.breakevens.map(fmt).join(' / ') : 'none') + '</b></span></div></div>';
  }
  function stratLegsHtml(a, qs, s, X) {
    var u = stratUnd(a, s, X), h = '<div class="stdetail">', inSheet = !!X;
    if (u) {
      var d = u.ltp > 0 && s.und > 0 ? u.ltp - s.und : null;
      h += '<div class="row stund"><div class="name"><b>Underlying ' + esc(u.name) + '</b><span>' + (u.ltp > 0 ? 'now ' + fmt(u.ltp) : 'no live price yet') +
        (s.und > 0 ? ' · at entry ' + fmt(s.und) + (d != null ? ' (' + (d >= 0 ? '+' : '−') + fmt(Math.abs(d)) + ')' : '') : '') + '</span></div>' +
        (u.inst && !inSheet ? '<button type="button" data-pchart="' + esc(keyOf(u.inst)) + '">Chart</button>' : '') + '</div>';
    }
    if (u && u.ltp > 0) h += stratGraphHtml(a, qs, s, u.ltp, X ? X.now : 0);
    s.keys.forEach(function (k) {
      var p = a.pos[k]; if (!p) return;
      var q = qs[k], ltp = q ? q.ltp : p.avg, pnl = (ltp - p.avg) * p.qty + p.realized;
      h += '<div class="row stleg"><div class="name"><b>' + (p.qty ? (p.qty > 0 ? 'BUY ' : 'SELL ') + Math.abs(p.qty) + ' ' : 'Closed ') + esc(p.inst.symbol) + '</b><span>' +
        (p.qty ? 'avg ' + fmt(p.avg) + ' · last ' + fmt(ltp) : 'realized') + '</span></div><div class="px"><b class="' + (pnl >= 0 ? 'up' : 'down') + '">' + signedAmt(pnl) + '</b></div>' +
        (inSheet ? (p.qty && (p.inst.kind === 'OPTION' || p.inst.kind === 'FUTURE') ? '<button type="button" data-ospot="' + esc(k) + '"' + (p.spotSl || p.spotTp ? ' class="on"' : '') + '>Spot SL/TP</button>' : '') +
          (p.qty ? '<button type="button" data-oexit="' + esc(k) + '">Exit</button>' : '') :
          '<button type="button" data-pchart="' + esc(k) + '">Chart</button>' + (p.qty ? '<button type="button" data-pexit="' + esc(k) + '">Exit</button>' : '')) + '</div>';
    });
    return h + '</div>';
  }
  /* The Open tab of Option strategies: every open strategy in the account in use (the replay account during replay), with its legs,
     P&L, payoff graph, a profit and loss level for the whole strategy, and exits. */
  function openStratsHtml() {
    var X = sctx(), a = X.A, qs = X.quotes(), list = (a.strategies || []).filter(function (s) { return s.keys.some(function (k) { return a.pos[k] && a.pos[k].qty; }); });
    if (!list.length) return '<p class="note">No open strategies' + (X.replay ? ' in this replay' : '') + '. Place one from Strategies or the Cart.</p>';
    return '<p class="note">' + (X.replay ? 'Replay account, ' + new Date(X.now - 59000 + 19800000).toISOString().slice(0, 16).replace('T', ' ') + '. ' : 'Paper account. ') + 'The profit and loss levels close every leg when the strategy\'s P&amp;L reaches them' + (X.replay ? ', checked each replayed minute.' : '.') + '</p>' +
      list.map(function (s) {
        var pnl = 0;
        s.keys.forEach(function (k) { var p = a.pos[k], q = qs[k]; if (p) pnl += ((q ? q.ltp : p.avg) - p.avg) * p.qty + p.realized; });
        return '<div class="row"><div class="name"><b>' + esc(s.name) + '</b><span>' + s.keys.length + ' legs' + (s.target || s.stop ? ' · exit at ' + (s.target ? '+₹' + fmt(s.target) : '—') + ' / ' + (s.stop ? '−₹' + fmt(s.stop) : '—') : '') + '</span></div>' +
          '<div class="px"><b class="' + (pnl >= 0 ? 'up' : 'down') + '">' + signedAmt(pnl) + '</b></div><button type="button" data-ostrat="' + esc(s.id) + '">Exit all</button></div>' +
          '<div class="srow"><span class="grow">Profit ₹</span><input type="number" inputmode="decimal" data-otgt="' + esc(s.id) + '" value="' + (s.target || '') + '" aria-label="Profit level">' +
          '<span class="grow">Loss ₹</span><input type="number" inputmode="decimal" data-ostp="' + esc(s.id) + '" value="' + (s.stop || '') + '" aria-label="Loss level">' +
          '<button type="button" data-olv="' + esc(s.id) + '">Set</button></div>' + stratLegsHtml(a, qs, s, X);
      }).join('');
  }
  function renderPaper() {
    if (acctReal()) { renderReal(); return; }
    $('realBox').hidden = true;
    var a = paper(), qs = paperQuotes(), f = PAPER.funds(a, qs), day = today();
    var todays = a.trades.filter(function (t) { return t.day === day; });
    var realized = todays.reduce(function (s, t) { return s + t.realized; }, 0), chg = todays.reduce(function (s, t) { return s + t.charges; }, 0);
    var card = function (l, v, cls) { return '<div><span>' + l + '</span><span' + (cls ? ' class="' + cls + '"' : '') + '>' + v + '</span></div>'; };
    $('paperFunds').innerHTML = '<div class="cards"><div class="card"><h3>Funds</h3>' + card('Available', '₹' + fmt(f.available)) + card('Margin used', '₹' + fmt(f.used)) + card('Account value', '₹' + fmt(f.cash + f.unrealized)) + '</div>' +
      '<div class="card"><h3>Today</h3>' + card('Realized', signedAmt(realized), realized >= 0 ? 'up' : 'down') + card('Unrealized', signedAmt(f.unrealized), f.unrealized >= 0 ? 'up' : 'down') + card('Charges', '₹' + fmt(chg)) + '</div></div>';
    var strats = (a.strategies || []).filter(function (s) { return s.keys.some(function (k) { return a.pos[k] && a.pos[k].qty; }); });
    $('paperStrats').innerHTML = strats.length ? '<div class="listhead"><b>Strategies</b></div>' + strats.map(function (s) {
      var pnl = 0;
      s.keys.forEach(function (k) { var p = a.pos[k], q = qs[k]; if (p) pnl += ((q ? q.ltp : p.avg) - p.avg) * p.qty + p.realized; });
      var open = S.paperOpen && S.paperOpen[s.id], sm = PAPER.strategyMargin(a, s.keys, qs);
      return '<div class="row" data-stratrow="' + esc(s.id) + '"><div class="name"><b>' + (open ? '▾ ' : '▸ ') + esc(s.name) + '</b><span>' + s.keys.length + ' legs · margin <b class="stmargin">₹' + fmt(sm) + '</b>' + (s.target || s.stop ? ', exit at ' + (s.target ? '+₹' + fmt(s.target) : '—') + ' / ' + (s.stop ? '−₹' + fmt(s.stop) : '—') : '') + '</span></div><div class="px"><b class="' + (pnl >= 0 ? 'up' : 'down') + '">' + signedAmt(pnl) + '</b></div><button type="button" data-pstrat="' + s.id + '">Exit</button></div>' + (open ? stratLegsHtml(a, qs, s) : '');
    }).join('') : '';
    var pos = Object.keys(a.pos).map(function (k) { return a.pos[k]; }).filter(function (p) { return p.qty || p.realized; });
    $('paperPos').innerHTML = pos.length ? pos.map(function (p) {
      var q = qs[p.key], ltp = q ? q.ltp : p.avg, pnl = (ltp - p.avg) * p.qty + p.realized;
      return '<div class="row"><div class="name"><b>' + esc(p.inst.symbol) + '</b><span>' + (p.qty ? (p.qty > 0 ? 'Long ' : 'Short ') + Math.abs(p.qty) + ' at ' + fmt(p.avg) + ', last ' + fmt(ltp) : 'Closed') + ' · ' + p.product + '</span></div>' +
        '<div class="px"><b class="' + (pnl >= 0 ? 'up' : 'down') + '">' + signedAmt(pnl) + '</b></div>' + (p.qty ? '<button type="button" data-pchart="' + esc(p.key) + '">Chart</button>' +
        (p.inst.kind === 'OPTION' || p.inst.kind === 'FUTURE' ? '<button type="button" data-pspot="' + esc(p.key) + '"' + (p.spotSl || p.spotTp ? ' class="on"' : '') + '>Spot SL/TP</button>' : '') + '<button type="button" data-pexit="' + esc(p.key) + '">Exit</button>' : '') + '</div>' +
        (p.qty && (p.spotSl || p.spotTp) ? '<p class="note spotlv" style="padding:0 14px;margin:-4px 0 6px">' + esc(p.inst.name) + (p.spotSl ? ' stop-loss ' + fmt(p.spotSl) : '') + (p.spotTp ? (p.spotSl ? ' · ' : ' ') + 'target ' + fmt(p.spotTp) : '') + '</p>' : '');
    }).join('') : '<p class="note" style="padding:0 14px">No positions.</p>';
    var orders = a.orders.slice(-30).reverse();
    $('paperOrders').innerHTML = orders.length ? orders.map(function (o) {
      var live = o.status === 'OPEN' || o.status === 'TRIGGER';
      return '<div class="row"><div class="name"><b>' + o.side + ' ' + o.qty + ' ' + esc(o.inst.symbol) + '</b><span>' + o.type + (o.price ? ' ' + fmt(o.price) : '') + (o.trigger ? ', trigger ' + fmt(o.trigger) : '') + ' · ' +
        (o.status === 'TRIGGER' ? 'Trigger pending' : o.status === 'COMPLETE' ? 'Filled at ' + fmt(o.avgPrice) : o.status.charAt(0) + o.status.slice(1).toLowerCase()) + (o.reason ? ' · ' + esc(o.reason) : '') + '</span></div>' +
        (live ? '<button type="button" data-pcancel="' + o.id + '">Cancel</button>' : '') + '</div>';
    }).join('') : '<p class="note" style="padding:0 14px">No orders yet. Use Trade on a chart.</p>';
    $('paperTrades').innerHTML = todays.length ? todays.slice().reverse().map(function (t) {
      return '<div class="row"><div class="name"><b>' + t.side + ' ' + t.qty + ' ' + esc(t.symbol) + ' at ' + fmt(t.price) + '</b><span>' + new Date(t.time + 19800000).toISOString().slice(11, 19) + ', charges ' + fmt(t.charges) + '</span></div>' +
        (t.realized ? '<div class="px"><b class="' + (t.realized >= 0 ? 'up' : 'down') + '">' + signedAmt(t.realized) + '</b></div>' : '') + '</div>';
    }).join('') : '<p class="note" style="padding:0 14px">No trades today.</p>';
    var rj = replayJournal();
    $('paperHist').textContent = (a.history.length ? 'Recent days: ' + a.history.slice(-5).reverse().map(function (h) { return h.day + ' ' + signedAmt(h.realized - h.charges) + ' after charges'; }).join('; ') + '. ' : '') +
      (rj.length ? 'Replay sessions: ' + rj.slice(-5).reverse().map(function (s) { return s.symbol + ' replaying ' + s.day + ', ' + s.trades + ' trade' + (s.trades === 1 ? '' : 's') + ', ' + signedAmt(s.net) + ' net'; }).join('; ') + '.' : '');
    $('paperBrk').value = a.settings.brokerage; $('paperSlip').value = +(a.settings.slip * 100).toFixed(3); $('paperFut').value = a.settings.futPct;
    if (!$('paperCap').value) $('paperCap').value = a.capital;
  }
  function wirePaper() {
    $('openPaper').addEventListener('click', function () { go('paperView'); renderPaper(); });
    $('paperBack').addEventListener('click', function () { history.back(); });
    $('paperView').addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (b && b.getAttribute('data-lrefresh')) { liveRefresh('all'); return; }
      if (b && b.getAttribute('data-lcancel')) { liveCancel(b.getAttribute('data-lcancel')); return; }
      if (b && b.getAttribute('data-lexit')) {
        var lp = (S.live && S.live.pos || []).filter(function (x) { return x.key === b.getAttribute('data-lexit'); })[0];
        if (lp && lp.qty) liveSubmit({ key: lp.appKey || lp.key, ltp: lp.ltp, inst: liveInst(lp), side: lp.qty > 0 ? 'SELL' : 'BUY', qty: Math.abs(lp.qty), type: 'MARKET', product: lp.product });
        return;
      }
      var sr = !b && e.target.closest('[data-stratrow]');
      if (sr) { S.paperOpen = S.paperOpen || {}; var sid = sr.getAttribute('data-stratrow'); S.paperOpen[sid] = !S.paperOpen[sid]; renderPaper(); return; }
      if (!b) return;
      var a = paper(), qs = paperQuotes();
      if (b.getAttribute('data-pspot')) { S.spotKey = b.getAttribute('data-pspot'); openSheet('spotlv'); return; }
      if (b.getAttribute('data-pexit')) { var k = b.getAttribute('data-pexit'); if (botOwns(k)) { botExitFor(botOwns(k), 'you closed it in Paper trading'); return; } var o = PAPER.exitPosition(a, k, qs[k], Date.now()); if (o && o.status === 'COMPLETE') announceFill(a.trades[a.trades.length - 1]); else if (o) flash('Exit order placed: ' + (o.reason || 'waiting for a live price')); paperChanged(); }
      if (b.getAttribute('data-pcancel')) { PAPER.cancel(a, +b.getAttribute('data-pcancel')); paperChanged(); }
      if (b.getAttribute('data-pchart')) {   // the position's own chart, on the main chart; Back returns here
        var pk = b.getAttribute('data-pchart'), pi = S.insts.concat(INDEXES).filter(function (i) { return keyOf(i) === pk; })[0] || (a.pos[pk] && a.pos[pk].inst);
        if (pi) openChart(pi);
        return;
      }
      if (b.getAttribute('data-pstrat')) {
        var st = (a.strategies || []).filter(function (s) { return s.id === b.getAttribute('data-pstrat'); })[0];
        if (st) st.keys.slice().reverse().forEach(function (k) { if (a.pos[k] && a.pos[k].qty) { var o4 = PAPER.exitPosition(a, k, qs[k], Date.now()); if (o4 && o4.status === 'COMPLETE') announceFill(a.trades[a.trades.length - 1]); } });
        paperChanged();
      }
      if (b.id === 'paperExitAll') { Object.keys(a.pos).forEach(function (k) { if (botOwns(k)) { botExitFor(botOwns(k), 'you pressed Exit all'); return; } if (a.pos[k].qty) { var o2 = PAPER.exitPosition(a, k, qs[k], Date.now()); if (o2 && o2.status === 'COMPLETE') announceFill(a.trades[a.trades.length - 1]); } }); a.orders.forEach(function (o3) { if (!isBotOrder(o3)) PAPER.cancel(a, o3.id); }); paperChanged(); }   // a bot cancels its own orders
      if (b.id === 'paperReport') { S.rptData = null; openSheet('pnlrep'); $('sheet').classList.add('full'); return; }
      if (b.id === 'paperReset') {
        if (!S.paperResetArmed) { S.paperResetArmed = true; b.textContent = 'Tap again to reset: all paper positions, orders and history are cleared'; return; }
        S.paperResetArmed = false; b.textContent = 'Reset paper account';
        var capIn = parseFloat(String($('paperCap').value).replace(/[^0-9.]/g, '')), cap = capIn >= 10000 && capIn <= 1000000000 ? capIn : 1000000;
        if (!(capIn >= 10000 && capIn <= 1000000000)) log('Starting capital must be between ₹10,000 and ₹100 crore: used ₹10,00,000');
        S.paper = PAPER.newAccount(cap, a.settings); PAPER.rollover(S.paper, today()); log('Paper account reset to ₹' + fmt(cap)); paperChanged();
      }
      renderPaper();
    });
    $('paperView').addEventListener('change', function (e) {
      var a = paper(), v = parseFloat(e.target.value);
      if (e.target.id === 'paperBrk' && v >= 0) a.settings.brokerage = v;
      if (e.target.id === 'paperSlip' && v >= 0) a.settings.slip = v / 100;
      if (e.target.id === 'paperFut' && v > 0) { a.settings.futPct = v; a.settings.optPct = v; }
      savePaper(); renderPaper();
    });
  }

  /* ---------- option strategies: legs, strikes and prices picked from live quotes ---------- */
  function undPrice(name, exch, c) {
    var idx = INDEXES.filter(function (i) { return i.name === name; })[0];
    if (idx && S.ticks[keyOf(idx)]) return S.ticks[keyOf(idx)].ltp;
    var fut = CD.nearestFuture(S.insts, name, exch === 'MCX' ? 'MCX' : 'NFO', today());
    if (fut && S.ticks[keyOf(fut)]) return S.ticks[keyOf(fut)].ltp;
    return c && c.m1.length ? c.m1[c.m1.length - 1].close : 0;
  }
  function stratUnderlying(c) {
    if (!c) return null;
    var X = sctx(c), name = c.inst.name, ox = c.inst.exch === 'MCX' ? 'MCX' : c.inst.exch === 'BSE' || c.inst.exch === 'BFO' ? 'BFO' : 'NFO', und = X.und(name, c.inst.exch);
    var exps = CD.optionExpiries(S.insts, name, ox, X.day).filter(function (e) { return CD.yearsToExpiry(X.now, e, ox) > 0; }).slice(0, 3);
    S.stratNote = '';
    if (X.replay && exps.length && !BOT.realPricesCover(X.day, exps)) {   // the options that traded that day have expired: no history for them
      S.stratNote = 'No real option prices for ' + X.day + ': the options that traded that day have expired, and Angel One keeps no history for expired contracts. Replay a day on or after ' + exps[0].slice(0, 10) + '’s series started trading (since the last expiry).';
      return null;
    }
    if (X.replay && exps.length && !(und > 0)) S.stratNote = 'Loading ' + name + ' for ' + X.day + '…';
    return exps.length && und > 0 ? { name: name, ox: ox, und: und, expiries: exps, replay: X.replay } : null;
  }
  function stratBuild(su) {
    var ST = S.strat, X = sctx(), exp = su.expiries[ST.exp] || su.expiries[0], strikes = CD.strikesFor(S.insts, su.name, su.ox, exp);
    if (!strikes.length) return { error: 'No option contracts for this expiry' };
    var atm = strikes.reduce(function (x, y) { return Math.abs(y - su.und) < Math.abs(x - su.und) ? y : x; }), b = PAPER.buildStrategy(ST.id, strikes, atm, ST.width);
    if (b.error) return b;
    var ap = PAPER.applyStrikes(b.legs, strikes, ST.over || {});   // the strikes the user picked, leg by leg
    var lot = 0, waiting = false, legs = ap.legs.map(function (l) {
      var inst = CD.findOption(S.insts, su.name, su.ox, exp, l.strike, l.type);
      if (!inst) return null;
      lot = inst.lot || lot || 1;
      var q = X.quote(keyOf(inst), inst), px = q ? (l.side === 'BUY' ? (q.ask > 0 ? q.ask : q.ltp) : (q.bid > 0 ? q.bid : q.ltp)) : 0;
      if (!q || !q.open) waiting = true;
      return { side: l.side, type: l.type, strike: l.strike, ratio: l.ratio, inst: inst, key: keyOf(inst), px: px };
    });
    if (legs.some(function (x) { return !x; })) return { error: 'A leg is missing from the contract list' };
    var keys = legs.map(function (l) { return l.key; }).join(',');
    if (keys !== S.stratKeyStr && !X.replay) { S.stratKeyStr = keys; S.stratInsts = legs.map(function (l) { return l.inst; }); S.stratKeys = {}; legs.forEach(function (l) { S.stratKeys[l.key] = 1; }); syncSubscriptions(); }
    var qty1 = ST.lots * lot, pl = legs.every(function (l) { return l.px > 0; }) ? legs.map(function (l) { return { type: l.type, strike: l.strike, qty: (l.side === 'BUY' ? 1 : -1) * l.ratio * qty1, price: l.px }; }) : null;
    S.stratLast = { strikes: strikes, legs: legs };
    return { name: b.name + (ap.edited ? ' (edited)' : ''), edited: ap.edited, strikes: strikes, exp: exp, atm: atm, legs: legs, lot: lot, qty1: qty1, waiting: waiting, pl: pl, stats: pl && PAPER.optionStats(pl), margin: pl && PAPER.optionMargin(pl, su.und, X.A.settings) };
  }
  /* ---------- the option chain and the cart, inside Option strategies (logic in chain.js) ---------- */
  function cartLoad() { try { var c = JSON.parse(LS.getItem('cd_cart') || '[]'); return Array.isArray(c) ? c : []; } catch (e) { return []; } }
  function stTabs(ST) {
    var X = sctx(), nOpen = ((X.A.strategies || []).filter(function (s) { return s.keys.some(function (k) { return X.A.pos[k] && X.A.pos[k].qty; }); })).length;
    return '<div class="sttabs">' + [['strategies', 'Strategies'], ['chain', 'Chain'], ['cart', 'Cart (' + cartLoad().length + ')'], ['open', 'Open (' + nOpen + ')']].map(function (x) {
      return '<button type="button" data-sttab="' + x[0] + '"' + (ST.tab === x[0] ? ' class="on"' : '') + '>' + x[1] + '</button>';
    }).join('') + '</div>';
  }
  function cartSave(c) { LS.setItem('cd_cart', JSON.stringify(c)); cartUpdateTab(); }
  function cartExitLoad() { try { return JSON.parse(LS.getItem('cd_cartexit') || '{}') || {}; } catch (e) { return {}; } }
  function cartUpdateTab() { var t = document.querySelector('#sheetBody button[data-sttab="cart"]'); if (t) t.textContent = 'Cart (' + cartLoad().length + ')'; }
  function cartInst(o) { return { exch: o.exch, token: o.token, symbol: o.symbol, name: o.name, expiry: o.expiry, strike: o.strike, opt: o.opt, lot: o.lot || 1, tick: o.tick || 0.05, kind: 'OPTION' }; }
  function cartPrice(l) { var q = sctx().quote(l.key, l.inst); return !q ? 0 : l.side === 'BUY' ? (q.ask > 0 ? q.ask : q.ltp) : (q.bid > 0 ? q.bid : q.ltp); }
  function cartUnd(cart, su) {
    if (!cart.length) return 0;
    if (su && su.name === cart[0].inst.name) return su.und;
    if (S.chart && S.chart.replay) return rpUnd(S.chart, cart[0].inst.name, cart[0].inst.exch, sctx().day);
    var ii = INDEXES.filter(function (i) { return i.name === cart[0].inst.name; })[0], t = ii && S.ticks[keyOf(ii)];
    return t && t.ltp > 0 ? t.ltp : 0;
  }
  function cartFormHtml(o, F) {
    var q = sctx().quote(keyOf(o), o), px = q && q.ltp > 0 ? q.ltp : 0, opt = function (v, l, cur) { return '<option value="' + v + '"' + (v === cur ? ' selected' : '') + '>' + l + '</option>'; };
    return '<div class="cartform"><b>' + esc(o.symbol) + '</b> ' + (px ? 'at ' + fmt(px) : '(no live price)') +
      '<div class="srow"><select id="cfSide" aria-label="Buy or sell">' + opt('BUY', 'Buy', F.side) + opt('SELL', 'Sell', F.side) + '</select>' +
      '<span class="grow">Lots</span><input id="cfLots" inputmode="numeric" value="' + F.lots + '" aria-label="Lots">' +
      '<select id="cfType" aria-label="Order type">' + opt('MARKET', 'Market', F.type) + opt('LIMIT', 'Limit', F.type) + '</select>' +
      '<input id="cfPrice" inputmode="decimal" placeholder="Price" value="' + (F.price || '') + '" aria-label="Limit price"></div>' +
      '<div class="srow"><span class="grow">Stop-loss / target (optional)</span><input id="cfSl" inputmode="decimal" placeholder="Stop-loss" value="' + (F.sl || '') + '" aria-label="Stop-loss price">' +
      '<input id="cfTp" inputmode="decimal" placeholder="Target" value="' + (F.tp || '') + '" aria-label="Target price"></div>' +
      (F.msg ? '<p class="error">' + esc(F.msg) + '</p>' : '') +
      '<button type="button" class="primary" data-act="cartAdd">Add to cart</button> ' + (F.clash ? '<button type="button" data-act="cartClearAdd">Clear the cart and add</button> ' : '') +
      '<button type="button" data-act="cartFormClose">Cancel</button></div>';
  }
  function cartFormOpen(k) {
    var o = S.chainByKey && S.chainByKey[k], box = $('cartFormBox');
    if (!o || !box) return;
    var q = paperQuote(k, o.exch);
    S.cartForm = { key: k, side: 'BUY', lots: 1, type: 'MARKET', price: q && q.ltp > 0 ? q.ltp : '', msg: '', clash: '' };
    box.innerHTML = cartFormHtml(o, S.cartForm);
    if (box.scrollIntoView) box.scrollIntoView({ block: 'nearest' });
  }
  function cartAddFromForm(clear) {
    var F = S.cartForm, o = F && S.chainByKey && S.chainByKey[F.key];
    if (!o) return;
    var q = paperQuote(F.key, o.exch);
    F.side = $('cfSide').value; F.lots = Math.max(1, parseInt($('cfLots').value, 10) || 1); F.type = $('cfType').value; F.price = +$('cfPrice').value || 0; F.msg = ''; F.clash = '';
    F.sl = +$('cfSl').value || 0; F.tp = +$('cfTp').value || 0;
    if (F.type === 'MARKET' && !(q && q.ltp > 0)) F.msg = 'No live price yet: use a Limit price';
    else if (F.type === 'LIMIT' && !(F.price > 0)) F.msg = 'Enter a limit price';
    else if ((F.msg = CHAIN.levelCheck(F.side, F.type === 'LIMIT' ? F.price : q.ltp, F.sl, F.tp))) { /* the message says which level is on the wrong side */ }
    else {
      var r = CHAIN.cartAdd(clear ? [] : cartLoad(), { key: F.key, side: F.side, lots: F.lots, type: F.type, price: F.type === 'LIMIT' ? F.price : 0, sl: F.sl, tp: F.tp, inst: cartInst(o) });
      if (r.clash) { F.msg = 'The cart holds ' + r.clash + ' options.'; F.clash = r.clash; }
      else { cartSave(r.cart); S.cartForm = null; $('cartFormBox').innerHTML = ''; flash('Added to the cart'); return; }
    }
    $('cartFormBox').innerHTML = cartFormHtml(o, F);
  }
  function stratToCart() {
    var su = stratUnderlying(S.chart), bs = su && stratBuild(su), cart = cartLoad();
    if (!bs || bs.error) { flash(bs && bs.error ? bs.error : 'Pick a strategy first'); return; }
    for (var i = 0; i < bs.legs.length; i++) {
      var l = bs.legs[i], r = CHAIN.cartAdd(cart, { key: l.key, side: l.side, lots: l.ratio * S.strat.lots, type: 'MARKET', price: 0, inst: cartInst(l.inst) });
      if (r.clash) { flash('The cart holds ' + r.clash + ' options: clear it first'); return; }
      cart = r.cart;
    }
    cartSave(cart); flash('Added ' + bs.legs.length + ' legs to the cart'); renderSheet();
  }
  function cartHtml(su) {
    var cart = cartLoad(), msg = S.cartMsg ? '<p class="error">' + esc(S.cartMsg) + '</p>' : '';
    S.cartKeys = {}; cart.forEach(function (l) { S.cartKeys[l.key] = 1; });
    if (!cart.length) return msg + '<p class="note">The cart is empty. Tap a price in the Chain tab, or use Add to cart on a strategy.</p>';
    var expd = CHAIN.expiredLegs(cart, today()), und = cartUnd(cart, su), opt = function (v, l, cur) { return '<option value="' + v + '"' + (v === cur ? ' selected' : '') + '>' + l + '</option>'; };
    var rows = cart.map(function (l, i) {
      var live = cartPrice(l), dead = expd.indexOf(l) >= 0;
      return '<div class="cartleg" data-cleg="' + l.side + ' ' + l.inst.strike + ' ' + l.inst.opt + '"><div><b class="' + (l.side === 'BUY' ? 'up' : 'down') + '">' + l.side + '</b> ' +
        esc(l.inst.name + ' ' + l.inst.strike + ' ' + l.inst.opt + ', ' + l.inst.expiry) + (dead ? ' <span class="error">expired</span>' : '') + ' <span class="grow">' + (live > 0 ? fmt(live) : '—') + '</span></div>' +
        '<div class="srow"><select data-clside="' + i + '" aria-label="Buy or sell">' + opt('BUY', 'Buy', l.side) + opt('SELL', 'Sell', l.side) + '</select>' +
        '<span>Lots</span><input data-cllots="' + i + '" inputmode="numeric" value="' + l.lots + '" aria-label="Lots"><span class="note">' + l.lots * (l.inst.lot || 1) + '</span>' +
        '<select data-cltype="' + i + '" aria-label="Order type">' + opt('MARKET', 'Market', l.type) + opt('LIMIT', 'Limit', l.type) + '</select>' +
        (l.type === 'LIMIT' ? '<input data-clprice="' + i + '" inputmode="decimal" value="' + (l.price || '') + '" aria-label="Limit price">' : '') +
        '<button type="button" data-clrm="' + i + '">Remove</button></div>' +
        '<div class="srow"><span class="grow note">Stop-loss / target</span><input data-clsl="' + i + '" inputmode="decimal" placeholder="Stop-loss" value="' + (l.sl || '') + '" aria-label="Stop-loss price">' +
        '<input data-cltp="' + i + '" inputmode="decimal" placeholder="Target" value="' + (l.tp || '') + '" aria-label="Target price"></div></div>';
    }).join('');
    var pl = CHAIN.cartPl(cart, cartPrice), st = pl && PAPER.optionStats(pl), margin = pl && und > 0 ? PAPER.optionMargin(pl, und, paper().settings) : null;
    var lim = function (v, plus) { return v === Infinity || v === -Infinity ? 'Unlimited' : (plus && v > 0 ? '+' : '') + '₹' + fmt(v); };
    var totals = !st ? '<p class="note">Waiting for a live price on every leg…</p>' :
      '<div class="cards" style="margin-top:8px"><div class="card"><div><span>Net premium</span><span class="' + (st.net >= 0 ? 'up' : 'down') + '">' + (st.net >= 0 ? 'Credit ₹' : 'Debit ₹') + fmt(Math.abs(st.net)) + '</span></div>' +
      '<div><span>Max profit</span><span>' + lim(st.maxProfit) + '</span></div><div><span>Max loss</span><span>' + lim(st.maxLoss) + '</span></div></div>' +
      '<div class="card"><div><span>Margin needed</span><span>₹' + fmt(margin) + '</span></div><div><span>Available</span><span>₹' + fmt(PAPER.funds(paper(), paperQuotes()).available) + '</span></div></div></div>' +
      '<p class="note">' + (st.breakevens.length ? 'Breakevens ' + st.breakevens.map(fmt).join(' and ') : 'No breakeven') + ' at expiry.</p>' + (und > 0 ? payoffSvg(pl, und) : '');
    var cx = cartExitLoad();
    totals += '<div class="srow"><span class="grow">Exit all at profit ₹</span><input id="cartTgt" inputmode="decimal" value="' + (cx.target || '') + '" aria-label="Exit all at this profit">' +
      '<span class="grow">at loss ₹</span><input id="cartStop" inputmode="decimal" value="' + (cx.stop || '') + '" aria-label="Exit all at this loss"></div>';
    return msg + rows + totals + '<p><button type="button" class="primary" data-act="cartExec"' + (expd.length ? ' disabled' : '') + '>Execute ' + cart.length + ' leg' + (cart.length === 1 ? '' : 's') + ' (paper)</button> ' +
      '<button type="button" data-act="cartClear">Clear</button></p>' + (expd.length ? '<p class="note">Remove the expired legs to execute.</p>' : '');
  }
  /* Every leg into the paper account, bought legs first; the first refusal stops the rest, which stay in the cart. */
  var cartChkT = -1e9;
  function cartGroupsCheck() {
    var tnow = performance.now();   // monotonic: unaffected by the phone's clock being changed
    if (tnow - cartChkT < 400 || !S.paper) return;
    cartChkT = tnow;
    var a = paper(), groups = (a.strategies || []).filter(function (s) { return (s.target > 0 || s.stop > 0) && !s.done && s.keys.some(function (k) { return a.pos[k] && a.pos[k].qty; }); });
    if (!groups.length) return;
    var qs = paperQuotes();
    groups.forEach(function (s) {
      var marks = {};
      s.keys.forEach(function (k) { marks[k] = qs[k] ? qs[k].ltp : 0; });
      var pnl = CHAIN.groupPnl(s.keys, a.pos, marks), hit = CHAIN.groupHit(pnl, s.target, s.stop);
      if (!hit) return;
      s.done = hit;
      var why = 'The cart’s ' + (hit === 'target' ? 'profit' : 'loss') + ' level was reached';
      a.orders.forEach(function (o) { if ((o.status === 'OPEN' || o.status === 'TRIGGER') && s.keys.indexOf(o.key) >= 0) PAPER.cancel(a, o.id, why); });
      CHAIN.exitOrder(s.keys, a.pos).forEach(function (k) { var ox = PAPER.exitPosition(a, k, qs[k], Date.now()); if (ox && ox.status === 'COMPLETE') announceFill(a.trades[a.trades.length - 1]); });
      fireAlert('Paper ' + s.name + ': ' + (hit === 'target' ? 'profit level' : 'loss level') + ' reached', 'P&L ' + signedAmt(pnl) + '; every leg closed');
      log('Paper ' + s.name + ': ' + why + ' at ' + signedAmt(pnl) + '; every leg closed');
      paperChanged();
    });
  }
  /* ---------- option recorder: one row a second for a call and a put of Nifty, Bank Nifty, Sensex and Gold (rules in atmrec.js) ----------
     The strikes are chosen once at the start of each session (2 strikes in the money by default) and kept all session; the
     choice is saved for the day, so a restart keeps the same pair. Runs on its own, whichever chart is open, in market hours,
     also in the background (the live service holds a CPU wake lock), and saves to the phone every 10 seconds. */
  S.arec = {}; S.arecLive = {}; S.arecPine = {};
  function arCfg() { try { return Object.assign({ NIFTY: true, BANKNIFTY: true, SENSEX: true, GOLD: true }, JSON.parse(LS.getItem('cd_atmrec') || '{}')); } catch (e) { return { NIFTY: true, BANKNIFTY: true, SENSEX: true, GOLD: true }; } }
  function arKeep() { return Math.max(1, Math.min(365, num('cd_atmrec_keep', 45))); }   // a month of sessions and some spare
  function arBandEvery() { var v = Math.round(num('cd_band_every', 15)); return [5, 10, 15, 30, 60].indexOf(v) >= 0 ? v : 15; }
  function arBandOn() { return LS.getItem('cd_band') !== '0'; }
  function arSteps() { return Math.max(0, Math.min(5, Math.round(num('cd_atmrec_steps', 2)))); }
  function arDays() { try { return JSON.parse(LS.getItem('cd_atmrec_days') || '{}') || {}; } catch (e) { return {}; } }
  function arFixes() { try { return JSON.parse(LS.getItem('cd_atmrec_fix') || '{}') || {}; } catch (e) { return {}; } }
  function arSetup() {
    var cfg = arCfg(), now = Date.now(), fixes = arFixes();
    S.arec = {};
    if (!S.insts || !S.insts.length) { syncSubscriptions(); return; }
    ATMREC.UNDERLYINGS.forEach(function (U) {
      if (!cfg[U.u]) return;
      var fut = CD.nearestFuture(S.insts, U.u, U.exch, today());
      var idx = U.idx && (S.insts.filter(function (i) { return i.kind === 'INDEX' && i.exch === U.idx.exch && String(i.name).toUpperCase() === U.idx.name; })[0] ||
        INDEXES.filter(function (i) { return i.name === U.idx.name && i.exch === U.idx.exch; })[0]);
      var ref = idx || fut, expiry = CD.optionExpiries(S.insts, U.u, U.exch, today()).filter(function (e) { return CD.yearsToExpiry(now, e, U.exch) > 0; })[0];
      if (!idx && expiry && U.exch === 'MCX') { fut = CD.optionFuture(S.insts, U.u, U.exch, expiry) || fut; ref = fut; }   // the future the options are written on
      if (!ref || !expiry) { S.arec[U.u] = { U: U, missing: !expiry ? 'no option contracts in the list' : 'no index or future' }; return; }
      var st = S.arec[U.u] = { U: U, u: U.u, exch: U.exch, ref: ref, fut: fut, idx: !!idx, expiry: expiry, day: today(), strikes: CD.strikesFor(S.insts, U.u, U.exch, expiry),
        fix: null, ce: null, pe: null, subs: [ref, fut].filter(Boolean), rec: new ATMREC.Recorder(U.u), saved: 0, lastSave: null, saving: Promise.resolve(), last: null,
        band: { atm: null, ks: null, subs: [], opt: {}, pending: [], last: null, lastSec: 0, saved: 0 } };
      var f = fixes[U.u];
      if (f && f.day === today() && f.expiry === expiry) arUseFix(st, f);   // a restart keeps the session's strikes
    });
    syncSubscriptions();
  }
  function arUseFix(st, f) {
    st.fix = f;
    st.ce = CD.findOption(S.insts, st.u, st.exch, st.expiry, f.ce, 'CE'); st.pe = CD.findOption(S.insts, st.u, st.exch, st.expiry, f.pe, 'PE');
    arSubs(st);
  }
  function arSubs(st) { st.subs = [st.ref, st.fut, st.ce, st.pe].filter(Boolean).concat(st.band ? st.band.subs : []); }
  function arBandOpt(st, k, type) {
    var key = k + type, b = st.band;
    if (!(key in b.opt)) b.opt[key] = k ? CD.findOption(S.insts, st.u, st.exch, st.expiry, k, type) || null : null;
    return b.opt[key];
  }
  function arQuote(inst) { var t = inst && S.ticks[keyOf(inst)]; return t && t.ltp > 0 ? { ltp: t.ltp, bid: t.bid, ask: t.ask, oi: t.oi, vol: t.dayVolume } : {}; }
  /* The strike band: ATM ±5 calls and puts every few seconds. The ATM strike follows the price; the feed carries one strike
     more on each side so a move of one strike already has prices. */
  function arBand(st, sec, price, futPx) {
    var b = st.band, n = ATMREC.BAND_N, bs = ATMREC.bandStrikes(st.strikes, price, n);
    if (!bs) return;
    if (bs.atm !== b.atm) {
      b.atm = bs.atm; b.ks = bs.ks;
      var wide = ATMREC.bandStrikes(st.strikes, price, n + 1).ks;
      b.subs = [];
      wide.forEach(function (k) { if (k) ['CE', 'PE'].forEach(function (ty) { var o = arBandOpt(st, k, ty); if (o) b.subs.push(o); }); });
      arSubs(st); syncSubscriptions();
    }
    if (sec - b.lastSec < arBandEvery()) return;
    b.lastSec = sec - sec % arBandEvery();
    var row = ATMREC.bandRow(sec, { spot: price, fut: futPx, atm: b.atm, slots: b.ks.map(function (k) {
      return { strike: k, ce: arQuote(arBandOpt(st, k, 'CE')), pe: arQuote(arBandOpt(st, k, 'PE')) };
    }) }, n);
    b.pending.push(row); b.last = row;
    var bh = (S.bandHist || (S.bandHist = {}))[st.u] || (S.bandHist[st.u] = []);
    bh.push(ATMREC.bandSummary(row, n));
    while (bh.length && bh[0].t < sec - 3600) bh.shift();   // an hour is enough for the live preview
  }
  /* The session's strikes, from the day's opening price (also when the app starts mid-session), saved for the day. */
  function arChoose(st, rt) {
    var base = rt.open > 0 ? rt.open : rt.ltp, s = ATMREC.itmStrikes(st.strikes, base, arSteps());
    if (!s) return;
    var f = { day: today(), expiry: st.expiry, ce: s.ce, pe: s.pe, base: base, steps: arSteps() }, all = arFixes();
    all[st.u] = f; LS.setItem('cd_atmrec_fix', JSON.stringify(all));
    arUseFix(st, f);
    log('Recorder ' + st.u + ': CE ' + s.ce + ' and PE ' + s.pe + ' for today (' + f.steps + ' strikes in the money from ' + fmt(base) + ')');
    syncSubscriptions();
  }
  function arOpt(inst, strike, F, T) {
    var t = inst && S.ticks[keyOf(inst)];
    if (!t || !(t.ltp > 0)) return { strike: strike };
    var iv = F > 0 && T > 0 ? CHAIN.impliedVol(t.ltp, F, inst.strike, T, inst.opt, rate()) : null;
    return { strike: strike, ltp: t.ltp, bid: t.bid, ask: t.ask, vol: t.dayVolume, oi: t.oi, iv: iv ? +(iv * 100).toFixed(3) : null };
  }
  function arSecond() {
    var now = Date.now(), sec = Math.floor(now / 1000);
    Object.keys(S.arec).forEach(function (u) {
      var st = S.arec[u];
      if (!st.rec) return;
      if (st.day !== today()) { arFlush(); arSetup(); return; }
      if (!CD.isOpen(sessionExch(st.exch), now)) return;
      var rt = S.ticks[keyOf(st.ref)], ft = st.fut && S.ticks[keyOf(st.fut)];
      if (!rt || !(rt.ltp > 0)) return;
      if (!st.fix) arChoose(st, rt);
      if (!st.fix) return;
      var futPx = ft && ft.ltp > 0 ? ft.ltp : null, T = CD.yearsToExpiry(now, st.expiry, st.exch);
      var F = st.idx ? CHAIN.forward(rt.ltp, futPx, T, st.fut ? CD.yearsToExpiry(now, st.fut.expiry, st.exch) : 0) : rt.ltp;
      var row = st.rec.second(sec, { spot: rt.ltp, fut: futPx, ce: arOpt(st.ce, st.fix.ce, F, T), pe: arOpt(st.pe, st.fix.pe, F, T) }), live = S.arecLive[u] = S.arecLive[u] || [];
      if (live.length && live[live.length - 1][0] === sec) live[live.length - 1] = row.slice(); else live.push(row.slice());   // for Pine scripts
      st.last = row.slice();
      if (arBandOn()) arBand(st, sec, rt.ltp, futPx);
    });
  }
  function arPackW(rows, w) { var a = new Float64Array(rows.length * w); rows.forEach(function (r, i) { for (var j = 0; j < w; j++) a[i * w + j] = r[j]; }); return a; }
  function arUnpackW(a, w) { var out = []; if (!a || !w) return out; for (var i = 0; i + w <= a.length; i += w) out.push(Array.prototype.slice.call(a, i, i + w)); return out; }
  function arBandFlush(u, st) {
    var b = st.band, rows = b && b.pending.splice(0), by = {}, w = ATMREC.bandWidth(ATMREC.BAND_N);
    if (!rows || !rows.length) return;
    rows.forEach(function (r) { var k = ATMREC.bandChunkKey(u, r[0]); (by[k] = by[k] || []).push(r); });
    st.saving = st.saving.then(function () {
      return Promise.all(Object.keys(by).map(function (key) {
        return DB.get('atmsec', key).then(function (rec) {
          var seen = {}, merged = arUnpackW(rec && rec.rows, rec && rec.w).concat(by[key]).filter(function (r) { if (seen[r[0]]) return false; seen[r[0]] = 1; return true; });
          merged.sort(function (x, y) { return x[0] - y[0]; });
          return DB.put('atmsec', { k: key, u: u, day: ATMREC.dayOf(by[key][0][0]), band: ATMREC.BAND_N, rows: arPackW(merged, w), n: merged.length, w: w });
        });
      })).then(function () { b.saved += rows.length; });
    }).catch(function (e) { log('Recorder band ' + u + ': ' + e.message); });
  }
  /* The ATM call vs put residual (mood.js cePeEval) over every recorded day: a watch-only measurement for the accuracy read-out. Not for gold (its option spread is about 7%). */
  function cePeSection(u, h) {
    var days = (arDays()[u] || []).slice().sort();
    if (!days.length || !/^(NIFTY|BANKNIFTY|SENSEX)$/.test(u)) return Promise.resolve('');
    return Promise.all(days.map(function (d) { return arBandRows(u, d).then(function (rows) { return ATMREC.bandMinutes(rows, ATMREC.BAND_N).map(function (m) { return { t: m.t, spot: m.spot, atm: m.atm, ce: m.ce, pe: m.pe, straddle: m.straddle }; }); }); })).then(function (all) {
      var f = function (v, d) { return v == null ? '-' : v.toFixed(d); }, lines = [5, 15].map(function (w) {
        var r = MOOD.cePeEval(all, w, h, 0.5);
        return w + '-min window: ' + r.n + ' signals, hit ' + (r.hit == null ? '-' : Math.round(r.hit * 100) + '%') + ', edge ' + (r.edge == null ? '-' : MOOD.signed(r.edge) + ' bp') + ', t ' + f(r.t, 1) + ', corr ' + f(r.corr, 2) + ' on ' + r.samples + ' spaced minutes, mean residual ' + f(r.z, 2) + '% of the straddle';
      });
      var pl = [5, 15].map(function (w) {
        var r = MOOD.cePctEval(all, w, h, 2);
        return w + '-min window: ' + r.n + ' signals, hit ' + (r.hit == null ? '-' : Math.round(r.hit * 100) + '%') + ', edge ' + (r.edge == null ? '-' : MOOD.signed(r.edge) + ' bp') + ', t ' + f(r.t, 1) + ', avg move after ' + f(r.absMove, 1) + ' bp, mean divergence ' + f(r.d, 2) + '%';
      });
      var pct = '\n\nATM call % + put % divergence (watch only; the call\'s % price change plus the put\'s % price change; they should cancel, a signal is a sum of 2% or more, positive = both dearer, negative = both cheaper):\n' + pl.join('\n');
      return 'ATM call vs put residual (watch only; the call change minus the put change minus the spot move, as a share of the straddle; signal at 0.5%; ' + days.length + ' recorded days ' + days[0] + ' to ' + days[days.length - 1] + '; a hit rate under 50% with a negative edge means it points the wrong way):\n' + lines.join('\n') + pct;
    }).catch(function () { return ''; });
  }
  function arBandRows(u, day) {
    return DB.range('atmsec', 'band:' + u + ':' + day + ':', 'band:' + u + ':' + day + ':~').then(function (recs) {
      return (recs || []).reduce(function (all, r) { return all.concat(arUnpackW(r.rows, r.w)); }, []).sort(function (a, b) { return a[0] - b[0]; });
    });
  }
  function arFlush() {
    Object.keys(S.arec).forEach(function (u) {
      var st = S.arec[u];
      if (!st.rec) return;
      arBandFlush(u, st);
      var rows = st.rec.drain(), by = {};
      if (!rows.length) return;
      rows.forEach(function (r) { (by[ATMREC.chunkKey(u, r[0])] = by[ATMREC.chunkKey(u, r[0])] || []).push(r); });
      st.saving = st.saving.then(function () {   // one save at a time per underlying, so chunks never overwrite each other
        return Promise.all(Object.keys(by).map(function (key) {
          return DB.get('atmsec', key).then(function (rec) {
            var merged = ATMREC.merge(ATMREC.unpack(rec && rec.rows, rec && rec.w || 16), by[key]), day = ATMREC.dayOf(by[key][0][0]);
            return DB.put('atmsec', { k: key, u: u, day: day, rows: ATMREC.pack(merged), n: merged.length, w: ATMREC.FIELDS.length });
          });
        })).then(function () {
          st.saved += rows.length; st.lastSave = Date.now();
          var days = arDays(), d = ATMREC.dayOf(rows[0][0]);
          if ((days[u] = days[u] || []).indexOf(d) < 0) { days[u].push(d); days[u].sort(); LS.setItem('cd_atmrec_days', JSON.stringify(days)); }
        });
      }).catch(function (e) { log('Recorder ' + u + ': ' + e.message); });
    });
  }
  function arRows(u, day) {
    return DB.range('atmsec', u + ':' + day + ':', u + ':' + day + ':~').then(function (recs) {
      return (recs || []).reduce(function (all, r) { return all.concat(ATMREC.unpack(r.rows, r.w || 16)); }, []).sort(function (a, b) { return a[0] - b[0]; });
    });
  }
  /* Pine: request.security("REC:BANKNIFTY_CE", timeframe.period, close) reads the recorded seconds as bars at the chart's
     interval. Saved days load once (null meanwhile, so the script runs again when they arrive); today's live seconds join them. */
  function arPineBars(p, times) {
    var days = (arDays()[p.u] || []).filter(function (d) { return d >= ATMREC.dayOf(times[0]); }), live = S.arecLive[p.u] || [];
    if (!days.length && !live.length) return false;
    var key = days.join(','), c = S.arecPine[p.u];
    if (!c || c.key !== key) {
      c = S.arecPine[p.u] = { key: key, rows: null };
      Promise.all(days.map(function (d) { return arRows(p.u, d); })).then(function (lists) {
        c.rows = [].concat.apply([], lists).sort(function (a, b) { return a[0] - b[0]; });
        if (S.chart) scheduleIndicators();
      }).catch(function (e) { log('Recorder data for Pine: ' + e.message); c.rows = []; });
    }
    if (!c.rows) return null;
    var lastSaved = c.rows.length ? c.rows[c.rows.length - 1][0] : -Infinity, rows = c.rows.concat(live.filter(function (r) { return r[0] > lastSaved; }));
    var b = ATMREC.bars(rows, p.s, times);
    return b.length ? b : null;
  }
  function arExport(u, day) {
    arFlush();
    setTimeout(function () {
      arRows(u, day).then(function (rows) {
        if (!rows.length) { flash('No recorded seconds for ' + u + ' on ' + day + '.'); return; }
        saveCsv('REC-' + u + '-' + day + '-1s.csv', ATMREC.toCsv(rows));
      }).catch(function (e) { flash('Export failed: ' + e.message); });
    }, 300);
  }
  function arBandExport(u, day) {
    arFlush();
    setTimeout(function () {
      arBandRows(u, day).then(function (rows) {
        if (!rows.length) { flash('No strike band recorded for ' + u + ' on ' + day + '.'); return; }
        saveCsv('BAND-' + u + '-' + day + '.csv', ATMREC.bandCsv(rows, ATMREC.BAND_N));
      }).catch(function (e) { flash('Export failed: ' + e.message); });
    }, 300);
  }
  /* Export all: every recorded day of every underlying, the 1-second rows and the strike band, as CSVs in one ZIP. */
  function arExportAll() {
    arFlush();
    var days = arDays(), jobs = [];
    ATMREC.UNDERLYINGS.forEach(function (U) { (days[U.u] || []).forEach(function (d) { jobs.push([U.u, d]); }); });
    if (!jobs.length) { flash('Nothing recorded yet.'); return; }
    flash('Packing ' + jobs.length + ' recorded days…');
    setTimeout(function () {
      var files = [], chain = Promise.resolve();
      jobs.forEach(function (j, n) {
        chain = chain.then(function () {
          return arRows(j[0], j[1]).then(function (rows) {
            if (rows.length) files.push({ name: 'REC-' + j[0] + '-' + j[1] + '-1s.csv', text: ATMREC.toCsv(rows) });
            return arBandRows(j[0], j[1]);
          }).then(function (rows) {
            if (rows && rows.length) files.push({ name: 'BAND-' + j[0] + '-' + j[1] + '.csv', text: ATMREC.bandCsv(rows, ATMREC.BAND_N) });
            if (n % 5 === 4) flash('Reading ' + (n + 1) + ' of ' + jobs.length + ' days…');
          });
        });
      });
      chain.then(function () {
        if (!files.length) { flash('No recorded data found.'); return null; }
        return ZIPW.make(files, { onProgress: function (i, t) { if (i % 10 === 0) flash('Compressing ' + i + ' of ' + t + ' files…'); } }).then(function (zip) {
          saveBin('REC-ALL-' + today() + '.zip', zip, files.length + ' files');
        });
      }).catch(function (e) { flash('Export failed: ' + e.message); log('Export all: ' + e.message); });
    }, 300);
  }
  function saveBin(name, u8, what) {   // binary files go to Android as base64 pieces (cdchunkb), each decoding on its own
    S.exportName = name;
    log('Exporting ' + name + ' (' + (what ? what + ', ' : '') + Math.max(1, Math.round(u8.length / 1024)) + ' KB)');
    try {
      window.prompt('cdstart', '');
      ZIPW.b64Chunks(u8, 60000).forEach(function (c) { window.prompt('cdchunkb', c); });
      window.prompt('cdsave:' + name, '');
    } catch (e) { flash('Export failed: ' + e.message); log('Export failed: ' + e.message); }
  }
  function arStatus(U) {
    var cfg = arCfg(), st = S.arec[U.u], open = st && st.rec && CD.isOpen(sessionExch(U.exch), Date.now()), l = st && st.last;
    if (!cfg[U.u]) return 'Off';
    if (!st) return 'Waiting for the contract list';
    if (st.missing) return 'Cannot record: ' + st.missing;
    var pair = st.fix ? 'CE ' + st.fix.ce + ' and PE ' + st.fix.pe + ' (' + st.expiry + ')' : '';
    if (!open) return 'Market closed: waiting for the session' + (pair ? '. Today: ' + pair : '');
    if (!st.fix) return 'Waiting for the first price';
    var b = st.band, band = arBandOn() ? (b && b.atm ? '. Strike band: ATM ' + b.atm + ' ±' + ATMREC.BAND_N + ' every ' + arBandEvery() + ' s, ' + (b.saved + b.pending.length) + ' rows' : '. Strike band: waiting') : '';
    return 'Recording ' + pair + (l ? ': CE ' + fmt(l[4]) + ', PE ' + fmt(l[11]) : '') + '. Saved ' + st.saved + ' s, last save ' + (st.lastSave ? new Date(st.lastSave + 19800000).toISOString().slice(11, 19) : '—') + band;
  }
  /* ---- recorder health: how much of today's session the band holds and where the holes are, checked every 5 minutes,
     kept per day after the close (cd_arhealth), with the automatic login's last result and the storage used ---- */
  function arSessExch(u) { var U = ATMREC.UNDERLYINGS.filter(function (x) { return x.u === u; })[0]; return U && /MCX/.test(U.exch || U.optExch || '') || /^GOLD/.test(u) ? 'MCX' : 'NSE'; }
  function arSessBounds(u, day) {
    var p = day.split('-').map(Number), ss = CD.session(arSessExch(u), p[0], p[1], p[2]), d0 = Date.parse(day + 'T00:00:00+05:30') / 1000;
    return { open: d0 + ss.openMin * 60, close: d0 + ss.closeMin * 60 };
  }
  function arHealthLog() { try { return JSON.parse(LS.getItem('cd_arhealth') || '{}') || {}; } catch (e) { return {}; } }
  function arHealthOf(u, day) {
    var b = arSessBounds(u, day);
    return arBandRows(u, day).then(function (rows) { return ATMREC.bandHealth(rows, arBandEvery(), b.open, b.close, Math.floor(Date.now() / 1000)); });
  }
  function arHealthCheck() {
    if (!arBandOn()) return Promise.resolve();
    arFlush();
    var d = today(), cfg = arCfg(), nowS = Math.floor(Date.now() / 1000);
    S.arHealth = S.arHealth || {};
    return new Promise(function (ok) { setTimeout(ok, 300); }).then(function () {
      return Promise.all(ATMREC.UNDERLYINGS.filter(function (U) { return cfg[U.u]; }).map(function (U) {
        var b = arSessBounds(U.u, d);
        if (nowS < b.open || CD.istParts(Date.now()).dow % 6 === 0) return null;
        return arHealthOf(U.u, d).then(function (h) {
          S.arHealth[U.u] = h.text + (h.gaps.length ? ' (' + h.gaps.slice(-3).map(function (g) { return g.from + '–' + g.to; }).join(', ') + ')' : '');
          if (nowS >= b.close + 300) {   // the day is over: keep its verdict
            var hl = arHealthLog(); hl[U.u] = hl[U.u] || {};
            if (!hl[U.u][d]) { hl[U.u][d] = S.arHealth[U.u]; log('Recorder health ' + U.u + ' ' + d + ': ' + S.arHealth[U.u]); }
            Object.keys(hl[U.u]).sort().slice(0, -60).forEach(function (k) { delete hl[U.u][k]; });
            LS.setItem('cd_arhealth', JSON.stringify(hl));
          }
        });
      }));
    }).then(function () {
      return navigator.storage && navigator.storage.estimate ? navigator.storage.estimate().then(function (e) { S.arStore = e && e.usage; }, function () {}) : null;
    }).catch(function (e) { log('Recorder health: ' + e.message); });
  }
  setInterval(arHealthCheck, 300000);
  function autoLoginLast() { try { return JSON.parse(LS.getItem('cd_autologin_last') || 'null'); } catch (e) { return null; } }
  function arHealthHtml() {
    var al = autoLoginLast(), mb = S.arStore ? (S.arStore / 1048576).toFixed(0) + ' MB used by the app\'s data' : '';
    return '<p class="note"><b>Health.</b> ' + esc((al ? 'Last automatic login ' + new Date(al.at + 19800000).toISOString().slice(0, 16).replace('T', ' ') + ': ' + (al.ok ? 'worked' : 'failed (' + al.msg + ')') : 'No automatic login yet') +
      (mb ? '. ' + mb : '') + '.') + ' <button type="button" id="arHealthBtn">Check now</button></p>';
  }
  function arRender() {
    var box = $('atmRecBox');
    if (box) {
      var cfg = arCfg(), days = arDays(), steps = arSteps();
      box.innerHTML = ATMREC.UNDERLYINGS.map(function (U) {
        var dl = (days[U.u] || []).slice().reverse();
        return '<div class="arrow"><label class="check"><input type="checkbox" data-arec="' + U.u + '"' + (cfg[U.u] ? ' checked' : '') + '><span><b>' + esc(U.label) + '</b></span></label>' +
          '<p class="note">' + esc(arStatus(U)) + '</p>' + (S.arHealth && S.arHealth[U.u] ? '<p class="note" data-arhealth="' + U.u + '">Band today: ' + esc(S.arHealth[U.u]) + '</p>' : '') + (dl.length ? '<div class="arx"><select data-arday="' + U.u + '">' + dl.map(function (d) { return '<option>' + d + '</option>'; }).join('') + '</select>' +
          '<button type="button" data-arexp="' + U.u + '">Export CSV</button><button type="button" data-arband="' + U.u + '">Band CSV</button></div>' : '') + '</div>';
      }).join('') + '<div class="grid" style="margin:8px 0"><button type="button" id="arExportAll">Export all (one ZIP: every day, 1-second and band CSVs)</button></div>' + arHealthHtml() + '<label for="arSteps">Strikes in the money (chosen at the session start, kept all session)</label><select id="arSteps">' +
        [0, 1, 2, 3, 4, 5].map(function (n) { return '<option value="' + n + '"' + (n === steps ? ' selected' : '') + '>' + (n ? n + ' in the money' : 'At the money') + '</option>'; }).join('') + '</select>' +
        '<p class="note">A change applies from the next session; today keeps its strikes.</p>' +
        '<label class="check"><input type="checkbox" id="arBandOn"' + (arBandOn() ? ' checked' : '') + '><span>Also record the strike band: ATM ±' + ATMREC.BAND_N + ' calls and puts (price, bid, ask, OI, volume), with the future</span></label>' +
        '<label for="arBandEvery">Band sample every</label><select id="arBandEvery">' + [5, 10, 15, 30, 60].map(function (v) { return '<option value="' + v + '"' + (v === arBandEvery() ? ' selected' : '') + '>' + v + ' seconds</option>'; }).join('') + '</select>' +
        '<p class="note">About 1.5 MB a day for an index and 3.5 MB for gold at 15 seconds. The band is what lets the option-side mood inputs (band OI, PCR, straddle) be tested later.</p>' +
        '<label for="arKeep">Keep recorded days</label><input id="arKeep" inputmode="numeric" value="' + arKeep() + '">' +
        '<p class="note">In Pine scripts: request.security("REC:BANKNIFTY_CE", timeframe.period, close). Series: CE, PE, CEIV, PEIV, CEOI, PEOI, SPOT, FUT; underlyings NIFTY, BANKNIFTY, SENSEX, GOLD.</p>';
    }
    var bar = $('recBar');
    if (bar) {
      var cf = arCfg();
      bar.innerHTML = '<span class="rlab">REC</span>' + ATMREC.UNDERLYINGS.map(function (U) {
        var st = S.arec[U.u], live = cf[U.u] && st && st.fix && st.rec && CD.isOpen(sessionExch(U.exch), Date.now());
        return '<button type="button" class="rchip' + (cf[U.u] ? ' on' : '') + (live ? ' live' : '') + '" data-recq="' + U.u + '" aria-pressed="' + !!cf[U.u] + '">' + esc(U.label) + '</button>';
      }).join('');
    }
  }
  function arToggle(u, on) { arFlush(); var cf = arCfg(); cf[u] = on; LS.setItem('cd_atmrec', JSON.stringify(cf)); arSetup(); arRender(); }
  window.__cdAtmRec = { state: function () { var o = {}; Object.keys(S.arec).forEach(function (u) { var st = S.arec[u]; o[u] = st.rec ? { fix: st.fix, ce: st.ce && st.ce.symbol, pe: st.pe && st.pe.symbol, saved: st.saved, last: st.last } : { missing: st.missing }; }); return o; },
    flush: arFlush, rows: arRows, tick: arSecond, bandRows: arBandRows, health: function () { return arHealthCheck().then(function () { return S.arHealth || {}; }); },
    preview: function (u) { return MOOD.bandPreview(S.bandHist && S.bandHist[u], Date.now(), 15); },
    band: function (u) { var st = S.arec[u]; return st && st.band ? { atm: st.band.atm, ks: st.band.ks, subs: st.band.subs.length, last: st.band.last, pending: st.band.pending.length } : null; } };   // for the app's own tests
  setInterval(arSecond, 1000);
  setInterval(arFlush, 10000);
  setInterval(function () { var b = $('atmRecBox'), r = $('recBar'); if ((b && b.offsetParent && !b.contains(document.activeElement)) || (r && r.offsetParent)) arRender(); }, 2000);
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { arFlush(); flushSaves(); if (S.moodFlow) moodMemSave(); return; }
    try { wsWatchdog(Date.now()); gate(); } catch (e) { /* ignore */ }
    requestAnimationFrame(function () {
      feedStatus(); acctFundsShow();
      if (S.view === 'mainView') { S.wmAt = 0; S.mbAt = 0; renderWatch(); }
      else if (S.view === 'chartView' && S.chart) {
        var c = S.chart;
        if (c.api && c.m1.length && !c.replay && !c.ticks) appendBars(c, barsFor(c), true);
        renderChartHeader(); renderStrip(); depthRender(); scheduleIndicators(false);
      }
    });
  });
  window.addEventListener('pagehide', arFlush);

  setInterval(cartGroupsCheck, 1000);
  setInterval(chartExtras, 1000);
  function cartExecute() {
    var cart = cartLoad(), su = stratUnderlying(S.chart), X = sctx();
    if (!cart.length) return;
    if (CHAIN.expiredLegs(cart, X.day).length) { S.cartMsg = 'Remove the expired legs first'; renderSheet(); return; }
    for (var li = 0; li < cart.length; li++) {
      var lw = CHAIN.levelCheck(cart[li].side, cart[li].type === 'LIMIT' ? cart[li].price : cartPrice(cart[li]), cart[li].sl, cart[li].tp);
      if (lw) { S.cartMsg = 'Leg ' + (li + 1) + ': ' + lw; renderSheet(); return; }
    }
    var a = X.A, tag = 'c' + X.now, n0 = a.trades.length, ctx = X.quotes(), name = cart[0].inst.name, und = cartUnd(cart, su), cx = cartExitLoad();
    if (und > 0) ctx.__und[name] = und;
    var res = CHAIN.execute(CHAIN.executionOrder(cart), function (l) {
      var o = PAPER.place(a, { key: l.key, inst: l.inst, side: l.side, qty: l.lots * (l.inst.lot || 1), type: l.type, price: l.type === 'LIMIT' ? l.price : 0, sl: l.sl || 0, tp: l.tp || 0,
        product: (S.strat && S.strat.product) || 'MIS', tag: tag },
        X.quote(l.key, l.inst), X.now, ctx);
      return { ok: o.status !== 'REJECTED', reason: o.reason };
    });
    if (res.placed.length) {
      a.strategies = a.strategies || [];
      a.strategies.push({ id: tag, name: 'Cart ' + name, keys: res.placed.map(function (l) { return l.key; }), at: X.now, target: cx.target || 0, stop: cx.stop || 0, und: und || 0 });
      if (!res.rejected) LS.removeItem('cd_cartexit');
      var fills = a.trades.slice(n0);
      if (X.replay) fills.forEach(announceReplayFill);
      else if (fills.length) fireAlert('Paper cart ' + name, fills.map(function (t) { return t.side + ' ' + t.qty + ' ' + t.symbol + ' at ' + fmt(t.price); }).join('; '));
    }
    cartSave(cart.filter(function (l) { return res.placed.indexOf(l) < 0; }));
    var rj = res.rejected;
    S.cartMsg = rj ? 'Leg ' + rj.leg.side + ' ' + rj.leg.inst.strike + ' ' + rj.leg.inst.opt + ' refused: ' + rj.reason + '. ' + res.placed.length + ' leg' + (res.placed.length === 1 ? '' : 's') + ' placed; the rest were not.' : '';
    log('Paper cart ' + name + ': ' + res.placed.length + ' of ' + cart.length + ' legs placed' + (rj ? ' (' + rj.reason + ')' : ''));
    if (!rj) flash('Cart executed: ' + res.placed.length + ' legs placed');
    X.done(); renderSheet(); if (!X.replay) syncSubscriptions();
  }
  var CHAIN_FIELDS = ['price', 'chg', 'oi', 'oichg', 'vol', 'iv', 'delta'];
  var CHAIN_LABELS = { price: 'Price', chg: 'Chg', oi: 'OI', oichg: 'OI chg', vol: 'Vol', iv: 'IV', delta: 'Delta' };
  function chainOptions(su, exp) { return S.insts.filter(function (i) { return i.kind === 'OPTION' && i.name === su.name && i.exch === su.ox && i.expiry === exp; }); }
  function chainGreeks(o, px) {
    var c = S.chain, su = c && c.su, rp = S.chart && S.chart.replay, now = rp ? sctx().now : Date.now(), tOpt = CD.yearsToExpiry(now, o.expiry, o.exch);
    if (!su || !(tOpt > 0)) return { iv: null, delta: null };
    var fut = !rp && S.chart && S.chart.relInfo && S.chart.relInfo.fut, ft = fut ? S.ticks[keyOf(fut)] : null;
    var F = ft && ft.ltp > 0 ? CHAIN.forward(su.und, ft.ltp, tOpt, CD.yearsToExpiry(now, fut.expiry, fut.exch)) : su.und;
    var iv = CHAIN.impliedVol(px, F, o.strike, tOpt, o.opt);
    return { iv: iv, delta: iv ? CHAIN.black76(F, o.strike, tOpt, iv, o.opt).delta : null };
  }
  function chainVals(o) {
    var v = { price: null, chg: null, oi: null, oichg: null, vol: null, iv: null, delta: null };
    if (S.chart && S.chart.replay) {
      var r = rpChainTick(S.chart, o);
      if (!r || !(r.ltp > 0)) return v;
      var rg = chainGreeks(o, r.ltp);
      v.price = r.ltp; v.chg = r.open > 0 ? r.ltp - r.open : null; v.oi = r.oi; v.vol = r.vol || null; v.oichg = r.oi != null && r.oi0 != null ? r.oi - r.oi0 : null; v.iv = rg.iv; v.delta = rg.delta;
      return v;
    }
    var t = S.ticks[keyOf(o)];
    if (!t || !(t.ltp > 0)) return v;
    var g = chainGreeks(o, t.ltp);
    v.price = t.ltp; v.chg = t.prevClose > 0 ? t.ltp - t.prevClose : null; v.oi = t.oi || null; v.vol = t.dayVolume || null;
    v.oichg = t.oiChgPct != null ? CHAIN.oiChange(t.oi, t.oiChgPct) : null; v.iv = g.iv; v.delta = g.delta;
    return v;
  }
  function compactNum(x) { return x >= 1e7 ? (x / 1e7).toFixed(2) + 'Cr' : x >= 1e5 ? (x / 1e5).toFixed(2) + 'L' : x >= 1e3 ? (x / 1e3).toFixed(1) + 'K' : String(Math.round(x)); }
  function chainFmt(f, x) {
    if (x == null || !isFinite(x)) return '—';
    if (f === 'price') return fmt(x);
    if (f === 'chg') return (x >= 0 ? '+' : '−') + fmt(Math.abs(x));
    if (f === 'oi' || f === 'vol') return compactNum(x);
    if (f === 'oichg') return (x >= 0 ? '+' : '−') + compactNum(Math.abs(x));
    if (f === 'iv') return (x * 100).toFixed(1) + '%';
    return x.toFixed(2);
  }
  function chainCells(o, left) {
    var fs = left ? CHAIN_FIELDS.slice().reverse() : CHAIN_FIELDS;
    if (!o) return fs.map(function () { return '<td></td>'; }).join('');
    var k = keyOf(o), v = chainVals(o);
    return fs.map(function (f) { var cl = chainCls(o, f, v); return '<td data-ck="' + k + ':' + f + '"' + (f === 'price' ? ' data-cbuy="' + k + '"' : '') + (cl ? ' class="' + cl + '"' : '') + '>' + chainFmt(f, v[f]) + '</td>'; }).join('');
  }
  /* Colours: in-the-money tint, green or red change and OI change, the highest call and put OI outlined. */
  function chainCls(o, f, v) {
    var c = S.chain, cl = [];
    if (f === 'price') cl.push('cbuy');
    if (c && CHAIN.itm(o.strike, c.su.und, o.opt)) cl.push('itm');
    if ((f === 'chg' || f === 'oichg') && v[f] != null && isFinite(v[f]) && v[f] !== 0) cl.push(v[f] > 0 ? 'up' : 'down');
    if (f === 'oi' && c && c.maxOi && c.maxOi[o.opt === 'CE' ? 'ce' : 'pe'] === o.strike) cl.push('maxoi');
    return cl.join(' ');
  }
  /* PCR, max pain and total OI over every strike of the expiry, with the max-pain strike marked in the table. */
  function chainOiOf(o) { if (!o) return 0; if (S.chart && S.chart.replay) { var r = rpChainTick(S.chart, o); return r && r.oi ? r.oi : 0; } var t = S.ticks[keyOf(o)]; return t ? t.oi || 0 : 0; }
  function chainSummary() {
    var el = $('chainSum'); if (!el || !S.chain) return;
    var oiOf = chainOiOf;
    var chgOf = function (o) { if (S.chart && S.chart.replay) { var v2 = o ? chainVals(o) : null; return v2 ? v2.oichg : null; } var t = o && S.ticks[keyOf(o)]; return t && t.oiChgPct != null ? CHAIN.oiChange(t.oi, t.oiChgPct) : null; };
    var p = CHAIN.pcr(S.chain.rows, oiOf), mp = CHAIN.maxPain(S.chain.rows, oiOf), cc = 0, pc = 0, have = false;
    S.chain.rows.forEach(function (r) { var a = chgOf(r.ce), b = chgOf(r.pe); if (a != null) { cc += a; have = true; } if (b != null) { pc += b; have = true; } });
    var sg = function (x) { return (x >= 0 ? '+' : '−') + compactNum(Math.abs(x)); };
    el.innerHTML = p.ce + p.pe > 0 ? '<b>PCR ' + (p.pcr != null ? p.pcr.toFixed(2) : '—') + '</b> · <b>Max pain ' + (mp ? fmtInt(mp.strike) : '—') + '</b> · Call OI ' + compactNum(p.ce) + ' · Put OI ' + compactNum(p.pe) +
      (have ? ' · OI change: calls <span class="' + (cc >= 0 ? 'up' : 'down') + '">' + sg(cc) + '</span>, puts <span class="' + (pc >= 0 ? 'up' : 'down') + '">' + sg(pc) + '</span>' : '') : 'PCR and max pain appear once open interest has loaded.';
    var mpS = mp ? String(mp.strike) : null;
    Array.prototype.forEach.call(document.querySelectorAll('#chainWrap tr[data-crow]'), function (tr) { tr.classList.toggle('mp', tr.getAttribute('data-crow') === mpS); });
  }
  function chainMaxOi() { return CHAIN.maxOi(S.chain.rows, chainOiOf); }
  function chainHtml(su, ST) {
    var exp = su.expiries[ST.exp] || su.expiries[0], rows = CHAIN.rows(chainOptions(su, exp)), by = {};
    if (su.replay && rows.length) {   // in replay: 8 strikes each side of the money (each contract's day loads on its own)
      var ai = rows.reduce(function (bi, r, i) { return Math.abs(r.strike - su.und) < Math.abs(rows[bi].strike - su.und) ? i : bi; }, 0);
      rows = rows.slice(Math.max(0, ai - 8), ai + 9);
    }
    rows.forEach(function (r) { [r.ce, r.pe].forEach(function (o) { if (o) by[keyOf(o)] = o; }); });
    S.chain = { su: su, exp: exp, rows: rows, scrolled: false }; S.chainByKey = by; S.chain.maxOi = chainMaxOi();
    var sel = '<div class="srow"><select id="stExp" aria-label="Expiry">' + su.expiries.map(function (e, i) { return '<option value="' + i + '"' + (String(i) === String(ST.exp) ? ' selected' : '') + '>Expiry ' + e + '</option>'; }).join('') + '</select></div>';
    if (!rows.length) return sel + '<p class="note">No option contracts for this expiry.</p>';
    var atm = rows.reduce(function (x, y) { return Math.abs(y.strike - su.und) < Math.abs(x.strike - su.und) ? y : x; }).strike;
    var th = function (f) { return '<th>' + CHAIN_LABELS[f] + '</th>'; };
    return sel + '<p class="note">' + esc(su.name) + ' at ' + fmt(su.und) + (su.replay ? '. <b>Replay ' + new Date(sctx().now - 59000 + 19800000).toISOString().slice(0, 16).replace('T', ' ') + '</b>: that day\'s prices and OI at the replayed minute (change from the day\'s open), 8 strikes each side; they fill in as each contract loads.' : '. Calls on the left, puts on the right; tap a price to add it to the cart.') + '</p><p class="chainsum" id="chainSum"></p><div id="cartFormBox"></div>' +
      '<div class="chainwrap" id="chainWrap"><table class="chain"><thead><tr>' + CHAIN_FIELDS.slice().reverse().map(th).join('') + '<th class="ck">Strike</th>' + CHAIN_FIELDS.map(th).join('') + '</tr></thead><tbody>' +
      rows.map(function (r) { return '<tr data-crow="' + r.strike + '"' + (r.strike === atm ? ' class="atm"' : '') + '>' + chainCells(r.ce, true) + '<td class="ck">' + r.strike + '</td>' + chainCells(r.pe, false) + '</tr>'; }).join('') +
      '</tbody></table></div>';
  }
  function chainAfterRender() {
    var wrap = $('chainWrap');
    if (!wrap || !S.chain) return;
    var atmRow = wrap.querySelector('tr.atm'), ck = atmRow && atmRow.querySelector('td.ck');
    if (atmRow && !S.chain.scrolled) {
      wrap.scrollTop = Math.max(0, atmRow.offsetTop - wrap.clientHeight / 2);
      if (ck) wrap.scrollLeft = Math.max(0, ck.offsetLeft - wrap.clientWidth / 2 + ck.offsetWidth / 2);
      S.chain.scrolled = true;
    }
    if (S.chart && S.chart.replay) { chainPaintAll(); chainSummary(); rpChainLoad(S.chart); return; }   // replay data loads per contract; nothing to stream
    wrap.onscroll = function () { chainWindow(); };
    chainWindow();
    chainSummary();
    var missing = Object.keys(S.chainByKey || {}).filter(function (k) { return !S.ticks[k]; }).map(function (k) { return S.chainByKey[k]; });
    if (missing.length) quoteSnapshot(missing).then(function () { chainPaintAll(); chainSummary(); });
  }
  /* Live subscriptions follow the rows on screen, plus ten either side. */
  function chainWindow() {
    var wrap = $('chainWrap');
    if (!wrap || !S.chain) return;
    var trs = wrap.querySelectorAll('tbody tr'), n = trs.length;
    if (!n) return;
    var h = trs[0].offsetHeight || 28, top = Math.max(0, wrap.scrollTop - (trs[0].offsetTop || 0));
    var first = Math.min(n - 1, Math.floor(top / h)), last = Math.min(n - 1, Math.ceil((top + (wrap.clientHeight || 600)) / h));
    var w = CHAIN.liveWindow(n, first, last, 10), live = [];
    S.chain.rows.slice(w[0], w[1] + 1).forEach(function (r) { if (r.ce) live.push(r.ce); if (r.pe) live.push(r.pe); });
    var key = live.map(keyOf).join();
    if (key !== S.chainLiveKey) { S.chainLiveKey = key; S.chainLive = live; syncSubscriptions(); }
  }
  function chainStop() {
    S.chain = null; S.chainByKey = null;
    if (S.chainLive && S.chainLive.length) { S.chainLive = []; S.chainLiveKey = ''; syncSubscriptions(); }
  }
  var chainDirty = {}, chainPaintT = null;
  function chainPaintSoon(k) {
    chainDirty[k] = 1;
    if (!chainPaintT) chainPaintT = setTimeout(function () {
      chainPaintT = null;
      var ks = Object.keys(chainDirty), mo = S.chain ? chainMaxOi() : null;
      chainDirty = {};
      if (mo && JSON.stringify(mo) !== JSON.stringify(S.chain.maxOi)) { S.chain.maxOi = mo; chainPaintAll(); } else ks.forEach(chainPaintKey);   // the outline moves with the highest OI
      chainSummary();
    }, 250);
  }
  function chainPaintKey(k) {
    var o = S.chainByKey && S.chainByKey[k];
    if (!o) return;
    var v = chainVals(o);
    CHAIN_FIELDS.forEach(function (f) { var el = document.querySelector('[data-ck="' + k + ':' + f + '"]'); if (el) { el.textContent = chainFmt(f, v[f]); el.className = chainCls(o, f, v); } });
  }
  function chainPaintAll() { Object.keys(S.chainByKey || {}).forEach(chainPaintKey); }
  window.__cdChain = {   // for the app's own tests
    rows: function () { var c = S.chain; return c ? { rows: c.rows.length, strikes: CD.strikesFor(S.insts, c.su.name, c.su.ox, c.exp).length, exp: c.exp } : null; },
    live: function () { return S.sheet === 'strat' && S.strat && S.strat.tab === 'chain' ? (S.chainLive || []).length : 0; },
    forget: function (k) { delete S.ticks[k]; chainPaintKey(k); },
    snapshot: function (n) { var l = []; while (l.length < n && S.insts.length) l = l.concat(S.insts); return quoteSnapshot(l.slice(0, n)); }
  };
  function payoffSvg(pl, und) {
    var lo = und * 0.94, hi = und * 1.06, n = 60, xs = [], vs = [];
    for (var i = 0; i <= n; i++) {
      var S2 = lo + (hi - lo) * i / n, v = 0;
      pl.forEach(function (l) { v += l.qty * ((l.type === 'CE' ? Math.max(S2 - l.strike, 0) : Math.max(l.strike - S2, 0)) - l.price); });
      xs.push(S2); vs.push(v);
    }
    var mn = Math.min.apply(null, vs.concat([0])), mx = Math.max.apply(null, vs.concat([0])), sy = function (v) { return 82 - (v - mn) / ((mx - mn) || 1) * 74; };
    var pts = vs.map(function (v, j) { return (j * 300 / n).toFixed(1) + ',' + sy(v).toFixed(1); }).join(' '), xu = ((und - lo) / (hi - lo) * 300).toFixed(1);
    return '<svg viewBox="0 0 300 90" width="100%" height="90" role="img" aria-label="Payoff at expiry"><line x1="0" x2="300" y1="' + sy(0).toFixed(1) + '" y2="' + sy(0).toFixed(1) + '" stroke="#787B86" stroke-dasharray="3 3"/>' +
      '<line x1="' + xu + '" x2="' + xu + '" y1="4" y2="86" stroke="#2A2E39"/><polyline fill="none" stroke="#F2A93B" stroke-width="2" points="' + pts + '"/></svg>';
  }
  function placeStrategy() {
    var c = S.chart, su = stratUnderlying(c), bs = su && stratBuild(su), X = sctx(c);
    if (!bs || bs.error || bs.waiting) { flash(bs && bs.error ? bs.error : X.replay ? 'Loading that day\'s option prices' : 'Waiting for live prices on every leg'); return; }
    closeSheet();
    var a = X.A, tag = 's' + X.now, done = [], n0 = a.trades.length, ctx = X.quotes();
    ctx.__und[su.name] = su.und;
    for (var i = 0; i < bs.legs.length; i++) {   // hedges first, as listed
      var l = bs.legs[i], o = PAPER.place(a, { key: l.key, inst: instLite(l.inst), side: l.side, qty: l.ratio * bs.qty1, type: 'MARKET', product: S.strat.product, tag: tag }, X.quote(l.key, l.inst), X.now, ctx);
      if (o.status === 'REJECTED') { flash('Leg ' + (i + 1) + ' rejected: ' + o.reason + (done.length ? '. Earlier legs are open; exit them from the ' + (X.replay ? 'replay bar' : 'Paper screen') + '.' : '')); break; }
      done.push(l.key);
    }
    if (done.length) {
      a.strategies = a.strategies || [];
      a.strategies.push({ id: tag, name: bs.name + ' ' + su.name + ' ' + bs.exp, keys: done, at: X.now, und: su.und || 0 });
      var fills = a.trades.slice(n0);
      if (X.replay) fills.forEach(announceReplayFill);
      else fireAlert('Paper ' + bs.name + ' ' + su.name, fills.map(function (t) { return t.side + ' ' + t.qty + ' ' + t.symbol + ' at ' + fmt(t.price); }).join('; '));
    }
    log((X.replay ? 'Replay' : 'Paper') + ' strategy ' + bs.name + ': ' + done.length + ' of ' + bs.legs.length + ' legs placed');
    X.done();
  }

  /* ---------- trades on the chart: lines for the position, entries, stop-losses and targets; drag to move, tap for actions ---------- */
  var LINE_NAMES_T = { rpos: 'Position', ropos: 'Position', rord: 'Order', rsl: 'Stop-loss order', rtp: 'Target', rssl: 'Spot stop-loss', rstp: 'Spot target', pos: 'Position', entry: 'Entry', psl: 'Stop-loss', ptp: 'Target', sl: 'Stop-loss', tp: 'Target', opos: 'Position', ssl: 'Spot stop-loss', stp: 'Spot target' };
  function tradeAcct(c) { return c && c.replay && S.rp ? S.rp.acct : S.paper; }
  function tradeQuote(c) { return c.replay ? replayQuote(c, c.inst) : paperQuote(c.key, c.inst.exch); }
  function tradeLineSpecs(c, A) {
    var out = [], k = c.key, p = A.pos[k], q = tradeQuote(c), ltp = q ? q.ltp : null;
    var rpl = !!(c.replay && S.rp && A === S.rp.acct);
    if (((!c.replay && A === S.paper) || rpl) && c.inst && c.inst.name) {   // option and future positions on this underlying, on its spot chart (also in replay)
      var X = sctx(c), u = rpl ? rpSpotInst(c, c.inst.name, c.inst.exch, X.day) : spotInst(c.inst.name, c.inst.exch === 'MCX' ? 'MCX' : 'NFO'), qsp = X.quotes();
      var spot = u && keyOf(u) === k ? (rpl ? (q ? q.ltp : 0) : (S.ticks[k] && S.ticks[k].ltp) || 0) : 0;
      if (spot) spotPositions(A, c.inst.name).forEach(function (op) {
        if (op.key === k) return;
        var oq = qsp[op.key], oltp = oq ? oq.ltp : op.avg, pnl = (oltp - op.avg) * op.qty, nm = shortSym(op.inst), side = (op.qty > 0 ? 'Long ' : 'Short ') + Math.abs(op.qty);
        if (!op.undAt) op.undAt = spot;   // positions from before 9.7: drawn from where spot is now
        out.push({ kind: 'opos', key: op.key, price: op.undAt, color: '#AB47BC', title: nm + ' ' + side + ' · P&L ' + signedAmt(pnl) });
        [['ssl', op.spotSl, '#EF5350', 'SL'], ['stp', op.spotTp, '#26A69A', 'Target']].forEach(function (x) {
          if (!x[1]) return;
          var e = spotEst(op, x[1], spot, oltp, X.now);
          out.push({ kind: x[0], key: op.key, price: x[1], color: x[2], title: x[3] + ' ' + nm + (e ? ' ≈ ' + signedAmt(e.pnl) : '') });
        });
      });
    }
    if (p && p.qty) out.push({ kind: 'pos', price: p.avg, color: ink(), title: (p.qty > 0 ? 'Long ' : 'Short ') + Math.abs(p.qty) + (ltp != null ? ', P&L ' + signedAmt((ltp - p.avg) * p.qty) : '') });
    A.orders.forEach(function (o) {
      if (o.key !== k || !(o.status === 'OPEN' || o.status === 'TRIGGER')) return;
      var dir = o.side === 'BUY' ? 1 : -1;
      if (o.role) {
        var lvl = o.role === 'sl' ? o.trigger : o.price, pnl = p && p.qty ? (lvl - p.avg) * -dir * o.qty : 0;
        out.push({ kind: o.role, order: o, price: lvl, color: o.role === 'sl' ? '#EF5350' : '#26A69A', title: LINE_NAMES_T[o.role] + ' ' + signedAmt(pnl) });
      } else {
        var ref = o.type === 'LIMIT' || o.type === 'SL' ? o.price : o.trigger;
        if (ref) out.push({ kind: 'entry', order: o, price: ref, color: '#F2A93B', title: o.side + ' ' + o.qty + ' ' + o.type });
        if (o.sl) out.push({ kind: 'psl', order: o, price: o.sl, color: '#EF5350', title: 'Stop-loss' + (ref ? ' ' + signedAmt((o.sl - ref) * dir * o.qty) : '') });
        if (o.tp) out.push({ kind: 'ptp', order: o, price: o.tp, color: '#26A69A', title: 'Target' + (ref ? ' ' + signedAmt((o.tp - ref) * dir * o.qty) : '') });
      }
    });
    return out;
  }
  /* ---- real (Angel One or Kite) positions and open orders on the charts: shown, not dragged ---- */
  function realUnd() { try { return JSON.parse(LS.getItem('cd_real_und') || '{}') || {}; } catch (e) { return {}; } }
  function realUndSet(sym, req, und) {   // where the underlying was when a real order went out from ChartDesk
    var i = req && req.inst, u = und || (i && i.name ? undPrice(i.name, i.exch) : 0);
    if (!sym || !(u > 0)) return;
    var m = realUnd(), d = today();
    Object.keys(m).forEach(function (k) { if (m[k].day !== d) delete m[k]; });
    m[sym] = { und: u, day: d, side: req ? req.side : '' };
    try { LS.setItem('cd_real_und', JSON.stringify(m)); } catch (e) { /* storage full */ }
  }
  function realUndAt(p, c, spot) {
    var rec = realUnd()[p.symbol], side = p.qty > 0 ? 'BUY' : 'SELL';
    if (rec && rec.day === today() && (!rec.side || rec.side === side)) return rec.und;
    var es = LIVE.entrySpot(p.symbol, p.qty, S.live && S.live.orders, c.m1);   // taken outside ChartDesk: the spot candle at its fill
    realUndSet(p.symbol, { side: side }, es || spot);   // or, failing that, where spot is now
    return es || spot;
  }
  /* Levels the app watches for a real position (target on the contract's price; spot stop-loss and target), and the id of its
     stop-loss order at the broker. Kept per account and symbol until the position is closed. */
  function realLvAll() { try { return JSON.parse(LS.getItem('cd_real_lv') || '{}') || {}; } catch (e) { return {}; } }
  function realLv(sym) { return realLvAll()[acctMode() + ':' + sym] || {}; }
  function realLvSet(sym, patch) {
    var m = realLvAll(), k = acctMode() + ':' + sym, v = Object.assign({}, m[k] || {}, patch);
    Object.keys(v).forEach(function (x) { if (v[x] == null || v[x] === 0 || v[x] === false || v[x] === '') delete v[x]; });
    if (Object.keys(v).length) m[k] = v; else delete m[k];
    try { LS.setItem('cd_real_lv', JSON.stringify(m)); } catch (e) { /* storage full */ }
  }
  function realLvPrune() {   // a closed position's levels are dropped (its stop-loss order is the broker's to cancel or keep)
    var L = S.live, m = realLvAll(), pre = acctMode() + ':', open = {}, ch = false;
    if (!L || !L.pos) return;
    L.pos.forEach(function (p) { if (p.qty) open[p.symbol] = 1; });
    Object.keys(m).forEach(function (k) { if (k.indexOf(pre) === 0 && !open[k.slice(pre.length)]) { delete m[k]; ch = true; } });
    if (ch) try { LS.setItem('cd_real_lv', JSON.stringify(m)); } catch (e) { /* storage full */ }
  }
  function realPos(sym) { return ((S.live && S.live.pos) || []).filter(function (p) { return p.symbol === sym && p.qty; })[0] || null; }
  function realLtp(p) { var i = liveInst(p), k = p.appKey || (i && i.token ? keyOf(i) : p.key), t = S.ticks[k]; return t && t.ltp ? t.ltp : p.ltp; }
  function realLineSpecs(c) {
    var L = S.live, out = [];
    if (!L || L.mode !== acctMode() || !c.inst) return out;
    var tag = acctMode() === 'kite' ? 'Kite ' : 'Real ', col = '#29B6F6';
    var u = c.inst.name ? spotInst(c.inst.name, c.inst.exch === 'MCX' ? 'MCX' : 'NFO') : null, isSpot = !!(u && keyOf(u) === c.key);
    var spot = isSpot ? (S.ticks[c.key] && S.ticks[c.key].ltp) || 0 : 0;
    (L.pos || []).forEach(function (p) {
      if (!p.qty) return;
      var i = liveInst(p), k = p.appKey || (i && i.token ? keyOf(i) : p.key), ltp = realLtp(p), pnl = (ltp - p.avg) * p.qty, lv = realLv(p.symbol);
      var side = (p.qty > 0 ? 'Long ' : 'Short ') + Math.abs(p.qty);
      if (k === c.key) {
        out.push({ real: true, kind: 'rpos', sym: p.symbol, price: p.avg, color: col, title: tag + side + ' · P&L ' + signedAmt(pnl) });
        if (lv.tp) out.push({ real: true, kind: 'rtp', sym: p.symbol, price: lv.tp, color: '#26A69A', title: tag + 'Target (app watches) ' + signedAmt((lv.tp - p.avg) * p.qty) });
      } else if (spot && i && i.name === c.inst.name && (i.kind === 'OPTION' || i.kind === 'FUTURE')) {
        var und = realUndAt(p, c, spot), nm = shortSym(i);
        if (und > 0) out.push({ real: true, kind: 'ropos', sym: p.symbol, price: und, color: col, title: tag + nm + ' ' + side + ' · P&L ' + signedAmt(pnl) });
        [['rssl', lv.spotSl, '#EF5350', 'Spot SL '], ['rstp', lv.spotTp, '#26A69A', 'Spot target ']].forEach(function (x) {
          if (!x[1]) return;
          var e = spotEst({ inst: i, qty: p.qty, avg: p.avg }, x[1], spot, ltp);
          out.push({ real: true, kind: x[0], sym: p.symbol, price: x[1], color: x[2], title: tag + x[3] + nm + (e ? ' ≈ ' + signedAmt(e.pnl) : '') + ' (app watches)' });
        });
      }
    });
    (L.orders || []).forEach(function (o) {
      if (!o.open || (o.appKey || o.key) !== c.key) return;
      var stop = LIVE.isStop(o.type), px = stop ? o.trigger || o.price : o.price || o.trigger, owner = ((L.pos || []).filter(function (p) { return realLv(p.symbol).slId === o.id; })[0]);
      if (!(px > 0)) return;
      if (owner) out.push({ real: true, kind: 'rsl', order: o, sym: owner.symbol, price: px, color: '#EF5350', title: tag + 'Stop-loss order ' + signedAmt((px - owner.avg) * owner.qty) });
      else out.push({ real: true, kind: 'rord', order: o, price: px, color: '#F2A93B', title: tag + o.side + ' ' + o.qty + ' ' + o.type + ' (open)' });
    });
    return out;
  }
  /* A real line dragged to a new price: orders move at the broker (after a confirmation); watched levels move here. */
  function realMove(c, sp, price) {
    if (sp.kind === 'rsl' || sp.kind === 'rord') { liveModify(sp.order, price); scheduleIndicators(); return; }
    var p = realPos(sp.sym);
    if (!p) { flash('Not moved: the position is closed'); scheduleIndicators(); return; }
    var lvp = sp.kind === 'rtp' ? { tp: price } : sp.kind === 'rssl' ? { spotSl: price } : { spotTp: price };
    var why = sp.kind === 'rtp' ? LIVE.levelProblem(p.qty, realLtp(p), lvp) : LIVE.spotLevelProblem(p.qty, liveInst(p), undPrice(liveInst(p).name, liveInst(p).exch), lvp);
    if (why) flash('Not moved: ' + why);
    else { realLvSet(sp.sym, lvp); flash(LINE_NAMES_T[sp.kind] + ' moved to ' + fmt(price)); log('Real ' + LINE_NAMES_T[sp.kind].toLowerCase() + ' for ' + sp.sym + ': ' + fmt(price)); }
    scheduleIndicators();
  }
  function realLineHtml() {
    var sp = S.rline, c = S.chart, tag = acctMode() === 'kite' ? 'Kite' : 'Angel One';
    if (!sp) return '<p class="note">Nothing to change.</p>';
    var tk = (c && c.inst && c.inst.tick) || 0.05, inp = function (id, lab, v, ph) { return '<label>' + lab + ' <input type="number" id="' + id + '" step="' + tk + '" inputmode="decimal" value="' + (v || '') + '"' + (ph ? ' placeholder="' + esc(ph) + '"' : '') + '></label>'; };
    if (sp.kind === 'rord' || sp.kind === 'rsl') {
      $('sheetTitle').textContent = sp.kind === 'rsl' ? 'Real stop-loss order' : 'Real order';
      return '<p class="note">' + esc(sp.title) + ' at ' + fmt(sp.price) + '. Type a new ' + (LIVE.isStop(sp.order.type) ? 'trigger' : 'price') + ', or drag the line.</p><div class="frm">' + inp('rlPx', 'Price', sp.price) + '</div>' +
        '<div class="grid"><button type="button" class="primary" data-rl="move">Move order</button><button type="button" data-rl="cancel">Cancel order at ' + tag + '</button></div>';
    }
    var p = realPos(sp.sym);
    if (!p) { $('sheetTitle').textContent = 'Real position'; return '<p class="note">This position is closed.</p>'; }
    var lv = realLv(p.symbol), i = liveInst(p), ltp = realLtp(p), long = p.qty > 0, slo = lv.slId && ((S.live.orders || []).filter(function (o) { return o.id === lv.slId && o.open; })[0]);
    $('sheetTitle').textContent = tag + ' position';
    var head = '<p class="note"><b>' + esc(p.symbol) + '</b> ' + (long ? 'Long ' : 'Short ') + Math.abs(p.qty) + ' at ' + fmt(p.avg) + ' · last ' + fmt(ltp) + ' · P&L ' + signedAmt((ltp - p.avg) * p.qty) + '</p>';
    var exit = '<div class="grid"><button type="button" data-rl="exit">Exit position at market</button></div>';
    if (sp.kind === 'ropos' || sp.kind === 'rssl' || sp.kind === 'rstp') {
      var b = LIVE.bias(i, p.qty), sNow = undPrice(i.name, i.exch);
      return head + '<p class="note">Levels on the spot chart. The app watches them and exits at market when spot reaches one; <b>keep ChartDesk open</b> for that.</p><div class="frm">' +
        inp('rlSpotSl', 'Spot stop-loss', lv.spotSl, (b > 0 ? 'below ' : 'above ') + fmt(sNow)) + inp('rlSpotTp', 'Spot target', lv.spotTp, (b > 0 ? 'above ' : 'below ') + fmt(sNow)) + '</div>' +
        (lv.spotSl || lv.spotTp ? '<p class="note">' + [['Stop-loss', lv.spotSl], ['Target', lv.spotTp]].filter(function (x) { return x[1]; }).map(function (x) {
          var e = spotEst({ inst: i, qty: p.qty, avg: p.avg }, x[1], sNow, ltp);
          return x[0] + ' at ' + fmt(x[1]) + (e ? ': option ≈ ' + fmt(e.price) + ', P&amp;L ≈ <b class="' + (e.pnl >= 0 ? 'up' : 'down') + '">' + signedAmt(e.pnl) + '</b>' : '');
        }).join('<br>') + '</p>' : '') +
        '<div class="grid"><button type="button" class="primary" data-rl="spotset">Set spot levels</button><button type="button" data-rl="spotsuggest">Suggest (0.3% / 0.6%)</button>' + (lv.spotSl || lv.spotTp ? '<button type="button" data-rl="spotoff">Remove spot levels</button>' : '') + '</div>' + exit;
    }
    return head + '<div class="frm">' + inp('rlSl', 'Stop-loss price (an SL order at ' + tag + ')', slo ? slo.trigger : '', (long ? 'below ' : 'above ') + fmt(ltp)) +
      inp('rlTp', 'Target price (the app watches it)', lv.tp, (long ? 'above ' : 'below ') + fmt(ltp)) + '</div>' +
      '<p class="note">The stop-loss is a real stop-loss order at ' + tag + ', so it works even with ChartDesk closed. The target is watched by the app (two exit orders at the broker could both fill): keep ChartDesk open for it. When the target is reached, the app cancels the stop-loss order, then exits.</p>' +
      '<div class="grid"><button type="button" class="primary" data-rl="set">Set stop-loss &amp; target</button><button type="button" data-rl="suggest">Suggest (spot 0.3% / 0.6%)</button></div><div class="grid">' +
      (slo ? '<button type="button" data-rl="nosl">Cancel stop-loss order</button>' : '') + (lv.tp ? '<button type="button" data-rl="notp">Remove target</button>' : '') + '</div>' + exit;
  }
  function realExitReq(p, now) {
    var i = liveInst(p);
    return { key: p.appKey || (i && i.token ? keyOf(i) : p.key), ltp: realLtp(p), inst: i, side: p.qty > 0 ? 'SELL' : 'BUY', qty: Math.abs(p.qty), type: 'MARKET', product: p.product || 'MIS', exitFor: p.symbol, now: !!now };
  }
  function realSuggest(act) {   // fills the boxes; nothing is set until Set is tapped
    var p = S.rline && realPos(S.rline.sym);
    if (!p) return;
    var i = liveInst(p), spot = undPrice(i.name, i.exch), g = LIVE.suggestSpot(spot, p.qty, i);
    if (!g) { flash('No live ' + i.name + ' price yet.'); return; }
    if (act === 'spotsuggest') { $('rlSpotSl').value = g.spotSl; $('rlSpotTp').value = g.spotTp; return; }
    var ltp = realLtp(p), tk = i.tick || 0.05, at = function (lvl) { var e = spotEst({ inst: i, qty: p.qty, avg: p.avg }, lvl, spot, ltp); return e && e.price > 0 ? PAPER.roundTick(e.price, tk) : 0; };
    var sl = at(g.spotSl), tp = at(g.spotTp);
    if (!sl || !tp) { flash('Could not price the option at those spot levels.'); return; }
    $('rlSl').value = sl; $('rlTp').value = tp;
    flash('Spot ' + fmt(g.spotSl) + ' → option ' + fmt(sl) + ' · spot ' + fmt(g.spotTp) + ' → option ' + fmt(tp));
  }
  function realLineAction(act) {
    if (act === 'suggest' || act === 'spotsuggest') { realSuggest(act); return; }
    var sp = S.rline, num = function (id) { var e = $(id); return e ? parseFloat(e.value) || 0 : 0; };
    var v = { px: num('rlPx'), sl: num('rlSl'), tp: num('rlTp'), spotSl: num('rlSpotSl'), spotTp: num('rlSpotTp') };
    closeSheet();
    if (!sp) return;
    if (act === 'move') { if (v.px > 0) liveModify(sp.order, v.px); else flash('Type a price first.'); return; }
    if (act === 'cancel') { liveCancel(sp.order.id); return; }
    var p = realPos(sp.sym);
    if (!p) { flash('The position is closed.'); return; }
    var i = liveInst(p), tk = i.tick || 0.05, lv = realLv(p.symbol), ltp = realLtp(p);
    var slo = lv.slId && ((S.live.orders || []).filter(function (o) { return o.id === lv.slId && o.open; })[0]);
    if (act === 'exit') { liveSubmit(realExitReq(p)); return; }
    if (act === 'notp') { realLvSet(p.symbol, { tp: 0 }); flash('Target removed'); scheduleIndicators(); return; }
    if (act === 'nosl') { if (slo) liveCancel(slo.id).then(function (ok) { if (ok) realLvSet(p.symbol, { slId: 0 }); }); return; }
    if (act === 'spotoff') { realLvSet(p.symbol, { spotSl: 0, spotTp: 0 }); flash('Spot levels removed'); scheduleIndicators(); return; }
    if (act === 'spotset') {
      var sl2 = v.spotSl ? PAPER.roundTick(v.spotSl, 0.05) : 0, tp2 = v.spotTp ? PAPER.roundTick(v.spotTp, 0.05) : 0;
      if (!sl2 && !tp2) { flash('Type a spot stop-loss or target.'); return; }
      var w2 = LIVE.spotLevelProblem(p.qty, i, undPrice(i.name, i.exch), { spotSl: sl2, spotTp: tp2 });
      if (w2) { flash('Not set: ' + w2); return; }
      realLvSet(p.symbol, { spotSl: sl2, spotTp: tp2 });
      var t2 = 'Spot levels for ' + p.symbol + ': ' + [sl2 ? 'stop-loss ' + fmt(sl2) : '', tp2 ? 'target ' + fmt(tp2) : ''].filter(Boolean).join(' · ') + ' (the app watches)';
      flash(t2); log(t2); scheduleIndicators(); return;
    }
    if (act === 'set') {
      var sl = v.sl ? PAPER.roundTick(v.sl, tk) : 0, tp = v.tp ? PAPER.roundTick(v.tp, tk) : 0;
      if (!sl && !tp) { flash('Type a stop-loss or a target.'); return; }
      var w = LIVE.levelProblem(p.qty, ltp, { sl: sl, tp: tp });
      if (w) { flash('Not set: ' + w); return; }
      if (tp) { realLvSet(p.symbol, { tp: tp }); log('Real target for ' + p.symbol + ': ' + fmt(tp) + ' (the app watches)'); }
      if (sl && slo) { if (sl !== slo.trigger) liveModify(slo, sl); }
      else if (sl) liveSubmit({ key: p.appKey || keyOf(i), ltp: ltp, inst: i, side: p.qty > 0 ? 'SELL' : 'BUY', qty: Math.abs(p.qty), type: 'SLM', trigger: sl, product: p.product || 'MIS', slFor: p.symbol });
      if (tp && !sl) flash('Target ' + fmt(tp) + ' set (the app watches it)');
      scheduleIndicators();
    }
  }
  /* Watched levels: on every price, a level reached exits the real position at market (cancelling its stop-loss order first). */
  function realCheck(k, ltpIn) {
    var L = S.live;
    if (!acctReal() || !L || L.mode !== acctMode() || !L.pos) return;
    L.pos.forEach(function (p) {
      if (!p.qty) return;
      var lv = realLv(p.symbol);
      if (!lv.tp && !lv.spotSl && !lv.spotTp) return;
      var i = liveInst(p), pk = p.appKey || (i && i.token ? keyOf(i) : p.key), sk = i && i.name ? spotInst(i.name, i.exch === 'MCX' ? 'MCX' : 'NFO') : null;
      var q = { ltp: k === pk ? (ltpIn || realLtp(p)) : 0, spot: sk && keyOf(sk) === k ? (ltpIn || (S.ticks[k] && S.ticks[k].ltp) || 0) : 0 };
      var hit = LIVE.levelHit(lv, p.qty, i, q);
      if (hit) realAutoExit(p, hit, hit === 'tp' ? q.ltp : q.spot);
    });
  }
  function realAutoExit(p, hit, at) {
    var lv = realLv(p.symbol), why = hit === 'tp' ? 'Target' : hit === 'spotSl' ? 'Spot stop-loss' : 'Spot target';
    realLvSet(p.symbol, { firing: true });   // once: never two exits for one level
    var msg = why + ' reached for ' + p.symbol + ' at ' + fmt(at) + ': exiting ' + Math.abs(p.qty) + ' at market';
    log(msg); fireAlert(why + ' reached', msg);
    var slo = lv.slId && ((S.live.orders || []).filter(function (o) { return o.id === lv.slId && o.open; })[0]);
    (slo ? liveCancel(slo.id) : Promise.resolve(true)).then(function () {
      var sent = liveSubmit(realExitReq(p, true), true);
      realLvSet(p.symbol, sent ? { tp: 0, spotSl: 0, spotTp: 0, slId: 0, firing: false } : { firing: false });
      scheduleIndicators();
    });
  }
  window.__cdSpotNow = function (name) { var u = spotInst(name, 'NFO'); return u ? undPrice(name, u.exch) : 0; };   // for the app's own tests
  window.__cdRealCheck = function (k, ltp) { realCheck(k || (S.chart && S.chart.key), ltp); };
  window.__cdWatchStep = watchStep;   // for the app's own tests
  window.__cdOpenSym = function (sym) { var i = (S.insts || []).filter(function (x) { return x.symbol === sym; })[0]; if (i) openChart(i); return !!i; };   // for the app's own tests   // for the app's own tests: one price through the watcher
  window.__cdRealLine = function (kind) {   // for the app's own tests: a tap on a real line
    var c = S.chart, sp = c && (c.tradeLines || []).filter(function (x) { return x.real && x.kind === kind; })[0];
    if (sp) { S.rline = sp; openSheet('rline'); }
    return !!sp;
  };
  function tradeLineAt(c, y) {
    var best = null, bestD = 15;
    (c.tradeLines || []).forEach(function (s) {
      var y0 = c.api.candles.priceToCoordinate(s.price); if (y0 != null && Math.abs(y - y0) < bestD) { bestD = Math.abs(y - y0); best = s; } });
    return best;
  }
  function tradeChanged(c, before) {
    var A = tradeAcct(c);
    A.trades.slice(before).forEach(c.replay ? announceReplayFill : announceFill);
    if (c.replay) renderReplayBar(); else paperChanged();
    scheduleIndicators();
  }
  function commitTradeMove(c, spec, price) {
    if (spec.kind === 'ssl' || spec.kind === 'stp') {   // a spot level dragged to a new price
      var SX = sctx(c), sp = SX.A.pos[spec.key], r = sp ? PAPER.setSpotLevels(SX.A, spec.key, spec.kind === 'ssl' ? { sl: price } : { tp: price }, spotOf(sp)) : { ok: false, reason: 'position closed' };
      flash(r.ok ? LINE_NAMES_T[spec.kind] + ' moved to ' + fmt(price) : 'Not moved: ' + r.reason);
      SX.done(); return;
    }
    var A = tradeAcct(c), o = spec.order, q = tradeQuote(c), now = c.replay ? (c.replay.cut + 59) * 1000 : Date.now(), n = A.trades.length, res;
    if (spec.kind === 'entry') res = PAPER.modify(A, o.id, o.type === 'SL' ? { price: price, trigger: PAPER.roundTick(o.trigger + price - o.price, o.inst.tick || 0.05) } : o.type === 'SLM' ? { trigger: price } : { price: price }, q, now);
    else if (spec.kind === 'psl') res = PAPER.modify(A, o.id, { sl: price }, q, now);
    else if (spec.kind === 'ptp') res = PAPER.modify(A, o.id, { tp: price }, q, now);
    else if (spec.kind === 'sl') res = PAPER.modify(A, o.id, { trigger: price }, q, now);
    else res = PAPER.modify(A, o.id, { price: price }, q, now);
    flash(res.ok ? LINE_NAMES_T[spec.kind] + ' moved to ' + fmt(price) : 'Not moved: ' + res.reason);
    tradeChanged(c, n);
  }
  function tradeLineAction(act) {
    var c = S.chart, sp = S.tline, A = c && tradeAcct(c), num = function (id) { var e = $(id); return e ? parseFloat(e.value) || 0 : 0; };
    var typed = { sl: num('tlSl'), tp: num('tlTp'), px: num('tlPx') };
    closeSheet();
    if (!c || !sp || !A) return;
    var tk0 = c.inst.tick || 0.05;
    if (act === 'moveto') {   // a typed price, the same as dragging the line there
      if (!typed.px) { flash('Type a price first.'); return; }
      commitTradeMove(c, sp, PAPER.roundTick(typed.px, tk0)); return;
    }
    if (act === 'setlv') {
      var ch = {}; if (typed.sl) ch.sl = PAPER.roundTick(typed.sl, tk0); if (typed.tp) ch.tp = PAPER.roundTick(typed.tp, tk0);
      if (!ch.sl && !ch.tp) { flash('Type a stop-loss or a target price.'); return; }
      var n0 = A.trades.length, r0 = PAPER.protect(A, c.key, ch, tradeQuote(c), c.replay ? (c.replay.cut + 59) * 1000 : Date.now());
      flash(r0.ok ? [ch.sl ? 'Stop-loss ' + fmt(ch.sl) : '', ch.tp ? (ch.sl ? 'target ' : 'Target ') + fmt(ch.tp) : ''].filter(Boolean).join(' · ') + ' set' : 'Not set: ' + r0.reason);
      tradeChanged(c, n0); return;
    }
    var q = tradeQuote(c), now = c.replay ? (c.replay.cut + 59) * 1000 : Date.now(), n = A.trades.length, p = A.pos[c.key], tick = c.inst.tick || 0.05, res = { ok: true };
    if ((act === 'addsl' || act === 'addtp') && p && p.qty) {   // a first guess; the line can then be dragged
      var long = p.qty > 0, ref = q ? q.ltp : p.avg, lvl;
      if (act === 'addsl') lvl = PAPER.roundTick((long ? Math.min(ref, p.avg) * 0.995 : Math.max(ref, p.avg) * 1.005), tick);
      else lvl = PAPER.roundTick((long ? Math.max(ref, p.avg) * 1.01 : Math.min(ref, p.avg) * 0.99), tick);
      res = PAPER.protect(A, c.key, act === 'addsl' ? { sl: lvl } : { tp: lvl }, q, now);
      flash(res.ok ? (act === 'addsl' ? 'Stop-loss' : 'Target') + ' added at ' + fmt(lvl) + '. Drag its line to adjust.' : 'Not added: ' + res.reason);
    } else if (act === 'nosl' || act === 'notp') {
      A.orders.forEach(function (x) { if (x.key === c.key && x.role === (act === 'nosl' ? 'sl' : 'tp')) PAPER.cancel(A, x.id, 'Removed by you'); });
    } else if (act === 'exit') {
      var o = PAPER.exitPosition(A, c.key, q, now);
      if (o && o.status === 'REJECTED') flash('Exit rejected: ' + o.reason);
    } else if (act === 'cancel') {
      if (sp.kind === 'psl') res = PAPER.modify(A, sp.order.id, { sl: 0 }, q, now);
      else if (sp.kind === 'ptp') res = PAPER.modify(A, sp.order.id, { tp: 0 }, q, now);
      else PAPER.cancel(A, sp.order.id);
    }
    tradeChanged(c, n);
  }
  /* ---------- full-screen chart: Back leaves it ---------- */
  function enterFull() { if (document.body.classList.contains('full')) return; history.pushState({ v: 'chartView', full: true }, ''); document.body.classList.add('full'); if (S.chart) markTfBar(S.chart); }
  function exitFull() { if (document.body.classList.contains('full')) history.back(); }
  function wireFull() {
    $('fullBtn').addEventListener('click', function () { if (document.body.classList.contains('full')) exitFull(); else enterFull(); });
    $('fullCtl').addEventListener('click', function (e) {
      var b = e.target.closest('button'), c = S.chart;
      if (!b || !c) return;
      var f = b.getAttribute('data-fc');
      if (f === 'exit') exitFull();
      if (f === 'trade') { S.ticket = null; openSheet('trade'); }
      if (f === 'draw') setMode(S.mode === 'draw' ? null : 'draw');
      if (f === 'tf') { var i = TFS.map(function (x) { return x[0]; }).indexOf(c.ticks ? -1 : c.tf); setTf(TFS[(i + 1) % TFS.length][0]); }
    });
  }

  /* ---------- the bots in bar replay: each chart's bot trades the replay practice account, on replay time, with that
     day's real option prices (only while the option it would have bought is still listed) ---------- */
  function rpLabel(R) { return 'Bot ' + (R.tg ? label(R.tg) : BOT_NAMES[R.ix]); }
  function lastAt(m, sec) { for (var i = m.length - 1; i >= 0; i--) if (m[i].time <= sec) return m[i]; return null; }
  function rpQuoteAt(inst, sec) {   // chart 1's candles for it, else chart 2's (a bot there trades its own instrument)
    var m = seriesOf(S.chart, inst);
    if (!m.length && S.chart2 && S.chart2.replay) m = seriesOf(S.chart2, inst);
    var b = lastAt(m, sec); return b ? { ltp: b.close, bid: null, ask: null, open: true } : null;
  }
  function replayExec(R) {
    var map = { OPEN: 'open', TRIGGER: 'trigger', COMPLETE: 'complete', REJECTED: 'rejected', CANCELLED: 'cancelled' };
    function acct() { return S.rp && S.rp.acct; }
    function find(id) { var A = acct(); return A ? A.orders.filter(function (o) { return o.id === id; })[0] : null; }
    return {
      quote: function (inst) { var q = rpQuoteAt(inst, R.minute); return q && q.ltp > 0 ? q : null; },
      place: function (o) {
        var A = acct();
        if (!A) return Promise.reject(new Error('the replay has ended'));
        var n = A.trades.length, r = PAPER.place(A, { key: keyOf(o.inst), inst: instLite(o.inst), side: o.side, qty: o.qty, type: o.type, price: o.price, trigger: o.trigger || 0, product: 'MIS', tag: rpLabel(R) },
          rpQuoteAt(o.inst, R.minute), R.nowMs, replayQuotes(S.chart));
        A.trades.slice(n).forEach(announceReplayFill);
        return r.status === 'REJECTED' ? Promise.reject(new Error(r.reason)) : Promise.resolve(r.id);
      },
      modify: function (id, ch) {
        var A = acct(), o = find(id), r = o ? PAPER.modify(A, id, ch, rpQuoteAt(o.inst, R.minute), R.nowMs) : { ok: false, reason: 'order not found' };
        return r.ok ? Promise.resolve() : Promise.reject(new Error(r.reason));
      },
      cancel: function (id) { var A = acct(); if (A) PAPER.cancel(A, id, 'Cancelled by the bot'); return Promise.resolve(); },
      status: function (id) {
        var o = find(id);
        return Promise.resolve(o ? { state: map[o.status] || 'open', filled: o.status === 'COMPLETE' ? o.qty : 0, avg: o.avgPrice || 0, reason: o.reason || '' } : { state: 'rejected', filled: 0, avg: 0, reason: 'order not found' });
      }
    };
  }
  function rpBotFor(slot, ix, tg) {
    var cut = S.chart.replay.cut, R = S.rpBots[slot] = { slot: slot, ix: ix, tg: tg || null, minute: cut, nowMs: (cut + 59) * 1000, span: null, pick: null, lastBar: 0, noDay: '' };
    var hooks = {
      now: function () { return R.nowMs; },
      ref: function () { return R.span ? R.span.close : 0; },
      span: function () { return R.span; },
      fresh: function () { return true; },
      pickInst: function (dir) { var o = R.pick && R.pick[dir]; return o ? { inst: o, lot: o.lot || 1, tick: o.tick || 0.05, side: R.tg && dir === 'sell' ? 'SELL' : 'BUY', option: !R.tg || o.kind === 'OPTION', future: !!R.tg && o.kind === 'FUTURE' } : null; },
      log: function (text, important) { var m = 'Replay ' + rpLabel(R) + ': ' + text; log(m); if (important) flash(m); },
      save: function () { /* a replay session is never saved */ }
    };
    R.eng = new BOT.Engine(botCfg(slot), null, replayExec(R), hooks);
    return R;
  }
  function rpBotsStart() {
    S.rpBots = {}; S.rpBusy = false;
    if (S.chart2) S.chart2.replay = S.chart.replay;   // the second chart follows the replay
    [1, 2].forEach(function (slot) {
      var c = botChart(slot), ix = botIndex(c);
      if (botMode(slot) === 'chart') {
        var tg = botTarget(c);
        if (tg && !(slot === 2 && S.rpBots[1] && S.rpBots[1].tg && keyOf(S.rpBots[1].tg) === keyOf(tg))) rpBotFor(slot, ix, tg);
      } else if (ix && !(slot === 2 && botIndex(S.chart) === ix)) rpBotFor(slot, ix);
    });
  }
  function rpSettle(R) {
    var n = 0;
    function go() { if (!S.rpBots || n++ >= 8 || !(R.eng.st.pos || R.eng.st.next)) return Promise.resolve(); return R.eng.step().then(go); }
    return go();
  }
  /* After a replay step: each revealed minute in turn (its low and high against the levels), then the candle that just closed. */
  function rpBotsStep(c, oldCut, newCut) {
    if (!S.rpBots || S.rpBusy) return;
    S.rpBusy = true;
    var chain = Promise.resolve();
    Object.keys(S.rpBots).forEach(function (sl) {
      chain = chain.then(function () {
        var R = S.rpBots && S.rpBots[sl], cc = botChart(+sl);
        if (!R || !cc) return null;
        var p = Promise.resolve();
        seriesOf(cc, cc.inst).filter(function (b) { return b.time > oldCut && b.time <= newCut; }).forEach(function (m) {
          p = p.then(function () { if (!S.rpBots) return null; R.minute = m.time; R.nowMs = (m.time + 59) * 1000; R.span = { lo: m.low, hi: m.high, close: m.close }; return rpSettle(R); });
        });
        return p.then(function () { return rpBotScan(+sl, R, cc); });
      });
    });
    chain.catch(function (e) { log('Replay bot: ' + e.message); }).then(function () { S.rpBusy = false; renderReplayBar(); scheduleIndicators(); if (S.sheet === 'bot') renderSheet(); });
  }
  function rpBotScan(slot, R, c) {
    var inp = apexInputs(c), bars = inp.bars, n = bars.length;
    if (!n || bars[n - 1].time === R.lastBar) return null;
    var lastT = R.lastBar = bars[n - 1].time;   // replay reveals whole candles: the last one has closed
    var sg = sourceSignal(slot, c, bars, inp, n - 1);
    if (sg && sg.conflict) { R.eng.note('Buy and Sell were both true at ' + hhmm(lastT) + ': no trade'); return null; }
    return sg ? rpBotSignal(slot, sg) : null;
  }
  /* That day's real 1-minute prices for an option, loaded once into the main chart's related series (where replay fills look). */
  function rpEnsureDay(inst, day) {
    var c = S.chart, k = keyOf(inst);
    addRel(c, inst);
    if ((c.rel[k].m1 || []).some(function (b) { return dayOf(b.time) === day; })) return Promise.resolve(true);
    flash('Loading ' + inst.symbol + ' for ' + day + '…');
    var from = dayStartMs(day);
    return fetchCandles(inst, 'ONE_MINUTE', from, Math.min(Date.now(), from + 86400000 - 1000)).then(function (h) {
      h = h || []; saveM1(inst, h);
      if (S.chart === c && c.rel[k]) c.rel[k].m1 = CD.mergeHistory(h, c.rel[k].m1, null);
      return h.some(function (b) { return dayOf(b.time) === day; });
    }).catch(function (e) { handleApiError('Replay option prices', e); return false; });
  }
  function rpBotSignal(slot, sg) {
    var R = S.rpBots && S.rpBots[slot], c = botChart(slot);
    if (!R || !c) return Promise.resolve(false);
    if (R.tg) {   // the chart's own instrument: no option to look up, its own replayed candles price it; Sell closes the buy
      sg.close = sg.kind === 'sell' && !botShort(R.slot);
      R.pick = { buy: R.tg, sell: R.tg };
      if (!sg.time) sg.time = R.lastBar || R.minute;
      var tk = R.eng.signal(sg);
      return rpSettle(R).then(function () { return tk; });
    }
    if (sg.close) {   // a Sell that only closes the call: no put to look up or price
      if (!sg.time) sg.time = R.lastBar || R.minute;
      var shut = R.eng.signal(sg);
      return rpSettle(R).then(function () { return shut; });
    }
    var day = dayOf(R.minute), exps = CD.optionExpiries(S.insts, R.ix, 'NFO', day);
    if (!BOT.realPricesCover(day, exps)) {
      if (R.noDay !== day) { R.noDay = day; R.eng.note('No real option prices for ' + day + ': the option the bot would have bought that day has expired', true); }
      return Promise.resolve(false);
    }
    var ib = lastAt(seriesOf(c, botIndexInst(R.ix)), R.minute), opt = botOption(R.ix, sg.kind, ib ? ib.close : sg.price, day);
    if (!opt) { R.eng.note('Signal ' + sg.text + ' not taken: no option to buy on ' + day, true); return Promise.resolve(false); }
    return rpEnsureDay(opt, day).then(function (ok) {
      if (!S.rpBots) return false;
      if (!ok) { R.eng.note('Signal ' + sg.text + ' not taken: no real prices for ' + opt.symbol + ' on ' + day, true); return false; }
      R.pick = {}; R.pick[sg.kind] = opt;
      if (!sg.time) sg.time = R.lastBar || R.minute;
      var taken = R.eng.signal(sg);
      return rpSettle(R).then(function () { return taken; });
    });
  }

  /* ---------- paper trading in bar replay: a separate practice account filled on the replayed candles ---------- */
  function replayQuote(c, inst) {
    if (!c || !c.replay || !inst) return null;
    var m = seriesOf(c, inst), last = m[m.length - 1];
    return last ? { ltp: last.close, bid: null, ask: null, open: true } : null;
  }
  function replayQuotes(c) {
    var out = {}, A = S.rp && S.rp.acct;
    if (!A) return out;
    Object.keys(A.pos).forEach(function (k) { out[k] = replayQuote(c, A.pos[k].inst); });
    A.orders.forEach(function (o) { if (!(o.key in out)) out[o.key] = replayQuote(c, o.inst); });
    return out;
  }
  /* A contract's price at the replayed minute, from that day's candles only (never an earlier day's close). The day is loaded
     the first time it is asked for; until then: null, and the sheet or chart redraws when it arrives. */
  function rpDayQuote(c, inst, day) {
    if (!c || !c.replay || !inst) return null;
    var m = seriesOf(c, inst), last = m[m.length - 1];
    if (last && dayOf(last.time) === day) return { ltp: last.close, bid: null, ask: null, open: true };
    var k = keyOf(inst) + '|' + day, L = S.rpLoad || (S.rpLoad = {});
    if (!L[k]) {
      L[k] = 'busy';
      rpEnsureDay(inst, day).then(function (ok) {
        L[k] = ok ? 'ok' : 'none';
        if (S.chart === c && c.replay) { rpSheetRefresh(); scheduleIndicators(); renderReplayBar(); }
      });
    }
    return null;
  }
  function rpSheetRefresh() {   // new replay data: the chain repaints its cells; other option sheets redraw
    if (S.sheet === 'strat' && S.strat && S.strat.tab === 'chain' && S.chain) { chainPaintAll(); chainSummary(); }
    else if (S.sheet === 'strat' || S.sheet === 'spotlv') {
      var ae = document.activeElement;
      if (ae && /^(INPUT|SELECT|TEXTAREA)$/.test(ae.tagName) && $('sheetBody').contains(ae)) return;   // never redraw over what is being typed
      renderSheet();
    }
  }
  /* The chain at replay time loads its contracts one after another, nearest the money first, only while the chain is open:
     each contract's candles for the day, then its open interest. Other requests still get their turn in the shared queue. */
  function rpOiFetch(inst, day) {
    var from = dayStartMs(day);
    return queued(function () { return api('POST', OI_PATH, { exchange: inst.exch, symboltoken: inst.token, interval: 'ONE_MINUTE', fromdate: istFmt(from), todate: istFmt(Math.min(Date.now(), from + 86400000 - 1000)) }, true); })
      .then(function (rows) { return CD.parseOiRows(rows); }, function (e) { handleApiError('Replay OI', e); return []; });
  }
  function rpChainLoad(c) {
    if (S.rpChainRun) return;
    var open = function () { return S.chart === c && c.replay && S.sheet === 'strat' && S.strat && S.strat.tab === 'chain' && S.chain; };
    var next = function () {
      if (!open()) { S.rpChainRun = false; return; }
      var day = dayOf(c.replay.cut), M = S.rpOi || (S.rpOi = {}), und = S.chain.su.und, todo = null;
      S.chain.rows.slice().sort(function (x, y) { return Math.abs(x.strike - und) - Math.abs(y.strike - und); }).some(function (r) {
        return [r.ce, r.pe].some(function (o) { if (o && M[keyOf(o) + '|' + day] === undefined) { todo = o; return true; } return false; });
      });
      if (!todo) { S.rpChainRun = false; return; }
      var k = keyOf(todo) + '|' + day;
      M[k] = null;   // in progress
      rpEnsureDay(todo, day).then(function () { return rpOiFetch(todo, day); }).then(function (oi) { M[k] = oi; if (open()) { chainPaintAll(); chainSummary(); } next(); });
    };
    S.rpChainRun = true;
    next();
  }
  /* What the chain shows for a contract at the replayed minute (nothing is loaded from here: rpChainLoad does that): price, change
     from the day's open, volume so far, OI and its change since the day's first reading. */
  function rpChainTick(c, o) {
    var day = dayOf(c.replay.cut), bars = seriesOf(c, o).filter(function (b) { return dayOf(b.time) === day; });
    if (!bars.length) return null;
    var vol = 0, cut = c.replay.cut, oi = (S.rpOi || {})[keyOf(o) + '|' + day], at = oi ? oi.filter(function (p) { return p.time <= cut; }) : [];
    bars.forEach(function (b) { vol += b.volume || 0; });
    return { ltp: bars[bars.length - 1].close, open: bars[0].open, vol: vol, oi: at.length ? at[at.length - 1].oi : null, oi0: at.length ? at[0].oi : null };
  }
  /* The underlying an option trades on, in replay: the chart itself when it is that index or future, else the index (Nifty, Bank Nifty)
     or the future that was nearest on the replayed day. */
  function rpSpotInst(c, name, exch, day) {
    if (c && c.inst && c.inst.name === name && (c.inst.kind === 'INDEX' || c.inst.kind === 'FUTURE')) return c.inst;
    var idx = INDEXES.filter(function (i) { return i.name === name; })[0];
    return idx || CD.nearestFuture(S.insts, name, exch === 'MCX' ? 'MCX' : exch === 'BFO' || exch === 'BSE' ? 'BFO' : 'NFO', day) || null;
  }
  function rpUnd(c, name, exch, day) {
    var u = rpSpotInst(c, name, exch, day);
    if (!u) return 0;
    var q = keyOf(u) === c.key ? replayQuote(c, c.inst) : rpDayQuote(c, u, day);
    return q && q.ltp > 0 ? q.ltp : 0;
  }
  /* Where option strategies live: the paper account with live quotes, or in bar replay the replay account at the replayed minute,
     priced from that day's real 1-minute option candles. */
  function sctx(c) {
    c = c || S.chart;
    if (c && c.replay && S.rp) {
      var day = dayOf(c.replay.cut);
      return { replay: true, c: c, A: S.rp.acct, now: (c.replay.cut + 59) * 1000, day: day,
        quote: function (key, inst) { return rpDayQuote(c, inst || (S.rp.acct.pos[key] && S.rp.acct.pos[key].inst), day); },
        und: function (name, exch) { return rpUnd(c, name, exch, day); },
        quotes: function () {
          var q = replayQuotes(c), A = S.rp.acct;
          q.__und = {};
          Object.keys(A.pos).forEach(function (k) { var p = A.pos[k]; if (p.qty && p.inst.kind === 'OPTION' && !q.__und[p.inst.name]) q.__und[p.inst.name] = rpUnd(c, p.inst.name, p.inst.exch, day); });
          return q;
        },
        fill: announceReplayFill, done: function () { renderReplayBar(); scheduleIndicators(); } };
    }
    return { replay: false, c: c, A: paper(), now: Date.now(), day: today(),
      quote: function (key, inst) { return paperQuote(key, inst ? inst.exch : key.split(':')[0]); },
      und: function (name, exch) { return undPrice(name, exch, c); }, quotes: paperQuotes, fill: announceFill, done: paperChanged };
  }
  function barAt(c, sec) {
    var t = c.times, lo = 0, hi = t.length - 1;
    if (hi < 0 || sec < t[0]) return null;
    while (lo < hi) { var mid = (lo + hi + 1) >> 1; if (t[mid] <= sec) lo = mid; else hi = mid - 1; }
    return t[lo];
  }
  function startReplayAccount(c) {
    var base = paper();
    S.rp = { acct: PAPER.newAccount(base.capital, base.settings), symbol: label(c.inst), day: dayOf(c.replay.cut), sq: {} };
    S.rp.acct.day = S.rp.day;
    S.rpBots = null;
    if (LS.getItem('cd_rpbot') === '1') rpBotsStart();
  }
  function replayStatus(c) {
    var A = S.rp.acct, f = PAPER.funds(A, replayQuotes(c)), realized = 0, chg = 0, pos = [];
    A.trades.forEach(function (t) { realized += t.realized; chg += t.charges; });
    Object.keys(A.pos).forEach(function (k) { var p = A.pos[k]; if (p.qty) pos.push((p.qty > 0 ? 'Long ' : 'Short ') + Math.abs(p.qty)); });
    return 'Replay P&L ' + signedAmt(realized - chg + f.unrealized) + (pos.length ? ', ' + pos.join(', ') : '');
  }
  function announceReplayFill(t) {
    if (S.rp) journalAcct(S.rp.acct, true);
    var msg = 'Replay ' + t.side + ' ' + t.qty + ' ' + t.symbol + ' at ' + fmt(t.price) + (t.realized ? ', P&L ' + signedAmt(t.realized) : '');
    flash(msg); log(msg);
  }
  function replayPlace(req) {
    var c = S.chart, A = S.rp.acct, n = A.trades.length, o = PAPER.place(A, req, replayQuote(c, req.inst), (c.replay.cut + 59) * 1000);
    if (o.status === 'REJECTED') flash('Replay order rejected: ' + o.reason);
    else if (A.trades.length > n) A.trades.slice(n).forEach(announceReplayFill);
    else flash('Replay order placed: ' + o.side + ' ' + o.qty + ' ' + o.inst.symbol + ' ' + o.type);
    renderReplayBar(); scheduleIndicators();
    return o;
  }
  /* Candles revealed by a replay step, oldest first, run through the replay account: new days lapse day orders,
     intraday positions are squared off 15 minutes before the close, then the candle is matched against working orders. */
  /* One replay step, minute by minute: each open order and position fills on its own candle for that minute (and intraday positions
     square off 15 minutes before the close); then a strategy's profit or loss level, and spot stop-losses and targets, are checked
     on that minute's prices, as they are on live ticks. */
  function replayTrade(c, oldCut, newCut) {
    var R = S.rp;
    if (!R) return;
    var A = R.acct, keys = {}, minutes = {};
    A.orders.forEach(function (o) { if (o.status === 'OPEN' || o.status === 'TRIGGER') keys[o.key] = o.inst; });
    Object.keys(A.pos).forEach(function (k) { if (A.pos[k].qty) keys[k] = A.pos[k].inst; });
    var bars = {};
    Object.keys(keys).forEach(function (k) {
      bars[k] = {};
      seriesOf(c, keys[k]).filter(function (b) { return b.time > oldCut && b.time <= newCut; }).forEach(function (b) { bars[k][b.time] = b; minutes[b.time] = 1; });
    });
    Object.keys(minutes).map(Number).sort(function (x, y) { return x - y; }).forEach(function (t) {
      Object.keys(keys).forEach(function (k) {
        var b = bars[k][t], inst = keys[k];
        if (!b) return;
        var day = dayOf(b.time), parts = day.split('-'), minute = Math.floor(((b.time + 19800) % 86400) / 60), n = A.trades.length;
        PAPER.rollover(A, day);
        var close = CD.session(inst.exch, +parts[0], +parts[1], +parts[2]).closeMin, p = A.pos[k];
        var misLeft = (p && p.qty && p.product === 'MIS') || A.orders.some(function (o) { return o.key === k && o.product === 'MIS' && (o.status === 'OPEN' || o.status === 'TRIGGER'); });
        if (minute >= close - 15 && misLeft && !R.sq[day + k]) { R.sq[day + k] = 1; var qq = {}; qq[k] = { ltp: b.open, open: true }; PAPER.squareOffMis(A, [k], qq, b.time * 1000); }
        PAPER.replayBar(A, k, b);
        A.trades.slice(n).forEach(announceReplayFill);
      });
      rpGroupsCheck(c, A, t);
      rpSpotCheck(c, A, t);
    });
    if (!minutes[newCut]) rpGroupsCheck(c, A, newCut);   // the legs may have no candle at the step's last minute: their last prices still count
    if (S.sheet === 'trade') renderSheet();
  }
  function rpMark(c, inst, t) { var b = lastAt(seriesOf(c, inst), t); return b ? b.close : 0; }
  /* A strategy's (or cart's) profit or loss level, at minute t of the replay. */
  function rpGroupsCheck(c, A, t) {
    (A.strategies || []).forEach(function (s) {
      if (!(s.target > 0 || s.stop > 0) || s.done || !s.keys.some(function (k) { return A.pos[k] && A.pos[k].qty; })) return;
      var marks = {};
      s.keys.forEach(function (k) { marks[k] = A.pos[k] ? rpMark(c, A.pos[k].inst, t) : 0; });
      var pnl = CHAIN.groupPnl(s.keys, A.pos, marks), hit = CHAIN.groupHit(pnl, s.target, s.stop);
      if (!hit) return;
      s.done = hit;
      var why = 'The strategy’s ' + (hit === 'target' ? 'profit' : 'loss') + ' level was reached';
      A.orders.forEach(function (o) { if ((o.status === 'OPEN' || o.status === 'TRIGGER') && s.keys.indexOf(o.key) >= 0) PAPER.cancel(A, o.id, why); });
      CHAIN.exitOrder(s.keys, A.pos).forEach(function (k) { var n = A.trades.length; PAPER.exitPosition(A, k, { ltp: marks[k], open: true }, (t + 59) * 1000, null, why); A.trades.slice(n).forEach(announceReplayFill); });
      hint('Replay ' + s.name + ': ' + (hit === 'target' ? 'profit' : 'loss') + ' level reached at ' + signedAmt(pnl) + '; every leg closed');
    });
  }
  /* Spot stop-losses and targets, on the underlying's candle for minute t (its low and high: a stop is checked first). */
  function rpSpotCheck(c, A, t) {
    var names = {};
    spotPositions(A).forEach(function (p) { if (p.spotSl || p.spotTp) names[p.inst.name] = p.inst.exch; });
    Object.keys(names).forEach(function (name) {
      var u = rpSpotInst(c, name, names[name], dayOf(t)), b = u && lastAt(seriesOf(c, u), t);
      if (!b || b.time !== t) return;
      var hits = {};   // the low and the high of the minute; when both levels were touched, the stop-loss counts (it can't be known which came first)
      [b.low, b.high].forEach(function (spot) { PAPER.spotHits(A, name, spot).forEach(function (h) { if (!hits[h.key] || h.kind === 'sl') hits[h.key] = { h: h, spot: spot }; }); });
      Object.keys(hits).forEach(function (k) {
        var h = hits[k].h, p = A.pos[k], n = A.trades.length, what = h.kind === 'sl' ? 'Spot stop-loss' : 'Spot target';
        if (!p || !p.qty) return;
        p.spotSl = null; p.spotTp = null;
        PAPER.exitPosition(A, k, { ltp: rpMark(c, p.inst, t) || p.avg, open: true }, (t + 59) * 1000, null, what);
        A.trades.slice(n).forEach(announceReplayFill);
        hint('Replay: ' + what + ' hit, ' + name + ' crossed ' + fmt(h.level) + '; exited ' + p.inst.symbol);
      });
    });
  }
  function replayJournal() { try { return JSON.parse(LS.getItem('cd_rp_journal') || '[]'); } catch (e) { return []; } }
  function endReplayAccount(c) {
    S.rpBots = null; S.rpBusy = false;
    var R = S.rp;
    S.rp = null;
    if (!R || !R.acct.trades.length) return;
    journalAcct(R.acct, true);
    var A = R.acct, realized = 0, chg = 0, unreal = PAPER.funds(A, (function () { S.rp = R; var q = replayQuotes(c); S.rp = null; return q; })()).unrealized;
    A.trades.forEach(function (t) { realized += t.realized; chg += t.charges; });
    var s = { at: Date.now(), symbol: R.symbol, day: R.day, trades: A.trades.length, realized: Math.round(realized * 100) / 100, charges: Math.round(chg * 100) / 100, net: Math.round((realized - chg + unreal) * 100) / 100 };
    var j = replayJournal().concat([s]).slice(-20);
    LS.setItem('cd_rp_journal', JSON.stringify(j));
    var msg = 'Replay session: ' + s.trades + ' trade' + (s.trades === 1 ? '' : 's') + ', realized ' + signedAmt(s.realized) + ', charges ' + fmt(s.charges) + (unreal ? ', open position ' + signedAmt(unreal) : '') + ', net ' + signedAmt(s.net);
    flash(msg); log(msg);
  }

  /* ---------- your Pine indicators (ported in indicators.js) ---------- */
  var IND_DEF = { vol: true, mood: false, moodg: false, mpp: false, mppSpan: 'session', mppSide: 15, mppExp: 'near', mppMax: true, mppPcr: true, vst: true, sig: true, lvl: true, orb: true, pct: true, flow: true, bigMult: 10, mode: 'Balanced', maxSig: 5, cooldown: 2, breadth: true,
    anchor: 'open', scale: 'lev', lev: 30, sdBase: '5m', sdMethod: 'range', orbSd: false };
  function indCfg() { var o = {}; try { o = JSON.parse(LS.getItem('cd_ind') || '{}'); } catch (e) { o = {}; } return Object.assign({}, IND_DEF, o); }
  window.__cdSetInd = function (p) { setIndCfg(p); };   // for the app's own tests
  function setIndCfg(patch) { LS.setItem('cd_ind', JSON.stringify(Object.assign(indCfg(), patch))); scheduleIndicators(); if (S.chart2) scheduleChart2(); }
  var IND_CHIPS = [['vol', 'Volume'], ['vst', 'Apex volume Supertrend'], ['sig', 'Apex signals'], ['lvl', 'Apex levels'], ['orb', '2-in-1 ORB / VWAP'], ['pct', '2-in-1 % pane'], ['flow', 'Institutional order flow'], ['mood', 'Mood today (lower pane)'], ['moodg', 'Mood gate on the price (tint, flips, lower line)'], ['mpp', 'Max pain & PCR (session)']];
  var LEADERS = { BANKNIFTY: [['NSE', 'HDFCBANK-EQ'], ['NSE', 'ICICIBANK-EQ']], FIN_MID: [['NSE', 'HDFCBANK-EQ'], ['NSE', 'ICICIBANK-EQ']],
    NIFTY: [['NSE', 'HDFCBANK-EQ'], ['NSE', 'RELIANCE-EQ']], BULLION: [['MCX', 'GOLD'], ['MCX', 'SILVER']], ENERGY: [['MCX', 'CRUDEOIL'], ['MCX', 'NATURALGAS']],
    STOCK: [['NSE', 'NIFTY_INDEX'], ['NFO', 'BANKNIFTY']] };
  function bySymbol(exch, symbol) { for (var i = 0; i < S.insts.length; i++) if (S.insts[i].exch === exch && S.insts[i].symbol === symbol) return S.insts[i]; return null; }
  function relatedFor(inst) {
    var name = inst.name, dexch = inst.exch === 'MCX' ? 'MCX' : 'NFO', r = { profile: IND.profileFor(name, inst.exch) };
    r.spot = inst.kind === 'INDEX' ? inst : INDEXES.filter(function (i) { return i.name === name; })[0] || null;
    r.fut = inst.kind === 'FUTURE' ? inst : CD.nearestFuture(S.insts, name, dexch, today());
    var vc = vstCfg();
    r.vstLeaders = indCfg().vst && vc.useBreadth ? vstLeaderInsts(name, inst.exch).filter(function (i) { return keyOf(i) !== keyOf(inst); }) : [];
    r.leaders = (LEADERS[r.profile] || []).map(function (l) {
      if (l[1] === 'NIFTY_INDEX') return INDEXES[0];
      return l[0] === 'NSE' ? bySymbol('NSE', l[1]) : CD.nearestFuture(S.insts, l[1], l[0], today());
    }).filter(function (i) { return i && keyOf(i) !== keyOf(inst); });
    return r;
  }
  function seriesOf(c, inst) {
    if (!inst) return [];
    var k = keyOf(inst), s = k === c.key ? c.m1 : c.rel[k] ? c.rel[k].m1 : [];
    if (!c.replay) return s;
    var cut = c.replay.cut; return s.filter(function (x) { return x.time <= cut; });
  }
  function addRel(c, inst) { if (inst && keyOf(inst) !== c.key && !c.rel[keyOf(inst)]) { c.rel[keyOf(inst)] = { inst: inst, m1: [] }; return true; } return false; }
  function loadRelSeries(c, inst) {
    var k = keyOf(inst);
    return loadM1(inst, CD.shiftDate(today(), 5), today()).then(function (saved) {
      if (S.chart !== c && S.chart2 !== c) return;
      c.rel[k].m1 = CD.mergeHistory(saved, c.rel[k].m1, null);
      var hb0 = S.builders[k], cur0 = hb0 && hb0.b.cur ? hb0.b.cur.time : null;
      var fromMs = histFrom(inst, c.rel[k].m1.filter(function (x) { return x.time !== cur0; }));
      return fetchCandles(inst, 'ONE_MINUTE', fromMs, Date.now()).then(function (h) {
        if (S.chart !== c && S.chart2 !== c) return;
        saveM1(inst, h);
        var hb = S.builders[k];
        c.rel[k].m1 = CD.mergeHistory(h, c.rel[k].m1, hb && hb.b.cur ? hb.b.cur.time : null);
      });
    }).catch(function (e) { handleApiError('History for ' + label(inst), e); });
  }
  function loadRelated(c) {
    var r = c.relInfo = relatedFor(c.inst), list = [r.spot, r.fut].concat(r.leaders, c === S.chart ? r.vstLeaders || [] : []).filter(function (i) { return addRel(c, i); });
    if (!c.d1 && c.tf !== 1440 && ((c === S.chart && indCfg().vst) || (c === S.chart2 && botSource(2) === 'vst'))) { try { loadDaily(c); } catch (e) { /* daily ATR falls back to 4.5 × intraday ATR */ } }
    syncSubscriptions();
    return list.reduce(function (p, i) { return p.then(function () { return loadRelSeries(c, i); }); }, Promise.resolve())
      .then(function () { return loadStraddle(c); }).then(function () { if (c === S.chart2) scheduleChart2(); else scheduleIndicators(); });
  }
  /* The 2-in-1 suite fixes today's CE and PE at the strike nearest the spot anchor (session open or previous close). */
  function loadStraddle(c) {
    if (S.chart !== c) return Promise.resolve();
    var r = c.relInfo, base = seriesOf(c, r.spot || r.fut || c.inst), day = today(), exch = c.inst.exch === 'MCX' ? 'MCX' : 'NFO';
    var todays = base.filter(function (x) { return dayOf(x.time) === day; }), before = base.filter(function (x) { return dayOf(x.time) < day; });
    var expiries = CD.optionExpiries(S.insts, c.inst.name, exch, day).filter(function (e) { return CD.yearsToExpiry(Date.now(), e, exch) > 0; });
    if (!todays.length || !expiries.length) return Promise.resolve();
    var anchor = indCfg().anchor === 'prev' && before.length ? before[before.length - 1].close : todays[0].open;
    var strikes = CD.strikesFor(S.insts, c.inst.name, exch, expiries[0]);
    if (!strikes.length) return Promise.resolve();
    var k = strikes.reduce(function (a, b) { return Math.abs(b - anchor) < Math.abs(a - anchor) ? b : a; });
    r.ce = CD.findOption(S.insts, c.inst.name, exch, expiries[0], k, 'CE'); r.pe = CD.findOption(S.insts, c.inst.name, exch, expiries[0], k, 'PE');
    var list = [r.ce, r.pe].filter(function (i) { return addRel(c, i); });
    syncSubscriptions();
    return list.reduce(function (p, i) { return p.then(function () { return loadRelSeries(c, i); }); }, Promise.resolve());
  }
  var indTimer = null, indLast = 0;
  function scheduleIndicators(live) {   // live ticks redraw indicators at most every 2 seconds, so candles stay smooth on a phone
    if (document.hidden || indTimer) return;
    var wait = live ? Math.max(600, 2000 - (Date.now() - indLast)) : 450;
    indTimer = setTimeout(function () {
      indTimer = null;
      if (document.hidden || S.view !== 'chartView') return;
      indLast = Date.now();
      requestAnimationFrame(function () { try { drawIndicators(S.chart); } catch (e) { log('Indicators: ' + e.message); } });
    }, wait);
  }
  /* Chart feed report for the Log: how many ticks reached the chart's candle builder, how many it used and why any were dropped. */
  function istClock(ms) { return new Date(ms + 19800000).toISOString().slice(11, 19); }
  function chartFeedReport(final) {
    var c = S.chart, h = c && S.builders[c.key];
    if (!c) return;
    if (!h) { if (final) log('Chart feed ' + label(c.inst) + ': no live subscription'); return; }
    var mine = function (o) { return o && o.key === c.key ? o : null; };
    var s = h.b.stats, prev = mine(S.feedRep), base = final ? mine(S.feedBase) || {} : prev || mine(S.feedBase) || {};
    var d = {}; ['ticks', 'used', 'bad', 'time', 'old', 'minute'].forEach(function (x) { d[x] = s[x] - (base[x] || 0); });
    if (!final) S.feedRep = Object.assign({ key: c.key, ok: !!(prev && prev.ok) }, s);
    if (!d.ticks) { if (final) log('Chart feed ' + label(c.inst) + ': no ticks while this chart was open'); return; }
    var healthy = d.used === d.ticks;
    if (!final) { if (healthy && prev && prev.ok) return; if (healthy) S.feedRep.ok = true; }
    var drops = [];
    if (d.time) drops.push(d.time + ' outside trading time'); if (d.old) drops.push(d.old + ' older than the previous tick');
    if (d.minute) drops.push(d.minute + ' from an older minute'); if (d.bad) drops.push(d.bad + ' with no price');
    var t = h.b.lastTick;
    log('Chart feed ' + label(c.inst) + ': ' + d.ticks + ' ticks, ' + d.used + ' used' + (drops.length ? '; dropped ' + drops.join(', ') : '') +
      (t ? '. Exchange time ' + istClock(t.timeMs) + ', phone ' + istClock(Date.now()) : '') + (h.b.cur ? ', current candle ' + istClock(h.b.cur.time * 1000).slice(0, 5) : ''));
  }
  function tfBars(c, m1, exch) { return c.tf === 1 ? m1 : CD.aggregate(m1, c.tf, exch); }
  function rgba(hex, a) { var n = parseInt(hex.slice(1), 16); return 'rgba(' + (n >> 16) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')'; }
  function drawIndicators(c) {
    if (!c || !c.api || !window.IND) return;
    var cfg = indCfg(), keep = { volume: 1 }, inst = c.inst, exch = inst.exch, tick = inst.tick || 0.05, r = c.relInfo || {};
    var markers = [];
    c.priceLines.forEach(function (pl) { try { c.api.candles.removePriceLine(pl); } catch (e) { /* gone */ } });
    c.priceLines = [];
    var bars = c.tf === 1440 ? [] : barsFor(c);
    if (!volOn()) dropVolume(c);
    else if (!c.layers.volume) { var vb = barsFor(c); setLayer('volume', 'histogram', 1, vb.map(function (b) { return { time: b.time, value: b.volume, color: volColor(b) }; })); }
    function line(id, pane, vals, opts, onlyFrom) {
      keep[id] = 1;
      setLayer(id, 'line', pane, bars.map(function (b, i) { return { time: b.time, value: onlyFrom && b.time < onlyFrom ? null : vals[i] }; }), opts);
    }
    if (bars.length) {
      var futBars = r.fut && keyOf(r.fut) !== c.key ? tfBars(c, seriesOf(c, r.fut), r.fut.exch) : [];
      var volBy = volByFor(c);
      if (cfg.orb) {
        var o = IND.twoInOneOverlay(bars, viewM1(c), exch, { volBy: volBy, tick: tick, tfSec: c.tf * 60, sdBase: cfg.sdBase, sdMethod: cfg.sdMethod });
        var step = { lineType: 1 };
        line('o1h', 0, o.o1h, Object.assign({ color: rgba('#66BB6A', 0.75), lineWidth: 1 }, step)); line('o1l', 0, o.o1l, Object.assign({ color: rgba('#EF5350', 0.75), lineWidth: 1 }, step));
        line('o1m', 0, o.o1m, Object.assign({ color: rgba('#9E9E9E', 0.55), lineWidth: 1 }, step));
        line('o5h', 0, o.o5h, Object.assign({ color: '#00E676', lineWidth: 2 }, step)); line('o5l', 0, o.o5l, Object.assign({ color: '#FF1744', lineWidth: 2 }, step));
        line('o5m', 0, o.o5m, Object.assign({ color: rgba('#B0BEC5', 0.75), lineWidth: 1 }, step));
        var dots = { lineVisible: false, pointMarkersVisible: true, pointMarkersRadius: 1.5, lineWidth: 1 };
        line('sd1u', 0, o.sd[1].up, Object.assign({ color: rgba('#26A69A', 0.8) }, dots)); line('sd1d', 0, o.sd[1].dn, Object.assign({ color: rgba('#EF5350', 0.8) }, dots));
        line('sd2u', 0, o.sd[2].up, Object.assign({ color: '#00897B' }, dots)); line('sd2d', 0, o.sd[2].dn, Object.assign({ color: '#C62828' }, dots));
        line('twapD', 0, o.twapD, { color: '#FFB300', lineWidth: 1, lineStyle: 2 }); line('twapW', 0, o.twapW, { color: '#FF6F00', lineWidth: 1, lineStyle: 2 });
        line('vwapD', 0, o.vwapD, { color: '#2962FF', lineWidth: 2 }); line('vwapW', 0, o.vwapW, { color: '#7C4DFF', lineWidth: 1 });
      }
      if (cfg.lvl) {
        var L = IND.apexLevels(bars, viewM1(c), exch, { volBy: volBy, tick: tick });
        line('cprTc', 0, L.tc, { color: '#7E57C2', lineWidth: 1, lineStyle: 2 }); line('cprP', 0, L.p, { color: '#AB47BC', lineWidth: 1 });
        line('cprBc', 0, L.bc, { color: '#7E57C2', lineWidth: 1, lineStyle: 2 });
        line('r1', 0, L.r1, { color: rgba('#EF5350', 0.6), lineWidth: 1, lineStyle: 1 }); line('s1', 0, L.s1, { color: rgba('#26A69A', 0.6), lineWidth: 1, lineStyle: 1 });
        line('pdh', 0, L.pdh, { color: '#F44336', lineWidth: 1, lineStyle: 3 }); line('pdl', 0, L.pdl, { color: '#4CAF50', lineWidth: 1, lineStyle: 3 });
        line('vw', 0, L.vwap, { color: '#FFA000', lineWidth: 2 });
        line('vu1', 0, L.vUp1, { color: rgba('#90A4AE', 0.8), lineWidth: 1, lineStyle: 2 }); line('vd1', 0, L.vDn1, { color: rgba('#90A4AE', 0.8), lineWidth: 1, lineStyle: 2 });
        line('vu2', 0, L.vUp2, { color: rgba('#B0BEC5', 0.8), lineWidth: 1, lineStyle: 1 }); line('vd2', 0, L.vDn2, { color: rgba('#B0BEC5', 0.8), lineWidth: 1, lineStyle: 1 });
        line('orbH', 0, L.orbH, { color: '#43A047', lineWidth: 1, lineType: 1 }); line('orbL', 0, L.orbL, { color: '#E53935', lineWidth: 1, lineType: 1 });
        line('orbM', 0, L.orbM, { color: rgba('#9E9E9E', 0.6), lineWidth: 1, lineType: 1 });
        if (cfg.orbSd) {
          line('osu1', 0, L.orbSdUp1, { color: rgba('#26A69A', 0.7), lineWidth: 1, lineStyle: 2 }); line('osd1', 0, L.orbSdDn1, { color: rgba('#EF5350', 0.7), lineWidth: 1, lineStyle: 2 });
          line('osu2', 0, L.orbSdUp2, { color: rgba('#26A69A', 0.5), lineWidth: 1, lineStyle: 1 }); line('osd2', 0, L.orbSdDn2, { color: rgba('#EF5350', 0.5), lineWidth: 1, lineStyle: 1 });
        }
      }
      if (cfg.sig) {
        var sig = apexFor(c, bars, volBy);
        apexAlerts(c, sig.trades, bars);
        line('stBull', 0, sig.st.bull, { color: '#00C853', lineWidth: 2 }); line('stBear', 0, sig.st.bear, { color: '#D50000', lineWidth: 2 });
        markers.push.apply(markers, apexMarkerList(sig));
        var a = sig.active;
        if (a) [['Entry', a.entry, '#2962FF', 0], ['SL', a.sl, '#EF5350', 2], ['TP1', a.tp1, '#26A69A', 2], ['TP2', a.tp2, '#26A69A', 1]].forEach(function (p) {
          c.priceLines.push(c.api.candles.createPriceLine({ price: p[1], color: p[2], lineWidth: 1, lineStyle: p[3], axisLabelVisible: true, title: p[0] }));
        });
        var st = sig.stats;
        $('hud').textContent = 'Apex ' + cfg.mode + ': ' + st.today + ' signal' + (st.today === 1 ? '' : 's') + ' today · TP1 ' + st.tp1 + ' · TP2 ' + st.tp2 + ' · SL ' + st.sl +
          (st.winRate != null ? ' · TP1 rate ' + Math.round(st.winRate * 100) + '%' : '') + (a ? ' · open ' + (a.side === 'long' ? 'BUY ' : 'SELL ') + a.setup : '') +
          (cfg.breadth && (r.leaders || []).length ? ' · breadth ' + (r.leaders || []).map(function (li) { return label(li); }).join(' + ') : '');
      } else $('hud').textContent = '';
      var pctPane = false;
      if (cfg.pct) {
        var day = dayOf(bars[bars.length - 1].time), times = bars.filter(function (b) { return dayOf(b.time) === day; }).map(function (b) { return b.time; });
        var roles = { spot: r.spot ? tfBars(c, seriesOf(c, r.spot), r.spot.exch) : [], fut: futBars.length ? futBars : (r.fut && keyOf(r.fut) === c.key ? bars : []),
          ce: r.ce ? tfBars(c, seriesOf(c, r.ce), r.ce.exch) : [], pe: r.pe ? tfBars(c, seriesOf(c, r.pe), r.pe.exch) : [] };
        if (times.length) {
          var P = IND.pctPane(times, roles, { anchor: cfg.anchor, scale: cfg.scale, lev: cfg.lev, inv: 'mirror' });
          var pick = function (vals) { var m = {}; times.forEach(function (t, i) { m[t] = vals[i]; }); return bars.map(function (b) { return m[b.time] == null ? null : m[b.time]; }); };
          var zero = bars.map(function (b) { return dayOf(b.time) === day ? 0 : null; });
          pctPane = true;
          line('pZero', 2, zero, { color: rgba('#9E9E9E', 0.65), lineWidth: 1, lineStyle: 1 });
          [['pSpot', P.spot, '#2962FF', 2], ['pFut', P.fut, '#00BCD4', 2], ['pCe', P.ce, '#00E676', 2], ['pPe', P.pe, '#FF1744', 2],
            ['pInv', P.invPe, rgba('#FF9100', 0.9), 2], ['pComb', P.comb, '#E040FB', 3], ['pSell', P.sell, '#FFEA00', 2]].forEach(function (x) {
            if (x[1].some(function (v) { return v != null; })) line(x[0], 2, pick(x[1]), { color: x[2], lineWidth: x[3] });
          });
        }
      }
      c.fills = []; c.fillBoxes = [];
      if (cfg.vst) drawVst(c, bars, volBy, line, markers, keep); else $('vsHud').hidden = true;
      var nextPane = pctPane ? 3 : 2;
      if (cfg.mpp) {   // Max pain & PCR through the session of the last candle, from the options' OI
        var mpd = mppData(c, bars);
        c.mppLast = null; c.mppNote = mpd.note || ''; c.mppSpan = mpd.span || 1;
        if (S.mpp && S.mpp.failed && !S.mpp.pending) c.mppNote = S.mpp.failed + ' options without OI: values are approximate';
        if (mpd.series) {
          var mpi = {}; mpd.times.forEach(function (t, i) { mpi[t] = mpd.series[i]; });
          var pick = function (f) { return bars.map(function (b) { var x = mpi[b.time]; return x && x[f] != null ? x[f] : null; }); };
          var mpv = pick('maxPain'), pcv = pick('pcr');
          if (cfg.mppMax !== false) line('mppMp', 0, mpv, { color: '#FF9800', lineWidth: 2, lineType: 1, title: 'Max pain' });
          if (cfg.mppPcr !== false) line('mppPcr', 'mpp', pcv, { color: '#2962FF', lineWidth: 2, title: 'PCR' });
          if (cfg.mppPcr !== false) line('mppOne', 'mpp', bars.map(function (b) { return mpi[b.time] ? 1 : null; }), { color: 'rgba(120,123,134,0.7)', lineWidth: 1, lineStyle: 2, lastValueVisible: false, priceLineVisible: false });
          var lastX = mpd.series.filter(Boolean).pop();
          if (lastX) c.mppLast = { mp: lastX.maxPain, pcr: lastX.pcr };
        }
      }
      c.moodNote = '';
      if (cfg.mood || cfg.moodg) {   // the mood in its own lower pane (the gate indicator brings it too): the money-flow score through today, each point coloured by the gate then
        var mu = moodUnd(c.inst), mrows = mu && moodLog()[mu] ? moodRowsV(mu, moodLog()[mu].rows) : [], mday = dayOf(bars[bars.length - 1].time);
        var ms = MOOD.barSeries(mrows, bars, c.tf * 60, Date.parse(mday + 'T00:00:00+05:30')), GC = { 1: '#26A69A', '-1': '#EF5350', 0: '#4C8DFF', 2: '#E8A33A' };
        if (!mu) c.moodNote = 'no options mood for this symbol'; else if (!ms.some(Boolean)) c.moodNote = 'the journal fills once a minute while the feed runs';
        keep.moodFlow = 1;
        setLayer('moodFlow', 'line', 'mood', bars.map(function (b, i) { var x = ms[i]; return x && x.flow != null ? { time: b.time, value: x.flow, color: GC[x.gate] } : { time: b.time, value: null }; }),
          { color: '#B0BEC5', lineWidth: 2, lastValueVisible: true, title: 'Mood flow' });
        line('moodZero', 'mood', bars.map(function (b, i) { return ms[i] ? 0 : null; }), { color: 'rgba(120,123,134,0.7)', lineWidth: 1, lineStyle: 2, lastValueVisible: false, priceLineVisible: false });
        if (mu === 'NIFTY') {   // weekly vs monthly put/call (watch only): bars of 0.2 up where the weekly puts were heavier, down where the weekly calls were
          var wms = MOOD.wmSeries(mrows, bars, c.tf * 60, Date.parse(mday + 'T00:00:00+05:30'));
          if (wms.some(function (v) { return v === 1 || v === -1; })) {
            keep.moodWm = 1;
            setLayer('moodWm', 'histogram', 'mood', bars.map(function (b, i) { var v = wms[i]; return v === 1 || v === -1 ? { time: b.time, value: v * 0.2, color: v === 1 ? 'rgba(179,136,255,0.75)' : 'rgba(255,138,101,0.75)' } : { time: b.time, value: null }; }),
              { lastValueVisible: false, priceLineVisible: false, title: 'Weekly vs monthly put/call' });
          }
        }
      }
      if (cfg.moodg) {   // the mood gate on the price pane: a faint tint where the gate said Longs only / Shorts only / Stand aside, and a mark where it changed
        var gu = moodUnd(c.inst), grows = gu && moodLog()[gu] ? moodRowsV(gu, moodLog()[gu].rows) : [], gday = dayOf(bars[bars.length - 1].time),
          gms = MOOD.barSeries(grows, bars, c.tf * 60, Date.parse(gday + 'T00:00:00+05:30')), GT = { 1: 'rgba(38,166,154,0.16)', '-1': 'rgba(239,83,80,0.16)', 2: 'rgba(232,163,58,0.16)' },
          GM = { 1: ['belowBar', '#26A69A', 'arrowUp', 'Longs'], '-1': ['aboveBar', '#EF5350', 'arrowDown', 'Shorts'], 2: ['aboveBar', '#E8A33A', 'square', 'Aside'], 0: ['aboveBar', '#4C8DFF', 'circle', 'Both'] };
        setLayer('moodGateBg', 'histogram', 0, bars.map(function (b, i) { var x = gms[i]; return { time: b.time, value: x && GT[x.gate] ? 1 : null, color: x && GT[x.gate] ? GT[x.gate] : 'rgba(0,0,0,0)' }; }),
          { priceScaleId: 'moodg', priceFormat: { type: 'price' }, lastValueVisible: false, priceLineVisible: false });
        try { c.layers.moodGateBg.priceScale().applyOptions({ scaleMargins: { top: 0, bottom: 0 }, visible: false }); } catch (e) { /* older library */ }
        keep.moodGateBg = 1;
        MOOD.gateFlips(gms).forEach(function (f) { var m = GM[f.gate]; if (m) markers.push({ time: CD.toChartTime(bars[f.i].time), position: m[0], color: m[1], shape: m[2], text: m[3] }); });
        c.moodNote = c.moodNote || (!gu ? 'no options mood for this symbol' : '');
      }
      if (cfg.flow) {
        var of = orderFlow(c, bars, volBy, cfg), fp = 'flow';
        keep.ofDelta = 1;
        setLayer('ofDelta', 'histogram', fp, bars.map(function (b, i) {
          var x = of.bars[i], up = x.delta >= 0;
          return { time: b.time, value: x.delta, color: up ? (x.est ? 'rgba(56,211,159,0.35)' : 'rgba(56,211,159,0.85)') : (x.est ? 'rgba(255,107,94,0.35)' : 'rgba(255,107,94,0.85)') };
        }), { priceFormat: { type: 'volume' } });
        line('ofCvd', fp, of.bars.map(function (x) { return x.cvd; }), { color: '#EA580C', lineWidth: 2, priceScaleId: 'cvd' });
        of.big.forEach(function (t) {
          markers.push({ time: CD.toChartTime(t.bar), position: t.side < 0 ? 'aboveBar' : 'belowBar', color: t.side < 0 ? '#B91C1C' : '#15803D', shape: 'circle',
            text: (t.side < 0 ? 'S ' : t.side > 0 ? 'B ' : '') + shortQty(t.q) });
        });
        $('hud').textContent = [$('hud').textContent, of.text].filter(Boolean).join(' · ');
      }
      studies().forEach(function (st) {
        var def = STUDY.find(st.type);
        if (!def) return;
        var res = STUDY.compute(st.type, bars, st.p, { volBy: volBy }), pane = 's' + st.id, id = 's' + st.id;
        if (def.pane === 'price') (c.onPrice = c.onPrice || {})[pane] = 1;   // a price study starts on the price pane
        var lv = res.lines && res.lines[0] ? res.lines[0][res.lines[0].length - 1] : null;
        if (lv != null && isFinite(lv)) (c.lgParts = c.lgParts || []).push(def.name + ' ' + (Math.abs(lv) >= 100 ? fmt(lv) : lv.toFixed(2)));
        res.lines.forEach(function (vals, j) { line(id + '_' + j, pane, vals, { color: j === 0 && st.color ? st.color : def.colors[j % def.colors.length], lineWidth: st.type === 'dc' && j === 1 ? 1 : 2 }); });
        if (res.hist) {
          keep[id + '_h'] = 1;
          setLayer(id + '_h', 'histogram', pane, bars.map(function (b, i) { var v = res.hist[i]; return { time: b.time, value: v, color: v >= 0 ? 'rgba(56,211,159,0.5)' : 'rgba(255,107,94,0.5)' }; }),
            { priceFormat: { type: 'price', precision: 2, minMove: 0.01 } });
        }
        (def.levels || []).forEach(function (lv, j) { line(id + '_l' + j, pane, bars.map(function () { return lv; }), { color: 'rgba(148,163,184,0.7)', lineWidth: 1, lineStyle: 1 }); });
      });
      try { c.api.chart.panes().forEach(function (p, i) { if (p.setStretchFactor) p.setStretchFactor(i === 0 ? 3 : 1); }); } catch (e) { /* older pane API */ }
    } else { $('hud').textContent = c.tf === 1440 ? 'Your indicators run on intraday timeframes (1m to 1h).' : ''; $('vsHud').hidden = true; c.fills = []; c.fillBoxes = []; }
    if (c.fillPrim) c.fillPrim.update();
    if (c.replay && S.rp && c.times.length) S.rp.acct.trades.forEach(function (t) {
      var bt = barAt(c, Math.floor(t.time / 1000));
      if (bt != null) markers.push({ time: CD.toChartTime(bt), position: t.side === 'BUY' ? 'belowBar' : 'aboveBar', color: t.side === 'BUY' ? '#F2A93B' : ink(),
        shape: t.side === 'BUY' ? 'arrowUp' : 'arrowDown', text: (t.side === 'BUY' ? 'B ' : 'S ') + t.qty + ' @ ' + fmt(t.price) });
    });
    c.tradeLines = [];
    var acctL = tradeAcct(c);
    if (acctL && c.api.candles.createPriceLine && chartCfg().posLines) (acctReal() && !c.replay ? realLineSpecs(c) : tradeLineSpecs(c, acctL)).forEach(function (s) {
      s.line = c.api.candles.createPriceLine({ price: s.price, color: s.color, lineWidth: s.kind === 'pos' || s.kind === 'rpos' ? 2 : 1, lineStyle: s.kind === 'pos' || s.kind === 'rpos' ? 0 : 2, axisLabelVisible: true, title: s.title });
      c.priceLines.push(s.line); c.tradeLines.push(s);
    });
    if (bars.length) pineDraw(c, bars, keep, markers);
    if (chartCfg().sessions) {   // a faint full-height bar at each new session
      var dOf = function (b) { return Math.floor((b.time + 19800) / 86400); };
      setLayer('sess', 'histogram', 0, bars.map(function (b, i) { return { time: b.time, value: i > 0 && dOf(b) !== dOf(bars[i - 1]) ? 1 : null, color: 'rgba(148,163,184,0.22)' }; }), { priceScaleId: 'sess', priceFormat: { type: 'price' } });
      try { c.layers.sess.priceScale().applyOptions({ scaleMargins: { top: 0, bottom: 0 }, visible: false }); } catch (e) { /* older library */ }
      keep.sess = 1;
    }
    Object.keys(c.layers).forEach(function (id) { if (!keep[id]) clearLayer(id); });
    paneFinish(c);
    c.lgInd = (c.lgParts || []).join('  '); c.lgParts = [];
    c.botLeg = [];
    [1, 2].forEach(function (slot) { if (botChart(slot) === c && bars.length) botStrategyDraw(slot, c, bars, keep, markers); });
    if (!c.xhair) legendLatest(c);
    if (S.bots[1] && c === S.chart) markers.push.apply(markers, botMarkers(1, c, bars));
    if (c === S.chart && S.sheet === 'ruleEdit' && S.rulePreviewOn && S.ruleDraft && bars.length) RULES.signals(S.ruleDraft, bars, { volBy: volByFor(c) }).forEach(function (s) {
      var buy = s.kind === 'buy';
      markers.push({ time: CD.toChartTime(s.time), position: buy ? 'belowBar' : 'aboveBar', color: '#A78BFA', shape: buy ? 'arrowUp' : 'arrowDown', text: buy ? 'Rule BUY' : 'Rule SELL' });
    });
    if (!c.replay && chartCfg().fills && c.key) paper().trades.forEach(function (t) {   // markers at your own fills
      if (t.key !== c.key) return;
      var bt = barAt(c, Math.floor(t.time / 1000));
      if (bt != null) markers.push({ time: CD.toChartTime(bt), position: t.side === 'BUY' ? 'belowBar' : 'aboveBar', color: t.side === 'BUY' ? '#F2A93B' : ink(),
        shape: t.side === 'BUY' ? 'arrowUp' : 'arrowDown', text: (t.side === 'BUY' ? 'B ' : 'S ') + t.qty + ' @ ' + fmt(t.price) });
    });
    markers.sort(function (x, y) { return x.time - y.time; });
    var lastT = bars.length ? CD.toChartTime(bars[bars.length - 1].time) : null;
    if (lastT != null) markers = markers.filter(function (m) { return m.time <= lastT; });   // none past the last candle
    if (window.LightweightCharts.createSeriesMarkers) {
      if (!c.markers) c.markers = window.LightweightCharts.createSeriesMarkers(c.api.candles, []);
      c.markers.setMarkers(markers);
    }
  }

  /* ---------- backup & restore (backup.js): everything in one file, to move the app to another phone ---------- */
  function lsAll() { var o = {}; for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); o[k] = localStorage.getItem(k); } return o; }
  function backupExport() {
    var sec = $('bkSecrets').checked;
    DB.range('journal', '', '\uffff').catch(function () { return []; }).then(function (jr) {
      var text = BACKUP.make(lsAll(), jr || [], { secrets: sec, now: Date.now() });
      log('Backup: ' + Object.keys(JSON.parse(text).items).length + ' settings, ' + (jr || []).length + ' journal trades' + (sec ? ', with secrets' : ''));
      saveCsv(BACKUP.fileName(Date.now()), text);
    });
  }
  window.cdOpened = function (b64) {
    if (!b64) { flash('No backup opened'); return; }
    var b;
    try { b = BACKUP.parse(BACKUP.fromB64(b64)); } catch (e) { b = { ok: false, error: 'The file could not be read.' }; }
    if (!b.ok) { flash(b.error); log('Backup import: ' + b.error); return; }
    S.restore = b; openSheet('restore');
  };
  function restoreHtml() {
    var b = S.restore;
    $('sheetTitle').textContent = 'Restore a backup';
    if (!b) return '<p class="note">No backup opened.</p>';
    return '<p>Backup from <b>' + new Date(b.at + 19800000).toISOString().slice(0, 16).replace('T', ' ') + '</b> IST' + (b.version ? ' (ChartDesk ' + esc(b.version) + ')' : '') + '.</p>' +
      '<p class="note">' + b.count + ' settings and data items, ' + b.journal.length + ' trade journal entries, ' + (b.secrets ? 'with the PIN, TOTP secret and API keys.' : 'without passwords and API keys (this phone keeps its own).') + '</p>' +
      '<p class="note down">Restoring replaces this phone\'s watchlists, drawings, alerts, bots, paper account and settings with the backup\'s. Your broker logins stay; the app restarts.</p>' +
      '<div class="grid"><button type="button" class="primary" data-bk="go">Restore</button><button type="button" data-bk="no">Cancel</button></div>';
  }
  function restoreApply() {
    var b = S.restore, p = BACKUP.plan(lsAll(), b);
    p.remove.forEach(function (k) { LS.removeItem(k); });
    Object.keys(p.set).forEach(function (k) { try { LS.setItem(k, p.set[k]); } catch (e) { log('Restore: ' + k + ' not saved (' + e.message + ')'); } });
    log('Backup restored: ' + Object.keys(p.set).length + ' items set, ' + p.remove.length + ' removed, ' + b.journal.length + ' journal entries');
    return b.journal.reduce(function (pr, r) { return pr.then(function () { return DB.put('journal', r).catch(function () {}); }); }, Promise.resolve())
      .then(function () { flash('Backup restored. Restarting…'); setTimeout(function () { if (!window.__cdNoReload) location.reload(); }, 800); });
  }
  /* ---------- Ask Claude: questions about the open chart, answered by Claude through the Anthropic API with the user's own key.
     Each question carries the chart's latest bars, the mood readings, the open position and the mood journal's accuracy (claude.js).
     Claude only explains: nothing it sends back can place or change an order. ---------- */
  function claudeCfg() { try { return JSON.parse(LS.getItem('cd_claude') || 'null') || {}; } catch (e) { return {}; } }
  function claudeChat() {
    var c = S.chart, k = c ? c.key : '';
    if (!S.ai || S.ai.key !== k) S.ai = { key: k, msgs: [], busy: false, err: '' };
    return S.ai;
  }
  function claudeMoodText(u, force) {
    if (!u || (!moodOn() && !force) || !atmFor(u)) return '';
    var m = moodNow(u), g = m.gate, p = (m.flow && m.flow.parts) || {}, st = function (x) { return x == null ? 'no data' : x > 0 ? 'bullish' : x < 0 ? 'bearish' : 'neutral'; };
    var out = ['Gate: ' + g.label + ' · size ' + (g.size < 1 ? 'half' : 'normal') + ' · setups: ' + g.mode + ' · options: ' + g.opt];
    if (m.v1 && m.v2) out.unshift('Mood: both versions (old: ' + m.v1.gate.label + ', Mood 2.0: ' + m.v2.gate.label + '); a side is allowed only where both allow it');
    else if (moodVer() === '2') out.unshift('Mood 2.0');
    g.why.concat(g.tips).forEach(function (w) { out.push('- ' + w); });
    out.push('India VIX: ' + (m.vix ? m.vix.vix + ' (' + m.vix.level + ', ' + m.vix.chg + '% today)' : 'n/a'));
    out.push('News: ' + st(m.news.state) + ', score ' + MOOD.signed(m.news.mood) + ' from ' + m.headlines + ' headlines');
    if (m.master) out.push('Nifty master filter: Nifty is ' + m.master + (m.gateRaw && m.gateRaw.label !== m.gate.label ? ' (own verdict ' + m.gateRaw.label + ')' : ', no change'));
    out.push('ATM OI (15 min): ' + st(m.oi.state) + (m.oi.kind ? ' (' + OI_KIND[m.oi.kind] + ')' : '') + (m.oi.state != null ? ', calls ' + m.oi.ceChg + '%, puts ' + m.oi.peChg + '%, PCR ' + (m.oi.pcr || 0).toFixed(2) : ''));
    out.push('Flow vote: ' + st(m.flow.state) + ', score ' + MOOD.signed(m.flow.score || 0) + ' (' + (m.flow.agree || 0) + ' of ' + (m.flow.n || 0) + ' agree)');
    if (p.fut) out.push('- Futures 15 min: ' + (p.fut.label || 'n/a'));
    if (p.oim) out.push('- Monthly ATM OI 15 min (watch only until it scores): ' + st(p.oim.state) + (p.oim.kind ? ' (' + OI_KIND[p.oim.kind] + ')' : '') + ', calls ' + p.oim.ceChg + '%, puts ' + p.oim.peChg + '%');
    if (p.vwap) out.push('- Future vs VWAP: ' + p.vwap.dev.toFixed(2) + '%');
    if (p.ofl && p.ofl.state != null) out.push('- Order-flow delta (15 min, watch only until it scores): ' + (p.ofl.state > 0 ? 'net buying' : p.ofl.state < 0 ? 'net selling' : 'balanced') + ', ' + Math.round(Math.abs(p.ofl.share) * 100) + '% of the traded volume');
    if (p.taker && p.taker.state != null) out.push('- Taker buying (BTC): ' + Math.round(p.taker.share * 100) + '% of 15 minutes\' volume');
    if (p.mom && p.mom.state != null) out.push('- 15-minute momentum (BTC): ' + (p.mom.ret >= 0 ? '+' : '') + p.mom.ret.toFixed(2) + '%');
    if (p.bninv && p.bninv.state != null) out.push('- Bank Nifty VWAP, opposite (' + (goldBnOn() ? 'counts in the gold gate after 5 minutes' : 'watch only') + '): gold leans ' + (p.bninv.state === 1 ? 'up' : p.bninv.state === -1 ? 'down' : 'neither way') + ' (Bank Nifty ' + (-p.bninv.dev).toFixed(2) + '% from its VWAP)');
    if (p.nvwap && p.nvwap.state != null) out.push('- Nifty future vs VWAP: ' + (p.nvwap.dev >= 0 ? '+' : '') + p.nvwap.dev.toFixed(2) + '%');
    if (p.breadth && p.breadth.state != null) out.push('- Heavyweights above VWAP: ' + Math.round(p.breadth.up * 100) + '% of the weight');
    if (p.band && p.band.state != null) out.push('- Option band OI: calls ' + p.band.ceChg + '%, puts ' + p.band.peChg + '%');
    if (p.skew && p.skew.state != null) out.push('- ATM IV skew: ' + MOOD.signed(p.skew.chg) + ' vol pts in 15 min');
    if (p.basis && p.basis.state != null) out.push('- Futures basis (15 min): ' + MOOD.signed(p.basis.basis) + ' (' + MOOD.signed(p.basis.chg) + ' pts / ' + MOOD.signed(p.basis.chgPct) + '%)');
    if (m.flow.tune) out.push('Flow weights (tuned from ' + m.flow.tune.signals + ' signals): ' + Object.keys(m.flow.tune.w).map(function (k) { var a = m.flow.tune.acc[k]; return k + ' ' + m.flow.tune.w[k] + (a ? ' (hit ' + Math.round(a.hit * 100) + '%, t ' + a.t + ', ' + a.indep + ' sig)' : ''); }).join(', '));
    if (m.band) out.push('Recorder strike band ATM ±' + ATMREC.BAND_N + ': ' + m.band.text);
    if (m.strad) out.push('ATM straddle: ' + m.strad.px + ' (' + (m.strad.state == null ? 'warming up' : MOOD.signed(m.strad.chg) + '% in 15 min') + '), day average ' + m.strad.avg.toFixed(1) + ', expected move used ' + Math.round(m.strad.used * 100) + '%');
    return out.join('\n');
  }
  function claudeContext() {   // the short note sent with every question; Claude fetches the rest with its tools
    var c = S.chart, t = c ? S.ticks[c.key] : null;
    return CLAUDE.context({ symbol: c && c.inst ? label(c.inst) + ' (' + c.inst.exch + ')' : 'no chart open', tf: c ? tfName(c) : '', ltp: t && t.ltp, now: Date.now() }) +
      '\nAccount in use: ' + acctMode() + (moodOn() ? ' · market mood on' : '');
  }
  /* ---- the tools Claude calls (claude.js lists them); every one only reads ---- */
  var AI_IV = { '1m': ['ONE_MINUTE', 1], '3m': ['THREE_MINUTE', 3], '5m': ['FIVE_MINUTE', 5], '15m': ['FIFTEEN_MINUTE', 15], '30m': ['THIRTY_MINUTE', 30], '60m': ['ONE_HOUR', 60], '1d': ['ONE_DAY', 1440] };
  function aiInst(sym) {
    var q = String(sym || '').trim().toUpperCase().replace(/\s+/g, ' ');
    if (!q) return null;
    if (/^(NIFTY|NIFTY 50|NIFTY50)$/.test(q)) return INDEXES[0];
    if (/^(BANKNIFTY|BANK NIFTY|NIFTY BANK)$/.test(q)) return INDEXES[1];
    if (/^(INDIA ?VIX|VIX)$/.test(q)) return vixInst();
    var eq = bySymbol('NSE', q + '-EQ'); if (eq) return eq;
    for (var i = 0; i < S.insts.length; i++) if (S.insts[i].symbol.toUpperCase() === q) return S.insts[i];
    var sp = spotInst(q, 'NFO') || spotInst(q, 'MCX'); if (sp) return sp;
    return CD.searchContracts(INDEXES.concat(S.insts), q, 1, today())[0] || null;
  }
  function aiNum(x) { return x == null || !isFinite(x) ? '' : String(Math.round(x * 100) / 100); }
  function aiBarsCsv(bars) {
    return 'time_ist,open,high,low,close,volume\n' + bars.map(function (b) { return new Date((b.time + 19800) * 1000).toISOString().slice(0, 16).replace('T', ' ') + ',' + aiNum(b.open) + ',' + aiNum(b.high) + ',' + aiNum(b.low) + ',' + aiNum(b.close) + ',' + aiNum(b.volume || 0); }).join('\n');
  }
  function aiQuoteLine(i) {
    var t = S.ticks[keyOf(i)] || {}, chg = t.prevClose > 0 && t.ltp > 0 ? (t.ltp / t.prevClose - 1) * 100 : null;
    return label(i) + ' (' + i.exch + ':' + i.symbol + '): ' + (t.ltp > 0 ? 'last ' + aiNum(t.ltp) + (chg != null ? ' (' + (chg >= 0 ? '+' : '') + chg.toFixed(2) + '% vs prev close ' + aiNum(t.prevClose) + ')' : '') : 'no price yet') +
      (t.open ? ', open ' + aiNum(t.open) : '') + (t.high ? ', high ' + aiNum(t.high) : '') + (t.low ? ', low ' + aiNum(t.low) : '') + (t.dayVolume ? ', volume ' + t.dayVolume : '') +
      (t.oi ? ', OI ' + t.oi : '') + (t.avgPrice ? ', VWAP ' + aiNum(t.avgPrice) : '') + (t.live ? ' (live)' : t.seenAt ? ' (snapshot ' + Math.round((Date.now() - t.seenAt) / 1000) + ' s old)' : '');
  }
  function aiFresh(insts) {   // a quote snapshot for anything not streaming or older than a minute
    var need = insts.filter(function (i) { var t = S.ticks[keyOf(i)]; return !t || (!t.live && !(Date.now() - (t.seenAt || 0) < 60000)); });
    return need.length && S.session ? quoteSnapshot(need) : Promise.resolve();
  }
  function aiUnd(x) { var c = S.chart, u = String(x || '').trim().toUpperCase(); return u || (c && c.inst ? moodUnd(c.inst) || c.inst.name : ''); }
  var AI_TOOLS = {
    get_chart: function () {
      var c = S.chart;
      return Promise.resolve(claudeContext() + (c ? '\nMarket: ' + (CD.isOpen(sessionExch(c.inst.exch), Date.now()) ? 'open' : 'closed') : ''));
    },
    get_bars: function (x) {
      var c = S.chart, n = Math.max(10, Math.min(400, +x.count || 150));
      if (!x.symbol && c) return Promise.resolve('Open chart ' + label(c.inst) + ', ' + tfName(c) + ':\n' + aiBarsCsv(barsFor(c).slice(-n)));
      var inst = aiInst(x.symbol || (c && c.inst.symbol)), iv = AI_IV[x.timeframe || '15m'] || AI_IV['15m'];
      if (!inst) return Promise.reject(new Error('Unknown symbol ' + x.symbol + '. Try search_symbols.'));
      var days = iv[1] === 1440 ? Math.ceil(n * 1.5) + 7 : Math.ceil(n * iv[1] / 375 * 1.6) + 4;
      return fetchCandles(inst, iv[0], Date.now() - days * 86400000, Date.now()).then(function (b) {
        b = CD.goodBars(b).bars.slice(-n);
        return label(inst) + ' (' + inst.exch + ':' + inst.symbol + '), ' + (x.timeframe || '15m') + ', ' + b.length + ' bars:\n' + aiBarsCsv(b);
      });
    },
    get_quotes: function (x) {
      var list = (x.symbols || []).slice(0, 20), insts = list.map(aiInst), miss = list.filter(function (s2, k) { return !insts[k]; });
      insts = insts.filter(Boolean);
      return aiFresh(insts).then(function () { return insts.map(aiQuoteLine).join('\n') + (miss.length ? '\nNot found: ' + miss.join(', ') : ''); });
    },
    search_symbols: function (x) {
      var r = CD.searchContracts(INDEXES.concat(S.insts), x.query, 15, today());
      return Promise.resolve(r.length ? r.map(function (i) { return i.exch + ':' + i.symbol + ' · ' + i.kind + (i.expiry ? ' · expiry ' + i.expiry : '') + (i.strike ? ' · strike ' + i.strike : '') + (i.lot ? ' · lot ' + i.lot : ''); }).join('\n') : 'Nothing found for ' + x.query);
    },
    get_option_chain: function (x) {
      var name = String(x.underlying || '').toUpperCase().replace(/^NIFTY 50$/, 'NIFTY').replace(/^BANK NIFTY$/, 'BANKNIFTY');
      var ox = S.insts.some(function (i) { return i.kind === 'OPTION' && i.name === name && i.exch === 'MCX'; }) ? 'MCX' : /^(SENSEX|BANKEX)$/.test(name) ? 'BFO' : 'NFO';
      var exps = CD.optionExpiries(S.insts, name, ox, today());
      if (!exps.length) return Promise.reject(new Error('No options found for ' + name));
      var exp = exps.indexOf(x.expiry) >= 0 ? x.expiry : exps[0], strikes = CD.strikesFor(S.insts, name, ox, exp), sp = INDEXES.filter(function (i) { return i.name === name; })[0] || spotInst(name, ox);
      var nS = Math.max(2, Math.min(15, +x.strikes || 8));
      return aiFresh(sp ? [sp] : []).then(function () {
        var und = undPrice(name, ox === 'MCX' ? 'MCX' : 'NSE', null) || (sp && S.ticks[keyOf(sp)] ? S.ticks[keyOf(sp)].ltp : 0);
        if (!(und > 0)) throw new Error('No price for ' + name + ' yet');
        var atm = strikes.reduce(function (a, b2) { return Math.abs(b2 - und) < Math.abs(a - und) ? b2 : a; }), ai = strikes.indexOf(atm), pick = strikes.slice(Math.max(0, ai - nS), ai + nS + 1);
        var opts = chainOptions({ name: name, ox: ox }, exp).filter(function (o) { return pick.indexOf(+o.strike) >= 0; });
        return aiFresh(opts).then(function () {
          var rows = CHAIN.rows(opts), oiOf = function (o) { var t = o && S.ticks[keyOf(o)]; return t ? t.oi || 0 : 0; }, px = function (o) { var t = o && S.ticks[keyOf(o)]; return t && t.ltp > 0 ? aiNum(t.ltp) : ''; };
          var pc = CHAIN.pcr(rows, oiOf), mp = CHAIN.maxPain(rows, oiOf);
          return name + ' options, expiry ' + exp + ' (others: ' + exps.slice(1, 4).join(', ') + '). Underlying ' + aiNum(und) + ', ATM strike ' + atm + '. Lot ' + ((opts[0] && opts[0].lot) || '?') + '.\n' +
            'PCR (these strikes) ' + (pc.pcr != null ? pc.pcr.toFixed(2) : 'n/a') + ', max pain ' + (mp ? mp.strike : 'n/a') + '\nstrike,call_ltp,call_oi,put_ltp,put_oi\n' +
            rows.map(function (r) { return r.strike + ',' + px(r.ce) + ',' + oiOf(r.ce) + ',' + px(r.pe) + ',' + oiOf(r.pe); }).join('\n');
        });
      });
    },
    get_market_mood: function (x) {
      var u = aiUnd(x.underlying), t = claudeMoodText(u, true);
      return Promise.resolve(t ? 'Market mood · ' + u + '\n' + t : 'The market mood is live only for the open chart\'s underlying (now ' + (aiUnd('') || 'none') + '). Open a ' + u + ' chart to get it.');
    },
    get_account: function () {
      var mode = acctMode();
      if (mode === 'paper') {
        var A = paper(), ks = Object.keys(A.pos || {}).filter(function (k) { return A.pos[k] && A.pos[k].qty; });
        return Promise.resolve('Paper account. Cash ' + aiNum(A.cash) + ' of capital ' + aiNum(A.capital) + '.\nOpen positions:\n' + (ks.length ? ks.map(function (k) {
          var p = A.pos[k], i = findInst(k.split(':')[0], k.split(':')[1]), t = S.ticks[k];
          return (i ? i.symbol : k) + ': qty ' + p.qty + ' @ ' + aiNum(p.avg) + (t && t.ltp ? ', last ' + aiNum(t.ltp) + ', P&L ' + aiNum((t.ltp - p.avg) * p.qty) : '');
        }).join('\n') : 'none') + '\nToday\'s fills: ' + (A.trades || []).filter(function (t2) { return t2.day === today(); }).length);
      }
      if (!liveReady()) return Promise.resolve((mode === 'kite' ? 'Kite' : 'Angel One') + ' account is not logged in.');
      return liveRefresh('all').then(function () {
        var L = S.live || {}, f = L.funds || {};
        return (mode === 'kite' ? 'Kite' : 'Angel One') + ' account. Funds: available ' + aiNum(f.available) + ', used ' + aiNum(f.used) + '.\nPositions:\n' +
          ((L.pos || []).filter(function (p) { return p.qty; }).map(function (p) { return p.symbol + ' (' + p.product + '): qty ' + p.qty + ' @ ' + aiNum(p.avg) + ', last ' + aiNum(p.ltp) + ', unrealised ' + aiNum(p.unrealized) + ', realised ' + aiNum(p.realized); }).join('\n') || 'none') +
          '\nOrders today:\n' + ((L.orders || []).slice(0, 30).map(function (o) { return o.symbol + ' ' + o.side + ' ' + o.qty + ' ' + o.type + (o.price ? ' @ ' + o.price : '') + (o.trigger ? ' trigger ' + o.trigger : '') + ' · ' + o.status + (o.avg ? ' avg ' + o.avg : '') + (o.reason ? ' · ' + o.reason : ''); }).join('\n') || 'none');
      });
    },
    get_trade_journal: function (x) {
      var from = Date.now() - Math.max(1, Math.min(365, +x.days || 30)) * 86400000;
      return DB.range('journal', '', '￿').then(function (rs) {
        rs = (rs || []).filter(function (r) { return r.time >= from; }).slice(-150);
        if (!rs.length) return 'No journal trades in that period.';
        var net = rs.reduce(function (a, r) { return a + (r.realized || 0) - (r.charges || 0); }, 0);
        return rs.length + ' fills, net realised after charges ' + aiNum(net) + '.\ntime_ist,symbol,side,qty,price,realized,charges,source,strategy\n' + rs.map(function (r) {
          return new Date(r.time + 19800000).toISOString().slice(0, 16).replace('T', ' ') + ',' + r.symbol + ',' + r.side + ',' + r.qty + ',' + aiNum(r.price) + ',' + aiNum(r.realized) + ',' + aiNum(r.charges) + ',' + r.source + ',' + (r.strat || r.tag || '');
        }).join('\n');
      });
    },
    get_mood_accuracy: function (x) {
      var u = aiUnd(x.underlying), h = [15, 30, 60].indexOf(+x.horizon) >= 0 ? +x.horizon : 15, out = [];
      if (!u) return Promise.resolve('No chart is open: name an underlying (NIFTY, BANKNIFTY…) to read its mood journal.');
      var fmtR = function (r) { return r.dir.filter(function (d) { return d.n; }).map(function (d) { return d.name + ': ' + d.verdict + ', hit ' + Math.round(d.hit * 100) + '%, edge ' + MOOD.signed(d.edge * 100) + ' bp, corr ' + (d.corr == null ? 'n/a' : d.corr.toFixed(2)) + ', ' + d.indep + ' signals'; }).join('\n') || 'no readings yet'; };
      var live = u && moodLog()[u] ? moodLog()[u].rows.filter(function (r) { return inHours(u, r[0]); }) : [], bt = S.moodBt && S.moodBt[u] && S.moodBt[u].rows;
      out.push('Mood version shown: ' + MOOD_VER_LBL[moodVer()] + ' (its flow vote and gate; the inputs are scored the same either way)');
      out.push('Live journal (' + live.length + ' minutes): ' + (live.length ? '\n' + fmtR(MOOD.evaluate(moodRowsV(u, live), h)) : 'empty'));
      out.push('Historical backtest: ' + (bt ? bt.length + ' minutes\n' + fmtR(MOOD.evaluate(moodRowsV(u, bt), h)) : 'not run in this session (Mood → accuracy → Backtest)'));
      var ms = moodSigStore(), msk = Object.keys(ms).filter(function (k) { return k.split('|')[0] === u; });
      out.push('Chart signals with the mood (a buy only under Longs only, a sell only under Shorts only), per day: ' + (msk.length ? '\n' + msk.map(function (k) {
        var p = k.split('|'), d = ms[k];
        return p[1] + ', scored after ' + p[2] + ' min, ' + p[3] + '-min chart' + (p[4] ? ' [' + MOOD_VER_LBL[p[4].slice(1)] + ']' : '') + ':\n' + Object.keys(d).sort().map(function (day) { var x = d[day], f = function (o) { return o.n + ' sig, hit ' + (o.n ? Math.round(o.hitRate * 100) + '%' : '-') + ', ' + o.pts + ' pts'; };
          return day + ': with the mood ' + f(x.agree) + ' | all ' + f(x.all) + ' | against ' + f(x.against); }).join('\n');
      }).join('\n') : 'not checked yet (Mood → Signals with the mood)'));
      var gt = moodGtStore();
      ['flat', 'hold'].forEach(function (md) { ['', '|v2', '|vboth'].forEach(function (vs) {
        var d = gt[u + '|' + md + vs];
        if (d && Object.keys(d).length) out.push('Trading the mood itself' + (vs ? ' [' + MOOD_VER_LBL[vs.slice(2)] + ']' : '') + ' (' + (md === 'flat' ? 'out on Both ways / Stand aside' : 'hold till the opposite verdict') + '), points per day: ' + Object.keys(d).sort().map(function (day) { return day + ' ' + d[day].pts + ' pts (' + d[day].trades + ' trades, ' + d[day].wins + ' won)'; }).join('; '));
      }); });
      var rg = MOOD.regimeEval(bt && bt.length ? moodRowsV(u, bt) : moodRowsV(u, live), h), fr = function (r) { return r.n ? r.n + ' min, avg move ' + r.absMove.toFixed(1) + ' bp, flow vote hit ' + (r.hit == null ? '-' : Math.round(r.hit * 100) + '%') + ' edge ' + (r.edge == null ? '-' : MOOD.signed(r.edge) + ' bp') + ' (' + r.signals + ' signals)' : 'no data'; };
      out.push('When to trade (' + (bt && bt.length ? 'backtest' : 'live journal') + ', next ' + h + ' min; an average move below your trading cost is a time to stand aside):\nBy IST hour:\n' + (rg.slots.length ? rg.slots.map(function (r) { return r.slot + 'h: ' + fr(r); }).join('\n') : 'no data') + '\nBy how much the price moved in the last 30 min:\n' + rg.vol.map(function (r) { return r.band + ': ' + fr(r); }).join('\n'));
      return cePeSection(u, h).then(function (t) { if (t) out.push(t); return u + ', next ' + h + ' minutes.\n' + out.join('\n\n'); });
    },
    get_option_recording: function (x) {
      var u = String(x.underlying || '').toUpperCase(), days = (arDays()[u] || []).slice().sort();
      if (!ATMREC.UNDERLYINGS.some(function (U) { return U.u === u; })) return Promise.resolve('Recorded underlyings: NIFTY, BANKNIFTY, SENSEX, GOLD.');
      if (!x.day) {
        var hl = arHealthLog()[u] || {}, miss = [];
        for (var dd = days[0]; days.length && dd && dd < today(); dd = CD.shiftDate(dd, -1)) { var w = new Date(dd + 'T12:00:00Z').getUTCDay(); if (w % 6 && days.indexOf(dd) < 0) miss.push(dd); }
        return Promise.resolve(u + ' recorded days: ' + (days.length ? days.map(function (d) { return d + (hl[d] ? ' — ' + hl[d] : ''); }).join('\n') : 'none yet') +
          (miss.length ? '\nWeekdays with no recording (holidays, or the app was not running): ' + miss.join(', ') : '') +
          '\nLast automatic login: ' + JSON.stringify(autoLoginLast()) + (S.arHealth && S.arHealth[u] ? '\nToday so far: ' + S.arHealth[u] : ''));
      }
      arFlush();
      return new Promise(function (ok) { setTimeout(ok, 300); }).then(function () { return arBandRows(u, x.day); }).then(function (rows) {
        var m = ATMREC.bandMinutes(rows, ATMREC.BAND_N).filter(function (r) { return (!x.from || r.time >= x.from) && (!x.to || r.time <= x.to); });
        if (!m.length) return 'No strike band recorded for ' + u + ' on ' + x.day + (days.length ? '. Recorded days: ' + days.join(', ') : '') + '.';
        return u + ' ' + x.day + ', ' + m.length + ' minutes (ATM ±' + ATMREC.BAND_N + ' strikes; OI summed over the band; mid prices).\ntime,spot,fut,atm,ce,pe,straddle,ce_oi,pe_oi,pcr,spread_pct\n' +
          (m.length > 400 ? '(first ' + (m.length - 400) + ' minutes left out: ask with from/to for them)\n' : '') + m.slice(-400).map(function (r) { return [r.time, r.spot, r.fut, r.atm, r.ce, r.pe, r.straddle, r.ceOi, r.peOi, r.pcr, r.spreadPct].map(function (v) { return v == null ? '' : v; }).join(','); }).join('\n');
      });
    },
    get_news: function (x) {
      var u = aiUnd(x.underlying) || 'NIFTY', items = (newsCache().items || []).slice().sort(function (a, b) { return b.time - a.time; }).slice(0, 25);
      return Promise.resolve(items.length ? items.map(function (n) { var sc = MOOD.scoreHeadline(n.title, u).s; return new Date(n.time + 19800000).toISOString().slice(0, 16).replace('T', ' ') + ' · ' + MOOD.signed(sc) + ' · ' + n.title + (n.source ? ' (' + n.source + ')' : ''); }).join('\n') : 'No headlines collected yet. Open the News tab to load them.');
    }
  };
  /* ---- the Claude connector: answers tool calls that Claude (in the Claude app) sends through the user's relay (relay/) ----
     While the app is open and the switch is on, it long-polls the relay, runs each call with the same read-only tools as Ask Claude,
     and posts the answer back. Every 5 minutes it uploads a short snapshot, which the relay serves while the app is closed. */
  function relayCfg() { try { return JSON.parse(LS.getItem('cd_relay') || 'null') || {}; } catch (e) { return {}; } }
  function relaySave(c) { LS.setItem('cd_relay', JSON.stringify(c)); }
  function relayStatus(t) { (S.rl || (S.rl = {})).status = t; var el = $('rlStatus'); if (el) el.textContent = t; }
  function relayFill() {
    var c = relayCfg(), u = c.base && c.secret ? CLAUDE.relayUrls(c.base, c.secret) : null;
    $('rlBase').value = c.base || ''; $('rlSecret').value = c.secret || ''; $('rlOn').checked = !!c.on;
    relayStatus((S.rl && S.rl.status) || (c.on ? 'Starting…' : u ? 'Off. Connector URL: ' + u.mcp : 'Enter the relay address and make a secret.'));
  }
  function relaySnapshot(u) {
    var parts = [['get_chart', {}], ['get_account', {}], ['get_market_mood', {}], ['get_mood_accuracy', {}]];
    return parts.reduce(function (p, x) {
      return p.then(function (acc) { return Promise.resolve().then(function () { return AI_TOOLS[x[0]](x[1]); }).catch(function (e) { return 'Error: ' + e.message; }).then(function (t) { return acc.concat([t]); }); });
    }, Promise.resolve([])).then(function (texts) {
      return http('POST', u.snapshot, JSON.stringify({ text: texts.join('\n\n') }), { 'content-type': 'application/json' });
    }).then(function () { S.rl.snapAt = Date.now(); }, function (e) { log('Claude connector snapshot: ' + e.message); });
  }
  function relayLoop() {
    var R = S.rl || (S.rl = {});
    if (R.running) return;
    var c = relayCfg(), u = c.on && c.base && c.secret ? CLAUDE.relayUrls(c.base, c.secret) : null;
    if (!u) { if (c.on) relayStatus('The relay address is not valid (it must be https).'); return; }
    R.running = true; R.gen = (R.gen || 0) + 1;
    var gen = R.gen, wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
    var still = function () { var k = relayCfg(); return k.on && k.base === c.base && k.secret === c.secret && R.gen === gen; };
    var round = function () {
      if (!still()) { R.running = false; relayStatus('Off.'); return; }
      // keeps answering in the background too (the live-data service keeps the app running): on one phone, asking Claude means ChartDesk is not on screen
      if (!R.snapAt || Date.now() - R.snapAt > 300000) { R.snapAt = Date.now(); relaySnapshot(u); }
      return http('GET', u.poll, null, {}).then(function (r) {
        if (r.status === 204) { if (!/^Connected/.test(R.status || '')) relayStatus('Connected. Waiting for Claude.'); return round(); }
        if (r.status !== 200) { relayStatus(r.status === 404 ? 'The relay refused the secret: set the same RELAY_SECRET in the Worker.' : 'Relay answered HTTP ' + r.status + (r.text ? ': ' + String(r.text).slice(0, 120) : '')); return wait(15000).then(round); }
        var job = JSON.parse(r.text), fn = AI_TOOLS[job.name];
        log('Claude connector: ' + CLAUDE.label(job.name, job.input));
        relayStatus('Connected. Last request ' + new Date(Date.now() + 19800000).toISOString().slice(11, 16) + ': ' + CLAUDE.label(job.name, job.input));
        return (fn ? Promise.resolve().then(function () { return fn(job.input || {}); }) : Promise.reject(new Error('No such tool')))
          .then(function (t) { return { id: job.id, text: t }; }, function (e) { return { id: job.id, text: 'Error: ' + e.message, error: true }; })
          .then(function (res) { return http('POST', u.result, JSON.stringify(res), { 'content-type': 'application/json' }); })
          .then(round);
      }, function (e) { relayStatus('Cannot reach the relay (' + e.message + '). Trying again.'); return wait(10000).then(round); });
    };
    relayStatus('Connecting…');
    round();
  }
  function claudeAsk(q) {
    var cfg = claudeCfg(), ch = claudeChat();
    q = String(q || '').trim();
    if (!q || ch.busy) return;
    if (!cfg.key) { ch.err = 'Add your Claude API key first.'; renderSheet(); return; }
    var body = CLAUDE.request(cfg.model || CLAUDE.MODELS[0][0], ch.msgs, claudeContext(), q, CLAUDE.TOOLS), round = 0;
    ch.msgs.push({ role: 'user', content: q }); ch.busy = true; ch.err = ''; ch.status = 'Claude is thinking…';
    renderSheet();
    var step = function () {
      if (++round >= 8) body.tool_choice = { type: 'none' };   // enough looking: answer with what it has
      return http('POST', CLAUDE.URL, JSON.stringify(body), CLAUDE.headers(cfg.key)).then(function (r) {
        var out = CLAUDE.reply(r.status, r.text);
        if (out.error) throw new Error(out.error);
        if (!out.tools) return out.text;
        ch.status = 'Claude is checking ' + out.tools.map(function (t) { return CLAUDE.label(t.name, t.input); }).join(' · ') + '…';
        if (S.sheet === 'claude') renderSheet();
        return Promise.all(out.tools.map(function (t) {
          var fn = AI_TOOLS[t.name];
          log('Claude reads ' + CLAUDE.label(t.name, t.input));
          return (fn ? Promise.resolve().then(function () { return fn(t.input || {}); }) : Promise.reject(new Error('No such tool')))
            .then(function (txt) { return { id: t.id, text: txt }; }, function (e) { return { id: t.id, text: 'Error: ' + e.message, error: true }; });
        })).then(function (res) { body.messages.push(out.turn, CLAUDE.toolResults(res)); return step(); });
      });
    };
    step().then(function (text) {
      ch.msgs.push({ role: 'assistant', content: text });
    }).catch(function (e) {
      ch.msgs.pop();   // the question stays in the box to send again
      ch.err = e.message; ch.retry = q;
      log('Claude: ' + e.message);
    }).then(function () { ch.busy = false; ch.status = ''; if (S.sheet === 'claude') { renderSheet(); var l = $('aiLog'); if (l) l.scrollTop = l.scrollHeight; } });
  }
  function aiMd(t) {   // the little markdown Claude uses: bold, bullets, line breaks
    return esc(t).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/^#+\s*(.+)$/gm, '<b>$1</b>').replace(/^\s*[-*•]\s+/gm, '• ').replace(/\n/g, '<br>');
  }
  function claudeHtml() {
    var c = S.chart, cfg = claudeCfg(), ch = claudeChat();
    $('sheetTitle').textContent = 'Ask Claude · ' + (c && c.inst ? label(c.inst) : '');
    var setup = '<label for="aiKey">Claude API key</label><input id="aiKey" type="password" autocomplete="off" spellcheck="false" placeholder="sk-ant-…" value="' + esc(cfg.key || '') + '">' +
      '<label for="aiModel">Model</label><select id="aiModel">' + CLAUDE.MODELS.map(function (m) { return '<option value="' + m[0] + '"' + ((cfg.model || CLAUDE.MODELS[0][0]) === m[0] ? ' selected' : '') + '>' + m[1] + '</option>'; }).join('') + '</select>' +
      '<div class="grid"><button type="button" class="primary" data-ai="save">Save</button></div>' +
      '<p class="note">Get a key at console.anthropic.com → API keys. API use is billed by Anthropic to that account, separately from a Claude.ai subscription. The key stays on this phone and goes only to api.anthropic.com.</p>';
    if (!cfg.key || S.aiSetup) return '<p class="note">Claude looks up what each question needs from the app by itself: candles for any symbol and timeframe, live quotes, the option chain, the market mood, your account and journals, and the news. It explains and suggests; it cannot place or change orders.</p>' + setup;
    var log1 = ch.msgs.map(function (m) { return '<div class="aimsg ' + (m.role === 'user' ? 'me' : 'ai') + '">' + (m.role === 'user' ? esc(m.content) : aiMd(m.content)) + '</div>'; }).join('');
    return '<div id="aiLog">' + (log1 || '<p class="note">Ask anything about the market, this chart or your trading, or tap a question. Claude fetches the data it needs from the app.</p>') +
      (ch.busy ? '<div class="aimsg ai note">' + esc(ch.status || 'Claude is thinking…') + '</div>' : '') + '</div>' +
      (ch.err ? '<p class="note down">' + esc(ch.err) + '</p>' : '') +
      '<div class="tf aiq">' + CLAUDE.QUICK.map(function (q) { return '<button type="button" data-aiq="' + q[0] + '"' + (ch.busy ? ' disabled' : '') + '>' + { chart: 'Analyse chart', mood: 'Read the mood', position: 'My position', options: 'Buy options now?', journal: 'Journal accuracy' }[q[0]] + '</button>'; }).join('') + '</div>' +
      '<textarea id="aiQ" rows="2" placeholder="Ask Claude about this chart…">' + esc(ch.retry || '') + '</textarea>' +
      '<div class="grid"><button type="button" class="primary" data-ai="send"' + (ch.busy ? ' disabled' : '') + '>Send</button><button type="button" data-ai="clear">New chat</button><button type="button" data-ai="setup">Key &amp; model</button></div>' +
      '<p class="note">Model: ' + esc(((CLAUDE.MODELS.filter(function (m) { return m[0] === (cfg.model || CLAUDE.MODELS[0][0]); })[0]) || [0, cfg.model])[1]) + '. Analysis, not financial advice.</p>';
  }
  /* ---------- market mood: India VIX regime, news veto, ATM OI structure (see mood.js); entries stay yours ---------- */
  var VIX_TOKEN = '99926017';
  function moodOn() { return LS.getItem('cd_mood') !== '0'; }
  function moodWarnOn() { return LS.getItem('cd_mood_warn') !== '0'; }
  function vixInst() {
    if (S.vixFor === S.insts && S.vix1) return S.vix1;
    var i = (S.insts || []).filter(function (x) { return x.exch === 'NSE' && String(x.token) === VIX_TOKEN; })[0];
    S.vixFor = S.insts;
    S.vix1 = i || { exch: 'NSE', token: VIX_TOKEN, symbol: 'India VIX', name: 'INDIA VIX', kind: 'INDEX', tick: 0.0025, lot: 1 };
    return S.vix1;
  }
  /* Open interest per contract, once a minute, for every option on the strip (ATM ± the window). Kept per contract, so when the ATM strike
     moves, the new strike already has its history; today's closed 15-minute OI candles (fetched for the OI change) fill in before that. */
  function moodOiRecord(a) {
    var m = S.oiHist || (S.oiHist = {}), now = Date.now(), d = today();
    (a.subs || []).forEach(function (o) {
      if (o.kind !== 'OPTION') return;
      var k = keyOf(o), t = S.ticks[k];
      if (!t || !(t.oi > 0)) return;
      var h = m[k];
      if (!h || h.day !== d) h = m[k] = { day: d, hist: [] };
      var last = h.hist[h.hist.length - 1];
      if (last && now - last.t < 60000) { last.oi = t.oi; return; }
      h.hist.push({ t: now, oi: t.oi });
      if (h.hist.length > 400) h.hist.shift();
    });
  }
  function contractOi(inst) {
    var k = keyOf(inst), h = S.oiHist && S.oiHist[k], rec = h && h.day === today() ? h.hist : [], seed = (S.oiSeed && S.oiSeed[k]) || [];
    var first = rec.length ? rec[0].t : Infinity;
    return seed.filter(function (p) { return p.t < first; }).concat(rec);
  }
  function oiLegs(list) { return list.filter(Boolean).map(function (o) { return { side: /CE$/.test(o.opt || o.symbol) ? 'CE' : 'PE', hist: contractOi(o) }; }); }
  /* The flow layer's inputs, once a minute: the future's price and OI, the option band's OI (ATM ± the strikes on the strip) and the ATM IV skew.
     The band and the skew start again when the ATM strike moves; the future's history runs all day. */
  /* The mood's 15-minute histories (futures, straddle, skew, option OI) live in memory, and Android can restart the app in
     the background (more so in the evening, away from the app): they are saved once a minute and come back on start for the
     same day, when the save is under 15 minutes old. Only the last 30 minutes of the per-strike histories are kept. */
  var MOOD_MEM = 'cd_mood_mem';
  function moodMemSave() {
    var now = Date.now(), cut = now - 1800000, oi = {}, fl = {}, recent = function (h) { return (h || []).filter(function (p) { return p.t >= cut; }); };
    Object.keys(S.oiHist || {}).forEach(function (k) { var h = S.oiHist[k], x = recent(h.hist); if (x.length) oi[k] = { day: h.day, hist: x }; });
    Object.keys(S.moodFlow || {}).forEach(function (u) {
      var f = S.moodFlow[u], sb = {};
      Object.keys(f.skewBy || {}).forEach(function (k) { var x = recent(f.skewBy[k]); if (x.length) sb[k] = x; });
      fl[u] = Object.assign({}, f, { skewBy: sb, skew: recent(f.skew) });
    });
    try { LS.setItem(MOOD_MEM, JSON.stringify({ day: today(), at: now, flow: fl, oi: oi })); } catch (e) { log('Mood history not saved: ' + e.message); }
  }
  function moodMemLoad() {
    var m = null;
    try { m = JSON.parse(LS.getItem(MOOD_MEM) || 'null'); } catch (e) { m = null; }
    if (!m || m.day !== today() || !(Date.now() - m.at <= 900000)) return;
    S.moodFlow = m.flow || {}; S.oiHist = m.oi || {};
  }
  function moodMemTick() {
    var mi = Math.floor(Date.now() / 60000);
    if (S.moodMemMin === mi) return;
    S.moodMemMin = mi; moodMemSave();
  }
  function moodFlowRecord(a) {
    var m = S.moodFlow || (S.moodFlow = {}), f = m[a.u], now = Date.now();
    if (!f || f.day !== today()) f = m[a.u] = { day: today(), strike: null, fut: [], basis: [], skew: [], skewBy: {}, strad: [] };
    f.strike = a.strike;
    var push = function (arr, rec) {
      var last = arr[arr.length - 1];
      if (last && now - last.t < 60000) { Object.assign(last, rec); return; }
      rec.t = now; arr.push(rec);
      if (arr.length > 400) arr.shift();
    };
    var ft = a.fut && S.ticks[keyOf(a.fut)], rt = a.refKey && S.ticks[a.refKey];
    if (ft && ft.ltp > 0 && ft.oi > 0) push(f.fut, { px: ft.ltp, oi: ft.oi });
    if (ft && rt && ft.ltp > 0 && rt.ltp > 0 && a.exch !== 'MCX') push(f.basis || (f.basis = []), { basis: ft.ltp - rt.ltp, spot: rt.ltp });
    var xi = moodXInsts(a.u);
    [['usd', xi.usd], ['crude', xi.crude]].forEach(function (x) { var xt = x[1] && S.ticks[keyOf(x[1])]; if (xt && xt.ltp > 0) push(f[x[0]] || (f[x[0]] = []), { px: xt.ltp }); });
    var sce = a.ce && S.ticks[keyOf(a.ce)], spe = a.pe && S.ticks[keyOf(a.pe)];   // the ATM straddle runs all day, across strike moves
    if (sce && spe && sce.ltp > 0 && spe.ltp > 0) push(f.strad || (f.strad = []), { px: sce.ltp + spe.ltp, strike: a.strike });
    if (a._skewAt && now - a._skewAt < 5000) return;
    a._skewAt = now;
    var by = f.skewBy || (f.skewBy = {});   // the IV skew per strike, for the ATM strike and its neighbours, so a strike move keeps its history
    a.tracker.window(1).forEach(function (k) {
      var c = CD.findOption(S.insts, a.u, a.exch, a.expiry, k, 'CE'), p = CD.findOption(S.insts, a.u, a.exch, a.expiry, k, 'PE');
      var civ = c && ivFor(a, c), piv = p && ivFor(a, p);
      if (civ > 0 && piv > 0) push(by[k] || (by[k] = []), { skew: (piv - civ) * 100 });
    });
  }
  /* Index heavyweights for breadth, with rough index weights (%): only the direction of each one matters, not the exact weight. */
  var HEAVY = {
    NIFTY: [['HDFCBANK', 13], ['ICICIBANK', 9], ['RELIANCE', 8.5], ['INFY', 5], ['BHARTIARTL', 4.5], ['LT', 4], ['ITC', 3.5], ['TCS', 3], ['SBIN', 3], ['AXISBANK', 3]],
    BANKNIFTY: [['HDFCBANK', 28], ['ICICIBANK', 25], ['SBIN', 9], ['KOTAKBANK', 8], ['AXISBANK', 8], ['BANKBARODA', 3], ['FEDERALBNK', 3], ['IDFCFIRSTB', 3], ['AUBANK', 3], ['INDUSINDBK', 3]],
    FINNIFTY: [['HDFCBANK', 30], ['ICICIBANK', 20], ['BAJFINANCE', 8], ['AXISBANK', 7], ['SBIN', 7], ['KOTAKBANK', 6], ['SHRIRAMFIN', 4], ['BAJAJFINSV', 4]],
    SENSEX: [['HDFCBANK', 15], ['ICICIBANK', 10], ['RELIANCE', 10], ['INFY', 6], ['BHARTIARTL', 5], ['LT', 5], ['ITC', 4], ['TCS', 4], ['SBIN', 3.5], ['AXISBANK', 3.5]]
  };
  /* Bank Nifty's flow also reads the Nifty futures against their VWAP: on the November data Nifty's VWAP side called
     Bank Nifty better than Bank Nifty's own (+4,794 against +2,448 points over 19 days, waiting 5 minutes) */
  function niftyFutFor(u) {
    if (u !== 'BANKNIFTY' && u !== 'SENSEX') return null;
    var a = atmFor('NIFTY');
    if (a && a.fut) return a.fut;
    if (S.nfutFor !== S.insts || !S.nfutDay || S.nfutDay !== today()) { S.nfutFor = S.insts; S.nfutDay = today(); S.nfut = CD.nearestFuture(S.insts, 'NIFTY', 'NFO', today()) || null; }
    return S.nfut;
  }
  /* gold watches Bank Nifty's futures VWAP side turned over (watch-only): in November, Bank Nifty above its VWAP went with
     gold easing (53% of 15-minute calls, t about 1.9, not yet significant) */
  function bnFutFor(u) {
    if (!/^GOLD/.test(u)) return null;
    var a = atmFor('BANKNIFTY');
    if (a && a.fut) return a.fut;
    if (S.bnfutFor !== S.insts || S.bnfutDay !== today()) { S.bnfutFor = S.insts; S.bnfutDay = today(); S.bnfut = CD.nearestFuture(S.insts, 'BANKNIFTY', 'NFO', today()) || null; }
    return S.bnfut;
  }
  function heavyFor(u) {
    var list = HEAVY[u];
    if (!list) return [];
    if (S.heavyFor === S.insts && S.heavy && S.heavy[u]) return S.heavy[u];
    if (S.heavyFor !== S.insts) { S.heavy = {}; S.heavyFor = S.insts; }
    S.heavy[u] = list.map(function (h) { var i = bySymbol('NSE', h[0] + '-EQ'); return i ? { inst: i, w: h[1], sym: h[0] } : null; }).filter(Boolean);
    return S.heavy[u];
  }
  /* The watch-only inputs: the monthly USD/INR future (the liquid one, with history) and crude. For Indian shares and indices a weaker
     rupee and dearer crude read bearish; MCX commodities are world prices times USD/INR, so for them a weaker rupee reads bullish. */
  function moodXInsts(u, day) {
    var d = day || today(), usd = u ? CD.monthlyFuture(S.insts, 'USDINR', 'CDS', d) : null;
    if (!u) return { usd: null, crude: null, sign: -1 };
    if (/^(GOLD|SILVER|CRUDE|NATURAL|COPPER|ZINC|LEAD|NICKEL|ALUMINIUM)/.test(u)) return { usd: usd, crude: null, sign: 1 };
    return { usd: usd, crude: CD.nearestFuture(S.insts, 'CRUDEOIL', 'MCX', d), sign: -1 };
  }
  /* ---- the flow weights tuned per underlying from its own results: the live journal and the last backtest (15 minutes
     ahead), refreshed at most every 30 minutes and after each backtest, kept in cd_mood_tune. Off: the default weights. ---- */
  function tuneOn() { return LS.getItem('cd_mood_autotune') !== '0'; }
  function tuneAll() { if (!S.tune) { try { S.tune = JSON.parse(LS.getItem('cd_mood_tune') || '{}') || {}; } catch (e) { S.tune = {}; } } return S.tune; }
  function moodTuneRun(u, force) {
    var T = tuneAll(), cur = T[u], now = Date.now();
    if (!force && cur && now - cur.at < 1800000) return cur;
    var evs = [], L = moodLog()[u], bt = S.moodBt && S.moodBt[u];
    if (L && L.rows.length) evs.push(MOOD.evaluate(L.rows.filter(function (r) { return inHours(u, r[0]); }), 30));
    if (bt && bt.rows && bt.rows.length) evs.push(MOOD.evaluate(bt.rows, 30));
    else if (cur && cur.btEval) evs.push(cur.btEval);   // the last backtest's scores outlive the session
    var r = MOOD.tune(evs);
    r.at = now; r.btEval = bt && bt.rows && bt.rows.length ? { dir: evs[evs.length - 1].dir.map(function (d) { return { key: d.key, indep: d.indep, t: d.t, hit: d.hit }; }) } : cur && cur.btEval;
    r.signals = Object.keys(r.acc).reduce(function (a, k) { return a + r.acc[k].indep; }, 0);
    T[u] = r;
    try { LS.setItem('cd_mood_tune', JSON.stringify(T)); } catch (e) {}
    return r;
  }
  /* 14.10 the mood coach: the tuner keeps working out a proposal, but the flow only uses the weights you approved (none approved: the defaults) */
  function tuneApplied() { try { return JSON.parse(LS.getItem('cd_mood_applied') || '{}') || {}; } catch (e) { return {}; } }
  function tuneApprove(u, w) { var A = tuneApplied(); if (w) A[u] = { w: w, at: Date.now() }; else delete A[u]; LS.setItem('cd_mood_applied', JSON.stringify(A)); }
  function tuneW(u) { var r = moodTuneRun(u), a = tuneApplied()[u]; return tuneOn() && a ? a.w : null; }
  window.__cdTuneW = function (u) { return tuneW(u); }; window.__cdTuneApprove = function (u, w) { tuneApprove(u, w); };
  /* gold's own vote from Bank Nifty's VWAP side turned over: a side counts after it has held 5 minutes (counted in minutes,
     not calls), during NSE hours; per session. Off with cd_gold_bnvote = '0'. */
  function goldBnOn() { return LS.getItem('cd_gold_bnvote') !== '0'; }
  function goldBnVote(u, now, fl) {
    if (!/^GOLD/.test(u) || !goldBnOn()) return null;
    var mems = S.bnMem || (S.bnMem = {}), day = today(), mm = mems[u], minute = Math.floor(now / 60000);
    if (!mm || mm.day !== day) mm = mems[u] = { state: 0, day: day, min: 0 };
    if (minute !== mm.min) { mm.min = minute; var p = fl && fl.parts && fl.parts.bninv; MOOD.confirmSide(p && p.state != null ? p.state : null, mm, 5); }
    return mm.state || 0;
  }
  function btcParts(now) {   // BTCUSD: price against the session VWAP, taker buying and 15-minute momentum
    var t = S.ticks[CX.key], bars = S.cxMarket ? S.cxMarket.bars() : [];
    return { vwap: t && t.avgPrice > 0 && now - (t.seenAt || 0) < 120000 ? MOOD.vwapSide(t.ltp, t.avgPrice) : null, taker: CX.takerSide(bars, now, 15), mom: CX.momentum(bars, now, 15) };
  }
  function moodCutoffMin(u) {
    if (moodExchOf(u) !== 'NSE') return 0;   // MCX and crypto trade into the evening/24h
    var raw = LS.getItem('cd_mood_cutoff');
    return raw == null ? 780 : (+raw || 0);   // default 13:00 IST (780 min): keep holding open trends, block fresh afternoon entries
  }
  function moodFlowNow(u, now, vix, oiPart, ver, isBusy) {   // vix: the regime, which widens the futures and VWAP deadbands in a busy market
    if (u === 'BTCUSD') return moodFlowFinish(u, now, btcParts(now), ver, isBusy);
    var a = atmFor(u), f = S.moodFlow && S.moodFlow[u], ft = a && a.fut && S.ticks[keyOf(a.fut)];
    var parts = {
      fut: f ? MOOD.futBuildup(f.fut, now, 15, vix) : null,
      vwap: ft ? MOOD.vwapSide(ft.ltp, ft.avgPrice, vix) : null,
      nvwap: (function () { var nf = niftyFutFor(u), nt = nf && S.ticks[keyOf(nf)]; return nt && nt.avgPrice > 0 ? MOOD.vwapSide(nt.ltp, nt.avgPrice, vix) : null; })(),
      bninv: (function () {   // only while NSE trades: after 15:30 the Bank Nifty reading is stale
        var bf = bnFutFor(u), bt = bf && S.ticks[keyOf(bf)];
        if (!bt || !(bt.avgPrice > 0) || !CD.isOpen('NSE', now)) return null;
        var v = MOOD.vwapSide(bt.ltp, bt.avgPrice, vix);
        return v ? { state: v.state ? -v.state : 0, dev: -v.dev } : null;
      })(),
      breadth: HEAVY[u] ? MOOD.breadth(heavyFor(u).map(function (h) { var t = S.ticks[keyOf(h.inst)]; return { sym: h.sym, w: h.w, ltp: t ? t.ltp : 0, vwap: t ? t.avgPrice : 0 }; })) : null,
      band: a ? MOOD.oiStructure(MOOD.legsHist(oiLegs((a.subs || []).filter(function (o) { return o.kind === 'OPTION' && o.expiry === a.expiry; })), now, 15), now, 15) : null,   // the weekly band only
      oim: a && a.m && a.m.ce && a.m.pe ? MOOD.oiStructure(MOOD.legsHist(oiLegs([a.m.ce, a.m.pe]), now, 15), now, 15) : null,
      oi: oiPart || null,
      wmpcr: u === 'NIFTY' ? (function () { var g = expiryGapFor(a); return g ? MOOD.pcrGap(g.pcrW, g.pcrM) : null; })() : null,   // weekly vs monthly put/call: Mood 2.0 only
      skew: f ? MOOD.ivSkew((f.skewBy && a && f.skewBy[a.strike]) || f.skew || [], now, 15) : null,
      book: ft ? MOOD.bookImb(ft.totBuy, ft.totSell) : null,
      ofl: a && a.fut ? (function () { S.moodTickKeys[keyOf(a.fut)] = 1; var d = CD.deltaShare(tickList(keyOf(a.fut)), now, 15); return d && d.n >= 10 ? MOOD.deltaSide(d.share) : null; })() : null,   // net buying at the offer vs selling at the bid over 15 minutes; watch only
      basis: f && f.basis ? MOOD.futBasis(f.basis, now, 15) : null,
      usd: f && f.usd ? MOOD.crossAsset(f.usd, now, 0.05, moodXInsts(u).sign) : null,
      crude: f && f.crude ? MOOD.crossAsset(f.crude, now, 0.4) : null
    };
    return moodFlowFinish(u, now, parts, ver, isBusy);
  }
  function moodFlowFinish(u, now, parts, ver, isBusy) {
    /* hysteresis and the exit debounce, per underlying and session: the vote sees the side held; the 5-minute exit wait
       counts minutes, not calls (the mood is worked out many times a minute), and a new side counts at once */
    var mems = S.flMem || (S.flMem = {}), day = today(), mk = ver === 2 ? u + '#2' : u, mm = mems[mk];   // Mood 2.0 keeps its own hysteresis memory
    if (!mm || mm.day !== day) mm = mems[mk] = { state: 0, zeroStreak: 0, day: day, min: 0 };
    var r = MOOD.flow(parts, ver === 2 ? MOOD.weights2(u) : tuneW(u), mm.state), minute = Math.floor(now / 60000);
    if (r.state != null) {
      if (isBusy) r.state = 0;
      var cut = moodCutoffMin(u), dNow = new Date(now + 19800000), mIst = dNow.getUTCHours() * 60 + dNow.getUTCMinutes();
      if (mm.state === 0 && r.state !== 0 && cut > 0 && mIst >= cut) r.state = 0;
      if (minute !== mm.min) { mm.min = minute; r.state = MOOD.smoothFlow(r.state, mm, 5); }
      else r.state = r.state !== 0 ? MOOD.smoothFlow(r.state, mm, 5) : mm.state;
    }
    r.parts = parts; r.u = u; r.tune = ver !== 2 && tuneOn() && tuneAll()[u] ? Object.assign({}, tuneAll()[u], { w: tuneW(u) || MOOD.FLOW_W }) : null;
    return r;
  }
  function moodUnd(inst) { return inst && CX.isCrypto(inst) ? (btcMoodOn() ? 'BTCUSD' : null) : inst && inst.name && underlyingFor(inst) ? inst.name : null; }
  function btcMoodOn() { return btcOn() && LS.getItem('cd_btc_mood') !== '0'; }
  function btcBgOn() { return btcMoodOn() && moodUOn('BTCUSD'); }   // BTCUSD in the background (watchlist strip, notification, journal)
  function niftyMasterOn() { return LS.getItem('cd_nifty_master') !== '0'; }
  /* Mood versions: '1' the old mood (the default, unchanged), '2' Mood 2.0, 'both' a side is allowed only where both allow it. */
  function moodVer() { var v = LS.getItem('cd_mood_ver'); return v === '2' || v === 'both' ? v : '1'; }
  function moodVerSet(v) {   // one switch for every screen: the live mood, the chart, the journal views, replay, the notification and the bot's gate
    LS.setItem('cd_mood_ver', v === '2' || v === 'both' ? v : '1'); S.nmC = null; S.mbAt = 0;
    try { renderSheet(); } catch (e) { /* no sheet open */ }
    moodRender(); moodBoardRender(true);
    if (S.chart && S.chart.inst && moodUnd(S.chart.inst) && (indCfg().mood || indCfg().moodg)) scheduleIndicators();
  }
  var MOOD_VER_LBL = { '1': 'Old mood', '2': 'Mood 2.0', both: 'Both' };
  /* the journal (or a backtest) as the chosen mood version reads it: Mood 2.0 and Both are rebuilt from the logged inputs (mood.js rowsFor); remembered per rows array */
  function moodRowsV(u, rows, ver) {
    ver = ver || moodVer();
    if (ver === '1' || !rows) return rows;
    var cut = moodCutoffMin(u), m = S.rvMemo || (S.rvMemo = {}), k = u + '|' + ver, c = m[k];
    if (c && c.src === rows && c.n === rows.length && c.last === (rows.length ? rows[rows.length - 1][0] : 0) && c.cut === cut) return c.out;
    var out = MOOD.rowsFor(rows, u, ver, cut);
    m[k] = { src: rows, n: rows.length, last: rows.length ? rows[rows.length - 1][0] : 0, cut: cut, out: out };
    return out;
  }
  function moodNow(u, ver) {
    ver = ver || moodVer();
    if (ver !== 'both') return moodNowV(u, ver === '2' ? 2 : 1);
    var a = moodNowV(u, 1), b = moodNowV(u, 2), m = Object.assign({}, b);
    m.v1 = a; m.v2 = b; m.gate = MOOD.bothGate(a.gate, b.gate); m.gateRaw = MOOD.bothGate(a.gateRaw, b.gateRaw);
    m.master = a.master || b.master;
    return m;
  }
  function moodNowV(u, ver) {
    var m = moodNowOwn(u, ver);
    m.gateRaw = m.gate; m.ver = ver;
    if ((u === 'BANKNIFTY' || u === 'SENSEX') && niftyMasterOn() && atmFor('NIFTY')) {   // Nifty, the master filter: its one-sided verdict blocks the opposite side
      var nc = S.nmC || (S.nmC = {}), c = nc[ver], now = Date.now();
      if (!c || now - c.at > 5000) c = nc[ver] = { at: now, g: moodNowOwn('NIFTY', ver).gate };
      m.gate = MOOD.masterFilter(m.gate, c.g); m.master = c.g.label;
    }
    return m;
  }
  function moodBusy(u) {   // Mood 2.0: is the last half hour among the busiest third this market has seen (journal or backtest)? null with too little history
    var bt = S.moodBt && S.moodBt[u] && S.moodBt[u].rows, lg = moodLog()[u], rows = bt && bt.length ? bt : lg ? lg.rows : [], live = lg ? lg.rows : [], m = S.busyMemo || (S.busyMemo = {}), c = m[u];
    if (!c || c.n !== rows.length) c = m[u] = { n: rows.length, cut: MOOD.busyCut(rows.filter(function (r) { return inHours(u, r[0]); })) };
    return c.cut == null ? null : MOOD.busyNow(live.filter(function (r) { return inHours(u, r[0]); }), c.cut);
  }
  function moodNowOwn(u, ver) {
    var now = Date.now(), items = newsCache().items || [], btc = u === 'BTCUSD', n = btc ? { state: 0, mood: 0, score: 0, n: 0, top: [] } : MOOD.newsMood(items, now, u);   // the Indian business news says little about bitcoin
    var mcx = btc || /^(GOLD|SILVER|CRUDE|NATURAL|NATGAS|COPPER|ZINC|LEAD|ALUMIN|NICKEL)/.test(u);
    var vt = S.ticks[keyOf(vixInst())], v = !mcx && vt ? MOOD.vixRegime(vt.ltp, vt.prevClose) : null;
    var oa = atmFor(u), o = oa && oa.ce && oa.pe ? MOOD.oiStructure(MOOD.legsHist(oiLegs([oa.ce, oa.pe]), now, 15), now, 15) : { state: null, ceChg: 0, peChg: 0, pcr: 0, crowd: '' };
    var bz = ver === 2 ? moodBusy(u) : null;
    var fl = moodFlowNow(u, now, v, o, ver, !!(bz && bz.busy)), at = atmFor(u), rt = at && at.refKey && S.ticks[at.refKey], fh = S.moodFlow && S.moodFlow[u];
    var sd = fh ? MOOD.straddle(fh.strad || [], now, { spotOpen: rt ? rt.open : 0, spot: rt ? rt.ltp : 0 }) : null;
    var evr = MOOD.eventRisk(now, null, btc);   // BTC: the half hour around a US release, at any hour
    var bg = MOOD.gate({ news: n.state, oi: o.state, flow: fl.state, vwap: fl.parts && fl.parts.vwap && fl.parts.vwap.state != null ? fl.parts.vwap.state : null, flowInfo: /^GOLD/.test(u), newsInfo: ver === 2, bnVote: goldBnVote(u, now, fl), vix: v, straddle: sd, event: evr });
    var cp = /^(NIFTY|BANKNIFTY|SENSEX)$/.test(u) ? MOOD.cePeNow(S.bandHist && S.bandHist[u], now, 5, 0.5, 2) : null;
    if (cp && cp.tips.length) bg.tips = (bg.tips || []).concat(cp.tips);   // watch only: a tip, never a vote
    if (bz && bz.busy && !/^GOLD/.test(u)) bg.tips = (bg.tips || []).concat('Busy last 30 min (' + bz.move.toFixed(2) + '%): the flow vote is ignored, it has been wrong more often than right after moves this big');
    return { u: u, news: n, vix: v, oi: o, flow: fl, strad: sd, event: evr, band: MOOD.bandPreview(S.bandHist && (S.bandHist[u] || (u === 'GOLDM' ? S.bandHist.GOLD : null)), now, 15), gate: bg, headlines: items.length, newsAt: newsCache().at };
  }
  var OI_KIND = { put_write: 'fresh put writing', call_unwind: 'call writers covering', call_write: 'fresh call writing', put_unwind: 'put writers covering' };
  var MOOD_ICON = { 'Longs only': '▲', 'Shorts only': '▼', 'Both ways': '◆', 'Stand aside': '■' };
  /* The mood on a replayed chart: rebuilt from that day's candles up to the replayed minute (mood.js replay: futures buildup with OI,
     VWAP, heavyweight breadth, India VIX), like the backtest. The day's future, its OI, the heavyweights and VIX load once per day. */
  function rpMoodNow(c) {
    var u = moodUnd(c.inst), day = dayOf(c.replay.cut), ox = c.inst.exch === 'MCX' ? 'MCX' : c.inst.exch === 'BFO' || c.inst.exch === 'BSE' ? 'BFO' : 'NFO';
    if (!u) return null;
    var R = S.rpMood && S.rpMood.k === u + day && S.rpMood.c === c ? S.rpMood : null;
    if (!R) {
      var rx = moodXInsts(u, day);
      R = S.rpMood = { k: u + day, c: c, day: day, busy: true, oi: [], fut: CD.nearestFuture(S.insts, u, ox, day), vix: ox === 'MCX' ? null : vixInst(), heavy: heavyFor(u), nfut: (u === 'BANKNIFTY' || u === 'SENSEX') ? CD.nearestFuture(S.insts, 'NIFTY', 'NFO', day) : null, bnfut: /^GOLD/.test(u) ? CD.nearestFuture(S.insts, 'BANKNIFTY', 'NFO', day) : null, usd: rx.usd, crude: rx.crude };
      var list = [R.fut, R.vix, R.usd, R.crude, R.nfut, R.bnfut].concat(R.heavy.map(function (h) { return h.inst; })).filter(Boolean);
      list.reduce(function (p, i) { return p.then(function () { return keyOf(i) === c.key ? true : rpEnsureDay(i, day); }); }, Promise.resolve())
        .then(function () {
          if (!R.fut) return null;
          var from = dayStartMs(day);
          return queued(function () { return api('POST', OI_PATH, { exchange: R.fut.exch, symboltoken: R.fut.token, interval: 'ONE_MINUTE', fromdate: istFmt(from), todate: istFmt(Math.min(Date.now(), from + 86400000 - 1000)) }, true); })
            .then(function (rows) { R.oi = CD.parseOiRows(rows); }, function (e) { handleApiError('Replay mood OI', e); });
        })
        .then(function () { R.busy = false; if (S.chart === c && c.replay) { moodRender(); if (S.sheet === 'mood') renderSheet(); } });
    }
    if (R.busy) return { loading: true, day: day, u: u };
    var cut = c.replay.cut, same = function (b) { return dayOf(b.time) === day; };
    var spot = seriesOf(c, rpSpotInst(c, u, c.inst.exch, day) || c.inst).filter(same);
    var isCx = CX.isCrypto(c.inst);
    var rp = function (w) { return MOOD.replay({ weights: w, crypto: isCx, flowInfo: /^GOLD/.test(u), bnVote: /^GOLD/.test(u) && goldBnOn(), cutoffMin: moodCutoffMin(u), spot: spot, nfut: R.nfut ? seriesOf(c, R.nfut).filter(same) : null, bnfut: R.bnfut ? seriesOf(c, R.bnfut).filter(same) : null, fut: isCx ? spot : R.fut ? seriesOf(c, R.fut).filter(same) : [], futOi: R.oi.filter(function (p) { return p.time <= cut; }),
      usdSign: moodXInsts(u, day).sign, vix: R.vix ? seriesOf(c, R.vix).filter(same) : [], usd: R.usd ? seriesOf(c, R.usd).filter(same) : null, crude: R.crude ? seriesOf(c, R.crude).filter(same) : null, heavy: R.heavy.map(function (h) { return { sym: h.sym, w: h.w, bars: seriesOf(c, h.inst).filter(same) }; }) }); };
    var ver = moodVer(), rows = rp(ver === '2' ? MOOD.weights2(u) : null);   // Mood 2.0: its weights (news is not replayed, so it never blocks here either)
    if (ver === 'both' && rows.last) { var r1 = rp(null); if (r1.last) { rows.last.gate = MOOD.bothGate(r1.last.gate, rows.last.gate); } }
    return rows.last ? { u: u, day: day, at: rows.last.t, gate: rows.last.gate, last: rows.last } : { loading: false, empty: true, day: day, u: u };
  }
  /* the compact mood strip under the chart's tool bar: the verdict, the money-flow dot and the layers, in one line */
  function moodStripOn() { return LS.getItem('cd_mood_strip') !== '0'; }
  function moodStripRender(u, m) {
    var el = $('moodStrip');
    if (!el) return;
    var show = !!(u && m && moodStripOn());
    if (el.hidden === show) el.hidden = !show;
    if (!show) return;
    var g = m.gate, fs = m.flow.state == null ? null : m.flow.score, cls = WM_CLS[g.label], indOn = !!(indCfg().mood || indCfg().moodg);
    var sw = function (x, up, dn, flat) { return x === 1 ? '<b class="up">' + up + '</b>' : x === -1 ? '<b class="down">' + dn + '</b>' : x === 0 ? '<b>' + flat + '</b>' : '<b>…</b>'; };
    el.innerHTML = '<span class="sv ' + cls + '">' + MOOD_ICON[g.label] + ' ' + g.label + (g.size === 0 ? ' · 0×' : g.size < 1 ? ' · ½' : '') + '</span>' +
      '<span class="smeter' + (fs == null ? ' wait' : '') + '"><i style="left:' + (fs == null ? 50 : Math.max(0, Math.min(100, (fs + 1) * 50))).toFixed(0) + '%"></i></span>' +
      (g.event ? '<span class="down">⚠ ' + esc(g.event) + '</span>' : '') +
      '<span class="mver" data-mstripver style="margin-left:auto" title="Switch mood version">' + { '1': 'v1', '2': '2.0', both: 'Both' }[moodVer()] + ' ⇄</span>' +
      '<span class="mver' + (indOn ? ' on' : '') + '" data-mstripind title="Toggle mood chart indicator">' + (indOn ? 'Pane On' : 'Pane Off') + '</span>';
  }
  function moodRender() {
    var el = $('moodChip'), c = S.chart, u = moodOn() && c && c.inst ? moodUnd(c.inst) : null;
    if (!el) return;
    el.hidden = !u;
    if (!u || c.replay) moodStripRender(null);
    if (!u) return;
    if (c.replay) {
      var rm = rpMoodNow(c);
      if (!rm || rm.loading || rm.empty) { el.textContent = '⏪ mood…'; el.className = 'moodchip'; return; }
      el.textContent = '⏪ ' + MOOD_ICON[rm.gate.label] + ' ' + rm.gate.label + (rm.gate.size < 1 ? ' · ½' : '');
      el.className = 'moodchip ' + (rm.gate.label === 'Longs only' ? 'up' : rm.gate.label === 'Shorts only' ? 'down' : rm.gate.label === 'Stand aside' ? 'aside' : '');
      return;
    }
    var m = moodNow(u), g = m.gate;
    moodStripRender(u, m);
    el.textContent = MOOD_ICON[g.label] + ' ' + g.label + (g.size < 1 ? ' · ½' : '');
    el.className = 'moodchip ' + (g.label === 'Longs only' ? 'up' : g.label === 'Shorts only' ? 'down' : g.label === 'Stand aside' ? 'aside' : '');
  }
  function rpMoodHtml(c) {
    var rm = rpMoodNow(c), pc = function (x) { return (x >= 0 ? '+' : '') + x.toFixed(2) + '%'; };
    $('sheetTitle').textContent = 'Market mood · replay';
    if (!rm || rm.loading) return '<p class="note">Loading ' + (rm ? rm.u + ' ' + rm.day : '') + ': the future and its open interest, the heavyweights and India VIX for that day…</p>';
    if (rm.empty) return '<p class="note">No candles for the replayed day yet.</p>';
    var L = rm.last, g = rm.gate, st = function (x) { return x == null ? 'not enough data yet' : x > 0 ? '<b class="up">bullish</b>' : x < 0 ? '<b class="down">bearish</b>' : 'neutral'; };
    return '<p class="note" style="font-size:15px"><b>' + MOOD_ICON[g.label] + ' ' + g.label + '</b> at ' + new Date(rm.at + 19800000).toISOString().slice(0, 16).replace('T', ' ') + ' · size ' + (g.size < 1 ? '½ (VIX high)' : 'normal') + '</p>' +
      (g.why.length ? '<p class="note">' + g.why.map(esc).join('<br>') + '</p>' : '<p class="note">No layer blocks either direction.</p>') +
      '<table class="kv"><tr><td><b>Regime</b><br>India VIX</td><td>' + (L.vix ? fmt(L.vix.vix) + ' · <b>' + L.vix.level + '</b>' : 'n/a') + '</td></tr>' +
      '<tr><td><b>Flow</b><br>vote</td><td>' + st(L.flow.state) + (L.flow.state != null ? ' · score ' + MOOD.signed(L.flow.score) + ' · ' + L.flow.agree + ' of ' + L.flow.n + ' agree' : '') +
      '<div class="note">Futures (15 min): ' + (L.fut && L.fut.state != null ? L.fut.label + ', price ' + pc(L.fut.pxChg) + ', OI ' + pc(L.fut.oiChg) : 'not enough data') + '</div>' +
      '<div class="note">Future vs VWAP: ' + (L.vwap ? (L.vwap.dev >= 0 ? 'above' : 'below') + ' by ' + Math.abs(L.vwap.dev).toFixed(2) + '%' : 'n/a') + '</div>' +
      '<div class="note">Heavyweights above VWAP: ' + (L.breadth && L.breadth.state != null ? Math.round(L.breadth.up * 100) + '% of the weight' : 'n/a') + '</div></td></tr></table>' +
      '<p class="note">Replayed from that day\'s candles, minute by minute, with nothing from later in the day. News, option OI, IV skew and the straddle are not replayed: there is no history for them.</p>';
  }
  /* the money-flow score (-1 bearish … +1 bullish) as a meter with its vote thresholds marked */
  function moodMeter(score, label) {
    var on = score != null && isFinite(score), x = on ? Math.max(0, Math.min(100, (score + 1) * 50)) : 50;
    return '<div class="meter' + (on ? '' : ' wait') + '"><div class="mtrack"><i class="mth" style="left:32.5%"></i><i class="mth" style="left:67.5%"></i><b class="' + (on && score >= 0.35 ? 'up' : on && score <= -0.35 ? 'down' : '') + '" style="left:' + x.toFixed(1) + '%"></b></div>' +
      '<div class="mlab"><span>Bearish</span><span>' + esc(label) + ' ' + (on ? MOOD.signed(score) : 'warming up') + '</span><span>Bullish</span></div></div>';
  }
  /* today so far from the mood journal: the gate as coloured bands under the price line */
  var GATE_CLS = { 1: 'up', '-1': 'down', 0: 'both', 2: 'aside' }, GATE_NAME = { 1: 'Longs only', '-1': 'Shorts only', 0: 'Both ways', 2: 'Stand aside' };
  /* the market each mood belongs to, for its hours: NSE for the indices and stocks, MCX for commodities, crypto round the clock */
  function moodExchOf(u) { return u === 'BTCUSD' ? 'CRYPTO' : /^(GOLD|SILVER|CRUDE|NATURAL|NATGAS|COPPER|ZINC|LEAD|ALUMIN|NICKEL)/.test(u) ? 'MCX' : 'NSE'; }
  function moodHours(u, ms) {   // that day's session, in ms
    var p = today().split('-').map(Number), d0 = Date.parse(today() + 'T00:00:00+05:30');
    if (ms != null) { var ds = new Date(ms + 19800000).toISOString().slice(0, 10); p = ds.split('-').map(Number); d0 = Date.parse(ds + 'T00:00:00+05:30'); }
    var ss = CD.session(moodExchOf(u), p[0], p[1], p[2]);
    return { open: d0 + ss.openMin * 60000, close: d0 + ss.closeMin * 60000 };
  }
  function inHours(u, ms) { return CD.isOpen(moodExchOf(u), ms); }
  function moodScrubText(tl, t) {   // the time, the mood and the price at a touched point of the day's bar
    if (t == null) return 'Touch the bar to read the time, the mood and the price there';
    var a = MOOD.timelineAt(tl, t);
    return new Date(a.t + 19800000).toISOString().slice(11, 16) + ' IST · <b class="g' + GATE_CLS[a.gate] + '">' + GATE_NAME[a.gate] + '</b>' + (a.px ? ' · ' + fmt(a.px) : '');
  }
  function moodScrub(e) {
    var svg = e.target.closest && e.target.closest('.mtsvg'), tl = S.moodTl, c = S.chart;
    if (!svg || !tl || !c || !c.inst || (e.type === 'pointermove' && !e.buttons && e.pointerType !== 'touch')) return;
    var r = svg.getBoundingClientRect(), f = Math.min(1, Math.max(0, (e.clientX - r.left) / Math.max(1, r.width))), t = tl.from + f * Math.max(60000, tl.to - tl.from);
    S.moodScrub = { u: moodUnd(c.inst), t: t };
    var mk = svg.querySelector('.mtmark'), x = (f * 300).toFixed(1), rd = svg.parentNode.querySelector('.mtread');
    if (mk) { mk.setAttribute('x1', x); mk.setAttribute('x2', x); mk.style.display = ''; }
    if (rd) rd.innerHTML = moodScrubText(tl, t);
  }
  function moodTodayHtml(u, now) {
    var L = moodLog()[u], hr = moodHours(u), hm0 = function (t) { return new Date(t + 19800000).toISOString().slice(11, 16); };
    if (now < hr.open) return '<div class="mtoday"><div class="mthead"><b>Today</b><span>the market opens at ' + hm0(hr.open) + '</span></div></div>';
    var tl = L && MOOD.timeline(moodRowsV(u, L.rows), hr.open, Math.min(now, hr.close));   // market hours only
    if (!tl) return '<div class="mtoday"><div class="mthead"><b>Today</b><span>the journal fills once a minute while the feed runs</span></div></div>';
    var W = 300, H = 56, span = Math.max(60000, tl.to - tl.from), X = function (t) { return ((t - tl.from) / span * W).toFixed(1); };
    var rg = tl.hi - tl.lo || 1, Y = function (p) { return (H - 6 - (p - tl.lo) / rg * (H - 12)).toFixed(1); };
    var hm = function (t) { return new Date(t + 19800000).toISOString().slice(11, 16); };
    var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" class="mtsvg">' + tl.runs.map(function (r) {
      return '<rect class="g' + GATE_CLS[r.gate] + '" x="' + X(r.from) + '" y="0" width="' + Math.max(0.8, X(r.to) - X(r.from)).toFixed(1) + '" height="' + H + '"></rect>';
    }).join('') + (tl.px.length > 1 ? '<polyline points="' + tl.px.map(function (p) { return X(p[0]) + ',' + Y(p[1]); }).join(' ') + '"></polyline>' : '') + '</svg>';
    S.moodTl = tl;   // the touch reader below the bar looks the time up in it
    var sc = S.moodScrub && S.moodScrub.u === u && S.moodScrub.t >= tl.from && S.moodScrub.t <= tl.to ? S.moodScrub.t : null;
    svg = svg.replace('</svg>', '<line class="mtmark" x1="' + (sc == null ? 0 : X(sc)) + '" x2="' + (sc == null ? 0 : X(sc)) + '" y1="0" y2="' + H + '"' + (sc == null ? ' style="display:none"' : '') + '></line></svg>');
    var axis = '<div class="mtaxis"><span style="left:0">' + hm(tl.from) + '</span>' + MOOD.hourTicks(tl.from, tl.to).map(function (t) { return '<span style="left:' + (X(t) / W * 100).toFixed(1) + '%">' + hm(t) + '</span>'; }).join('') + '</div>';
    return '<div class="mtoday"><div class="mthead"><b>Today</b><span>' + tl.changes + ' change' + (tl.changes === 1 ? '' : 's') + ' · ' + hm(tl.from) + '–' + hm(tl.to) + '</span></div>' + svg + axis +
      '<div class="mtread">' + moodScrubText(tl, sc) + '</div>' +
      '<div class="mtleg">' + [1, -1, 0, 2].filter(function (k) { return tl.share[k] > 0; }).map(function (k) { return '<span class="g' + GATE_CLS[k] + '"><i></i>' + GATE_NAME[k] + ' ' + tl.share[k] + '%</span>'; }).join('') + '</div></div>';
  }
  function moodHtml() {
    var c = S.chart, u = c && c.inst ? moodUnd(c.inst) : null;
    if (!u) return '<p class="note">The market mood is for charts with options (indices, F&amp;O stocks, MCX).</p>';
    if (c.replay) return rpMoodHtml(c);
    var m = moodNow(u), g = m.gate, now = Date.now(), pct = function (x) { return (x >= 0 ? '+' : '') + x.toFixed(1) + '%'; };
    var st = function (x) { return x === 1 ? '<b class="up">Bullish</b>' : x === -1 ? '<b class="down">Bearish</b>' : x === 0 ? 'Neutral' : 'Not enough data yet'; };
    $('sheetTitle').textContent = 'Market mood · ' + u;
    /* the gate as a card: the verdict big, its terms as chips, then one chip per layer coloured by what it says */
    var gk = { 'Longs only': 'long', 'Shorts only': 'short', 'Both ways': 'both', 'Stand aside': 'aside' }[g.label] || 'both';
    var lc = function (name, x, txt) { return '<span class="lchip ' + (x === 1 ? 'up' : x === -1 ? 'down' : x === 0 ? 'flat' : 'wait') + '"><i>' + name + '</i>' + esc(txt) + '</span>'; };
    var vixS = m.vix ? (m.vix.spike || m.vix.level === 'Elevated' ? -1 : 0) : null;
    var h = '<div class="gatecard g-' + gk + '"><div class="gbig"><span class="gico">' + MOOD_ICON[g.label] + '</span>' + g.label + '</div>' +
      '<div class="gmeta"><span>size ' + (g.size < 1 ? '½ (' + (g.event ? g.event : 'VIX is high') + ')' : 'normal') + '</span><span>setups: ' + g.mode + '</span><span>options: <b>' + g.opt + '</b></span></div>' +
      '<p class="gwhy">' + (g.why.length ? g.why.map(esc).join('<br>') : 'No layer blocks either direction.') + '</p>' +
      moodMeter(m.flow.state == null ? null : m.flow.score, 'Money flow' + (/^GOLD/.test(u) ? ' (watch)' : '')) +
      '<div class="gtime">Updated ' + new Date(now + 19800000).toISOString().slice(11, 19) + ' IST</div></div>' + moodTodayHtml(u, now) +
      '<div class="lchips">' + lc('VIX', vixS, m.vix ? m.vix.level : (/^(GOLD|SILVER|CRUDE)/.test(u) ? 'n/a' : 'waiting')) + lc('News', m.news.state, m.news.state === 1 ? 'Bullish' : m.news.state === -1 ? 'Bearish' : 'Neutral') +
        lc('ATM OI', m.oi.state, m.oi.state == null ? 'warming up' : m.oi.state === 1 ? 'Support' : m.oi.state === -1 ? 'Resistance' : 'Neutral') +
        lc('Flow' + (/^GOLD/.test(u) ? ' (watch)' : ''), m.flow.state, (m.flow.state == null ? 'warming up' : m.flow.state === 1 ? 'Bullish' : m.flow.state === -1 ? 'Bearish' : 'Neutral')) +
        (/^GOLD/.test(u) && goldBnOn() ? lc('BN VWAP ⇄', g.why.some(function (w) { return /gold leans up/.test(w); }) ? 1 : g.why.some(function (w) { return /gold leans down/.test(w); }) ? -1 : 0, g.why.some(function (w) { return /gold leans up/.test(w); }) ? 'Gold up' : g.why.some(function (w) { return /gold leans down/.test(w); }) ? 'Gold down' : (CD.isOpen('NSE', now) ? 'Neutral' : 'NSE closed')) : '') +
        (g.event ? lc('Event', -1, 'half size') : '') + (m.band && m.band.pcr != null ? lc('Band PCR', null, m.band.pcr.toFixed(2) + (m.band.dPcr != null ? ' (' + MOOD.signed(m.band.dPcr) + ')' : '')) : '') +
        (m.strad ? lc('Straddle', m.strad.setup === 'Buy options' ? 1 : m.strad.setup === 'Sell / avoid buying' ? -1 : m.strad.state == null ? null : 0, m.strad.setup || 'warming up') : '') + '</div>' +
      (g.tips.length ? '<ul class="gtips">' + g.tips.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>' : '');
    h += '<details class="mdet" id="moodDet"' + (S.moodDetOpen ? ' open' : '') + '><summary>Layer details<span>with accuracy</span></summary>';
    var trc = function (x) { return ' class="ls-' + (x === 1 ? 'up' : x === -1 ? 'down' : x === 0 ? 'flat' : 'wait') + '"'; };
    h += '<table class="kv moodkv"><tr' + trc(vixS) + '><td><b>1 · Regime</b><br>India VIX</td><td>' + (m.vix ? fmt(m.vix.vix) + ' (' + pct(m.vix.chg) + ' today) · <b>' + m.vix.level + '</b>' + (m.vix.spike ? ' · spiking' : m.vix.crush ? ' · falling hard' : '') : (/^(GOLD|SILVER|CRUDE|NATURAL)/.test(u) ? 'not used for MCX' : 'waiting for the VIX price')) +
        '<br><span class="note">' + stradHtml(m.strad, pct) + '</span></td></tr>' +
      '<tr' + trc(m.news.state) + '><td><b>2 · Event</b><br>News (veto)</td><td>' + st(m.news.state) + ' · score ' + MOOD.signed(m.news.mood) + '<br><span class="note">' + m.headlines + ' headlines' + (m.newsAt ? ', updated ' + NEWS.ago(m.newsAt, now) : '') + '; each fades by half every 20 min</span></td></tr>' +
      '<tr' + trc(m.oi.state) + '><td><b>3 · Structure</b><br>ATM OI (15 min)' + (atmFor(m.u) && atmFor(m.u).m ? ', weekly ' + atmFor(m.u).expiry.slice(5) : '') + '</td><td>' + (m.oi.state == null ? 'Not enough data yet (needs 15 minutes of OI on the ATM call and put)' : st(m.oi.state) + (m.oi.kind ? ' · ' + OI_KIND[m.oi.kind] : '') + ' · calls ' + pct(m.oi.ceChg) + ', puts ' + pct(m.oi.peChg) + sinceTxt(m.oi.since, now)) +
        (m.oi.pcr ? '<br><span class="note">ATM PCR ' + m.oi.pcr.toFixed(2) + (m.oi.crowd ? ' · ' + m.oi.crowd + ' crowded (a contrarian warning)' : '') + '</span>' : '') + '</td></tr>' +
      '<tr' + trc(m.flow.state) + '><td><b>4 · Flow</b><br>Live feed (' + (/^GOLD/.test(u) ? 'watch only on gold' : 'vote') + ')</td><td>' + flowHtml(m.flow, st, pct) + '</td></tr>' +
      (m.band ? '<tr class="ls-wait"><td><b>Strike band</b><br>ATM ±' + ATMREC.BAND_N + ' (preview)</td><td>' + esc(m.band.text) + '</td></tr>' : '') +
      '<tr class="ls-flat"><td><b>5 · Trigger</b><br>Price action</td><td>Your entries: signals, the ticket and one-tap B / S. The mood never trades by itself.</td></tr></table>';
    h += '</details>';
    if (m.news.top.length) h += '<details class="mdet" id="moodNewsDet"' + (S.moodNewsOpen ? ' open' : '') + '><summary>Headlines<span>' + m.news.top.length + ' behind the news score</span></summary>' + m.news.top.map(function (x) {
      return '<div class="mhead"><b class="mscore ' + (x.s > 0.15 ? 'up' : x.s < -0.15 ? 'down' : '') + '">' + (x.s >= 0 ? '+' : '') + x.s.toFixed(2) + '</b><div>' + esc(x.title) + '<span class="note">' + esc(x.source) + ' · ' + x.ageMin + ' min ago</span></div></div>';
    }).join('') + '</details>';
    h += '<div class="mopts"><label class="check"><span>Mood version</span><select id="moodVerSel">' + [['1', 'Old mood'], ['2', 'Mood 2.0'], ['both', 'Both (strict)']].map(function (o) { return '<option value="' + o[0] + '"' + (moodVer() === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label>' +
      (m.v1 && m.v2 ? '<p class="note">Old mood: <b>' + esc(m.v1.gate.label) + '</b> · Mood 2.0: <b>' + esc(m.v2.gate.label) + '</b></p>' : '') + '</div>' +
      '<div class="mactions"><button type="button" class="primary" data-mood="stats">Mood accuracy &amp; backtest</button>' +
      '<button type="button" data-mood="sig">Mood trades &amp; signals</button>' +
      '<div class="grid"><button type="button" data-mood="news">Refresh news</button><button type="button" data-mood="off">Hide mood</button></div></div>' +
      '<details class="mdet"><summary>Mood preferences<span>alerts &amp; display</span></summary><div class="mopts">' +
      '<label class="check"><input type="checkbox" id="moodWarnCb"' + (moodWarnOn() ? ' checked' : '') + '><span>Warn before trading against mood</span></label>' +
      '<label class="check"><input type="checkbox" id="moodAlertCb"' + (moodAlertOn() ? ' checked' : '') + '><span>Banner on mood change</span></label>' +
      '<label class="check"><input type="checkbox" id="moodSoundCb"' + (LS.getItem('cd_mood_sound') === '1' ? ' checked' : '') + '><span>Play alert sound</span></label>' +
      '<label class="check"><input type="checkbox" id="moodStripCb"' + (moodStripOn() ? ' checked' : '') + '><span>Show mood strip on chart</span></label>' +
      (u === 'BTCUSD' ? '<label class="check"><input type="checkbox" id="btcMoodCb" checked><span>BTCUSD 24/7 mood</span></label>' : '') +
      (/^GOLD/.test(u) ? '<label class="check"><input type="checkbox" id="goldBnCb"' + (goldBnOn() ? ' checked' : '') + '><span>Gold: use inverse Bank Nifty VWAP (5m hold)</span></label>' : '') +
      '<label class="check"><input type="checkbox" id="moodBoardCb"' + (moodBoardOn() ? ' checked' : '') + '><span>Show mood board on watchlist</span></label></div></details>' + moodBgHtml() +
      '<details class="mhow"><summary>How the mood works</summary><p class="note">Headlines come from the News tab\'s feeds and arrive minutes after the wires, so the first move is often over; the news layer is a filter, not a signal. ' +
      'Economic releases are read for what they mean (hotter inflation, a rate hike or rising yields are bearish; a rate cut or stronger growth bullish). ' +
      'Pine scripts can use <b>vix</b> and <b>newsmood</b>, and the built-in "Market Mood Gate".</p></details>';
    return h;
  }
  /* ---- the mood journal: every minute while the live feed runs, the chart underlying's mood next to its price (14 days, on the phone) ---- */
  function moodLog() {
    if (!S.moodLog) { try { S.moodLog = JSON.parse(LS.getItem('cd_mood_log') || '{}') || {}; } catch (e) { S.moodLog = {}; } }
    return S.moodLog;
  }
  /* the moods in the phone's notification shade and lock screen, without opening the app: the live service's ongoing
     notification is rewritten each minute (one line folded, a line per market opened); it lasts while ChartDesk runs in the
     background, so not after it is swiped away from recent apps. Off with cd_mood_live = '0'. */
  function liveMoodOn() { return LS.getItem('cd_mood_live') !== '0'; }
  var LIVE_SHORT = { NIFTY: 'NIFTY', BANKNIFTY: 'BNF', GOLD: 'GOLD', GOLDM: 'GOLDM', BTCUSD: 'BTC' };
  function liveMoodText(now) {
    if (!moodOn() || !moodBgOn()) return null;
    var us = moodBgList().filter(function (u) { return atmFor(u); }).concat(btcBgOn() && S.ticks[CX.key] ? ['BTCUSD'] : []);
    if (!us.length) return null;
    var one = [], lines = [];
    us.forEach(function (u) {
      var m; try { m = moodNow(u); } catch (e) { return; }
      var g = m.gate, a = atmFor(u), t = u === 'BTCUSD' ? S.ticks[CX.key] : a && a.refKey && S.ticks[a.refKey];
      one.push((LIVE_SHORT[u] || u) + ' ' + MOOD_ICON[g.label] + ' ' + WM_TXT[g.label]);
      lines.push(MOOD_ICON[g.label] + ' ' + u + ': ' + g.label + (g.size < 1 ? ' (½ size)' : '') + (t && t.ltp ? ' · ' + fmt(t.ltp) : '') +
        (m.flow.state != null ? ' · flow ' + MOOD.signed(m.flow.score) : ''));
    });
    if (!one.length) return null;
    lines.push('Updated ' + new Date(now + 19800000).toISOString().slice(11, 16) + ' IST · tap to open NeonDesk');
    return { title: one.join(' · '), text: lines.join('\n') };
  }
  function liveMoodNotify(force) {
    if (!nativeOk()) return;
    var now = Date.now(), x = liveMoodOn() ? liveMoodText(now) : null;
    if (!x) {
      if (S.liveShown) { S.liveShown = null; try { window.prompt('cdlive:NeonDesk is live', 'Prices keep updating and the recorder keeps saving while you use other apps.'); } catch (e) { /* no bridge */ } }
      return;
    }
    var key = x.title + '|' + x.text;
    if (!force && key === S.liveShown) return;
    S.liveShown = key;
    try { window.prompt('cdlive:' + x.title, x.text); } catch (e) { /* no bridge */ }
  }
  window.__cdLiveMood = function (force) { liveMoodNotify(force); return S.liveShown; };   // for the app's own tests
  /* the weekly and the monthly ATM pair side by side (Nifty, where the monthly pair is tracked): shown in the flow panel and kept in the journal */
  function expiryGapFor(a) {
    if (!a || !a.m || !a.ce || !a.pe || !a.m.ce || !a.m.pe) return null;
    var legT = function (o) { return S.ticks[keyOf(o)] || {}; }, wc = legT(a.ce), wp = legT(a.pe), mc = legT(a.m.ce), mp = legT(a.m.pe);
    return MOOD.expiryGap({ ceOi: wc.oi, peOi: wp.oi, ceVol: wc.dayVolume, peVol: wp.dayVolume }, { ceOi: mc.oi, peOi: mp.oi, ceVol: mc.dayVolume, peVol: mp.dayVolume });
  }
  function moodLogTick() {
    if (!moodOn()) return;
    var c = S.chart, now = Date.now(), us = {}, grew = false, L = moodLog();
    if (c && c.inst && !c.replay && moodUnd(c.inst)) us[moodUnd(c.inst)] = 1;
    Object.keys(S.bgAtm || {}).forEach(function (u) { us[u] = 1; });
    if (btcBgOn() && moodBgOn()) us.BTCUSD = 1;
    if (S.bgAtm && Object.keys(S.bgAtm).some(function (u) { return S.bgAtm[u].day !== today(); })) moodBgSetup();   // a new day: new expiries
    Object.keys(us).forEach(function (u) {
      if (!inHours(u, now)) return;
      var a = atmFor(u), rt = u === 'BTCUSD' ? S.ticks[CX.key] : a && refPrice(a, now);
      if (rt && rt.px != null) rt = { ltp: rt.px, seenAt: rt.seenAt };
      if (!rt || !(rt.ltp > 0) || !rt.seenAt || now - rt.seenAt > 120000) return;
      if (!CD.isOpen(moodExchOf(u), now)) return;   // only while its market trades: a late or early tick is not a reading
      var stall = S.moodStall || (S.moodStall = {}), stPrev = stall[u];
      if (!stPrev || stPrev.px !== rt.ltp) stall[u] = { px: rt.ltp, at: now };
      else if (u !== 'BTCUSD' && now - stPrev.at > 300000) return;   // skip holiday flat-lines & frozen-spot ticks (>5 min unchanged)
      var m = moodNow(u, '1'), before = L[u] ? L[u].rows.length : 0;   // the journal always records the old mood, so its history stays comparable
      m.gap = expiryGapFor(a);
      var row = MOOD.snap(m, rt.ltp, now);
      while (row.length > 22 && row[row.length - 1] == null) row.pop();   // blank raw columns at the end are left out: the journal has to fit the phone's storage
      L[u] = MOOD.logAdd(L[u], row, now);
      if (L[u].rows.length !== before) { grew = true; if (S.chart && S.chart.inst && moodUnd(S.chart.inst) === u && (indCfg().mood || indCfg().moodg)) scheduleIndicators(); }   // the mood pane follows the journal
      moodBgNotify(u, m.gate);
    });
    if (grew) {
      S.moodLogSaved = now;
      var saveLog = function () {
        try { LS.setItem('cd_mood_log', JSON.stringify(L)); } catch (e) { log('Mood journal not saved: ' + e.message); }
        moodArchiveSave();
      };
      if (!document.hidden && typeof requestIdleCallback === 'function') requestIdleCallback(saveLog, { timeout: 2000 });
      else if (!document.hidden) setTimeout(saveLog, 0);
      else saveLog();
    }
  }
  /* The permanent archive (phone storage, not the 14-day journal in localStorage): every journal minute, per underlying and IST day, and every
     finished backtest, so any future backtest or re-tuning can use all the data the mood ever analysed. Merged by clock minute, never trimmed. */
  function moodArchiveSave(force) {
    var L = moodLog(), seen = S.moodArcSeen || (S.moodArcSeen = {}), jobs = [];
    Object.keys(L).forEach(function (u) {
      var by = {}, rows = (L[u] && L[u].rows) || [];
      rows.forEach(function (r) { var d = dayOf(r[0] / 1000); (by[d] = by[d] || []).push(r); });
      Object.keys(by).forEach(function (d) {
        var key = 'moodarc:' + u + ':' + d, last = by[d][by[d].length - 1][0], tag = by[d].length + ':' + last;
        if (!force && seen[key] === tag) return;
        seen[key] = tag;
        jobs.push(DB.get('meta', key).then(function (rec) { return DB.put('meta', { k: key, u: u, day: d, rows: MOOD.mergeRows(rec ? rec.rows : [], by[d]) }); }).catch(function (e) { delete seen[key]; log('Mood archive not saved: ' + e.message); }));
      });
    });
    return Promise.all(jobs);
  }
  function moodBtPersist(u) {
    var b = S.moodBt && S.moodBt[u];
    if (!b || !b.rows || !b.rows.length) return Promise.resolve();
    return DB.get('meta', 'moodbt:' + u).then(function (rec) {
      var rows = MOOD.mergeRows(rec ? rec.rows : [], b.rows);
      return DB.put('meta', { k: 'moodbt:' + u, u: u, at: b.at || Date.now(), rows: rows });
    }).catch(function (e) { log('Backtest not archived: ' + e.message); });
  }
  function moodBtRestore() {   // after a restart the saved backtests are back (the longest history built so far)
    ['NIFTY', 'BANKNIFTY', 'GOLD', 'GOLDM'].forEach(function (u) {
      DB.get('meta', 'moodbt:' + u).then(function (rec) {
        var bt = S.moodBt || (S.moodBt = {});
        if (rec && rec.rows && rec.rows.length && !(bt[u] && (bt[u].rows || bt[u].busy))) bt[u] = { rows: rec.rows, at: rec.at, notes: [], restored: true };
      }).catch(function () {});
    });
  }
  /* One CSV of everything saved: source (live journal or backtest), underlying, IST time and every column. */
  function moodAllDataCsv() {
    return Promise.all([DB.range('meta', 'moodarc:', 'moodarc:~'), DB.range('meta', 'moodbt:', 'moodbt:~')]).then(function (x) {
      var lines = ['source,underlying,ist,' + MOOD.LOG_COLS.join(',')], n = 0;
      var add = function (src, u, rows) { (rows || []).forEach(function (r) { n++; lines.push(src + ',' + u + ',' + new Date(r[0] + 19800000).toISOString().slice(0, 16).replace('T', ' ') + ',' + MOOD.LOG_COLS.map(function (k, i) { return r[i] == null ? '' : r[i]; }).join(',')); }); };
      var live = {};
      (x[0] || []).forEach(function (rec) { live[rec.u] = MOOD.mergeRows(live[rec.u], rec.rows); });
      Object.keys(live).forEach(function (u) { add('live', u, live[u]); });
      (x[1] || []).forEach(function (rec) { add('backtest', rec.u, rec.rows); });
      return { text: lines.join('\r\n') + '\r\n', n: n };
    });
  }
  window.__cdMoodArchive = function () { return moodArchiveSave(true); };
  window.__cdMoodAllData = function () { return moodAllDataCsv(); };
  window.__cdBtPersist = function (u) { return moodBtPersist(u); };
  /* The historical backtest: four weeks of 1-minute history from Angel One (spot, near-month future and its OI, India VIX, the heavyweights),
     replayed through the same mood rules, then scored like the live journal. About 15 requests, through the shared request queue. */
  function uniqT(rows) {   // sorted by time, one row a minute (chunk edges can overlap)
    var seen = {};
    return rows.slice().sort(function (x, y) { return x.time - y.time; }).filter(function (r) { if (seen[r.time]) return false; seen[r.time] = 1; return true; });
  }
  function moodBacktestBtc() {   // BTCUSD: 4 weeks of 1-minute klines from Binance (about 41 pages), replayed with the BTC inputs
    var bt = S.moodBt || (S.moodBt = {}), u = 'BTCUSD';
    if (bt[u] && bt[u].busy) return;
    var to = Date.now(), from = to - 28 * 86400000, st = bt[u] = { busy: true, status: 'Loading BTCUSD from Binance…', notes: [] };
    if (S.sheet === 'moodstats') renderSheet();
    fetchCandles(CX.INST, 'ONE_MINUTE', from, to).then(function (rows) {
      if (!rows.length) throw new Error('Binance sent no BTCUSD history');
      st.status = 'Replaying…'; if (S.sheet === 'moodstats') renderSheet();
      var bars = uniqT(rows);
      st.rows = MOOD.replay({ spot: bars, fut: bars, crypto: true });
      st.at = Date.now(); st.busy = false; st.status = ''; moodBtPersist(u);
      moodTuneRun(u, true);
      st.inputs = { fut: bars.length, oi: 0, vix: 0, heavy: 0 };
      log('Mood backtest: BTCUSD, ' + st.rows.length + ' minutes replayed');
      if (S.sheet === 'moodstats') renderSheet();
    }).catch(function (e) { st.busy = false; st.status = ''; st.error = e.message; log('Mood backtest BTCUSD: ' + e.message); if (S.sheet === 'moodstats') renderSheet(); });
  }
  function moodBacktest(u) {
    if (u === 'BTCUSD') return moodBacktestBtc();
    var a = atmFor(u), bt = S.moodBt || (S.moodBt = {});
    if (!a || !a.ref || !a.fut) { flash('Open the ' + u + ' chart and wait for its option strip first'); return Promise.resolve(false); }
    if (bt[u] && bt[u].busy) return Promise.resolve(false);
    var to = Date.now(), from = to - 28 * 86400000, st = bt[u] = { busy: true, status: 'Starting…', notes: [] };
    var step = function (txt) { st.status = txt; if (S.sheet === 'moodstats') renderSheet(); };
    /* Angel One limits history requests per minute as well as per second: when it says so, wait (15 s, 30 s, 45 s) and ask again,
       instead of dropping the input. mk() makes the request; soft() keeps going without that input only after the retries. */
    var isRate = function (e) { return e && (e.rate || /access rate|rate limit|too many|HTTP 429/i.test(e.message)); };
    var patient = function (what, mk, n) {
      n = n || 0;
      return mk().catch(function (e) {
        if (!isRate(e) || n >= 3) throw e;
        var w = (S.btWait || 15000) * (n + 1);
        step('Angel One is limiting requests: waiting ' + Math.round(w / 1000) + ' s, then ' + what + ' again…');
        return new Promise(function (r) { setTimeout(r, w); }).then(function () { return patient(what, mk, n + 1); });
      });
    };
    var soft = function (what, mk) { return patient(what, mk).catch(function (e) { st.notes.push(what + ': ' + e.message); return null; }); };
    var data = { heavy: [] }, isMcx = a.exch === 'MCX', heavy = heavyFor(u);
    log('Mood backtest: ' + u + ', 1-minute history from ' + new Date(from + 19800000).toISOString().slice(0, 10));
    step('Loading ' + label(a.ref) + '…');
    return patient(label(a.ref), function () { return fetchCandles(a.ref, 'ONE_MINUTE', from, to, 7); }).then(function (rows) {
      data.spot = uniqT(rows);
      if (!rows.length) throw new Error('Angel One sent no 1-minute history for ' + label(a.ref));
      step('Loading ' + label(a.fut) + '…');
      return soft('Future', function () { return isMcx ? Promise.resolve(rows) : fetchCandles(a.fut, 'ONE_MINUTE', from, to, 7); });
    }).then(function (rows) {
      data.fut = uniqT(rows || []);
      step('Loading the future\'s open interest…');
      var oiAll = [], oiCh = [];
      for (var oa = from; oa < to; oa += 7 * 86400000) oiCh.push([oa, Math.min(oa + 7 * 86400000, to)]);
      return soft('Future OI', function () {
        return oiCh.reduce(function (p, ch) {
          return p.then(function () { return patient('the OI', function () { return queued(function () { return api('POST', OI_PATH, { exchange: a.fut.exch, symboltoken: a.fut.token, interval: 'ONE_MINUTE', fromdate: istFmt(ch[0]), todate: istFmt(ch[1]) }, true); }); }).then(function (r) { oiAll = oiAll.concat(CD.parseOiRows(r)); }); });
        }, Promise.resolve()).then(function () { return oiAll; });
      });
    }).then(function (rows) {
      data.futOi = uniqT(rows || []);
      if (isMcx) return null;
      step('Loading India VIX…');
      return soft('India VIX', function () { return fetchCandles(vixInst(), 'ONE_MINUTE', from, to, 7); });
    }).then(function (rows) {
      data.vix = uniqT(rows || []);
      var nf = niftyFutFor(u), bf = bnFutFor(u), xf = nf || bf;
      if (!xf) return null;
      step('Loading ' + label(xf) + (nf ? ' (Nifty\'s VWAP side, for Bank Nifty)…' : ' (Bank Nifty\'s VWAP side, watched for gold)…'));
      return soft(nf ? 'Nifty future' : 'Bank Nifty future', function () { return fetchCandles(xf, 'ONE_MINUTE', from, to, 7); }).then(function (b) { if (b && b.length) data[nf ? 'nfut' : 'bnfut'] = uniqT(b); });
    }).then(function () {
      var xb = moodXInsts(u, dayOf(from / 1000));
      data.usdSign = xb.sign;
      return [['usd', xb.usd, 'USD/INR'], ['crude', xb.crude, 'Crude oil']].reduce(function (p, x) {
        return p.then(function () {
          if (!x[1]) return null;
          step('Loading ' + x[2] + '…');
          return soft(x[2], function () { return fetchCandles(x[1], 'ONE_MINUTE', from, to, 7); }).then(function (b) { if (b && b.length) data[x[0]] = uniqT(b); });
        });
      }, Promise.resolve());
    }).then(function () {
      return heavy.reduce(function (p, h, i) {
        return p.then(function () {
          step('Loading heavyweights ' + (i + 1) + ' of ' + heavy.length + ' (' + h.sym + ')…');
          return soft(h.sym, function () { return fetchCandles(h.inst, 'ONE_MINUTE', from, to, 7); }).then(function (b) { if (b && b.length) data.heavy.push({ sym: h.sym, w: h.w, bars: uniqT(b) }); });
        });
      }, Promise.resolve());
    }).then(function () {
      step('Replaying…');
      data.flowInfo = /^GOLD/.test(String(u || ''));
      data.bnVote = data.flowInfo && goldBnOn();
      data.cutoffMin = moodCutoffMin(u);
      st.rows = MOOD.replay(data);
      st.at = Date.now(); st.busy = false; st.status = '';
      moodTuneRun(u, true);   // the new backtest re-tunes the flow weights
      st.inputs = { fut: data.fut.length, oi: data.futOi.length, vix: data.vix.length, heavy: data.heavy.length };
      log('Mood backtest: ' + u + ', ' + st.rows.length + ' minutes replayed' + (st.notes.length ? '; missing: ' + st.notes.join('; ') : ''));
      if (S.sheet === 'moodstats') renderSheet();
    }).catch(function (e) {
      st.busy = false; st.status = ''; st.error = e.message;
      handleApiError('Mood backtest', e);
      if (S.sheet === 'moodstats') renderSheet();
    }).then(function () { return true; });
  }
  /* One tap: the backtest for Nifty, Bank Nifty and gold, one after the other (each waits out Angel One's request limits). An underlying whose
     option strip is not loaded yet is skipped and named. */
  function moodBtPlan() {
    var all = ['NIFTY', 'BANKNIFTY', goldName()], plan = { run: [], skip: [] };
    all.forEach(function (u) { var a = atmFor(u); (a && a.ref && a.fut ? plan.run : plan.skip).push(u); });
    return plan;
  }
  function moodBacktestAll() {
    var st = S.moodBtAll;
    if (st && st.busy) return;
    var plan = moodBtPlan();
    st = S.moodBtAll = { busy: true, run: plan.run, skip: plan.skip, done: [] };
    if (S.sheet === 'moodstats') renderSheet();
    plan.run.reduce(function (p, u) {
      return p.then(function () {
        if (S.moodBt && S.moodBt[u]) S.moodBt[u].rows = null;
        return moodBacktest(u).then(function () { st.done.push(u + (S.moodBt[u] && S.moodBt[u].rows ? ': ' + S.moodBt[u].rows.length + ' minutes' : ': failed')); if (S.sheet === 'moodstats') renderSheet(); });
      });
    }, Promise.resolve()).then(function () { st.busy = false; flash('Backtest done: ' + (st.done.join('; ') || 'nothing to run')); if (S.sheet === 'moodstats') renderSheet(); });
  }
  function moodBtAllCsv() {   // one CSV: every finished backtest (Nifty, Bank Nifty, gold), the underlying in the first column
    var m = {};
    ['NIFTY', 'BANKNIFTY', goldName()].forEach(function (u) { var b = S.moodBt && S.moodBt[u]; if (b && b.rows && b.rows.length) m[u] = b.rows; });
    return rowsCsv(m);
  }
  window.__cdBtPlan = moodBtPlan;
  window.__cdBtAllCsv = function (seed) { if (seed) S.moodBt = Object.assign(S.moodBt || {}, seed); return moodBtAllCsv(); };
  function rowsCsv(map) {
    var lines = ['underlying,ist,' + MOOD.LOG_COLS.join(',')], n = 0;
    Object.keys(map).forEach(function (u) {
      (map[u] || []).forEach(function (r) { n++; lines.push(u + ',' + new Date(r[0] + 19800000).toISOString().slice(0, 16).replace('T', ' ') + ',' + MOOD.LOG_COLS.map(function (k, i) { return r[i] == null ? '' : r[i]; }).join(',')); });
    });
    return { text: lines.join('\r\n') + '\r\n', n: n };
  }
  /* Every underlying's journal in one CSV, for tuning the thresholds and weights. */
  function moodCsv() {
    var L = moodLog(), m = {};
    Object.keys(L).forEach(function (u) { m[u] = L[u].rows || []; });
    return rowsCsv(m);
  }
  /* ---- the mood in the background: Nifty, Bank Nifty and gold tracked all the time (not only the open chart's underlying), so their
     journals fill, Claude can read them, and a change of mood can raise a notification. ---- */
  var MOOD_TICK_MS = 5000; window.__cdMoodTickMs = MOOD_TICK_MS;
  function moodBgOn() { return LS.getItem('cd_mood_bg') !== '0'; }
  /* each background mood can be switched off from the watchlist (cd_mood_off: NIFTY, BANKNIFTY, GOLD, GOLDM,
     BTCUSD): an off mood is not tracked, shown, notified or journalled; its chart still has its mood when opened */
  function moodOffSet() { try { return JSON.parse(LS.getItem('cd_mood_off') || '{}') || {}; } catch (e) { return {}; } }
  function moodKeyOf(u) { return u; }   // 14.8: gold and gold mini switch on and off on their own
  function moodUOn(u) { return !moodOffSet()[moodKeyOf(u)]; }
  function moodToggle(u) {
    var o = moodOffSet(), k = moodKeyOf(u);
    if (o[k]) delete o[k]; else o[k] = 1;
    LS.setItem('cd_mood_off', JSON.stringify(o));
    moodBgSetup(); syncSubscriptions(); moodBoardRender(true); liveMoodNotify(true);
  }
  function moodBgAll() { return ['NIFTY', 'BANKNIFTY', 'GOLD', 'GOLDM']; }   // 14.8: both golds (a mood with no option contracts in the list is simply skipped)
  function moodBgList() { return moodBgAll().filter(moodUOn); }
  function moodBgSetup() {
    S.bgAtm = {};
    if (!moodOn() || !moodBgOn() || !S.insts || !S.insts.length) { syncSubscriptions(); return; }
    moodBgList().forEach(function (u) {
      var a = makeAtm(u, false);
      if (!a) return;
      a.bg = true;
      S.bgAtm[u] = a;
      var last = a.refKey && S.ticks[a.refKey];
      if (last && last.ltp > 0) atmMove(a, last.ltp);
    });
    log('Market mood in the background: ' + Object.keys(S.bgAtm).join(', '));
    syncSubscriptions();
  }
  /* a banner at the top when a mood changes (on by default), with an optional sound and a short buzz */
  function moodAlertOn() { return LS.getItem('cd_mood_alert') !== '0'; }
  function moodBanner(u, from, g) {
    if (!moodAlertOn()) return;
    var b = $('moodBanner');
    if (!b) return;
    b.className = WM_CLS[g.label] || '';
    b.innerHTML = '<b>' + MOOD_ICON[g.label] + ' ' + esc(u) + ': ' + esc(g.label) + '</b><p class="note">' + (from ? 'Was ' + esc(from) + '. ' : '') + esc(g.why.concat(g.tips)[0] || 'No layer blocks either direction.') + '</p>';
    b.hidden = false; b.setAttribute('data-u', u);
    clearTimeout(S.mbT); S.mbT = setTimeout(function () { b.hidden = true; }, 12000);
    S.moodBannerLog = (S.moodBannerLog || []).concat([{ u: u, from: from, to: g.label, at: Date.now() }]).slice(-20);
    try { if (navigator.vibrate) navigator.vibrate(120); } catch (e) {}
    if (LS.getItem('cd_mood_sound') === '1') {
      try {
        var A = window.AudioContext || window.webkitAudioContext, ac = S.ac || (S.ac = new A()), t0 = ac.currentTime;
        [[g.label === 'Shorts only' ? 660 : 880, 0], [g.label === 'Shorts only' ? 440 : 1100, 0.16]].forEach(function (f) {
          var o = ac.createOscillator(), gn = ac.createGain();
          o.frequency.value = f[0]; gn.gain.setValueAtTime(0.0001, t0 + f[1]); gn.gain.exponentialRampToValueAtTime(0.25, t0 + f[1] + 0.02); gn.gain.exponentialRampToValueAtTime(0.0001, t0 + f[1] + 0.14);
          o.connect(gn); gn.connect(ac.destination); o.start(t0 + f[1]); o.stop(t0 + f[1] + 0.15);
        });
      } catch (e) {}
    }
  }
  window.__cdMoodBanner = function () { return S.moodBannerLog || []; };   // for the app's own tests
  window.__cdMoodNotify = function (u, g) { moodBgNotify(u, g); };   // for the app's own tests
  function moodBgNotify(u, g) {   // a changed gate, once it holds for two checks in a row (10 s), so a flicker does not notify
    var N = S.moodSeen || (S.moodSeen = {}), n = N[u] || (N[u] = { label: g.label, cand: null, cnt: 0 });
    if (g.label === n.label) { n.cand = null; n.cnt = 0; return; }
    if (n.cand !== g.label) { n.cand = g.label; n.cnt = 1; return; }
    if (++n.cnt < 2) return;
    var from = n.label;
    n.label = g.label; n.cand = null; n.cnt = 0;
    moodBanner(u, from, g);
    if (LS.getItem('cd_mood_notify') === '1') log('Market mood ' + u + ': ' + from + ' → ' + g.label);
    if (LS.getItem('cd_mood_notify') === '1') fireAlert('Market mood · ' + u + ': ' + g.label, (from ? 'Was ' + from + '. ' : '') + (g.why.concat(g.tips)[0] || 'No layer blocks either direction.'));
  }
  function moodBgHtml() {   // the background underlyings on the mood sheet
    var us = Object.keys(S.bgAtm || {});
    if (!us.length) return '';
    return '<h3 class="msec">In the background</h3><div class="bgtiles">' + us.map(function (u) {
      var m = moodNow(u), g = m.gate;
      return '<div class="bgtile ' + WM_CLS[g.label] + '"><b>' + u + '</b><span class="bglab">' + MOOD_ICON[g.label] + ' ' + g.label + (g.size < 1 ? ' · ½' : '') + '</span>' +
        '<span class="note">flow ' + (m.flow.state == null ? 'warming up' : MOOD.signed(m.flow.score)) + '</span></div>';
    }).join('') + '</div><p class="note">Tracked all the time while the app runs: each fills its own mood journal' + (LS.getItem('cd_mood_notify') === '1' ? ' and notifies you when its mood changes' : '') + '.</p>';
  }
  /* ---- every chart signal against the mood: a buy taken only under "Longs only", a sell only under "Shorts only", scored
     h minutes later; per day, next to all signals and the ones against the mood. The mood at each minute comes from the
     journal (and the last backtest). Day summaries are kept (cd_moodsig) so the record outlives the chart's history. ---- */
  var MS_SRC = function () { return [['apex', 'Apex signals'], ['vst', 'Apex volume Supertrend']].concat(RULES.STARTERS.concat(userRules()).map(function (r) { return ['rule:' + r.id, 'Rule: ' + r.name]; })); };
  function chartSignals(src, c, inp) {
    var bars = inp.bars;
    if (src === 'vst') return c.tf === 1440 ? [] : vstRun(c, bars, inp.volBy).res.markers.filter(function (x) { return x.kind === 'buy' || x.kind === 'sell'; }).map(function (m) { return { kind: m.kind, time: bars[m.i].time, price: m.price }; });
    if (src.indexOf('rule:') === 0) { var r = ruleById(src.slice(5)); return r ? RULES.signals(r, bars, { volBy: inp.volBy }).map(function (x) { return { kind: x.kind, time: x.time, price: x.price }; }) : []; }
    return apexFor(c, bars, inp.volBy).trades.map(function (t) { return BOT.fromApex(t, 'Apex'); });
  }
  function moodGates(u) {
    var by = {}, add = function (rows) { (rows || []).forEach(function (r) { if (r[13] != null && inHours(u, r[0])) by[Math.floor(r[0] / 60000)] = [r[0], r[13]]; }); };
    var bt = S.moodBt && S.moodBt[u];
    add(moodRowsV(u, bt && bt.rows)); add(moodRowsV(u, (moodLog()[u] || {}).rows));   // the live journal wins a shared minute
    return Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) { return a[0] - b[0]; });
  }
  function moodSigStore() { try { return JSON.parse(LS.getItem('cd_moodsig') || '{}') || {}; } catch (e) { return {}; } }
  function moodSigRun(u, c, src, h) {
    var inp = apexInputs(c), r = MOOD.signalCheck(chartSignals(src, c, inp), inp.bars, moodGates(u), h);
    r.u = u; r.src = src; r.tf = c.tf;
    var st = moodSigStore(), key = u + '|' + src + '|' + h + '|' + c.tf + (moodVer() === '1' ? '' : '|v' + moodVer()), keep = st[key] || {};   // each mood version keeps its own days
    r.days.forEach(function (d) { keep[d.day] = { agree: d.agree, all: d.all, against: d.against, allow: d.allow }; });
    Object.keys(keep).sort().slice(0, -90).forEach(function (k) { delete keep[k]; });
    st[key] = keep;
    try { LS.setItem('cd_moodsig', JSON.stringify(st)); } catch (e) {}
    r.kept = keep;
    return r;
  }
  function moodSigCsv(r) {
    return ['day,time_ist,signal,price,mood,class,points_after_' + r.h + 'm,hit'].concat(r.list.map(function (x) {
      return [x.day, new Date((x.t + 19800) * 1000).toISOString().slice(11, 16), x.kind, x.price, x.gate == null ? '' : { 1: 'Longs only', '-1': 'Shorts only', 0: 'Both ways', 2: 'Stand aside' }[x.gate], x.cls, x.pts == null ? '' : x.pts, x.hit == null ? '' : x.hit ? 1 : 0].join(',');
    })).join('\n');
  }
  /* ---- the mood itself as the signal: buy the minute it turns Longs only, sell the minute it turns Shorts only; each
     day's points (the underlying's price), kept 90 days in cd_moodgt ---- */
  function moodPxGates(u) {
    var by = {}, add = function (rows) { (rows || []).forEach(function (r) { if (r[13] != null && r[1] > 0 && inHours(u, r[0])) by[Math.floor(r[0] / 60000)] = [r[0], r[1], r[13]]; }); };
    var bt = S.moodBt && S.moodBt[u];
    add(moodRowsV(u, bt && bt.rows)); add(moodRowsV(u, (moodLog()[u] || {}).rows));
    return Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) { return a[0] - b[0]; });
  }
  function moodGtStore() { try { return JSON.parse(LS.getItem('cd_moodgt') || '{}') || {}; } catch (e) { return {}; } }
  function moodGtRun(u, mode) {
    var r = MOOD.gateTrades(moodPxGates(u), mode, Date.now()), st = moodGtStore(), key = u + '|' + mode + (moodVer() === '1' ? '' : '|v' + moodVer()), keep = st[key] || {};
    r.days.forEach(function (d) { keep[d.day] = { trades: d.trades, wins: d.wins, pts: d.pts }; });
    Object.keys(keep).sort().slice(0, -90).forEach(function (k) { delete keep[k]; });
    st[key] = keep;
    try { LS.setItem('cd_moodgt', JSON.stringify(st)); } catch (e) {}
    r.kept = keep; r.u = u;
    return r;
  }
  function moodGtCsv(r) {
    var hm = function (t) { return new Date(t + 19800000).toISOString().slice(11, 16); };
    return ['day,entry_ist,exit_ist,side,entry,exit,points,closed_by'].concat(r.trades.map(function (x) { return [x.day, hm(x.t0), hm(x.t1), x.side, x.entry, x.exit, x.pts, x.why].join(','); })).join('\n');
  }
  function moodGtHtml(u) {
    var mode = S.msHold ? 'hold' : 'flat', r = S.gtLast = moodGtRun(u, mode), kept = r.kept, days = Object.keys(kept).sort().reverse(), td = today();
    var pt = function (v) { return '<b class="' + (v > 0 ? 'up' : v < 0 ? 'down' : '') + '">' + (v > 0 ? '+' : '') + fmt(v) + '</b>'; };
    var hm = function (t) { return new Date(t + 19800000).toISOString().slice(11, 16); };
    var sumAll = days.reduce(function (a, d) { return a + kept[d].pts; }, 0), tr = days.reduce(function (a, d) { return a + kept[d].trades; }, 0), wn = days.reduce(function (a, d) { return a + kept[d].wins; }, 0);
    var up = days.filter(function (d) { return kept[d].pts > 0; }).length, tdy = kept[td];
    var card = function (title, big, sub, cls) { return '<div class="sigcard ' + (cls || '') + '"><i>' + title + '</i><b>' + big + '</b><span>' + sub + '</span></div>'; };
    var out = '<p class="note">Buy the minute the mood turns <b>Longs only</b>, sell the minute it turns <b>Shorts only</b>' + (mode === 'flat' ? '; out when it turns Both ways or Stand aside' : '; hold through Both ways until the opposite verdict (Stand aside still closes)') + '. Every trade is closed at the day\'s end. Points are the underlying\'s price.</p>' +
      '<div class="grid"><button type="button" data-msm="flat"' + (mode === 'flat' ? ' class="primary"' : '') + '>Out on neutral</button><button type="button" data-msm="hold"' + (mode === 'hold' ? ' class="primary"' : '') + '>Hold till opposite</button></div>' +
      '<div class="sigcards">' + card('Today', tdy ? pt(tdy.pts) : '—', tdy ? tdy.trades + ' closed' + (r.open ? ' + 1 open' : '') : 'no trades', 'agree') +
        card('All days', days.length ? pt(+sumAll.toFixed(2)) : '—', days.length + ' days · ' + up + ' up') + card('Trades won', tr ? Math.round(wn / tr * 100) + '%' : '—', tr + ' trades') + '</div>' +
      (r.open ? '<div class="sigrow agree"><span>Open now</span><b class="' + (r.open.side === 'long' ? 'up' : 'down') + '">' + (r.open.side === 'long' ? 'LONG' : 'SHORT') + '</b><span>from ' + fmt(r.open.entry) + ' at ' + hm(r.open.t0) + '</span><span>' + pt(r.open.pts) + '</span></div>' : '') +
      '<h3 class="msec">Day by day</h3>' + (days.length ? '<table class="kv sigdays"><tr><th>Day</th><th>Trades</th><th>Won</th><th>Points</th></tr>' + days.map(function (d) {
        var x = kept[d]; return '<tr><td>' + d.slice(5) + '</td><td>' + x.trades + '</td><td>' + (x.trades ? Math.round(x.wins / x.trades * 100) + '%' : '—') + '</td><td>' + pt(x.pts) + '</td></tr>';
      }).join('') + '<tr><td><b>Total</b></td><td>' + tr + '</td><td>' + (tr ? Math.round(wn / tr * 100) + '%' : '—') + '</td><td>' + pt(+sumAll.toFixed(2)) + '</td></tr></table>' : '<p class="note">No trades yet: the mood journal fills while the feed runs, and a backtest (Mood accuracy → Backtest) adds 4 weeks at once.</p>') +
      '<h3 class="msec">Trades</h3>' + (r.trades.length ? r.trades.slice(-25).reverse().map(function (x) {
        return '<div class="sigrow ' + (x.pts > 0 ? 'agree' : 'against') + '"><span>' + x.day.slice(5) + ' ' + hm(x.t0) + '–' + hm(x.t1) + '</span><b class="' + (x.side === 'long' ? 'up' : 'down') + '">' + (x.side === 'long' ? 'LONG' : 'SHORT') + '</b><span>' + fmt(x.entry) + ' → ' + fmt(x.exit) + ' · ' + esc(x.why) + '</span><span>' + pt(x.pts) + '</span></div>';
      }).join('') : '<p class="note">None yet.</p>') +
      '<div class="grid"><button type="button" class="primary" data-mood="gtsave">Save the trades (CSV file)</button><button type="button" data-mood="stats">Mood accuracy</button></div>' +
      '<p class="note">No charges, slippage or option premiums: the underlying\'s points only. A mood that flickers trades often, which costs more in real trading than shown here. Each day\'s total is kept for 90 days.</p>';
    return out;
  }
  function moodSigHtml() {
    var c = S.chart, u = c && c.inst ? moodUnd(c.inst) : null, h = S.msH || 15, src = S.msSrc || 'apex';
    $('sheetTitle').textContent = 'Signals with the mood · ' + (u || '');
    if (!u) return '<p class="note">Open a chart with options first.</p>';
    var tabs = '<div class="grid"><button type="button" data-msmode="mood"' + (S.msMode !== 'chart' ? ' class="primary"' : '') + '>Mood changes</button><button type="button" data-msmode="chart"' + (S.msMode === 'chart' ? ' class="primary"' : '') + '>Chart signals</button></div>';
    if (S.msMode !== 'chart') return tabs + moodGtHtml(u);
    var r;
    try { r = S.msLast = moodSigRun(u, c, src, h); } catch (e) { return '<p class="note">Could not read the signals: ' + esc(e.message) + '</p>'; }
    var pc = function (o) { return o && o.n ? Math.round(o.hitRate * 100) + '%' : '—'; }, pt = function (v) { return v == null ? '—' : '<b class="' + (v > 0 ? 'up' : v < 0 ? 'down' : '') + '">' + (v > 0 ? '+' : '') + fmt(v) + '</b>'; };
    var card = function (title, o, cls) { return '<div class="sigcard ' + cls + '"><i>' + title + '</i><b>' + pc(o) + '</b><span>' + (o.n || 0) + ' signals · ' + (o.n ? (o.pts > 0 ? '+' : '') + fmt(o.pts) + ' pts' : 'none yet') + '</span></div>'; };
    var T = r.total, kept = r.kept, days = Object.keys(kept).sort().reverse();
    var hm = function (t) { return new Date((t + 19800) * 1000).toISOString().slice(11, 16); }, CL = { agree: 'With the mood', allow: 'Both ways', against: 'Against', aside: 'Stand aside', none: 'No mood record' };
    var out = tabs + '<label for="msSrc">Signals from</label><select id="msSrc">' + MS_SRC().map(function (o) { return '<option value="' + esc(o[0]) + '"' + (o[0] === src ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select>' +
      '<div class="grid">' + [15, 30, 60].map(function (x) { return '<button type="button" data-msh="' + x + '"' + (x === h ? ' class="primary"' : '') + '>' + x + ' min</button>'; }).join('') + '</div>' +
      '<p class="note">A buy is taken only under <b>Longs only</b> and a sell only under <b>Shorts only</b>; each is scored ' + h + ' minutes later (or at the day\'s close) on this ' + (c.tf >= 1440 ? 'daily' : c.tf + '-minute') + ' chart.</p>' +
      '<div class="sigcards">' + card('With the mood', T.agree, 'agree') + card('All signals', T.all, 'all') + card('Against the mood', T.against, 'against') + '</div>' +
      '<h3 class="msec">Day by day</h3>' + (days.length ? '<table class="kv sigdays"><tr><th>Day</th><th>With the mood</th><th>All</th><th>Against</th></tr>' + days.map(function (d) {
        var x = kept[d];
        return '<tr><td>' + d.slice(5) + '</td><td>' + pc(x.agree) + ' <span class="note">' + x.agree.n + ' · ' + pt(x.agree.n ? x.agree.pts : null) + '</span></td><td>' + pc(x.all) + ' <span class="note">' + x.all.n + '</span></td><td>' + pc(x.against) + ' <span class="note">' + x.against.n + '</span></td></tr>';
      }).join('') + '</table>' : '<p class="note">No scored signals yet: the mood journal needs to have been running when the signals came.</p>') +
      '<h3 class="msec">Signals on this chart</h3>' + (r.list.length ? r.list.slice(-25).reverse().map(function (x) {
        return '<div class="sigrow ' + x.cls + '"><span>' + x.day.slice(5) + ' ' + hm(x.t) + '</span><b class="' + (x.kind === 'buy' ? 'up' : 'down') + '">' + x.kind.toUpperCase() + '</b><span>' + CL[x.cls] + '</span><span>' + (x.pts == null ? 'open' : pt(x.pts) + (x.hit ? ' ✓' : ' ✗')) + '</span></div>';
      }).join('') : '<p class="note">No signals from this source on the chart.</p>') +
      '<div class="grid"><button type="button" class="primary" data-mood="sigsave">Save the signals (CSV file)</button><button type="button" data-mood="stats">Mood accuracy</button></div>' +
      '<p class="note">The mood at each signal comes from the mood journal (14 days) and the last backtest (4 weeks, from Mood accuracy → Backtest). Each day\'s result is kept for 90 days, so the record grows past the chart\'s history. "With the mood" beating "All signals" means the mood filter helps.</p>';
    return out;
  }
  function moodStatsHtml() {
    var c = S.chart, u = c && c.inst ? moodUnd(c.inst) : null, h = S.moodH || 15;
    $('sheetTitle').textContent = 'Does the mood show on the chart? · ' + (u || '');
    var ba = S.moodBtAll, btAll = ba && ba.busy ? '<p class="note"><b>Backtesting ' + esc(ba.run.join(', ')) + '… done: ' + esc(ba.done.join('; ') || 'none yet') + (S.moodBt && ba.run.some(function (x) { return S.moodBt[x] && S.moodBt[x].busy; }) ? ' · ' + esc((ba.run.map(function (x) { return S.moodBt[x] && S.moodBt[x].busy ? S.moodBt[x].status : ''; }).filter(Boolean)[0]) || '') : '') + '</b></p>' :
      '<div class="grid"><button type="button" class="primary" data-mood="btall">Backtest Nifty, Bank Nifty and gold (one tap)</button>' + (moodBtAllCsv().n ? '<button type="button" data-mood="btallsave">Download all three (one CSV)</button>' : '') + '<button type="button" data-mood="arcsave">Download all saved mood data (live + backtests, one CSV)</button></div><p class="note">Every journal minute and every backtest is also kept permanently on this phone, so a later backtest or re-tuning can use all of it.</p>' + (ba && ba.skip.length ? '<p class="note down">Skipped (no option strip loaded yet): ' + esc(ba.skip.join(', ')) + '</p>' : '');
    if (!u) return btAll + '<p class="note">Open a chart with options first.</p>';
    var src = S.moodSrc || 'live', bt = S.moodBt && S.moodBt[u];
    var srcTabs = '<div class="tabs"><button type="button" data-msrc="live"' + (src === 'live' ? ' class="on"' : '') + '>Live journal</button><button type="button" data-msrc="bt"' + (src === 'bt' ? ' class="on"' : '') + '>Backtest (history)</button></div>';
    if (src === 'bt' && (!bt || !bt.rows)) {
      return btAll + srcTabs + '<p class="note">Rebuilds the mood minute by minute over the last four weeks from Angel One\'s 1-minute history, then checks each reading against what ' + u + ' did next. ' +
        'Replayed: the futures buildup (price + OI), the future against its VWAP, heavyweight breadth, the India VIX regime, and the flow vote and gate from them. ' +
        'Not replayed: news (no headline history), option OI, IV skew and the straddle (expired option contracts have no history at Angel One), the order book. The live journal covers those.</p>' +
        (bt && bt.busy ? '<p class="note"><b>' + esc(bt.status) + '</b></p>' : '<div class="grid"><button type="button" class="primary" data-mood="bt">Run the backtest (about 60 requests, under a minute)</button></div>') +
        (bt && bt.error ? '<p class="note down">' + esc(bt.error) + '</p>' : '');
    }
    var rows = moodRowsV(u, src === 'bt' ? bt.rows : (moodLog()[u] || { rows: [] }).rows.filter(function (x) { return inHours(u, x[0]); })), r = MOOD.evaluate(rows, h);
    var pc = function (x, d) { return x == null ? '—' : (x >= 0 ? '+' : '') + x.toFixed(d == null ? 3 : d) + '%'; };
    var vcls = function (v) { return v === 'Works' ? 'up' : v === 'Inverse' ? 'down' : ''; };
    var out = btAll + srcTabs + '<div class="tabs">' + [15, 30, 60].map(function (x) { return '<button type="button" data-mh="' + x + '"' + (x === h ? ' class="on"' : '') + '>Next ' + x + ' min</button>'; }).join('') + '</div>' +
      (src === 'bt' ? '<p class="note"><b>Backtest</b> from history, run ' + new Date(bt.at + 19800000).toISOString().slice(11, 16) + (bt.notes.length ? ' · missing: ' + esc(bt.notes.join('; ')) : '') +
        '. News, option OI, skew, straddle and order book are blank here (no history). The near-month future is today\'s contract, so its first weeks traded thinner.</p>' : '') +
      '<p class="note">' + rows.length + ' minutes ' + (src === 'bt' ? 'replayed' : 'logged') + ' over ' + r.days + ' day' + (r.days === 1 ? '' : 's') + ' · ' + r.rows + ' with a price ' + h + ' minutes later. ' +
      'Each reading is checked against the move of ' + u + ' over the next ' + h + ' minutes.</p>' +
      '<table class="stperf"><tr><th>Input</th><th>Verdict</th><th>Hit</th><th>Edge</th><th>Corr</th><th>Signals</th></tr>' +
      r.dir.map(function (d) {
        return '<tr><td>' + d.name + '</td><td><b class="' + vcls(d.verdict) + '">' + d.verdict + '</b></td><td>' + (d.hit == null ? '—' : Math.round(d.hit * 100) + '%') + '</td><td>' + pc(d.edge) +
          '</td><td>' + (d.corr == null ? '—' : d.corr.toFixed(2)) + '</td><td>' + d.indep + '</td></tr>';
      }).join('') + '</table>' +
      '<p class="note"><b>Hit</b>: how often the price went the way the input pointed. <b>Edge</b>: the average move in its direction (after a bullish reading the move, after a bearish one the move reversed). ' +
      '<b>Corr</b>: correlation of the reading with the move (−1 to +1; above 0.1 is already useful intraday). <b>Signals</b>: readings at least ' + h + ' minutes apart, so one move is not counted many times. ' +
      'A verdict needs 20 signals: <b>Works</b> or <b>Inverse</b> means the edge is about twice its noise (t ≥ 2).</p>';
    out += '<h3 style="margin:12px 0 4px">Size of the move (not direction)</h3>' + r.vol.map(function (v) {
      return '<div class="note" style="margin:3px 0"><b>' + v.name + '</b>: ' + (v.groups.length ? v.groups.map(function (g) { return g.label + ' ' + pc(g.absMove, 2) + ' (' + g.n + ')'; }).join(' · ') : 'no data yet') + '</div>';
    }).join('') + '<p class="note">An expanding straddle should come before bigger moves than a decaying one.</p>';
    var tr = moodTuneRun(u, true), NM = { oim: 'Monthly ATM OI (Nifty)', oi: 'ATM OI (15 min)', fut: 'Futures buildup', vwap: 'Future vs VWAP', breadth: 'Heavyweight breadth', band: 'Option band OI', skew: 'ATM IV skew', book: 'Order book', basis: 'Futures basis (15 min)', usd: 'USD/INR', crude: 'Crude oil', nvwap: 'Nifty future vs VWAP', bninv: 'Bank Nifty VWAP, opposite', taker: 'Taker buying (BTC)', mom: '15-minute momentum (BTC)', ofl: 'Order-flow delta (15 min)' };
    var inUse = tuneApplied()[u], chg = MOOD.tuneChanges(tr.w, inUse ? inUse.w : null);
    out += '<h3 style="margin:12px 0 4px">Mood coach: weights proposed from these results</h3><label class="check"><input type="checkbox" id="moodTuneCb"' + (tuneOn() ? ' checked' : '') + '><span>Use the weights I approved (journal and backtest pooled, 30 minutes ahead)</span></label>' +
      '<table class="kv tunekv"><tr><td></td><td><span class="note">In use · proposed</span></td></tr>' + Object.keys(MOOD.FLOW_W).map(function (k) {
        var w = tr.w[k], b = MOOD.FLOW_W[k], cur = inUse && inUse.w && k in inUse.w ? inUse.w[k] : b;
        return '<tr><td>' + NM[k] + '</td><td><b>' + cur + '</b>' + (w !== cur ? ' → <b class="' + (w > cur ? 'up' : 'down') + '">' + w + '</b>' : '') + '<br><span class="note">' + esc(tr.notes[k]) + '</span></td></tr>';
      }).join('') + '</table>' +
      '<div class="grid">' + (chg.length ? '<button type="button" class="primary" data-mood="tuneok">Approve ' + chg.length + ' change' + (chg.length > 1 ? 's' : '') + '</button>' : '') + (inUse ? '<button type="button" data-mood="tunereset">Back to the defaults</button>' : '') + '</div>' +
      '<p class="note">The coach keeps scoring every input and only proposes: an input moves on clear evidence (t of 2 or more adds half its weight again; t of −1 or less makes it watch-only; under 20 independent signals it keeps its default). Nothing changes until you approve. ' + (!tuneOn() ? 'Off: the defaults are in use.' : inUse ? 'Your approved weights are in use.' : 'The defaults are in use.') + '</p>';
    out += '<h3 style="margin:12px 0 4px">The gate</h3>' + (r.gate.length ? r.gate.map(function (g) {
      return '<div class="note" style="margin:3px 0"><b>' + g.label + '</b>: average move ' + pc(g.avgRet) + ', size ' + pc(g.absMove, 2) + ' (' + g.n + ' min)</div>';
    }).join('') : '<p class="note">No data yet.</p>') + '<p class="note">"Longs only" should be followed by rises and "Shorts only" by falls.</p>';
    if (src === 'bt') return out + '<div class="grid"><button type="button" class="primary" data-mood="btsave">Save the backtest (CSV file)</button><button type="button" data-mood="bt">Run it again</button></div>' +
      (bt.busy ? '<p class="note"><b>' + esc(bt.status) + '</b></p>' : '') + '<p class="note">Send the file to Claude in the chat to tune the thresholds and weights.</p>';
    out += '<div class="grid"><button type="button" class="primary" data-mood="save">Save the journal (CSV file)</button><button type="button" data-mood="csv">Copy it</button></div>' +
      '<div class="grid"><button type="button" data-mood="clear">Clear ' + u + '\'s journal</button></div>' +
      '<p class="note">The journal fills while the app is open with the live feed on this chart (one row a minute, 14 days kept). ' +
      'With a 15-minute check, about three sessions give a first verdict; two weeks give a fair one. Save the file and send it to Claude in the chat: it holds the journal of every underlying, and the thresholds and weights can be tuned from it.</p>';
    return out;
  }
  function sinceTxt(t, now) { return t && now - t > 20 * 60000 ? ' since ' + new Date(t + 19800000).toISOString().slice(11, 16) : ''; }
  function stradHtml(sd, pct) {
    if (!sd) return 'ATM straddle: waiting for the ATM call and put prices';
    return 'ATM straddle ' + fmt(sd.px) + (sd.state == null ? ' (needs 15 minutes of prices)' : ' (' + pct(sd.chg) + ' in 15 min) · ' + (sd.state === 1 ? '<b class="up">expanding</b>' : sd.state === -1 ? '<b class="down">decaying</b>' : 'steady')) +
      ' · day average ' + fmt(sd.avg) + (sd.used > 0 ? ' · expected move used ' + Math.round(sd.used * 100) + '% of the opening ' + fmt(sd.open) : '');
  }
  function flowHtml(fl, st, pct) {
    var p = fl.parts, na = '<span class="note">waiting for data</span>', sg = function (x) { return x > 0 ? '<b class="up">▲</b>' : x < 0 ? '<b class="down">▼</b>' : '◆'; };
    var tn = fl.tune, KEY = { 'Monthly ATM OI (15 min)': 'oim', 'ATM OI (15 min)': 'oi', 'Futures (15 min)': 'fut', 'Future vs VWAP': 'vwap', Heavyweights: 'breadth', 'Option band OI (15 min)': 'band', 'ATM IV skew (15 min)': 'skew', 'Order book': 'book', 'Futures basis (15 min)': 'basis', 'USD/INR (watch only)': 'usd', 'Crude oil (watch only)': 'crude', 'Nifty future vs VWAP': 'nvwap', 'Bank Nifty VWAP, opposite': 'bninv', 'Taker buying (BTC)': 'taker', '15-minute momentum (BTC)': 'mom', 'Order-flow delta (15 min, watch only)': 'ofl' };
    var accB = function (name) {   // how this input has scored, and the weight it votes with now
      var k = KEY[name], a = tn && tn.acc && tn.acc[k], w = tn && tn.w ? tn.w[k] : MOOD.FLOW_W[k];
      if (!a || a.indep < 20) return ' <span class="acc">' + (a ? a.indep + ' signals' : 'not scored') + ' · w ' + w + '</span>';
      return ' <span class="acc ' + (a.t >= 2 ? 'ok' : a.t <= -1 ? 'bad' : '') + '">' + Math.round(a.hit * 100) + '% · t ' + a.t.toFixed(1) + ' · w ' + w + '</span>';
    };
    var line = function (name, part, txt, empty) { return '<div class="note fline" style="margin:2px 0">' + (part && part.state != null ? sg(part.state) : '·') + ' ' + name + ': ' + (part && part.state != null ? txt : empty || na) + accB(name) + '</div>'; };
    var h = (fl.state == null ? 'Not enough data yet' : st(fl.state) + ' · score ' + MOOD.signed(fl.score) + ' · ' + fl.agree + ' of ' + fl.n + ' agree');
    h += line('Futures (15 min)', p.fut, p.fut && p.fut.label + ' · price ' + pct(p.fut.pxChg || 0) + ', OI ' + pct(p.fut.oiChg || 0));
    h += line('Future vs VWAP', p.vwap, p.vwap && (p.vwap.dev >= 0 ? 'above' : 'below') + ' by ' + Math.abs(p.vwap.dev).toFixed(2) + '%');
    var am = atmFor(fl.u);
    if (am && am.m) h += line('Monthly ATM OI (15 min)', p.oim, p.oim && (p.oim.state === 1 ? 'support' : p.oim.state === -1 ? 'resistance' : 'neutral') + (p.oim.kind ? ' (' + OI_KIND[p.oim.kind] + ')' : '') + ' · ' + am.m.expiry.slice(5) + ' ' + am.m.strike + ', calls ' + p.oim.ceChg + '%, puts ' + p.oim.peChg + '%; the weekly is ' + am.expiry.slice(5));
    if (am && am.m) {   // 14.11 Nifty: the weekly and the monthly ATM pair side by side (display only)
      var gap = expiryGapFor(am);
      var lk = function (n) { return n >= 1e7 ? (n / 1e7).toFixed(2) + ' cr' : (n / 1e5).toFixed(1) + ' L'; };
      h += '<div class="note fline" style="margin:2px 0">· Weekly vs monthly ATM: ' + (gap ? 'open interest ' + lk(gap.oi.w) + ' weekly, ' + lk(gap.oi.m) + ' monthly (' + Math.round(gap.oi.mShare * 100) + '% monthly)' + (gap.vol ? '; volume ' + lk(gap.vol.w) + ' weekly, ' + lk(gap.vol.m) + ' monthly (' + Math.round(gap.vol.mShare * 100) + '% monthly)' : '; no volume yet') + '; put/call ' + gap.pcrW.toFixed(2) + ' weekly, ' + gap.pcrM.toFixed(2) + ' monthly' : 'waiting for the open interest of both pairs') + (gap ? '; divergence (watch only): ' + (function () { var r = gap.pcrW / gap.pcrM; return r >= 1.15 ? 'weekly puts heavier than monthly' : r <= 1 / 1.15 ? 'weekly calls heavier than monthly' : 'none'; })() : '') + '</div>';
    }
    h += /^GOLD/.test(fl.u || '') ? line('Bank Nifty VWAP, opposite', p.bninv, p.bninv && 'Bank Nifty ' + (p.bninv.dev <= 0 ? 'above' : 'below') + ' its VWAP by ' + Math.abs(p.bninv.dev).toFixed(2) + '%, so gold leans ' + (p.bninv.state === 1 ? 'up' : p.bninv.state === -1 ? 'down' : 'neither way'), CD.isOpen('NSE', Date.now()) ? null : 'NSE closed, gold uses its own VWAP') : '';
    if (fl.u !== 'BTCUSD') h += line('Order-flow delta (15 min, watch only)', p.ofl, p.ofl && p.ofl.share != null && Math.round(Math.abs(p.ofl.share) * 100) + '% of the traded volume ' + (p.ofl.share >= 0 ? 'bought at the offer' : 'sold at the bid'));
    if (fl.u === 'BTCUSD') {
      h += line('Taker buying (BTC)', p.taker, p.taker && p.taker.share != null && Math.round(p.taker.share * 100) + '% of 15 minutes\' volume bought at the offer');
      h += line('15-minute momentum (BTC)', p.mom, p.mom && p.mom.ret != null && (p.mom.ret >= 0 ? '+' : '') + p.mom.ret.toFixed(2) + '% in 15 minutes');
    }
    h += (fl.u === 'BANKNIFTY' || fl.u === 'SENSEX') ? line('Nifty future vs VWAP', p.nvwap, p.nvwap && (p.nvwap.dev >= 0 ? 'above' : 'below') + ' by ' + Math.abs(p.nvwap.dev).toFixed(2) + '%') : '';
    h += p.breadth ? line('Heavyweights', p.breadth, p.breadth.state != null && Math.round(p.breadth.up * 100) + '% of the weight above VWAP (' + p.breadth.n + ' stocks)') : '';
    h += line('Option band OI (15 min)', p.band, p.band && 'calls ' + pct(p.band.ceChg) + ', puts ' + pct(p.band.peChg) + sinceTxt(p.band.since, Date.now()) + ' · PCR ' + (p.band.pcr || 0).toFixed(2));
    h += line('ATM IV skew (15 min)', p.skew, p.skew && 'puts − calls ' + (p.skew.skew != null ? p.skew.skew.toFixed(1) : '—') + ' vol pts (' + MOOD.signed(p.skew.chg) + ')');
    h += line('Order book', p.book, p.book && 'buy/sell ' + p.book.ratio.toFixed(2) + ' (small weight: orders can be pulled)');
    if (p.basis) h += line('Futures basis (15 min)', p.basis, p.basis && MOOD.signed(p.basis.basis) + ' pts (' + MOOD.signed(p.basis.chg) + ' in 15 min)');
    if (p.usd) h += line('USD/INR (watch only)', p.usd, p.usd && 'rupee ' + (p.usd.chg > 0 ? 'weaker' : 'stronger') + ', USD/INR ' + MOOD.signed(p.usd.chg) + '% in 15 min' + (p.usd.state ? ' (reads ' + (p.usd.state > 0 ? 'bullish' : 'bearish') + ' here)' : ''));
    if (p.crude) h += line('Crude oil (watch only)', p.crude, p.crude && MOOD.signed(p.crude.chg) + '% in 15 min');
    h += '<div class="note" style="margin:2px 0">Each input shows its hit rate over the next 30 minutes, its t (2 or more: it works) and its vote weight w. ' +
      (tn ? 'Weights tuned from ' + tn.signals + ' signals, ' + NEWS.ago(tn.at, Date.now()) + '.' : 'Tuning is off: default weights.') + ' Inputs with w 0 are watch-only.</div>';
    return h;
  }
  function moodReducing(req) {   // closing or reducing a position never needs the mood's say
    var sgn = req.side === 'BUY' ? 1 : -1;
    if (acctReal()) return ((S.live && S.live.pos) || []).some(function (p) { var i = liveInst(p); return p.qty && (p.appKey || (i && i.token ? keyOf(i) : p.key)) === req.key && p.qty * sgn < 0; });
    var p = S.paper && S.paper.pos[req.key];
    return !!(p && p.qty && p.qty * sgn < 0);
  }
  /* ---------- Quant + Local LLM Hybrid controller (brain, brainml, risk, arena, gate, localllm) ---------- */
  function quantUnderlying() {
    var c = S.chart, u = c && c.inst ? moodUnd(c.inst) : null;
    if (u) return u;
    if (S.atm && Object.keys(S.atm).length) return Object.keys(S.atm)[0];
    if (S.bgAtm && Object.keys(S.bgAtm).length) return Object.keys(S.bgAtm)[0];
    return 'NIFTY';
  }
  function quantAccountStats() {
    var a = S.paper || (LS.getItem('cd_paper') ? paper() : null);
    var capital = a && a.startCap > 0 ? a.startCap : 1000000;
    var dayPnl = 0, consec = 0, lastLossAt = 0, closed = [];
    if (a && a.trades) {
      var td = today();
      a.trades.forEach(function (t) {
        if (t.pnl != null) {
          closed.push(t);
          if (t.day === td) dayPnl += t.pnl;
        }
      });
      for (var i = closed.length - 1; i >= 0; i--) {
        if (closed[i].pnl < 0) { consec++; if (!lastLossAt) lastLossAt = closed[i].time || 0; }
        else break;
      }
    }
    var pg = a && a.pos ? CHAIN.portfolioGreeks(a.pos, paperQuotes(), function (inst) { return undPrice(inst.name, inst.exch) || 0; }, function (inst) { return CD.yearsToExpiry(Date.now(), inst.expiry, inst.exch); }, rate()) : { count: 0, netDelta: 0, netGamma: 0, netTheta: 0, netVega: 0 };
    return { capital: capital, dayPnl: dayPnl, consecLosses: consec, minsSinceLoss: lastLossAt ? (Date.now() - lastLossAt) / 60000 : 999, portGreeks: pg, closed: closed };
  }
  function quantEval(u, req) {
    u = u || quantUnderlying();
    var c = S.chart, m = null, now = Date.now();
    try { m = moodNow(u); } catch (e) { m = {}; }
    var a = atmFor(u), atm = null, spot = 0, exch = moodExchOf(u);
    var rt = u === 'BTCUSD' ? S.ticks[CX.key] : (a && a.refKey ? S.ticks[a.refKey] : (c && S.ticks[c.key]));
    spot = rt && rt.ltp > 0 ? rt.ltp : (c && c.m1 && c.m1.length ? c.m1[c.m1.length - 1].close : 0);
    if (a && a.strike > 0) {
      var ceT = a.ce && S.ticks[keyOf(a.ce)], peT = a.pe && S.ticks[keyOf(a.pe)], futT = a.fut && S.ticks[keyOf(a.fut)];
      atm = {
        strike: a.strike,
        T: CD.yearsToExpiry(now, a.expiry, a.exch),
        tFut: a.fut ? CD.yearsToExpiry(now, a.fut.expiry, a.exch) : 20 / 365,
        futPx: futT && futT.ltp > 0 ? futT.ltp : 0,
        cePx: ceT && ceT.ltp > 0 ? ceT.ltp : 0,
        pePx: peT && peT.ltp > 0 ? peT.ltp : 0,
        ceBid: ceT && ceT.bid > 0 ? ceT.bid : 0,
        ceAsk: ceT && ceT.ask > 0 ? ceT.ask : 0
      };
    }
    var spreadPct = 0;
    if (req && req.key && S.ticks[req.key]) {
      var qt = S.ticks[req.key];
      if (qt.bid > 0 && qt.ask > 0) spreadPct = ((qt.ask - qt.bid) / ((qt.ask + qt.bid) / 2)) * 100;
    } else if (atm && atm.ceBid > 0 && atm.ceAsk > 0) {
      spreadPct = ((atm.ceAsk - atm.ceBid) / ((atm.ceAsk + atm.ceBid) / 2)) * 100;
    }
    var acc = quantAccountStats();
    var bars = c && moodUnd(c.inst) === u && c.m1 && c.m1.length ? c.m1 : [];
    var dirSign = req && req.inst ? MOOD.dirOf(req.inst, req.side) : 0;
    var bz = S.busyMemo && S.busyMemo[u] && S.busyMemo[u].cut ? S.busyMemo[u].cut : 0.16;
    return GATE.evaluate({
      underlying: u, exch: exch, spot: spot, bars: bars, barMin: 1, mood: m, atm: atm,
      rate: rate(), nowMs: now, busyCut: bz, req: req, dirSign: dirSign,
      reducing: req ? moodReducing(req) : false, spreadPct: spreadPct,
      capital: acc.capital, dayPnl: acc.dayPnl, consecLosses: acc.consecLosses,
      minsSinceLoss: acc.minsSinceLoss, portGreeks: acc.portGreeks
    });
  }
  window.__cdQuant = function (u) { return quantEval(u); };
  window.onNeonLlmProgress = function (pct, msg) {
    S.qNatMsg = (pct >= 0 && pct <= 100 ? pct + '% · ' : '') + String(msg || '');
    if (S.sheet === 'quant') renderSheet();
  };

  function moodGuard(req, go) {
    var u = moodUnd(req.inst);
    if (!u || moodReducing(req) || (S.chart && S.chart.replay)) { go(); return; }
    var gRes = quantEval(u, req);
    var moodMsg = moodOn() && moodWarnOn() ? MOOD.against(moodNow(u).gate, req.inst, req.side) : '';
    var llmCfg = LOCALLLM.loadCfg();
    // 1. Deterministic Hard Risk Block (unbypassable by Local LLM)
    if (gRes.hardBlock) {
      S.moodGo = null; S.moodMsg = gRes.reasons.join('; ');
      S.hybWarn = { gate: gRes, moodMsg: moodMsg, llm: { decision: 'VETO', reason: 'Deterministic hard risk gate blocked order', checklist: gRes.risk.violations, source: 'hard-risk-gate' }, combined: GATE.combineWithLlm(gRes, null), req: req };
      openSheet('moodwarn');
      return;
    }
    // 2. Run Local LLM Pre-Trade Veto (offline 0ms fallback or local Ollama/llama.cpp daemon)
    var finish = function (llmVeto) {
      var comb = GATE.combineWithLlm(gRes, llmVeto);
      var needsConfirm = !!moodMsg || comb.finalDecision === 'VETO' || comb.finalDecision === 'REDUCE' || (llmVeto && llmVeto.decision !== 'APPROVE');
      if (!needsConfirm) { go(); return; }
      S.moodGo = go; S.moodMsg = moodMsg || comb.reason;
      S.hybWarn = { gate: gRes, moodMsg: moodMsg, llm: llmVeto, combined: comb, req: req };
      openSheet('moodwarn');
    };
    if (llmCfg.vetoOn) LOCALLLM.preTradeVeto(gRes, req).then(finish, function () { finish(null); });
    else finish(null);
  }

  function hybridWarnHtml() {
    var w = S.hybWarn;
    if (!w) {
      $('sheetTitle').textContent = 'Pre-trade guard';
      return '<p class="note">' + esc(S.moodMsg || '') + '</p><div class="grid"><button type="button" class="primary" data-mood="go">Trade anyway</button><button type="button" data-mood="stop">Don\'t trade</button></div>';
    }
    var g = w.gate, l = w.llm, c = w.combined, qp = g.quantPacket || {};
    var isHard = g.hardBlock;
    $('sheetTitle').textContent = isHard ? 'Hard Risk Block' : c.finalDecision === 'VETO' ? 'Local LLM Risk Veto' : 'Pre-Trade Hybrid Check';
    var cls = isHard ? 'qhard' : c.finalDecision === 'VETO' ? 'qhard' : 'qwarn';
    var h = '<div class="qcard ' + cls + '"><div class="qhead"><b>' + esc(isHard ? 'HARD BLOCK (0× size)' : c.finalDecision === 'VETO' ? 'LOCAL LLM VETO' : 'SIZE ' + c.sizeMult + '×') + '</b>' +
      '<span class="qbadge ' + (isHard || c.finalDecision === 'VETO' ? 'down' : 'warn') + '">' + esc((l && l.source) || 'quant-gate') + '</span></div>' +
      '<p class="note" style="color:var(--text);margin:4px 0">' + esc(c.reason || w.moodMsg || '') + '</p>' +
      (w.moodMsg && c.reason !== w.moodMsg ? '<p class="note">' + esc(w.moodMsg) + '</p>' : '') +
      '<div class="qgrid">' +
        '<div class="qstat"><span>P(Win)</span><b>' + Math.round((qp.pWin || 0.5) * 100) + '%</b></div>' +
        '<div class="qstat"><span>IV / RV</span><b>' + (qp.ivRvRatio != null ? qp.ivRvRatio + '×' : '—') + '</b></div>' +
        '<div class="qstat"><span>Edge / Drag</span><b>' + qp.edgePts60 + ' / ' + qp.dragPts + '</b></div>' +
      '</div>';
    var items = (isHard ? g.risk.violations : (l && l.checklist && l.checklist.length ? l.checklist : g.risk.warnings)) || [];
    if (items.length) h += '<ul class="qlist">' + items.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>';
    if (g.topStructure) h += '<p class="note" style="margin-top:8px">Arena top structure: <b>' + esc(g.topStructure.name) + '</b> (' + esc(g.topStructure.legs) + ')</p>';
    h += '</div>';
    if (isHard) {
      h += '<p class="note">Deterministic hard risk gates cannot be overridden by the Local LLM. Adjust risk limits in Quant AI → Setup only if intentional.</p>' +
        '<button type="button" class="primary" data-mood="stop">Keep flat (cancel order)</button>';
    } else {
      h += '<div class="grid"><button type="button" class="primary" data-mood="stop">Respect veto</button><button type="button" data-mood="go">Trade anyway</button></div>';
    }
    return h;
  }

  function quantSheetHtml() {
    var tab = S.qTab || 'gate', u = quantUnderlying(), g = quantEval(u), snap = g.snap, qp = g.quantPacket, acc = quantAccountStats();
    $('sheetTitle').textContent = 'Quant + Local LLM · ' + u;
    var tabs = [['gate', 'Gate'], ['arena', 'Arena'], ['news', 'News'], ['coach', 'Coach'], ['setup', 'Setup']];
    var h = '<div class="sttabs">' + tabs.map(function (t) { return '<button type="button" data-q="tab" data-qv="' + t[0] + '"' + (tab === t[0] ? ' class="on"' : '') + '>' + t[1] + '</button>'; }).join('') + '</div>';

    if (tab === 'gate') {
      var vCls = g.hardBlock ? 'qhard' : g.verdict === 'REDUCE' ? 'qwarn' : 'qok';
      var bCls = g.hardBlock ? 'down' : g.verdict === 'REDUCE' ? 'warn' : 'up';
      h += '<div class="qcard ' + vCls + '"><div class="qhead"><b>' + esc(g.verdict) + ' · ' + g.sizeMult + '× size</b><span class="qbadge ' + bCls + '">' + esc(snap.regime.label) + '</span></div>' +
        '<div class="qgrid">' +
          '<div class="qstat"><span>P(Up) / P(Dn)</span><b>' + Math.round(snap.pUp * 100) + '% / ' + Math.round(snap.pDown * 100) + '%</b></div>' +
          '<div class="qstat"><span>Exp Move 15m/60m</span><b>±' + snap.expectedMove15m.pts + ' / ±' + snap.expectedMove60m.pts + '</b></div>' +
          '<div class="qstat"><span>Edge / Drag</span><b>' + qp.edgePts60 + ' / ' + qp.dragPts + ' pts</b></div>' +
        '</div>' +
        '<p class="note" style="margin:4px 0 0">' + esc(g.reasons.join(' · ')) + '</p></div>';

      // Black-76 ATM Greeks + IV/RV Drag
      var gk = snap.greeks, ir = snap.ivRv || {};
      h += '<div class="qcard"><div class="qhead"><b>Black-76 Greeks &amp; IV/RV Drag</b><span class="qbadge acc">' + esc(ir.volRegime || 'UNKNOWN') + '</span></div>' +
        '<div class="qgrid">' +
          '<div class="qstat"><span>ATM IV / RV</span><b>' + (snap.atmIvPct != null ? snap.atmIvPct + '%' : '—') + ' / ' + (snap.rvPct != null ? snap.rvPct + '%' : '—') + '</b></div>' +
          '<div class="qstat"><span>IV/RV Ratio</span><b>' + (ir.ivRvRatio != null ? ir.ivRvRatio + '×' : '—') + '</b></div>' +
          '<div class="qstat"><span>Total Drag</span><b>' + (ir.totalDragBps || 0) + ' bp/hr</b></div>' +
        '</div>' +
        (gk ? '<p class="note">ATM ' + gk.strike + ' (' + gk.dteDays + 'd) · CE Δ' + gk.ce.delta + ' Θ' + gk.ce.theta + ' ν' + gk.ce.vega + ' · PE Δ' + gk.pe.delta + ' Θ' + gk.pe.theta + (gk.skewPts != null ? ' · Skew ' + (gk.skewPts >= 0 ? '+' : '') + gk.skewPts + 'v' : '') + '</p>' : '<p class="note">Open an index/MCX chart with live option quotes to populate ATM Greeks.</p>') +
        '<p class="note">Portfolio Greeks (' + acc.portGreeks.count + ' pos): Net Δ ' + acc.portGreeks.netDelta + ' · Θ ₹' + acc.portGreeks.netTheta + '/day · ν ' + acc.portGreeks.netVega + ' · Day P&amp;L ₹' + Math.round(acc.dayPnl) + '</p></div>';

      // BRAINML Online ML Card
      var ml = snap.ml || BRAINML.predict(snap.features);
      h += '<div class="qcard"><div class="qhead"><b>BRAINML On-Device Model</b><span class="qbadge">' + (ml.calibrated ? 'Calibrated' : 'Prior + Online') + '</span></div>' +
        '<p class="note">Trained windows: <b>' + ml.n + '</b>' + (ml.hitRate != null ? ' · OOS Hit: <b>' + ml.hitRate + '%</b>' : '') + (ml.brier != null ? ' · Brier: <b>' + ml.brier + '</b>' : '') + ' · ML P(Up): <b>' + Math.round(ml.pUp * 100) + '%</b></p>' +
        (ml.topDrivers && ml.topDrivers.length ? '<p class="note">Drivers: ' + ml.topDrivers.map(function (d) { return esc(d.key) + ' (' + (d.impact >= 0 ? '+' : '') + d.impact + ')'; }).join(' · ') + '</p>' : '') +
        '<div class="grid"><button type="button" data-q="train">Train ML on Journal/BT</button><button type="button" data-q="resetml">Reset ML</button></div></div>';

      // Local LLM Pre-Trade Risk Veto Test Card
      var lv = S.qVeto;
      h += '<div class="qcard"><div class="qhead"><b>Local LLM Pre-Trade Veto</b><span class="qbadge acc">' + esc(lv ? lv.source : LOCALLLM.loadCfg().mode) + '</span></div>' +
        (lv ? '<p class="note" style="color:var(--text)"><b>' + esc(lv.decision) + '</b> (' + lv.confidence + '%): ' + esc(lv.reason) + '</p>' +
              (lv.ms ? '<p class="note">Responded in ' + (lv.ms / 1000).toFixed(1) + 's</p>' : '') +
              (lv.note ? '<p class="note down">' + esc(lv.note) + '</p>' : '') +
              (lv.checklist && lv.checklist.length ? '<ul class="qlist">' + lv.checklist.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '')
            : '<p class="note">Runs zero-cost offline risk veto over the deterministic Quant Packet above.</p>') +
        '<button type="button" class="primary" style="margin-top:8px" data-q="veto">' + (S.qBusy === 'veto' ? 'Checking…' : 'Run Local LLM Veto Check') + '</button></div>';
    } else if (tab === 'arena') {
      var sel = S.qStruct;
      h += '<div class="qcard qok"><div class="qhead"><b>Local LLM Structure Selector</b><span class="qbadge acc">' + esc(sel ? sel.source : 'arena') + '</span></div>' +
        (sel ? '<p class="note" style="color:var(--text)"><b>' + esc(sel.name) + '</b> — ' + esc(sel.legs) + '</p><p class="note">' + esc(sel.rationale) + '</p>' +
             (sel.ms ? '<p class="note">Responded in ' + (sel.ms / 1000).toFixed(1) + 's</p>' : '') +
             (sel.note ? '<p class="note down">' + esc(sel.note) + '</p>' : '')
             : '<p class="note">Top deterministic pick: <b>' + esc(g.topStructure ? g.topStructure.name : '—') + '</b> (' + esc(g.topStructure ? g.topStructure.legs : '') + ')</p>') +
        '<button type="button" class="primary" style="margin-top:6px" data-q="struct">' + (S.qBusy === 'struct' ? 'Selecting…' : 'Ask Local LLM to Select Structure') + '</button></div>';
      h += '<h3 class="cchead">Deterministic Structure Ranking</h3>' + g.arena.ranked.map(function (st, idx) {
        return '<div class="qrow' + (idx === 0 ? ' top' : '') + '"><div class="ql"><b>' + (idx + 1) + '. ' + esc(st.name) + '</b><small>' + esc(st.legs) + ' · ' + esc(st.why) + '</small></div>' +
          '<div style="text-align:right;white-space:nowrap"><b class="' + (st.score >= 25 ? 'up' : st.score < 0 ? 'down' : '') + '">' + st.score + '</b><br><small>EV ' + (st.evPts >= 0 ? '+' : '') + st.evPts + '</small></div></div>';
      }).join('');
      var tour = ARENA.tournament(acc.closed);
      if (tour.length) {
        h += '<h3 class="cchead">Paper Strategy Arena</h3>' + tour.map(function (t) {
          return '<div class="qrow"><div class="ql"><b>' + esc(t.name) + '</b><small>' + t.n + ' trades · WR ' + t.winRate + '% · PF ' + t.pf + '</small></div><b class="' + (t.net >= 0 ? 'up' : 'down') + '">₹' + t.net + '</b></div>';
        }).join('');
      }
    } else if (tab === 'news') {
      var nr = S.qNews;
      h += '<div class="qcard' + (nr && nr.vetoSuggested ? ' qhard' : '') + '"><div class="qhead"><b>Local LLM News Classifier</b><span class="qbadge acc">' + esc(nr ? nr.source : 'ready') + '</span></div>' +
        '<p class="note" style="color:var(--text)">' + esc(nr ? nr.summary : 'Classifies live headlines into MACRO_RATE, GEO_SHOCK, FLOW_FII, REGULATORY, EARNINGS, or NOISE.') + '</p>' +
        (nr && nr.ms ? '<p class="note">Responded in ' + (nr.ms / 1000).toFixed(1) + 's</p>' : '') +
        (nr && nr.note ? '<p class="note down">' + esc(nr.note) + '</p>' : '') +
        '<button type="button" class="primary" style="margin-top:6px" data-q="news">' + (S.qBusy === 'news' ? 'Classifying…' : 'Classify Live Headlines') + '</button></div>';
      if (nr && nr.items && nr.items.length) {
        h += nr.items.map(function (it) {
          var ic = it.impact === 'SHOCK' ? 'down' : it.impact === 'HIGH' ? 'warn' : 'acc';
          var pc = it.polarity === 'BULLISH' ? 'up' : it.polarity === 'BEARISH' ? 'down' : '';
          return '<div class="qrow"><div class="ql"><b>' + esc(it.title) + '</b><small>' + esc(it.source) + (it.vetoSuggested ? ' · ⚠ VETO' : '') + '</small></div>' +
            '<div style="text-align:right;white-space:nowrap"><span class="qbadge ' + ic + '">' + esc(it.category) + '</span><br><small class="' + pc + '">' + esc(it.polarity) + '</small></div></div>';
        }).join('');
      }
    } else if (tab === 'coach') {
      var pm = S.qCoach;
      h += '<div class="qcard"><div class="qhead"><b>Local LLM Post-Mortem Coach</b><span class="qbadge acc">' + esc(pm ? 'Grade ' + pm.grade + ' · ' + pm.source : 'ready') + '</span></div>' +
        (pm ? '<p class="note" style="color:var(--text)"><b>' + esc(pm.headline) + '</b></p>' +
              '<h3 class="cchead" style="margin:8px 0 4px">Detected Leaks</h3><ul class="qlist">' + pm.leaks.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' +
              '<h3 class="cchead" style="margin:8px 0 4px">Next-Session Rules</h3><ul class="qlist">' + pm.drills.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' +
              (pm.ms ? '<p class="note">Responded in ' + (pm.ms / 1000).toFixed(1) + 's</p>' : '') +
              (pm.note ? '<p class="note down">' + esc(pm.note) + '</p>' : '')
            : '<p class="note">Audits your closed journal trades for tilt, chasing, payoff asymmetry, and weakest trading hours.</p>') +
        '<button type="button" class="primary" style="margin-top:8px" data-q="coach">' + (S.qBusy === 'coach' ? 'Auditing…' : 'Run Post-Mortem Audit') + '</button></div>';
    } else if (tab === 'setup') {
      var lc = LOCALLLM.loadCfg(), rc = RISK.loadCfg(), ns = LOCALLLM.nativeStatus(), nms = LOCALLLM.nativeModels();
      if (ns.available) {
        h += '<div class="qcard ' + (ns.ready ? 'qok' : 'qwarn') + '"><div class="qhead"><b>In-App Native LLM (Zero Termux)</b><span class="qbadge ' + (ns.ready ? 'up' : 'warn') + '">' + (ns.ready ? 'LOADED' : ns.loading ? 'LOADING…' : 'NO MODEL') + '</span></div>' +
          '<p class="note" style="color:var(--text)">' + (ns.ready ? ('Active: <b>' + esc(ns.modelName) + '</b> (' + (ns.modelSizeMb || '?') + ' MB · resident in NeonDesk LiveService)') : ns.loading ? 'Loading .gguf weights into RAM…' : 'Runs llama.cpp directly inside NeonDesk — no Termux needed. Pick a .gguf file or download one below:') + '</p>' +
          (S.qNatMsg ? '<p class="note" style="color:var(--accent)">' + esc(S.qNatMsg) + '</p>' : '') +
          (ns.error ? '<p class="note down">' + esc(ns.error) + '</p>' : '') +
          '<div class="grid" style="margin-top:6px"><button type="button" class="primary" data-q="natpick">Pick .gguf file</button><button type="button" data-q="natunload"' + (ns.ready ? '' : ' disabled') + '>Unload RAM</button></div>' +
          (nms.length ? '<div style="margin-top:8px"><span class="note">Saved .gguf models:</span>' + nms.map(function (m) {
            var active = ns.ready && ns.path === m.path;
            return '<div class="qrow' + (active ? ' top' : '') + '"><div class="ql"><b>' + esc(m.name) + '</b><small>' + m.sizeMb + ' MB</small></div><button type="button" data-q="natload" data-qv="' + esc(m.path) + '">' + (active ? 'Active' : 'Load') + '</button></div>';
          }).join('') + '</div>' : '') +
          '<details class="mdet" style="margin-top:8px"><summary>Download GGUF inside app<span>1-tap Hugging Face</span></summary><div style="padding:6px 0">' +
          LOCALLLM.RECOMMENDED_GGUF.map(function (m) {
            return '<button type="button" style="width:100%;margin:4px 0;text-align:left" data-q="natdl" data-qv="' + esc(m.id) + '">' + esc(m.label) + '</button>';
          }).join('') + '</div></details></div>';
      }
      h += '<div class="qcard"><div class="qhead"><b>Local LLM Engine (Zero-Cost Offline)</b><span class="qbadge acc">' + esc(lc.mode) + '</span></div>' +
        '<label for="qLlmMode">Mode</label><select id="qLlmMode">' +
          [['auto', 'Auto (In-App Native → Local daemon → Offline)'], ['native', 'In-App Native llama.cpp (Zero Termux)'], ['ollama', 'Ollama (127.0.0.1:11434)'], ['openai', 'OpenAI-Local (llama-server / PocketPal 8080)'], ['offline', 'Built-in Offline Engine only (0ms)']].map(function (o) {
            return '<option value="' + o[0] + '"' + (lc.mode === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
          }).join('') + '</select>' +
        '<label for="qLlmUrl">Local Server URL</label><input id="qLlmUrl" autocomplete="off" spellcheck="false" value="' + esc(lc.baseUrl) + '" placeholder="http://127.0.0.1:11434">' +
        '<label for="qLlmModel">Model Name</label><input id="qLlmModel" autocomplete="off" spellcheck="false" value="' + esc(lc.model) + '" placeholder="qwen2.5:1.5b">' +
        '<label for="qLlmTimeout">Timeout (ms)</label><input id="qLlmTimeout" inputmode="numeric" value="' + lc.timeoutMs + '">' +
        '<label class="check"><input type="checkbox" id="qLlmVeto"' + (lc.vetoOn ? ' checked' : '') + '><span>Run Pre-Trade Hybrid Veto on manual orders</span></label>' +
        (S.qPing ? '<p class="note" style="color:var(--text)">' + esc(S.qPing.msg) + (S.qPing.models && S.qPing.models.length ? '<br>Models: ' + esc(S.qPing.models.slice(0, 6).join(', ')) : '') + '</p>' : '') +
        '<div class="grid" style="margin-top:8px"><button type="button" class="primary" data-q="save">Save</button><button type="button" data-q="ping">Test &amp; Detect</button></div>' +
        '<button type="button" style="width:100%;margin-top:8px" data-q="warm">' + (S.qBusy === 'warm' ? 'Warming up model…' : 'Warm Up &amp; Test Chat Inference') + '</button></div>';

      h += '<div class="qcard"><div class="qhead"><b>Hard Deterministic Risk Gates</b><span class="qbadge down">Unbypassable</span></div>' +
        '<label class="check"><input type="checkbox" id="qRiskOn"' + (rc.enabled ? ' checked' : '') + '><span>Enable Hard Risk Blocks</span></label>' +
        '<label for="qRiskLoss">Max Daily Loss (% capital)</label><input id="qRiskLoss" inputmode="decimal" value="' + rc.maxDailyLossPct + '">' +
        '<label for="qRiskConsec">Max Consecutive Losses (cooldown)</label><input id="qRiskConsec" inputmode="numeric" value="' + rc.maxConsecLosses + '">' +
        '<label for="qRiskSpread">Max Option Spread (%)</label><input id="qRiskSpread" inputmode="decimal" value="' + rc.maxSpreadPct + '">' +
        '<label for="qRiskChase">Anti-Chase VWAP Limit (σ)</label><input id="qRiskChase" inputmode="decimal" value="' + rc.maxChaseSigma + '">' +
        '<label class="check"><input type="checkbox" id="qRiskStrict"' + (rc.strictAgree ? ' checked' : '') + '><span>Strict Mood Agree only (block Both ways entries)</span></label>' +
        '<button type="button" class="primary" style="margin-top:8px" data-q="save">Save Risk &amp; LLM Settings</button></div>';
    }
    return h;
  }

  function quantAct(act, val) {
    var u = quantUnderlying();
    if (act === 'tab') { S.qTab = val; renderSheet(); return; }
    if (act === 'train') {
      var bt = S.moodBt && S.moodBt[u] && S.moodBt[u].rows ? S.moodBt[u].rows : [];
      var lg = moodLog()[u] && moodLog()[u].rows ? moodLog()[u].rows : [];
      var allRows = MOOD.mergeRows(bt, lg);
      var res = BRAINML.trainFromRows(allRows, 15, true);
      flash(res.trained ? 'BRAINML trained on ' + res.trained + ' windows (OOS ' + res.hitRate + '%, Brier ' + res.brier + ')' : 'Need >=30 journal or backtest rows first (run Backtest in Mood)');
      renderSheet(); return;
    }
    if (act === 'resetml') { BRAINML.reset(); flash('BRAINML reset to empirical priors'); renderSheet(); return; }
    if (act === 'veto') {
      S.qBusy = 'veto'; renderSheet();
      LOCALLLM.preTradeVeto(quantEval(u), null).then(function (r) { S.qBusy = null; S.qVeto = r; if (S.sheet === 'quant') renderSheet(); });
      return;
    }
    if (act === 'struct') {
      S.qBusy = 'struct'; renderSheet();
      LOCALLLM.selectStructure(quantEval(u)).then(function (r) { S.qBusy = null; S.qStruct = r; if (S.sheet === 'quant') renderSheet(); });
      return;
    }
    if (act === 'news') {
      S.qBusy = 'news'; renderSheet();
      LOCALLLM.classifyNews(newsCache().items || [], u).then(function (r) { S.qBusy = null; S.qNews = r; if (S.sheet === 'quant') renderSheet(); });
      return;
    }
    if (act === 'coach') {
      S.qBusy = 'coach'; renderSheet();
      DB.all('journal').then(function (jrows) {
        var list = (jrows || []).concat(quantAccountStats().closed);
        return LOCALLLM.postMortem(list);
      }, function () {
        return LOCALLLM.postMortem(quantAccountStats().closed);
      }).then(function (r) { S.qBusy = null; S.qCoach = r; if (S.sheet === 'quant') renderSheet(); });
      return;
    }
    if (act === 'natpick' && LOCALLLM.hasNative()) {
      S.qNatMsg = 'Opening file picker — select any .gguf model…'; renderSheet();
      window.NeonLLM.pickModel(); return;
    }
    if (act === 'natload' && LOCALLLM.hasNative() && val) {
      S.qNatMsg = 'Loading model into native RAM…'; renderSheet();
      window.NeonLLM.loadModel(val); return;
    }
    if (act === 'natunload' && LOCALLLM.hasNative()) {
      window.NeonLLM.unloadModel(); S.qNatMsg = 'Model unloaded from RAM'; renderSheet(); return;
    }
    if (act === 'natdl' && LOCALLLM.hasNative()) {
      var rec = LOCALLLM.RECOMMENDED_GGUF.filter(function (x) { return x.id === val; })[0];
      if (rec) { S.qNatMsg = 'Downloading ' + rec.file + '…'; renderSheet(); window.NeonLLM.downloadModel(rec.url, rec.file); }
      return;
    }
    if (act === 'warm') {
      S.qBusy = 'warm'; S.qPing = { ok: false, msg: 'Sending test chat prompt (loads model into RAM)…', models: [] }; renderSheet();
      LOCALLLM.warmup().then(function (r) {
        S.qBusy = null;
        S.qPing = r.ok ? { ok: true, msg: 'Chat READY (' + (r.ms / 1000).toFixed(1) + 's) · ' + r.engine, models: [] } : { ok: false, msg: 'Chat failed: ' + (r.err || 'unknown'), models: [] };
        if (S.sheet === 'quant') renderSheet();
      });
      return;
    }
    if (act === 'save' || act === 'ping') {
      var lc = LOCALLLM.saveCfg({
        mode: $('qLlmMode') ? $('qLlmMode').value : undefined,
        baseUrl: $('qLlmUrl') ? $('qLlmUrl').value : undefined,
        model: $('qLlmModel') ? $('qLlmModel').value : undefined,
        timeoutMs: $('qLlmTimeout') ? +$('qLlmTimeout').value : undefined,
        vetoOn: $('qLlmVeto') ? $('qLlmVeto').checked : undefined
      });
      if ($('qRiskOn')) {
        RISK.saveCfg({
          enabled: $('qRiskOn').checked,
          maxDailyLossPct: Math.max(0.2, parseFloat($('qRiskLoss').value) || 2.0),
          maxConsecLosses: Math.max(1, parseInt($('qRiskConsec').value, 10) || 3),
          maxSpreadPct: Math.max(0.2, parseFloat($('qRiskSpread').value) || 1.5),
          maxChaseSigma: Math.max(0.5, parseFloat($('qRiskChase').value) || 1.8),
          strictAgree: $('qRiskStrict').checked
        });
      }
      if (act === 'save') { flash('Quant & Local LLM settings saved'); renderSheet(); return; }
      S.qPing = { ok: false, msg: 'Pinging ' + lc.baseUrl + '…', models: [] }; renderSheet();
      LOCALLLM.ping(lc).then(function (r) {
        S.qPing = r;
        if (r.ok && r.models && r.models.length && r.models.indexOf(lc.model) < 0 && r.engine !== 'offline') {
          LOCALLLM.saveCfg({ model: r.models[0] });
        }
        if (S.sheet === 'quant') renderSheet();
      });
    }
  }
  window.__cdMood = function () { moodRender(); var c = S.chart, u = c && c.inst ? moodUnd(c.inst) : null; return u ? moodNow(u) : null; };   // for the app's own tests
  window.__cdMoodBg = function () { return Object.keys(S.bgAtm || {}).map(function (u) { var a = S.bgAtm[u]; return u + ':' + (a.ref ? a.ref.symbol : '') + ':' + a.subs.length; }); };
  window.__cdWanted = function () { return Object.keys(wanted()); };
  window.__cdMoodOf = function (u) { var m = moodNow(u), f = S.moodFlow && S.moodFlow[u], fp = m.flow && m.flow.parts && m.flow.parts.fut; return { fut: f ? (f.fut || []).length : 0, strad: f ? (f.strad || []).length : 0, futState: fp ? fp.label : null, sd: m.strad ? m.strad.state : null, flow: m.flow ? m.flow.state : null, gate: m.gate ? m.gate.label : null }; };   // for the app's own tests
  window.__cdFlowHtml = function (u) { return flowHtml(moodNow(u).flow, function (x) { return String(x); }, function (x) { return String(x); }); };   // for the app's own tests
  window.__cdNiftyMonthly = function () {   // for the app's own tests
    var a = atmFor('NIFTY'); if (!a) return null;
    var m = moodNow('NIFTY'), p = m.flow.parts, d = document.createElement('div'); d.innerHTML = flowHtml(m.flow, String, String);
    return { weekly: a.expiry, monthly: a.m ? a.m.expiry : null, ce: a.m && a.m.ce ? a.m.ce.symbol : null, pe: a.m && a.m.pe ? a.m.pe.symbol : null, oim: p.oim ? p.oim.state : null,
      w: MOOD.FLOW_W.oim, panel: d.textContent };
  };
  window.__cdAtmOf = function (u) { var a = atmFor(u); return a ? { strike: a.strike, expiry: a.expiry, basis: basisOf(a) } : null; };   // for the app's own tests
  window.__cdAtmPlan = function (u) { var a = makeAtm(u, false); return a ? { ref: a.ref && a.ref.symbol, fut: a.fut && a.fut.symbol, expiry: a.expiry } : null; };   // for the app's own tests
  window.__cdTickOf = function (ks) { var o = {}; ks.forEach(function (k) { var t = S.ticks[k]; o[k] = t ? { ltp: t.ltp, seenAt: t.seenAt, movedAt: t.movedAt } : null; }); o.now = Date.now(); var a = atmFor('NIFTY'); o.fut = a && a.fut ? keyOf(a.fut) : null; o.ref = a ? a.refKey : null; return o; };   // for the app's own tests
  window.__cdMoodRaw = function (u) { S.nmC = null; var m = moodNow(u); return { gate: m.gate, gateRaw: m.gateRaw, master: m.master || null }; };   // for the app's own tests
  window.__cdExch = function () { return { all: exchangesInUse(), mood: moodExchanges() }; };   // for the app's own tests
  window.__cdMoodFlow = function (u, f) { (S.moodFlow || (S.moodFlow = {}))[u] = Object.assign({ day: today(), strike: S.atm[u] ? S.atm[u].strike : null, fut: [], skew: [], skewBy: {}, strad: [] }, f); };
  window.__cdBtWait = function (ms) { S.btWait = ms; };
  window.__cdMoodVer = function (v) { moodVerSet(v); return moodVer(); };   // for the app's own tests
  window.__cdMoodLog = function (u, rows) { if (rows) { moodLog()[u] = { rows: rows }; } else moodLogTick(); return moodLog()[u]; };
  window.__cdMoodOiLegs = function (u, ceMul, peMul) {   // every option on the strip: OI 15 minutes ago and now
    var a = atmFor(u), now = Date.now(), m = S.oiHist || (S.oiHist = {});
    (a ? a.subs : []).forEach(function (o) { if (o.kind === 'OPTION') m[keyOf(o)] = { day: today(), hist: [{ t: now - 15 * 60000, oi: 1e6 }, { t: now, oi: 1e6 * (/CE$/.test(o.opt || o.symbol) ? ceMul : peMul) }] }; });
    return a ? a.subs.filter(function (o) { return o.kind === 'OPTION'; }).length : 0;
  };
  /* ---------- at-the-money strip, OI change, and the per-minute ATM record ---------- */
  function underlyingFor(i) {
    var name = i.name;
    if (!name) return null;
    var exch = i.exch === 'MCX' ? 'MCX' : 'NFO';
    return CD.optionExpiries(S.insts, name, exch, today()).length ? name : null;
  }
  /* An ATM tracker for an underlying: its reference price (index, or the future), the nearest future, and the strip of options around
     the money. The open chart's underlying gets one with the on-screen strip (setupAtm); the background mood keeps its own (moodBgSetup). */
  function makeAtm(u, useNext) {
    var probe = S.insts.filter(function (i) { return i.name === u && i.kind === 'OPTION'; })[0];
    var exch = probe ? probe.exch : 'NFO', now = Date.now();
    var expiries = CD.optionExpiries(S.insts, u, exch, today()).filter(function (e) { return CD.yearsToExpiry(now, e, exch) > 0; });
    if (!expiries.length) return null;
    var expiry = useNext && expiries[1] ? expiries[1] : expiries[0];
    var fut = CD.nearestFuture(S.insts, u, exch, today());
    var idx = INDEXES.filter(function (i) { return i.name === u; })[0], ref = exch === 'NFO' && idx ? idx : fut;
    if (exch === 'MCX') ref = CD.optionFuture(S.insts, u, exch, expiry) || fut;   // commodity options are on a future, often not the nearest (December gold options expire before the December future; January's are on February)
    var mexp = u === 'NIFTY' ? MOOD.monthlyExpiry(expiries, fut && fut.expiry) : null;   // Nifty: the monthly expiry's ATM pair too, next to the weekly
    return { u: u, exch: exch, expiry: expiry, expiries: expiries, fut: fut, ref: ref, refKey: ref ? keyOf(ref) : null, refreshed: false, day: today(),
      tracker: new CD.AtmTracker(CD.strikesFor(S.insts, u, exch, expiry)), strike: null, ce: null, pe: null, subs: [ref, fut].filter(Boolean),
      m: mexp && mexp !== expiry ? { expiry: mexp, tracker: new CD.AtmTracker(CD.strikesFor(S.insts, u, exch, mexp)), strike: null, ce: null, pe: null } : null };
  }
  function atmFor(u) { return (S.atm && S.atm[u]) || (S.bgAtm && S.bgAtm[u]) || null; }
  function setupAtm(u) {
    S.atm = {};
    var a = makeAtm(u, S.useNext[u]);
    if (!a) { $('strip').hidden = true; return; }
    var expiries = a.expiries, expiry = a.expiry;
    S.atm[u] = a;
    $('strip').hidden = false;
    $('expiryBtn').textContent = expiry === expiries[0] ? 'Next expiry' : 'Nearest expiry';
    $('expiryBtn').hidden = expiries.length < 2;
    var last = a.refKey && S.ticks[a.refKey];
    if (last && last.ltp > 0) atmMove(a, last.ltp);
    renderStrip();
  }
  function atmMove(a, price) {
    var mMoved = false;
    if (a.m) {
      var km = a.m.tracker.update(price);
      if (km != null && km !== a.m.strike) {
        a.m.strike = km; mMoved = true;
        a.m.ce = CD.findOption(S.insts, a.u, a.exch, a.m.expiry, km, 'CE'); a.m.pe = CD.findOption(S.insts, a.u, a.exch, a.m.expiry, km, 'PE');
        [a.m.ce, a.m.pe].forEach(function (o) { if (o) loadOiBase(o); });
      }
    }
    var k = a.tracker.update(price);
    if (k == null || k === a.strike) { if (mMoved) { atmSubs(a); syncSubscriptions(); } return; }
    a.strike = k;
    a.ce = CD.findOption(S.insts, a.u, a.exch, a.expiry, k, 'CE');
    a.pe = CD.findOption(S.insts, a.u, a.exch, a.expiry, k, 'PE');
    if ((!a.ce || !a.pe) && !a.refreshed) {
      a.refreshed = true; log('No listed contract at strike ' + k + '; refreshing the contract list');
      loadInstruments(true).then(function () { if (S.atm[a.u] === a) setupAtm(a.u); else if (S.bgAtm && S.bgAtm[a.u] === a) moodBgSetup(); syncSubscriptions(); }).catch(function (e) { log(e.message); });
    }
    atmSubs(a);
    if (!a.bg) log('ATM ' + a.u + ' ' + k + ' (' + a.expiry + ')');   // background trackers stay quiet: they move all day
    [a.ce, a.pe].forEach(function (o) { if (o) loadOiBase(o); });
    syncSubscriptions();
  }
  function atmSubs(a) {   // the reference, the future, ATM ±5 of the expiry in use, and for Nifty the monthly ATM pair
    var subs = [a.ref, a.fut];
    if (a.strike != null) a.tracker.window(5).forEach(function (s) { subs.push(CD.findOption(S.insts, a.u, a.exch, a.expiry, s, 'CE'), CD.findOption(S.insts, a.u, a.exch, a.expiry, s, 'PE')); });
    if (a.m) subs.push(a.m.ce, a.m.pe);
    a.subs = subs.filter(Boolean);
  }
  function loadOiBase(inst) {
    var k = keyOf(inst);
    if (S.oiBase[k] !== undefined) return;
    S.oiBase[k] = null;
    queued(function () {
      return api('POST', OI_PATH, { exchange: inst.exch, symboltoken: inst.token, interval: 'FIFTEEN_MINUTE',
        fromdate: istFmt(dayStartMs(CD.shiftDate(today(), 5))), todate: istFmt(Date.now()) }, true);
    }).then(function (rows) {
      var base = CD.prevDayOi(CD.parseOiRows(rows), todayStartSec());
      if (base != null) S.oiBase[k] = base;
      (S.oiSeed || (S.oiSeed = {}))[k] = MOOD.seedOi(CD.parseOiRows(rows), Date.now(), todayStartSec() * 1000);
      scheduleRender();
    }).catch(function (e) { handleApiError('OI history', e); });
  }
  /* An index tracker's price: the index while it moves; once it has stood still a minute while its future trades (NSE stops the
     indices at 15:15, futures and options run to 15:30), the future less the basis seen while both moved. */
  function idxFrozen(a, now) {
    if (!a.ref || a.ref === a.fut || !a.fut || basisOf(a) == null) return false;
    var rt = S.ticks[a.refKey], ft = S.ticks[keyOf(a.fut)];
    return !!(ft && ft.ltp > 0 && (!rt || now - (rt.movedAt || rt.seenAt || 0) > 60000) && (ft.movedAt || 0) > ((rt && rt.movedAt) || 0));
  }
  function basisOf(a) { var b = S.basis && S.basis[a.u]; return b && b.day === today() && a.fut && b.fut === keyOf(a.fut) ? b.v : null; }
  function refPrice(a, now) {
    var rt = a.refKey && S.ticks[a.refKey];
    if (idxFrozen(a, now)) { var ft = S.ticks[keyOf(a.fut)]; return { px: Math.round((ft.ltp - basisOf(a)) * 100) / 100, seenAt: ft.seenAt, synthetic: true }; }
    return rt && rt.ltp > 0 ? { px: rt.ltp, seenAt: rt.seenAt, synthetic: false } : null;
  }
  function atmTick(k, t, ups) {
    var all = [], now = Date.now();
    Object.keys(S.atm).forEach(function (u) { all.push(S.atm[u]); });
    Object.keys(S.bgAtm || {}).forEach(function (u) { if (!S.atm[u]) all.push(S.bgAtm[u]); });
    all.forEach(function (a) {
      var fk = a.fut ? keyOf(a.fut) : null;
      if (a.ref !== a.fut && fk && (k === a.refKey || k === fk)) {   // keep the basis while the index moves
        var rt0 = S.ticks[a.refKey], ft0 = S.ticks[fk];
        if (rt0 && ft0 && rt0.ltp > 0 && ft0.ltp > 0 && now - (rt0.movedAt || 0) <= 60000) (S.basis || (S.basis = {}))[a.u] = { v: ft0.ltp - rt0.ltp, fut: fk, day: today() };   // per underlying: a rebuilt tracker keeps it
      }
      var viaFut = k === fk && k !== a.refKey && idxFrozen(a, now);
      if (k !== a.refKey && !viaFut) return;
      var rp = viaFut ? refPrice(a, now) : { px: t.ltp };
      if (rp && rp.px > 0) atmMove(a, rp.px);
      if (!a._recAt || now - a._recAt >= 2000) { a._recAt = now; moodOiRecord(a); moodFlowRecord(a); }
      moodMemTick();
      ups.forEach(function (x) {
        if (!x.closed || !a.ce || !a.pe) return;
        var day = dayOf(x.candle.time), rk = a.u + ':' + a.expiry + ':' + day;
        DB.get('atm', rk).then(function (rec) {
          var minutes = rec ? rec.minutes : [];
          minutes.push({ time: x.candle.time, strike: a.strike, ce: a.ce.token, pe: a.pe.token });
          return DB.put('atm', { k: rk, day: day, minutes: minutes });
        }).catch(function (e) { log('ATM record: ' + e.message); });
      });
    });
  }
  function ivFor(a, inst) {
    var tick = inst && S.ticks[keyOf(inst)];
    if (!tick || !(tick.ltp > 0)) return null;
    var T = CD.yearsToExpiry(Date.now(), a.expiry, a.exch), r = rate();
    var ce = a.ce && S.ticks[keyOf(a.ce)], pe = a.pe && S.ticks[keyOf(a.pe)];
    var parity = ce && pe && ce.ltp > 0 && pe.ltp > 0 && T > 0 ? CD.forwardFromParity(a.strike, ce.ltp, pe.ltp, r, T) : null;
    var fut = a.fut && S.ticks[keyOf(a.fut)];
    var F = CD.chooseForward(fut && fut.ltp > 0 ? fut.ltp : null, a.fut ? a.fut.expiry : null, a.expiry, parity);
    if (F == null) { var ref = a.refKey && S.ticks[a.refKey]; F = ref && ref.ltp > 0 ? ref.ltp : null; }
    return F ? CD.impliedVol(tick.ltp, F, inst.strike, T, r, inst.opt) : null;
  }
  function cardHtml(title, inst, a) {
    var t = inst && S.ticks[keyOf(inst)], iv = ivFor(a, inst), c = t && CD.dayChange(t.ltp, t.prevClose);
    var base = inst ? S.oiBase[keyOf(inst)] : null, oiChg = t && base != null && t.oi ? t.oi - base : null;
    var rows = [['Price', t ? fmt(t.ltp) : '—'],
      ['Change', c ? '<span class="' + (c.abs >= 0 ? 'up' : 'down') + '">' + c.pct.toFixed(2) + '%</span>' : '—'],
      ['Volume', t ? fmtInt(t.dayVolume) : '—'], ['OI', t ? fmtInt(t.oi) : '—'],
      ['OI chg', oiChg != null ? '<span class="' + (oiChg >= 0 ? 'up' : 'down') + '">' + (oiChg >= 0 ? '+' : '') + fmtInt(oiChg) + '</span>' : '—'],
      ['IV', iv != null ? (iv * 100).toFixed(2) + '%' : '—']];
    return '<h3>' + esc(title) + '</h3>' + rows.map(function (r) { return '<div><span>' + r[0] + '</span><span>' + r[1] + '</span></div>'; }).join('');
  }
  function renderStrip() {
    if (document.hidden || S.view !== 'chartView') return;
    moodRender();
    var us = Object.keys(S.atm);
    if (!us.length) return;
    var a = S.atm[us[0]], k = a.strike != null ? a.strike : '';
    setTxt($('stripHead'), a.u + ' ATM ' + (a.strike != null ? a.strike : '—') + ' · expiry ' + a.expiry);
    setHtml($('ceCard'), cardHtml(k + ' CE', a.ce, a));
    setHtml($('peCard'), cardHtml(k + ' PE', a.pe, a));
  }

  /* ---------- settings and housekeeping ---------- */
  function renderSettings() {
    onsRender();
    $('goldSel').value = goldName();
    $('ivRate').value = String(rate() * 100);
    $('themeSel').value = theme();
    $('moodSet').checked = moodOn();
    $('moodBgSet').checked = moodBgOn(); $('niftyMasterSet').checked = niftyMasterOn(); $('moodNotifySet').checked = LS.getItem('cd_mood_notify') === '1';
    $('liveMoodSet').checked = liveMoodOn();
    $('btcSet').checked = btcOn(); $('btcMoodSet').checked = btcMoodOn(); $('btcMoodSet').disabled = !btcOn();
    relayFill();
    $('keepM1').value = String(num('cd_keep_m1', 60));
    $('keepTick').value = String(num('cd_keep_tick', 30));
    $('keepOpt').value = String(num('cd_keep_opt', 30));
    var ic = indCfg();
    $('indMode').value = ic.mode; $('indMax').value = String(ic.maxSig); $('indCool').value = String(ic.cooldown); $('indBreadth').checked = ic.breadth;
    $('indAnchor').value = ic.anchor; $('indScale').value = ic.scale; $('indLev').value = String(ic.lev); $('indSdBase').value = ic.sdBase;
    $('indSdMethod').value = ic.sdMethod; $('indMppSpan').value = ic.mppSpan === 'rolling' ? 'rolling' : 'session'; $('indOrbSd').checked = ic.orbSd;
    $('quickToggle').checked = !!LS.getItem('cd_pin');
    var V = window.CD_VERSION || {};
    $('aboutName').textContent = 'NeonDesk ' + (V.name || '');
    $('aboutText').textContent = 'Version ' + (V.name || '?') + ' · build ' + (V.code || '?') + (V.built ? ' · built ' + new Date(V.built + 'T00:00:00Z').toUTCString().slice(5, 16) : '') + ' · for Angel One SmartAPI and Kite';
    $('quickToggle').disabled = !LS.getItem('cd_pin');
    $('autoLoginOn').checked = autoLoginOn() && quickReady(); $('autoLoginOn').disabled = !quickReady();
  }
  function applyRetention() {
    if (LS.getItem('cd_retention_day') === today()) return;
    var cut = CD.retentionCutoffs(today(), num('cd_keep_m1', 60), num('cd_keep_opt', 30), 2, num('cd_keep_m1', 60));
    Promise.all([
      DB.sweep('m1', function (r) { return r.day < cut.m1 || (r.kind === 'OPTION' && r.expiry && r.expiry < cut.optionsExpiredBefore); }),
      DB.sweep('atm', function (r) { return r.day < cut.atm; }),
      DB.sweep('d1', function (r) { return r.day < cut.d1; }),
      DB.sweep('ticks', function (r) { return r.day < CD.shiftDate(today(), num('cd_keep_tick', 30)); }),
      DB.sweep('atmsec', function (r) { return r.day < CD.shiftDate(today(), arKeep()); })
    ]).then(function (n) {
      LS.setItem('cd_retention_day', today());
      var total = n[0] + n[1] + n[2] + n[3] + n[4], keepFrom = CD.shiftDate(today(), arKeep()), days = arDays();
      Object.keys(days).forEach(function (u) { days[u] = days[u].filter(function (d) { return d >= keepFrom; }); });
      LS.setItem('cd_atmrec_days', JSON.stringify(days));
      if (total) log('Cleaned up old saved data: ' + total + ' records');
    }).catch(function (e) { log('Clean-up failed: ' + e.message); });
  }
  function afterLogin() {
    if (acctReal()) setTimeout(function () { liveRefresh('funds'); }, 1500);   // real funds for the account chip
    go('mainView', true); feedStatus();
    loadInstruments(false).then(function () {
      loadWatch(); renderWatchList(); gate(); syncSubscriptions(); quoteSnapshot(S.watch); applyRetention();
      relayLoop();   // the Claude connector, if it is switched on
      moodBgSetup();   // the market mood for Nifty, Bank Nifty and gold, in the background
      moodBtRestore(); moodArchiveSave();   // saved backtests back after a restart; the journal's older days archived at once
    }).catch(function (e) { $('mainMsg').textContent = e.message; log(e.message); });
  }
  function wire() {
    $('loginBtn').addEventListener('click', doLogin);
    $('quickBtn').addEventListener('click', quickLogin);
    $('backBtn').addEventListener('click', function () { history.back(); });
    $('chartPrev').addEventListener('click', function () { watchStep(-1); });
    $('chartNext').addEventListener('click', function () { watchStep(1); });
    (function () {   // a swipe along the header bar steps to the next or previous watchlist chart
      var bar = $('chartTitle').parentNode, x0 = null, y0 = 0;
      bar.addEventListener('pointerdown', function (e) { x0 = e.clientX; y0 = e.clientY; });
      bar.addEventListener('pointerup', function (e) {
        if (x0 == null) return;
        var dx = e.clientX - x0, dy = e.clientY - y0; x0 = null;
        if (Math.abs(dx) >= 60 && Math.abs(dx) > 2 * Math.abs(dy)) watchStep(dx < 0 ? 1 : -1);
      });
    })();
    $('searchBack').addEventListener('click', function () { history.back(); });
    $('openLog').addEventListener('click', function () { go('logView'); });
    $('openSettings').addEventListener('click', function () { go('settingsView'); });
    if ($('openQuant')) $('openQuant').addEventListener('click', function () { openSheet('quant'); });
    $('openBot').addEventListener('click', function () { openSheet('bot'); });
    $('tabWatch').addEventListener('click', function () {
      if (!S.session) return;
      if (S.chart) { closeChart(); syncSubscriptions(); }
      if (S.view !== 'mainView') go('mainView');
    });
    $('watchAlerts').addEventListener('click', function () { S.alertSym = null; openSheet('alert'); });
    $('tabNews').addEventListener('click', function () { if (S.view !== 'newsView') go('newsView'); renderNews(); if (!S.newsAt || Date.now() - S.newsAt > 600000) loadNews(); });
    $('newsRefresh').addEventListener('click', function () { loadNews(); });
    $('newsQ').addEventListener('input', function () { renderNews(); });
    $('newsChips').addEventListener('click', function (e) { var b = e.target.closest('button[data-nq]'); if (!b) return; $('newsQ').value = b.getAttribute('data-nq'); renderNews(); });
    $('newsList').addEventListener('click', function (e) {
      var cp = e.target.closest('button[data-ncopy]');
      if (cp) { copyText(cp.getAttribute('data-ncopy')); flash('Link copied: paste it in your browser to read the full story.'); return; }
      var it = e.target.closest('.nitem'); if (it) it.classList.toggle('open');
    });
    $('tabChart').addEventListener('click', function () {
      if (!S.session) return;
      if (S.chart) { if (S.view !== 'chartView') go('chartView'); return; }
      var last = S.lastInst;
      if (!last) { try { last = JSON.parse(LS.getItem('cd_lastchart') || 'null'); } catch (e) { last = null; } }
      last = last || S.watch[0];
      if (last) openChart(last); else flash('Add a symbol to your watchlist, then tap it to open its chart.');
    });
    $('themeSel').addEventListener('change', function () {
      LS.setItem('cd_theme', $('themeSel').value === 'light' ? 'light' : 'dark'); applyTheme(); chartCfgChanged();
      log('Theme: ' + (theme() === 'light' ? 'Light' : 'Dark'));
    });
    $('botBtn2').addEventListener('click', function () { openSheet('bot'); });
    $('logBack').addEventListener('click', function () { history.back(); });
    $('settingsBack').addEventListener('click', function () { history.back(); });
    $('addBtn').addEventListener('click', function () { go('searchView'); });
    $('editBtn').addEventListener('click', function () { S.editing = !S.editing; renderWatchList(); });
    $('watch').addEventListener('click', watchClick);
    $('searchBox').addEventListener('input', renderSearch);
    $('results').addEventListener('click', function (e) {
      var row = e.target.closest('.row');
      if (!row) return;
      var inst = S.searchResults[+row.getAttribute('data-n')];
      if (/^cell:\d+$/.test(S.pickFor || '')) {
        var pci = +S.pickFor.slice(5), pl = layoutGet();
        while (pl.cells.length <= pci) pl.cells.push({ inst: null, tf: null });
        pl.cells[pci].inst = inst; layoutSave(pl); S.pickFor = null; history.back(); setTimeout(applyLayout, 300); return;
      }
      var pp = /^pine:([^:]+):(.+)$/.exec(S.pickFor || '');
      if (pp) {   // a symbol input of a Pine script: the contract you tapped
        var plist = pineChart();
        plist.forEach(function (x) { if (String(x.id) === pp[1]) { x.inputs = x.inputs || {}; x.inputs[pp[2]] = inst.symbol; } });
        pineChartSave(plist); S.pickFor = null; S.pineIn = pp[1]; S.pineTab = 'inputs'; history.back();
        setTimeout(function () { scheduleIndicators(); setTimeout(function () { if (S.view === 'chartView') openSheet('pinein'); }, 1200); }, 300); return;
      }
      if (S.pickFor === 'chart2') { var pl2 = layoutGet(); if (pl2.cells[0]) { pl2.cells[0].inst = inst; layoutSave(pl2); } S.pickFor = null; LS.setItem('cd_chart2', JSON.stringify(inst)); history.back(); setTimeout(function () { if (S.chart && splitOn()) openChart2(S.chart); }, 60); return; }
      addToWatch(inst);
    });
    $('tfBar').addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      var v = b.getAttribute('data-tf');
      if (v === 'ticks') openSheet('ticks'); else setTf(+v);
    });
    wireChartTools();
    wirePaper();
    wireFull();
    [['indMode', 'mode', String], ['indMax', 'maxSig', function (v) { return Math.max(1, parseInt(v, 10) || 5); }],
      ['indCool', 'cooldown', function (v) { return Math.max(1, parseInt(v, 10) || 2); }], ['indAnchor', 'anchor', String], ['indScale', 'scale', String],
      ['indLev', 'lev', function (v) { var x = parseFloat(v); return x >= 1 && x <= 100 ? x : 30; }], ['indSdBase', 'sdBase', String], ['indSdMethod', 'sdMethod', String], ['indMppSpan', 'mppSpan', function (v) { return v === 'rolling' ? 'rolling' : 'session'; }]].forEach(function (f) {
      $(f[0]).addEventListener('change', function () { var p = {}; p[f[1]] = f[2]($(f[0]).value); setIndCfg(p); renderSettings(); });
    });
    $('indBreadth').addEventListener('change', function () { setIndCfg({ breadth: $('indBreadth').checked }); });
    $('indOrbSd').addEventListener('change', function () { setIndCfg({ orbSd: $('indOrbSd').checked }); });
    $('copyLog').addEventListener('click', function () {
      var ta = $('logText'), text = logLines.join('\n'), done = function () { $('copyLog').textContent = 'Copied'; };
      function fallback() { ta.focus(); ta.select(); try { document.execCommand('copy'); done(); } catch (e) { log('Copy failed: select the text and copy it'); } }
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, fallback); else fallback();
      setTimeout(function () { $('copyLog').textContent = 'Copy'; }, 2000);
    });
    $('expiryBtn').addEventListener('click', function () { var u = Object.keys(S.atm)[0]; if (u) { S.useNext[u] = !S.useNext[u]; setupAtm(u); syncSubscriptions(); } });
    $('sheetBody').addEventListener('change', function (e) {   // chart settings apply as they change
      var el = e.target, key = el.getAttribute('data-cc') || el.getAttribute('data-ccalpha');
      if (el.id === 'pineSel') { S.pineEd = el.value || null; openSheet('pine'); return; }
      if (el.getAttribute('data-laysync')) { var lys = layoutGet(); lys.sync[el.getAttribute('data-laysync')] = el.checked; layoutSave(lys); applyLayout(); return; }
      if (el.getAttribute('data-pin') != null) { pineInputChanged(el); return; }
      if (el.getAttribute('data-pstyle') != null || el.getAttribute('data-palpha') != null || el.getAttribute('data-pvis') != null) { pineStyleChanged(el); return; }
      if (!key) return;
      var cc = chartCfg(), f = [].concat.apply([], CHARTCFG.SCHEMA.map(function (g) { return g[1]; })).filter(function (x) { return x[0] === key; })[0];
      if (!f) return;
      if (f[2] === 'color') {
        var hv = $('sheetBody').querySelector('select[data-cc="' + key + '"]').value, al = +($('sheetBody').querySelector('input[data-ccalpha="' + key + '"]') || { value: 100 }).value / 100;
        cc[key] = al >= 1 ? hv : CHARTCFG.rgba(hv, al);
      } else cc[key] = f[2] === 'bool' ? el.checked : f[2] === 'int' ? +el.value : f[2] === 'num' ? parseFloat(el.value) : el.value;
      LS.setItem('cd_chartcfg', JSON.stringify(CHARTCFG.clean(cc)));
      chartCfgChanged();
    });
    $('sheetBody').addEventListener('input', function (e) {
      if (e.target.id === 'pineCode') $('pineGut').textContent = pineGutter(e.target.value);
      if (e.target.id === 'plibQ') {   // filters the built-in list as you type
        var q = e.target.value.trim().toLowerCase();
        Array.prototype.forEach.call($('sheetBody').querySelectorAll('.plibrow'), function (r) { r.hidden = !!q && r.getAttribute('data-q').indexOf(q) < 0; });
        Array.prototype.forEach.call($('sheetBody').querySelectorAll('.plibcat'), function (h) { h.hidden = !!q; });
      }
    });
    $('sheetBody').addEventListener('input', function (e) {
      if (S.sheet !== 'acct') return;
      S.acctDirty = true;
      if (/^px/.test(e.target.id || '')) proxyInput(e.target);
    });
    $('sheetBody').addEventListener('change', function (e) { if (S.sheet === 'acct' && /^px(Kite|Angel)$/.test(e.target.id || '')) { S.acctDirty = true; proxyInput(e.target); } });
    $('sheetBody').addEventListener('change', function (e) {
      var id = e.target.id, on = e.target.checked ? '1' : '0';
      if (id === 'moodWarnCb') LS.setItem('cd_mood_warn', on);
      if (id === 'moodAlertCb') LS.setItem('cd_mood_alert', on);
      if (id === 'moodSoundCb') LS.setItem('cd_mood_sound', on);
      if (id === 'moodStripCb') { LS.setItem('cd_mood_strip', on); moodRender(); }
      if (id === 'btcMoodCb') { LS.setItem('cd_btc_mood', on); syncSubscriptions(); renderSheet(); moodRender(); }
      if (id === 'goldBnCb') { LS.setItem('cd_gold_bnvote', on); S.bnMem = {}; renderSheet(); moodRender(); }
      if (id === 'moodBoardCb') { LS.setItem('cd_mood_board', on); moodBoardRender(true); }
      if (id === 'msSrc') { S.msSrc = e.target.value; renderSheet(); }
      if (id === 'moodVerSel') moodVerSet(e.target.value);
      if (id === 'moodTuneCb') { LS.setItem('cd_mood_autotune', on); renderSheet(); moodRender(); }
    });
    ['pointerdown', 'pointermove'].forEach(function (ev) { $('sheetBody').addEventListener(ev, moodScrub); });   // the Today bar reads its time under a finger
    $('sheetBody').addEventListener('toggle', function (e) { if (e.target.id === 'moodDet') S.moodDetOpen = e.target.open; if (e.target.id === 'moodNewsDet') S.moodNewsOpen = e.target.open; }, true);
    $('moodStrip').addEventListener('click', function (e) {
      if (e.target.closest('[data-mstripind]')) { e.stopPropagation(); var on = !!(indCfg().mood || indCfg().moodg); setIndCfg(on ? { mood: false, moodg: false } : { moodg: true }); moodRender(); return; }   // the indicator on / off on the chart
      if (e.target.closest('[data-mstripver]')) { e.stopPropagation(); moodVerSet({ '1': '2', '2': 'both', both: '1' }[moodVer()]); return; }   // the version switch on the chart
      openSheet('mood');
    });
    $('moodBoard').addEventListener('click', function (e) {
      var vt = e.target.closest('button[data-mbver]');
      if (vt) { moodVerSet({ '1': '2', '2': 'both', both: '1' }[moodVer()]); return; }
      var tg = e.target.closest('button[data-mbtog]');
      if (tg) { moodToggle(tg.getAttribute('data-mbtog')); return; }
      var b = e.target.closest('button[data-mbu]'), bu = b && b.getAttribute('data-mbu'), a = bu && atmFor(bu);
      if (bu && (bu === 'BTCUSD' || (a && a.ref))) setIndCfg({ mood: true });   // the chart opens with today's mood in a lower pane
      if (bu === 'BTCUSD') openChart(CX.INST); else if (a && a.ref) openChart(a.ref);
    });
    $('moodBanner').addEventListener('click', function () { $('moodBanner').hidden = true; });
    $('moodChip').addEventListener('click', function () { openSheet('mood'); });
    $('rlBase').addEventListener('change', function () { var c = relayCfg(); c.base = $('rlBase').value.trim(); relaySave(c); S.rl = null; relayFill(); relayLoop(); });
    $('rlNew').addEventListener('click', function () {
      var b = new Uint8Array(32); crypto.getRandomValues(b);
      var c = relayCfg(); c.secret = CLAUDE.newSecret(b); relaySave(c); S.rl = null; relayFill(); relayLoop();
      flash('New secret made: set it as RELAY_SECRET in the Worker, then add the connector URL in Claude');
    });
    $('rlCopySecret').addEventListener('click', function () { var c = relayCfg(); if (c.secret) { copyText(c.secret); flash('Secret copied'); } else flash('Make a secret first'); });
    $('rlCopyUrl').addEventListener('click', function () {
      var c = relayCfg(), u = c.base && c.secret ? CLAUDE.relayUrls(c.base, c.secret) : null;
      if (u) { copyText(u.mcp); flash('Connector URL copied'); } else flash('Enter the relay address and make a secret first');
    });
    $('rlOn').addEventListener('change', function () { var c = relayCfg(); c.on = $('rlOn').checked; relaySave(c); if (c.on) relayLoop(); else relayStatus('Off.'); });
    $('moodSet').addEventListener('change', function () { LS.setItem('cd_mood', $('moodSet').checked ? '1' : '0'); moodRender(); moodBgSetup(); });
    $('moodBgSet').addEventListener('change', function () { LS.setItem('cd_mood_bg', $('moodBgSet').checked ? '1' : '0'); moodBgSetup(); });
    $('niftyMasterSet').addEventListener('change', function () { LS.setItem('cd_nifty_master', $('niftyMasterSet').checked ? '1' : '0'); S.nmC = null; moodRender(); moodBoardRender(true); });
    $('moodNotifySet').addEventListener('change', function () { LS.setItem('cd_mood_notify', $('moodNotifySet').checked ? '1' : '0'); });
    $('liveMoodSet').addEventListener('change', function () { LS.setItem('cd_mood_live', $('liveMoodSet').checked ? '1' : '0'); liveMoodNotify(true); });
    $('onsBox').addEventListener('change', function (e) {
      var st = onsState(), el = e.target;
      if (el.id === 'onsOn') st.on = el.checked;
      if (el.getAttribute('data-onsu')) st.us[el.getAttribute('data-onsu')] = el.checked ? 1 : 0;
      if (el.getAttribute('data-onsl')) st.lots[el.getAttribute('data-onsl')] = Math.max(1, Math.min(50, Math.round(+el.value) || 1));
      onsSave(); onsRender(); syncSubscriptions();
    });
    $('onsBox').addEventListener('click', function (e) { if (e.target.id === 'onsOpen') openSheet('ons'); });
    $('btcSet').addEventListener('change', function () { LS.setItem('cd_btc', $('btcSet').checked ? '1' : '0'); renderSettings(); syncSubscriptions(); renderWatch(); });
    $('btcMoodSet').addEventListener('change', function () { LS.setItem('cd_btc_mood', $('btcMoodSet').checked ? '1' : '0'); syncSubscriptions(); moodRender(); });
    $('goldSel').addEventListener('change', function () { setTimeout(moodBgSetup, 0); });
    setInterval(function () {   // headlines for the market mood, every 5 minutes while the app is open
      if (moodOn() && navigator.onLine !== false && !S.newsBusy && Date.now() - (newsCache().at || 0) > 300000) loadNews();
    }, 60000);
    bgClockStart();
    var moodTicks = 0;
    setInterval(function () { if (S.view === 'chartView' && moodTicks++ % 4 === 0) moodRender(); try { moodLogTick(); } catch (e) { log('Mood journal: ' + e.message); } try { liveMoodNotify(); } catch (e) { log('Mood notification: ' + e.message); } }, MOOD_TICK_MS);   // news fades with time, even without ticks; 14.8: every 5 s, so a change of mood is announced after 10 s, not 40 (the open chart's mood sheet still redraws every 20 s)
    $('sheetBody').addEventListener('scroll', function (e) { if (e.target.id === 'pineCode' && $('pineGut')) $('pineGut').scrollTop = e.target.scrollTop; }, true);
    $('legend').addEventListener('click', function (e) {   // the status line's eye, settings and remove buttons
      var b = e.target.closest('button');
      if (!b) return;
      if (b.getAttribute('data-lgbot')) { var bsl = b.getAttribute('data-lgbot'); LS.setItem('cd_botshow_' + bsl, botShow(+bsl) ? '0' : '1'); scheduleIndicators(); return; }
      if (b.getAttribute('data-lgbotgear')) { openSheet('bot'); return; }
      if (b.getAttribute('data-lgset') === 'mpp') { openSheet('mppset'); return; }
      if (b.getAttribute('data-lgx-vol')) { setIndCfg({ vol: false }); legendLatest(S.chart); return; }
      if (b.getAttribute('data-lgind')) { var ip = {}; ip[b.getAttribute('data-lgind')] = false; setIndCfg(ip); legendLatest(S.chart); return; }
      if (b.getAttribute('data-lgsx')) { var sxId = b.getAttribute('data-lgsx'); saveStudies(studies().filter(function (st) { return String(st.id) !== sxId; })); return; }
      var id = b.getAttribute('data-lgeye') || b.getAttribute('data-lggear') || b.getAttribute('data-lgx'), list = pineChart();
      if (b.getAttribute('data-lgeye')) { list.forEach(function (x) { if (String(x.id) === id) x.hidden = !x.hidden; }); pineChartSave(list); scheduleIndicators(); }
      if (b.getAttribute('data-lggear')) { S.pineIn = id; S.pineTab = 'inputs'; openSheet('pinein'); }
      if (b.getAttribute('data-lgx')) { pineChartSave(list.filter(function (x) { return String(x.id) !== id; })); if (S.chart && S.chart.pine) delete S.chart.pine[id]; scheduleIndicators(); }
    });
    $('cellsGrid').addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      if (b.getAttribute('data-cellswap') != null) layoutSwap(+b.getAttribute('data-cellswap'));
      if (b.getAttribute('data-cellpick') != null) { S.pickFor = 'cell:' + b.getAttribute('data-cellpick'); go('searchView'); }
    });
    $('cellsGrid').addEventListener('change', function (e) {
      var v = e.target.getAttribute('data-celltf');
      if (v == null) return;
      var lyt = layoutGet();
      while (lyt.cells.length <= +v) lyt.cells.push({ inst: null, tf: null });
      lyt.cells[+v].tf = +e.target.value; layoutSave(lyt); applyLayout();
    });
    $('chart2Swap').addEventListener('click', function () { layoutSwap(0); });
    $('paneBtns').addEventListener('click', function (e) {
      var pb = e.target.closest('button[data-pane]');
      if (pb) { S.paneSel = +pb.getAttribute('data-pane'); openSheet('pane'); }
    });
    $('depthPanel').addEventListener('click', function (e) {
      if (e.target.id !== 'depthToggle') return;
      LS.setItem('cd_depth', LS.getItem('cd_depth') === '0' ? '1' : '0'); depthRender();
    });
    $('acctChip').addEventListener('click', function () { S.acctAsk = false; openSheet('acct'); });
    acctApply();
    setInterval(acctFundsShow, 2000);
    setInterval(function () { if (acctReal()) liveRefresh(!$('paperView').hidden ? 'all' : 'funds'); }, 30000);
    $('bsOpt').addEventListener('click', function (e) {
      var b = e.target.closest('button'), c = S.chart; if (!b || !c) return;
      var name = c.inst.name, m = bsJson('cd_bsmode'), l = bsJson('cd_bslots');
      if (b.getAttribute('data-bso')) { m[name] = b.getAttribute('data-bso'); LS.setItem('cd_bsmode', JSON.stringify(m)); }
      if (b.id === 'bsMinus' || b.id === 'bsPlus') { l[name] = Math.max(1, Math.min(999, (+l[name] || 1) + (b.id === 'bsPlus' ? 1 : -1))); LS.setItem('cd_bslots', JSON.stringify(l)); }
      bsUpdate();
    });
    $('bsLots').addEventListener('change', function () {
      var c = S.chart; if (!c) return;
      var l = bsJson('cd_bslots'), v = Math.round(+$('bsLots').value);
      l[c.inst.name] = v >= 1 && v <= 999 ? v : 1; LS.setItem('cd_bslots', JSON.stringify(l)); bsUpdate();
    });
    ['buyBtn', 'sellBtn'].forEach(function (id) {   // a fresh ticket with the side already chosen: review, then place
      $(id).addEventListener('click', function () {
        var bx = bsCtx(S.chart);
        if (bx && bx.mode !== 'FUT') { bsOneTap(id === 'buyBtn' ? 'BUY' : 'SELL'); return; }   // index chart: one tap, at-the-money option
        S.ticket = { side: id === 'buyBtn' ? 'BUY' : 'SELL', lots: 1, type: 'MARKET', product: 'MIS', price: 0, trigger: 0 };
        openSheet('trade');
      });
    });
    $('ceCard').addEventListener('click', function () { var a = S.atm[Object.keys(S.atm)[0]]; if (a && a.ce) openChart(a.ce); });
    $('peCard').addEventListener('click', function () { var a = S.atm[Object.keys(S.atm)[0]]; if (a && a.pe) openChart(a.pe); });
    $('goldSel').addEventListener('change', function () { LS.setItem('cd_gold', $('goldSel').value); });
    $('ivRate').addEventListener('change', function () { var v = parseFloat($('ivRate').value); if (!isNaN(v) && v >= 0 && v < 50) LS.setItem('cd_rate', String(v)); renderSettings(); });
    $('keepTick').addEventListener('change', function () { var v = parseInt($('keepTick').value, 10); if (v >= 1 && v <= 365) LS.setItem('cd_keep_tick', String(v)); renderSettings(); });
    $('keepM1').addEventListener('change', function () { var v = parseInt($('keepM1').value, 10); if (v >= 5 && v <= 365) LS.setItem('cd_keep_m1', String(v)); renderSettings(); });
    $('keepOpt').addEventListener('change', function () { var v = parseInt($('keepOpt').value, 10); if (v >= 0 && v <= 365) LS.setItem('cd_keep_opt', String(v)); renderSettings(); });
    $('autoLoginOn').addEventListener('change', function () { LS.setItem('cd_autologin', $('autoLoginOn').checked ? '1' : '0'); renderSettings(); });
    $('quickToggle').addEventListener('change', function () { if (!$('quickToggle').checked) { LS.removeItem('cd_pin'); log('One-tap login turned off'); } renderSettings(); });
    $('bkExport').addEventListener('click', backupExport);
    $('bkImport').addEventListener('click', function () {
      try { window.prompt('cdopen', ''); } catch (e) { flash('Import failed: ' + e.message); }
    });
    $('refreshList').addEventListener('click', function () {
      if (!S.session) return;
      go('mainView', true);
      loadInstruments(true).then(function () { loadWatch(); renderWatchList(); syncSubscriptions(); }).catch(function (e) { $('mainMsg').textContent = e.message; });
    });
    $('atmRecBox').addEventListener('change', function (e) {
      var el = e.target;
      if (el.getAttribute('data-arec')) arToggle(el.getAttribute('data-arec'), el.checked);
      if (el.id === 'arSteps') { LS.setItem('cd_atmrec_steps', el.value); arRender(); }
      if (el.id === 'arBandOn') { LS.setItem('cd_band', el.checked ? '1' : '0'); arFlush(); arSetup(); arRender(); }
      if (el.id === 'arBandEvery') { LS.setItem('cd_band_every', el.value); arRender(); }
      if (el.id === 'arKeep') { var kv = Math.round(+el.value); if (kv >= 1) { LS.setItem('cd_atmrec_keep', String(Math.min(365, kv))); LS.removeItem('cd_retention_day'); applyRetention(); } arRender(); }
    });
    $('recBar').addEventListener('click', function (e) {   // the quick REC switches on the main screen
      var b = e.target.closest('button[data-recq]');
      if (b) arToggle(b.getAttribute('data-recq'), !arCfg()[b.getAttribute('data-recq')]);
    });
    $('atmRecBox').addEventListener('click', function (e) {
      if (e.target.id === 'arHealthBtn') { arHealthCheck().then(arRender); return; }
      if (e.target.id === 'arExportAll') { arExportAll(); return; }
      var bb = e.target.closest('button[data-arband]');
      if (bb) { var bs = $('atmRecBox').querySelector('select[data-arday="' + bb.getAttribute('data-arband') + '"]'); if (bs) arBandExport(bb.getAttribute('data-arband'), bs.value); return; }
      var b = e.target.closest('button[data-arexp]');
      if (!b) return;
      var u = b.getAttribute('data-arexp'), sel = $('atmRecBox').querySelector('select[data-arday="' + u + '"]');
      if (sel) arExport(u, sel.value);
    });
    $('clearData').addEventListener('click', function () {
      Promise.all([DB.clear('m1'), DB.clear('d1'), DB.clear('atm')]).then(function () { log('Saved candles cleared'); $('clearData').textContent = 'Cleared'; });
    });
    $('logoutBtn').addEventListener('click', function () { log('Logged out'); S.loggedOut = true; sessionEnded(); $('loginError').textContent = ''; });
  }
  function start() {
    moodMemLoad();
    applyTheme();
    wire();
    fillLogin();
    S.apiKey = LS.getItem('cd_apikey') || '';
    var saved = null;
    try { saved = JSON.parse(LS.getItem('cd_session') || 'null'); } catch (e) { saved = null; }
    if (saved && saved.day === today() && S.apiKey) {
      S.session = saved; log('Resuming today\'s session');
      history.replaceState({ v: 'mainView' }, '');
      queued(function () { return api('GET', '/rest/secure/angelbroking/user/v1/getProfile', null, true); }).then(afterLogin)
        .catch(function (e) {
          if (e.session) { log('Saved session not accepted: ' + e.message); sessionEnded(); $('loginError').textContent = ''; return; }
          log('Could not check the saved session (' + e.message + '): carrying on with it');   // a throttle or a network blip is not a logout
          afterLogin();
        });
    } else {
      S.session = null; LS.removeItem('cd_session');
      history.replaceState({ v: 'loginView' }, ''); show('loginView');
    }
    feedStatus();
    setInterval(function () {
      renderWatch(); feedStatus(); renderBanners(); gate();
      if (!S.tickSaveAt || Date.now() - S.tickSaveAt >= 30000) { S.tickSaveAt = Date.now(); saveTicks(); }
      try { paperHousekeeping(); } catch (e) { log('Paper trading: ' + e.message); }
      if (S.chart && (!S.feedRepAt || Date.now() - S.feedRepAt >= 60000)) { S.feedRepAt = Date.now(); try { chartFeedReport(false); } catch (e) { /* report only */ } }
    }, 5000);
    setInterval(flushSaves, 15000);
    setInterval(botTimer, 1000);
    window.addEventListener('pagehide', flushSaves);
  }
  start();
})();
