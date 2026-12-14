/* ChartDesk real account (Angel One SmartAPI): pure logic, no network or screen code.
   orderBody() turns the app's order request into a placeOrder body; funds(), positions() and orders() read
   getRMS, getPosition and getOrderBook answers. Since April 2026 Angel One accepts API orders only from the
   static IP registered in the SmartAPI profile, and no market orders: a market order goes as a LIMIT order
   at the last price plus (buy) or minus (sell) a protection percentage. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LIVE = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var PRODUCT = { MIS: 'INTRADAY', NRML: 'CARRYFORWARD', CNC: 'DELIVERY' };
  var PRODUCT_BACK = { INTRADAY: 'MIS', CARRYFORWARD: 'NRML', DELIVERY: 'CNC', MARGIN: 'NRML', BO: 'MIS', CO: 'MIS' };
  function num(v) { var x = parseFloat(v); return isFinite(x) ? x : 0; }
  function ticks(px, tick, dir) {   // to the tick: up (dir 1), down (−1) or nearest (0); never below one tick
    var t = tick || 0.05, n = px / t;
    n = dir > 0 ? Math.ceil(n - 1e-9) : dir < 0 ? Math.floor(n + 1e-9) : Math.round(n);
    return Math.max(t, n * t);
  }
  function fx(px) { return px.toFixed(2); }
  /* Why a request cannot be sent ('' when it can). ltp: the contract's last price. */
  function check(req, ltp) {
    var i = req.inst || {};
    if (!i.token || !i.symbol) return 'No contract';
    if (!(req.qty > 0)) return 'No quantity';
    if (i.lot > 1 && req.qty % i.lot) return 'Quantity must be whole lots of ' + i.lot;
    if ((req.type === 'MARKET' || req.type === 'SLM') && !(ltp > 0) && !(req.type === 'SLM' && req.trigger > 0)) return 'No live price to protect a market order with';
    if ((req.type === 'LIMIT' || req.type === 'SL') && !(req.price > 0)) return 'No limit price';
    if ((req.type === 'SL' || req.type === 'SLM') && !(req.trigger > 0)) return 'No trigger price';
    return '';
  }
  /* The placeOrder body. o.protect: % away from the last price (or the trigger) for market and stop-loss-market orders. */
  function orderBody(req, ltp, o) {
    var i = req.inst, tick = i.tick || 0.05, p = (o && o.protect != null ? o.protect : 1) / 100, buy = req.side === 'BUY', dir = buy ? 1 : -1;
    var price, trigger = 0, type, variety = 'NORMAL';
    if (req.type === 'MARKET') { type = 'LIMIT'; price = ticks(ltp * (1 + dir * p), tick, dir); }
    else if (req.type === 'LIMIT') { type = 'LIMIT'; price = ticks(req.price, tick, 0); }
    else if (req.type === 'SL') { type = 'STOPLOSS_LIMIT'; variety = 'STOPLOSS'; price = ticks(req.price, tick, 0); trigger = ticks(req.trigger, tick, 0); }
    else { type = 'STOPLOSS_LIMIT'; variety = 'STOPLOSS'; trigger = ticks(req.trigger, tick, 0); price = ticks(trigger * (1 + dir * p), tick, dir); }
    return { variety: variety, tradingsymbol: i.symbol, symboltoken: String(i.token), transactiontype: req.side, exchange: i.exch, ordertype: type,
      producttype: PRODUCT[req.product] || 'INTRADAY', duration: 'DAY', price: fx(price), triggerprice: fx(trigger).replace(/^0\.00$/, '0'), squareoff: '0', stoploss: '0', quantity: String(req.qty) };
  }
  function funds(d) {
    if (!d) return null;
    return { available: num(d.net), cash: num(d.availablecash), used: num(d.utiliseddebits), unrealized: num(d.m2munrealized), realized: num(d.m2mrealized) };
  }
  function positions(rows) {
    return (rows || []).map(function (r) {
      return { key: r.exchange + ':' + r.symboltoken, symbol: r.tradingsymbol, token: String(r.symboltoken), exch: r.exchange, product: PRODUCT_BACK[r.producttype] || r.producttype,
        qty: Math.round(num(r.netqty)), avg: num(r.netprice || r.avgnetprice), ltp: num(r.ltp), realized: num(r.realised), unrealized: num(r.unrealised), lot: num(r.lotsize) || 1 };
    });
  }
  function istMs(s) {   // "24-Nov-2026 11:02:11" (IST)
    var m = /^(\d{1,2})-([A-Za-z]{3})-(\d{4}) (\d{2}):(\d{2}):(\d{2})/.exec(String(s || ''));
    if (!m) return 0;
    var mon = 'JanFebMarAprMayJunJulAugSepOctNovDec'.indexOf(m[2]) / 3;
    return Date.UTC(+m[3], mon, +m[1], +m[4], +m[5], +m[6]) - 19800000;
  }
  function orders(rows) {
    return (rows || []).map(function (r) {
      var st = String(r.status || r.orderstatus || '').toLowerCase();
      var status = st === 'complete' ? 'COMPLETE' : st === 'rejected' ? 'REJECTED' : st === 'cancelled' ? 'CANCELLED' : st === 'trigger pending' ? 'TRIGGER' : st ? 'OPEN' : 'OPEN';
      return { id: String(r.orderid), variety: r.variety || 'NORMAL', key: r.exchange + ':' + r.symboltoken, symbol: r.tradingsymbol, exch: r.exchange, side: r.transactiontype,
        type: r.ordertype, product: PRODUCT_BACK[r.producttype] || r.producttype, qty: Math.round(num(r.quantity)), filled: Math.round(num(r.filledshares)), price: num(r.price),
        trigger: num(r.triggerprice), avg: num(r.averageprice), status: status, open: status === 'OPEN' || status === 'TRIGGER', reason: r.text || '', time: istMs(r.updatetime || r.exchorderupdatetime) };
    }).sort(function (a, b) { return b.time - a.time; });
  }

  /* ---- Zerodha Kite Connect (the free Personal plan: orders, positions and funds; prices still come from Angel One) ---- */
  function sha256(str) {   // hex SHA-256 of a UTF-8 string (crypto.subtle needs a secure page; the app's page is a file)
    var K = [], H = [], i, j;
    function frac(x) { return ((x - Math.floor(x)) * 4294967296) | 0; }
    for (var c = 2, n = 0; n < 64; c++) { var pr = true; for (j = 2; j * j <= c; j++) if (c % j === 0) { pr = false; break; } if (pr) { if (n < 8) H[n] = frac(Math.sqrt(c)); K[n++] = frac(Math.cbrt(c)); } }
    var u = unescape(encodeURIComponent(str)), b = [];
    for (i = 0; i < u.length; i++) b.push(u.charCodeAt(i));
    var bits = b.length * 8; b.push(0x80);
    while (b.length % 64 !== 56) b.push(0);
    for (i = 7; i >= 0; i--) b.push(i >= 4 ? 0 : (bits >>> (i * 8)) & 255);
    var w = new Array(64);
    for (i = 0; i < b.length; i += 64) {
      for (j = 0; j < 16; j++) w[j] = (b[i + j * 4] << 24) | (b[i + j * 4 + 1] << 16) | (b[i + j * 4 + 2] << 8) | b[i + j * 4 + 3];
      for (j = 16; j < 64; j++) {
        var a0 = w[j - 15], a1 = w[j - 2];
        var s0 = ((a0 >>> 7) | (a0 << 25)) ^ ((a0 >>> 18) | (a0 << 14)) ^ (a0 >>> 3), s1 = ((a1 >>> 17) | (a1 << 15)) ^ ((a1 >>> 19) | (a1 << 13)) ^ (a1 >>> 10);
        w[j] = (w[j - 16] + s0 + w[j - 7] + s1) | 0;
      }
      var A = H[0], B = H[1], C = H[2], D = H[3], E = H[4], F = H[5], G = H[6], Hh = H[7];
      for (j = 0; j < 64; j++) {
        var S1 = ((E >>> 6) | (E << 26)) ^ ((E >>> 11) | (E << 21)) ^ ((E >>> 25) | (E << 7)), ch = (E & F) ^ (~E & G);
        var t1 = (Hh + S1 + ch + K[j] + w[j]) | 0, S0 = ((A >>> 2) | (A << 30)) ^ ((A >>> 13) | (A << 19)) ^ ((A >>> 22) | (A << 10)), mj = (A & B) ^ (A & C) ^ (B & C);
        var t2 = (S0 + mj) | 0;
        Hh = G; G = F; F = E; E = (D + t1) | 0; D = C; C = B; B = A; A = (t1 + t2) | 0;
      }
      H[0] = (H[0] + A) | 0; H[1] = (H[1] + B) | 0; H[2] = (H[2] + C) | 0; H[3] = (H[3] + D) | 0; H[4] = (H[4] + E) | 0; H[5] = (H[5] + F) | 0; H[6] = (H[6] + G) | 0; H[7] = (H[7] + Hh) | 0;
    }
    return H.map(function (h) { return ('00000000' + (h >>> 0).toString(16)).slice(-8); }).join('');
  }
  var MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  /* Kite's tradingsymbol for one of the app's contracts. monthly: the contract expires on its underlying's last expiry of the month. */
  function kiteSymbol(i, monthly) {
    if (!i) return '';
    if (i.kind === 'EQUITY' || !i.expiry) return String(i.symbol || '').replace(/-(EQ|BE|BZ|SM|ST)$/, '');
    var e = String(i.expiry).split('-'), yy = e[0].slice(2), mo = +e[1], dd = e[2];
    if (i.kind === 'FUTURE') return i.name + yy + MON[mo - 1] + 'FUT';
    var tail = String(+i.strike) + i.opt;
    return monthly ? i.name + yy + MON[mo - 1] + tail : i.name + yy + (mo < 10 ? String(mo) : 'OND'.charAt(mo - 10)) + dd + tail;
  }
  /* The POST /orders/regular form fields: the same protected limit for market orders as with Angel One. */
  function kiteBody(req, ltp, o, tsym) {
    var a = orderBody(req, ltp, o), sl = a.ordertype === 'STOPLOSS_LIMIT', qty = a.quantity;
    if (a.exchange === 'MCX') {   // Kite counts MCX quantity in lots; the app (like Angel One) counts units
      var lot = (req.inst && req.inst.lot) || 1, lots = req.qty / lot;
      if (!(lots >= 1) || Math.round(lots) !== lots) throw new Error('MCX orders must be in whole lots of ' + lot);
      qty = String(lots);
    }
    return { tradingsymbol: tsym, exchange: a.exchange, transaction_type: req.side, order_type: sl ? 'SL' : 'LIMIT', quantity: qty, product: req.product || 'MIS',
      price: a.price, trigger_price: a.triggerprice, validity: 'DAY' };
  }
  /* The underlying's price at a real position's entry: the close of the candle its latest same-side fill fell in (null if unknown). */
  function entrySpot(symbol, qty, orders, bars) {
    var side = qty > 0 ? 'BUY' : 'SELL', fill = null;
    (orders || []).forEach(function (o) { if (o.symbol === symbol && o.side === side && o.status === 'COMPLETE' && o.time && (!fill || o.time > fill.time)) fill = o; });
    if (!fill || !bars || !bars.length) return null;
    var t = Math.floor(fill.time / 1000), lo = 0, hi = bars.length - 1, k = -1;
    while (lo <= hi) { var mid = (lo + hi) >> 1; if (bars[mid].time <= t) { k = mid; lo = mid + 1; } else hi = mid - 1; }
    return k >= 0 && t - bars[k].time < 86400 ? bars[k].close : null;
  }

  /* ---- adjusting real positions: levels the app watches, and moving real orders ---- */
  function bias(inst, qty) {   // +1: the position gains as the underlying rises
    if (!qty) return 0;
    var sg = qty > 0 ? 1 : -1;
    if (inst.kind !== 'OPTION') return sg;
    return (/PE$/.test(String(inst.opt || inst.symbol)) ? -1 : 1) * sg;
  }
  /* lv: { tp (the contract's price), spotSl, spotTp }; q: { ltp, spot }. Which level is reached now, if any. */
  function levelHit(lv, qty, inst, q) {
    if (!lv || lv.firing || !qty) return null;
    if (lv.tp > 0 && q.ltp > 0 && (qty > 0 ? q.ltp >= lv.tp : q.ltp <= lv.tp)) return 'tp';
    if (q.spot > 0) {
      var b = bias(inst, qty);
      if (lv.spotSl > 0 && (b > 0 ? q.spot <= lv.spotSl : q.spot >= lv.spotSl)) return 'spotSl';
      if (lv.spotTp > 0 && (b > 0 ? q.spot >= lv.spotTp : q.spot <= lv.spotTp)) return 'spotTp';
    }
    return null;
  }
  function fmtN(x) { return String(+(+x).toFixed(2)); }
  function levelProblem(qty, ltp, lv) {
    var long = qty > 0;
    if (lv.sl > 0 && (long ? lv.sl >= ltp : lv.sl <= ltp)) return 'Stop-loss must be ' + (long ? 'below ' : 'above ') + fmtN(ltp) + ', the last price';
    if (lv.tp > 0 && (long ? lv.tp <= ltp : lv.tp >= ltp)) return 'Target must be ' + (long ? 'above ' : 'below ') + fmtN(ltp) + ', the last price';
    return '';
  }
  function spotLevelProblem(qty, inst, spot, lv) {
    var b = bias(inst, qty);
    if (lv.spotSl > 0 && (b > 0 ? lv.spotSl >= spot : lv.spotSl <= spot)) return 'Spot stop-loss must be ' + (b > 0 ? 'below ' : 'above ') + fmtN(spot) + ', where spot is now';
    if (lv.spotTp > 0 && (b > 0 ? lv.spotTp <= spot : lv.spotTp >= spot)) return 'Spot target must be ' + (b > 0 ? 'above ' : 'below ') + fmtN(spot) + ', where spot is now';
    return '';
  }
  /* The same suggestion as paper trading's spot levels: stop-loss 0.3% against the position, target 0.6% for it. */
  function suggestSpot(spot, qty, inst) {
    if (!(spot > 0) || !qty) return null;
    var b = bias(inst, qty), r = function (x) { return Math.round(x / 0.05) * 0.05; }, n = function (x) { return +r(x).toFixed(2); };
    return { spotSl: n(spot * (1 - b * 0.003)), spotTp: n(spot * (1 + b * 0.006)) };
  }
  function isStop(t) { return /^(SL|SL-M|STOPLOSS_LIMIT|STOPLOSS_MARKET)$/.test(String(t)); }
  function modReq(o, inst, px) {
    return isStop(o.type) ? { inst: inst, side: o.side, qty: o.qty, type: 'SLM', trigger: px, product: o.product } : { inst: inst, side: o.side, qty: o.qty, type: 'LIMIT', price: px, product: o.product };
  }
  function kiteModify(o, inst, px, opt) {
    var b = kiteBody(modReq(o, inst, px), px, opt, o.symbol);
    return { order_type: b.order_type, quantity: b.quantity, price: b.price, trigger_price: b.trigger_price, validity: 'DAY' };
  }
  function angelModify(o, inst, px, opt) {
    var b = orderBody(modReq(o, inst, px), px, opt);
    b.orderid = o.id; b.variety = o.variety || b.variety;
    delete b.squareoff; delete b.stoploss; delete b.transactiontype;
    return b;
  }
  function kiteQtyToApp(q, exch, lot) { return exch === 'MCX' ? q * (lot || 1) : q; }   // Kite's MCX lots into the app's units
  function formBody(o) { return Object.keys(o).map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(o[k]); }).join('&'); }
  function kiteFunds(d) {
    var e = d && (d.equity || d);
    if (!e) return null;
    var av = e.available || {}, ut = e.utilised || {};
    return { available: num(e.net), cash: num(av.cash), used: num(ut.debits), unrealized: num(ut.m2m_unrealised), realized: num(ut.m2m_realised) };
  }
  function kitePositions(d) {
    return ((d && d.net) || []).map(function (r) {
      return { key: r.exchange + ':' + r.tradingsymbol, symbol: r.tradingsymbol, token: String(r.instrument_token || ''), exch: r.exchange, product: r.product,
        qty: Math.round(num(r.quantity)), avg: num(r.average_price), ltp: num(r.last_price), realized: num(r.realised), unrealized: num(r.unrealised), lot: 1, mult: num(r.multiplier) || 1 };
    });
  }
  function kiteMs(s) {   // "2026-11-24 11:02:11" (IST)
    var m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(String(s || ''));
    return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) - 19800000 : 0;
  }
  function kiteOrders(rows) {
    return (rows || []).map(function (r) {
      var st = String(r.status || '').toUpperCase();
      var status = st === 'COMPLETE' ? 'COMPLETE' : st === 'REJECTED' ? 'REJECTED' : st === 'CANCELLED' ? 'CANCELLED' : st === 'TRIGGER PENDING' ? 'TRIGGER' : 'OPEN';
      return { id: String(r.order_id), variety: r.variety || 'regular', key: r.exchange + ':' + r.tradingsymbol, symbol: r.tradingsymbol, exch: r.exchange, side: r.transaction_type,
        type: r.order_type, product: r.product, qty: Math.round(num(r.quantity)), filled: Math.round(num(r.filled_quantity)), price: num(r.price), trigger: num(r.trigger_price),
        avg: num(r.average_price), status: status, open: status === 'OPEN' || status === 'TRIGGER', reason: r.status_message || '', time: kiteMs(r.exchange_update_timestamp || r.order_timestamp) };
    }).sort(function (a, b) { return b.time - a.time; });
  }
  /* The request_token from the address Kite sends the browser back to after login (or the token pasted on its own). */
  function requestToken(s) {
    s = String(s || '').trim();
    var m = /[?&#]request_token=([^&#\s]+)/.exec(s);
    if (m) return decodeURIComponent(m[1]);
    return /^[A-Za-z0-9]{6,}$/.test(s) ? s : '';
  }

  /* ---- the static-IP proxy (an HTTP proxy with a login, like TrueIP's), used by the app's native side for order calls only ---- */
  function proxyRoute(method, url, cfg) {
    if (!cfg || !cfg.host || !cfg.port) return false;
    var m = String(method || 'GET').toUpperCase();
    if (cfg.kite && /^https:\/\/api\.kite\.trade\/orders\/[a-z]+(\/|$)/.test(url) && m !== 'GET') return true;
    if (cfg.angel && /^https:\/\/apiconnect\.angelone\.in\/rest\/secure\/angelbroking\/order\/v1\/(placeOrder|modifyOrder|cancelOrder)$/.test(url)) return true;
    return false;
  }

  function utf8bytes(s) { return unescape(encodeURIComponent(s)); }   // a string of byte values
  /* The native side opens a socket to the proxy, sends CONNECT (with the login, so there is no 407 round), checks for 200,
     starts TLS to the target (certificate and host name checked), sends the request and returns every byte of the reply. */
  function tunnelPayload(id, method, url, body, headers, cfg) {
    var m = /^https:\/\/([^\/:]+)(?::(\d+))?(\/[^#]*)?$/.exec(url);
    if (!m) throw new Error('Only https addresses go through the proxy');
    var host = m[1], port = m[2] || '443', path = m[3] || '/', crlf = '\r\n';
    var conn = 'CONNECT ' + host + ':' + port + ' HTTP/1.1' + crlf + 'Host: ' + host + ':' + port + crlf +
      (cfg.user ? 'Proxy-Authorization: Basic ' + btoa(utf8bytes(cfg.user + ':' + (cfg.pass || ''))) + crlf : '') + 'Proxy-Connection: Keep-Alive' + crlf + crlf;
    var req = method + ' ' + path + ' HTTP/1.1' + crlf + 'Host: ' + host + (port !== '443' ? ':' + port : '') + crlf;
    Object.keys(headers || {}).forEach(function (k) {
      var v = String(headers[k]);
      if (/[\r\n]/.test(k + v)) throw new Error('A header contains a line break');
      req += k + ': ' + v + crlf;
    });
    if (body != null && body !== '') req += 'Content-Length: ' + utf8bytes(String(body)).length + crlf;
    req += 'Connection: close' + crlf + crlf + (body == null ? '' : String(body));
    var parts = [String(id), cfg.host, String(cfg.port), conn, host, req];
    if (parts.some(function (p) { return String(p).indexOf(SEP) >= 0; })) throw new Error('A request field contains the separator character');
    return parts.join(SEP);
  }
  function parseRawHttp(b64) {
    var raw = atob(b64 || ''), end = raw.indexOf('\r\n\r\n'), sm = /^HTTP\/\d\.\d (\d{3})/.exec(raw);
    if (!sm || end < 0) throw new Error('The broker sent back something that is not an HTTP reply');
    var head = raw.slice(0, end), body = raw.slice(end + 4);
    if (/\r\ntransfer-encoding:\s*chunked/i.test(head)) {
      var out = '', i = 0;
      while (i < body.length) {
        var le = body.indexOf('\r\n', i); if (le < 0) break;
        var n = parseInt(body.slice(i, le).split(';')[0], 16);
        if (!(n > 0)) break;
        out += body.substr(le + 2, n); i = le + 2 + n + 2;
      }
      body = out;
    } else {
      var cl = /\r\ncontent-length:\s*(\d+)/i.exec(head);
      if (cl) body = body.slice(0, +cl[1]);
    }
    var text; try { text = decodeURIComponent(escape(body)); } catch (e) { text = body; }
    return { status: +sm[1], text: text };
  }
  function proxyRefusal(b64) { return String(atob(b64 || '')).split('\r\n')[0]; }
  function b64text(b) { return b ? decodeURIComponent(escape(atob(b))) : ''; }
  var SEP = '\u0001';
  /* "http://user:pass@host:port" (or without http://, or without the login) into its parts; null for a plain host */
  function parseProxyUrl(s) {
    var m = /^\s*(?:https?:\/\/)?(?:([^:@\s\/]*)(?::([^@\s]*))?@)?([A-Za-z0-9.\-]+|\[[0-9A-Fa-f:]+\]):(\d{1,5})\/?\s*$/.exec(String(s || ''));
    if (!m) return null;
    var pass = m[2] ? decodeURIComponent(m[2]) : '';
    if (/[\u2022*]{3,}/.test(pass)) return null;   // a masked copy of the password
    return { host: m[3].replace(/^\[|\]$/g, ''), port: m[4], user: m[1] ? decodeURIComponent(m[1]) : '', pass: pass };
  }
  return { suggestSpot: suggestSpot, bias: bias, levelHit: levelHit, levelProblem: levelProblem, spotLevelProblem: spotLevelProblem, isStop: isStop, kiteModify: kiteModify, angelModify: angelModify, entrySpot: entrySpot, kiteQtyToApp: kiteQtyToApp, tunnelPayload: tunnelPayload, parseRawHttp: parseRawHttp, proxyRefusal: proxyRefusal, parseProxyUrl: parseProxyUrl, proxyRoute: proxyRoute, b64text: b64text, check: check, orderBody: orderBody, funds: funds, positions: positions, orders: orders, PRODUCT: PRODUCT,
    sha256: sha256, kiteSymbol: kiteSymbol, kiteBody: kiteBody, formBody: formBody, kiteFunds: kiteFunds, kitePositions: kitePositions, kiteOrders: kiteOrders, requestToken: requestToken };
}));
