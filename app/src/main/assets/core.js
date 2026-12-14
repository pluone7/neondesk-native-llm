/* ChartDesk Lite core logic: pure functions shared by the app and its Node tests.
   Mirrors the plan's Kotlin core so the same test values apply. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CD = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var IST_OFFSET_S = 19800;
  var EXCH_BY_TYPE = { 1: 'NSE', 2: 'NFO', 3: 'BSE', 4: 'BFO', 5: 'MCX' };
  var TYPE_BY_EXCH = { NSE: 1, NFO: 2, BSE: 3, BFO: 4, MCX: 5, CDS: 13 };
  function feedType(e) { return TYPE_BY_EXCH[e]; }
  var MONTHS = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  /* ---------- IST calendar ---------- */
  function istParts(ms) {
    var d = new Date(ms + IST_OFFSET_S * 1000);
    return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), dow: d.getUTCDay(),
      secOfDay: d.getUTCHours() * 3600 + d.getUTCMinutes() * 60 + d.getUTCSeconds() };
  }
  /* Saved tick records (key 'sym|day|firstMs|count', field d: flat [ms, price, volume(, side)] with w fields per tick) to ticks in time order. */
  function decodeTickRecords(recs) {
    var out = [];
    (recs || []).slice().sort(function (x, y) { return x.k < y.k ? -1 : x.k > y.k ? 1 : 0; }).forEach(function (r) {
      var w = r.w || 3;   // 1.3 saved [time, price, volume]; 1.5 adds the aggressor side
      for (var i = 0; i + w - 1 < r.d.length; i += w) out.push({ ms: r.d[i], p: r.d[i + 1], v: r.d[i + 2], s: w === 4 ? r.d[i + 3] : 0 });
    });
    return out;
  }
  /* The days that have saved tick records, newest first. */
  function tickDaysFrom(recs) {
    var seen = {};
    (recs || []).forEach(function (r) { seen[r.day] = 1; });
    return Object.keys(seen).sort().reverse();
  }
  function istDateStr(ms) { var p = istParts(ms); return p.y + '-' + pad2(p.m) + '-' + pad2(p.d); }
  function istMidnightSec(y, m, d) { return Date.UTC(y, m - 1, d) / 1000 - IST_OFFSET_S; }
  function nthSunday(y, month, n) {
    var first = new Date(Date.UTC(y, month - 1, 1)).getUTCDay();
    return 1 + ((7 - first) % 7) + 7 * (n - 1);
  }
  /* US daylight saving on that date (checked at 23:00 IST, i.e. US daytime). */
  function usDst(y, m, d) {
    var v = m * 100 + d;
    return v >= 300 + nthSunday(y, 3, 2) && v < 1100 + nthSunday(y, 11, 1);
  }
  function openMin(exch) { return exch === 'MCX' ? 540 : exch === 'CRYPTO' ? 0 : 555; }   // crypto: round the clock, the day from 00:00 IST
  function session(exch, y, m, d) {
    var close = exch === 'MCX' ? (usDst(y, m, d) ? 1410 : 1435) : exch === 'CRYPTO' ? 1440 : 930;
    return { openMin: openMin(exch), closeMin: close };
  }
  function isOpen(exch, ms) {
    if (exch === 'CRYPTO') return true;
    var p = istParts(ms);
    if (p.dow === 0 || p.dow === 6) return false;
    var s = session(exch, p.y, p.m, p.d);
    return p.secOfDay >= s.openMin * 60 && p.secOfDay < s.closeMin * 60;
  }
  /* Ticks worth a candle: the regular session, or a Saturday or Sunday between 09:00 and 20:00, because weekend trading
     only happens in special sessions (Budget day, Muhurat in the evening). A weekend tick must also be current: with
     nowMs (the phone clock) given, an exchange time more than 5 minutes off is an old price resent, not a session.
     Weekday pre-open and closing-session ticks stay out. */
  function tradingTime(exch, ms, nowMs) {
    if (exch === 'CRYPTO') return true;
    var p = istParts(ms);
    if (p.dow !== 0 && p.dow !== 6) return isOpen(exch, ms);
    if (p.secOfDay < 9 * 3600 || p.secOfDay >= 20 * 3600) return false;
    return nowMs == null || Math.abs(nowMs - ms) < 300000;
  }
  /* Candles read back from storage, without any made outside a session (an old price resent on a Saturday morning
     once made a candle at 06:55 that reset VWAP and fired the bot). */
  function sessionCandles(exch, list) { return (list || []).filter(function (c) { return c && tradingTime(exch, c.time * 1000); }); }
  /* Does this price move set the alert off? 'up' or 'down' when it does, else null. Price alerts watch a level; % alerts
     watch the day change from the previous close (a: { on, kind: 'price' | 'pct', op: 'above' | 'below' | 'cross', price | pct }). */
  function alertHit(a, prev, ltp, prevClose) {
    if (!a || !a.on || prev == null || !(ltp > 0)) return null;
    var lvl;
    if (a.kind === 'pct') { if (!(prevClose > 0)) return null; lvl = prevClose * (1 + a.pct / 100); }
    else if (a.kind === 'price') lvl = a.price;
    else return null;
    var up = prev < lvl && ltp >= lvl, down = prev > lvl && ltp <= lvl;
    return (a.op === 'above' || a.op === 'cross') && up ? 'up' : (a.op === 'below' || a.op === 'cross') && down ? 'down' : null;
  }
  /* Exchange data is current when the newest exchange timestamp arrived in the last 2 minutes and was within 5 minutes
     of the phone clock: Friday's last tick, resent on subscribe, is not current; a phone clock a little off still works. */
  function feedFresh(st) {
    return st.lastExchMs != null && st.lastExchSeenAt != null && st.nowMs - st.lastExchSeenAt < 120000 &&
      Math.abs(st.lastExchSeenAt - st.lastExchMs) < 300000;
  }
  /* Live feed plan. Normal hours: stay connected. Outside them: check for 2 minutes every 10 minutes,
     and stay connected while exchange data is current (special sessions are not in any fixed calendar). */
  function feedPlan(st) {
    if (st.marketSoon || feedFresh(st)) return st.connected ? 'stay' : 'connect';
    if (st.connected) return st.probeUntil && st.nowMs < st.probeUntil ? 'stay' : 'pause';
    return st.nowMs >= (st.nextProbe || 0) ? 'probe' : 'wait';
  }
  /* Bucket start in epoch seconds, counted from the session open; 1440 minutes = IST midnight. */
  function bucketStart(ms, tfMin, exch) {
    var p = istParts(ms);
    var mid = istMidnightSec(p.y, p.m, p.d);
    if (tfMin === 1440) return mid;
    var open = mid + openMin(exch) * 60;
    var sec = Math.floor(ms / 1000), step = tfMin * 60;
    return open + Math.floor((sec - open) / step) * step;
  }

  /* ---------- TOTP (RFC 6238, HMAC-SHA1) ---------- */
  function base32Decode(s) {
    var alpha = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    var clean = String(s).toUpperCase().replace(/[\s=]/g, '');
    var bits = 0, value = 0, out = [];
    for (var i = 0; i < clean.length; i++) {
      var idx = alpha.indexOf(clean[i]);
      if (idx < 0) throw new Error('Invalid character in authenticator key: ' + clean[i]);
      value = ((value << 5) | idx) & 0xffff; bits += 5;
      if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
    }
    return out;
  }
  function sha1(bytes) {
    var ml = bytes.length * 8, msg = bytes.slice(), i, j;
    msg.push(0x80);
    while (msg.length % 64 !== 56) msg.push(0);
    for (i = 7; i >= 0; i--) msg.push(Math.floor(ml / Math.pow(2, 8 * i)) & 255);
    var h = [0x67452301, 0xEFCDAB89, 0x98BADCFE, 0x10325476, 0xC3D2E1F0], w = new Array(80);
    for (var off = 0; off < msg.length; off += 64) {
      for (j = 0; j < 16; j++) w[j] = (msg[off + 4 * j] << 24) | (msg[off + 4 * j + 1] << 16) | (msg[off + 4 * j + 2] << 8) | msg[off + 4 * j + 3];
      for (j = 16; j < 80; j++) { var x = w[j - 3] ^ w[j - 8] ^ w[j - 14] ^ w[j - 16]; w[j] = (x << 1) | (x >>> 31); }
      var a = h[0], b = h[1], c = h[2], d = h[3], e = h[4];
      for (j = 0; j < 80; j++) {
        var f, k;
        if (j < 20) { f = (b & c) | (~b & d); k = 0x5A827999; }
        else if (j < 40) { f = b ^ c ^ d; k = 0x6ED9EBA1; }
        else if (j < 60) { f = (b & c) | (b & d) | (c & d); k = 0x8F1BBCDC; }
        else { f = b ^ c ^ d; k = 0xCA62C1D6; }
        var t = (((a << 5) | (a >>> 27)) + f + e + k + w[j]) | 0;
        e = d; d = c; c = (b << 30) | (b >>> 2); b = a; a = t;
      }
      h[0] = (h[0] + a) | 0; h[1] = (h[1] + b) | 0; h[2] = (h[2] + c) | 0; h[3] = (h[3] + d) | 0; h[4] = (h[4] + e) | 0;
    }
    var out = [];
    h.forEach(function (v) { out.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255); });
    return out;
  }
  function hmacSha1(key, msg) {
    if (key.length > 64) key = sha1(key);
    var k = key.slice(); while (k.length < 64) k.push(0);
    var ipad = k.map(function (v) { return v ^ 0x36; }), opad = k.map(function (v) { return v ^ 0x5c; });
    return sha1(opad.concat(sha1(ipad.concat(msg))));
  }
  function totp(secret, epochSec, digits, period) {
    digits = digits || 6; period = period || 30;
    var counter = Math.floor(epochSec / period), msg = [];
    for (var i = 7; i >= 0; i--) msg.push(Math.floor(counter / Math.pow(2, 8 * i)) & 255);
    var h = hmacSha1(base32Decode(secret), msg), o = h[19] & 15;
    var code = (((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % Math.pow(10, digits);
    var s = String(code); while (s.length < digits) s = '0' + s;
    return s;
  }

  /* ---------- live data packets (little-endian, prices in paise) ---------- */
  function i64(dv, off) { return Number(dv.getBigInt64(off, true)); }
  function decodePacket(buf) {
    var dv = ArrayBuffer.isView(buf) ? new DataView(buf.buffer, buf.byteOffset, buf.byteLength) : new DataView(buf);
    if (dv.byteLength < 51) return null;
    var mode = dv.getUint8(0), exch = EXCH_BY_TYPE[dv.getUint8(1)];
    if (!exch || mode < 1 || mode > 3) return null;
    if ((mode === 2 && dv.byteLength < 123) || (mode === 3 && dv.byteLength < 379)) return null;
    var token = '';
    for (var i = 2; i < 27; i++) { var ch = dv.getUint8(i); if (ch === 0) break; token += String.fromCharCode(ch); }
    var t = { token: token, exch: exch, mode: mode, seq: i64(dv, 27), timeMs: i64(dv, 35), ltp: i64(dv, 43) / 100,
      lastQty: 0, avgPrice: 0, dayVolume: 0, open: 0, high: 0, low: 0, prevClose: 0, lastTradeMs: 0, oi: 0, totBuy: 0, totSell: 0, bid: null, ask: null };
    if (mode >= 2) {
      t.lastQty = i64(dv, 51); t.avgPrice = i64(dv, 59) / 100; t.dayVolume = i64(dv, 67);
      t.totBuy = dv.getFloat64(75, true); t.totSell = dv.getFloat64(83, true);   // pending order quantity, sent as doubles
      t.open = i64(dv, 91) / 100; t.high = i64(dv, 99) / 100; t.low = i64(dv, 107) / 100; t.prevClose = i64(dv, 115) / 100;
    }
    if (mode === 3) {
      t.lastTradeMs = i64(dv, 123); t.oi = i64(dv, 131); t.oiChgPct = dv.getFloat64(139, true);   // OI change against yesterday, in percent
      // best five: 10 entries of 20 bytes from offset 147 (flag 0 = buy side, 1 = sell side; quantity; price in paise; orders)
      var bid = 0, ask = 0, bids = [], asks = [];
      for (var k = 0; k < 10; k++) {
        var o = 147 + k * 20, price = i64(dv, o + 10) / 100;
        if (!(price > 0)) continue;
        var lvl = { price: price, qty: i64(dv, o + 2), orders: dv.getUint16(o + 18, true) };
        if (dv.getUint16(o, true) === 0) { bids.push(lvl); if (price > bid) bid = price; } else { asks.push(lvl); if (!ask || price < ask) ask = price; }
      }
      /* The side flag has been seen both ways round, but a book never crosses: when every "bid" is above every "offer",
         the sides were swapped. */
      if (bids.length && asks.length && Math.min.apply(null, bids.map(function (x) { return x.price; })) > Math.max.apply(null, asks.map(function (x) { return x.price; }))) {
        var sw = bids; bids = asks; asks = sw;
        bid = Math.max.apply(null, bids.map(function (x) { return x.price; })); ask = Math.min.apply(null, asks.map(function (x) { return x.price; }));
      }
      t.bid = bid || null; t.ask = ask || null;
      t.depth = { bids: bids.sort(function (x, y) { return y.price - x.price; }), asks: asks.sort(function (x, y) { return x.price - y.price; }) };   // best first
    }
    return t;
  }
  function feedMessage(action, corrId, mode, tokensByExch) {
    if (corrId.length > 10) throw new Error('correlation id longer than 10 characters');
    var list = Object.keys(tokensByExch).filter(function (e) { return tokensByExch[e].length; })
      .map(function (e) { return { exchangeType: TYPE_BY_EXCH[e], tokens: tokensByExch[e] }; });
    return JSON.stringify({ correlationID: corrId, action: action, params: { mode: mode, tokenList: list } });
  }
  var RECONNECT_DELAYS_S = [1, 2, 5, 10, 30];
  function reconnectDelay(attempt) { return RECONNECT_DELAYS_S[Math.min(attempt, RECONNECT_DELAYS_S.length - 1)]; }

  /* ---------- candles ---------- */
  function copyCandle(c) { return { time: c.time, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume, oi: c.oi }; }
  /* Ticks are ordered by exchange time. Sequence numbers are not used: one packet with a number from another counter
     (a resend on subscribe, say) would otherwise block every later tick for the symbol. stats feed the Log's chart report. */
  function CandleBuilder(exch) {
    this.exch = exch; this.lastMs = null; this.baseVol = null; this.baseDay = null; this.cur = null; this.lastTick = null;
    this.stats = { ticks: 0, used: 0, bad: 0, time: 0, old: 0, minute: 0 };
  }
  CandleBuilder.prototype.onTick = function (t) {
    var st = this.stats;
    st.ticks++; this.lastTick = t;
    if (!(t.ltp > 0)) { st.bad++; return []; }
    if (!tradingTime(this.exch, t.timeMs, this.clock ? this.clock() : null)) { st.time++; return []; }
    if (this.lastMs !== null && t.timeMs < this.lastMs) { st.old++; return []; }
    var b = bucketStart(t.timeMs, 1, this.exch);
    if (this.cur && b < this.cur.time) { st.minute++; return []; }
    this.lastMs = t.timeMs; st.used++;
    var day = Math.floor(t.timeMs / 1000 / 86400 + IST_OFFSET_S / 86400), delta = 0;
    if (this.baseVol === null) this.baseDay = day;
    else if (day !== this.baseDay) { this.baseDay = day; delta = t.dayVolume; }
    else if (t.dayVolume >= this.baseVol) delta = t.dayVolume - this.baseVol;
    this.baseVol = t.dayVolume;
    var oi = t.mode === 3 ? t.oi : null, out = [];
    if (!this.cur || b > this.cur.time) {
      if (this.cur) out.push({ candle: copyCandle(this.cur), closed: true });
      this.cur = { time: b, open: t.ltp, high: t.ltp, low: t.ltp, close: t.ltp, volume: delta, oi: oi };
    } else {
      var c = this.cur;
      c.high = Math.max(c.high, t.ltp); c.low = Math.min(c.low, t.ltp); c.close = t.ltp; c.volume += delta;
      if (oi !== null) c.oi = oi;
    }
    out.push({ candle: copyCandle(this.cur), closed: false });
    return out;
  };
  CandleBuilder.prototype.forming = function () { return this.cur ? copyCandle(this.cur) : null; };

  /* ---------- institutional order flow ---------- */
  function flowDay(ms) { return Math.floor((ms + IST_OFFSET_S * 1000) / 86400000); }
  function quotesOk(e) {
    return e.bid > 0 && e.ask > 0 && e.bid <= e.ask && Math.abs(e.p - e.bid) / e.p < 0.05 && Math.abs(e.ask - e.p) / e.p < 0.05;
  }
  /* Aggressor side of a trade: at or above the ask is a buy, at or below the bid a sell (quote rule); inside the spread
     or without usable quotes, an up-tick is a buy and a down-tick a sell, and an unchanged price keeps the last side. */
  function classifyTrade(prev, e) {
    if (quotesOk(e)) { if (e.p >= e.ask) return 1; if (e.p <= e.bid) return -1; }
    if (!prev) return 0;
    return e.p > prev.p ? 1 : e.p < prev.p ? -1 : (prev.s || 0);
  }
  function tradeQty(prev, e) { return prev && e.v > prev.v && flowDay(prev.ms) === flowDay(e.ms) ? e.v - prev.v : 0; }
  /* Buy and sell volume, delta and session CVD per bar from classified ticks. Bars that ended before collection started
     are estimated from where they closed in their range (est: true); CVD restarts each IST day. */
  function flowBars(bars, ticks, opts) {
    opts = opts || {};
    var out = [], j = 0, firstMs = ticks.length ? ticks[0].ms : Infinity, cvd = 0, day = null;
    function startOf(b) { return b.startMs != null ? b.startMs : b.time * 1000; }
    for (var i = 0; i < bars.length; i++) {
      var b = bars[i], start = startOf(b), end = bars[i + 1] ? startOf(bars[i + 1]) : Infinity, buy = 0, sell = 0, any = false;
      while (j < ticks.length && ticks[j].ms < start) j++;
      for (; j < ticks.length && ticks[j].ms < end; j++) {
        var q = tradeQty(ticks[j - 1], ticks[j]);
        if (q > 0) { if (ticks[j].s > 0) buy += q; else if (ticks[j].s < 0) sell += q; }
        any = true;
      }
      var est = !any && end <= firstMs, delta = buy - sell;
      if (est) {
        var vol = b.volume > 0 ? b.volume : (opts.volBy && opts.volBy[b.time]) || 0, range = b.high - b.low;
        var clv = range > 0 ? (b.close - b.low) / range : 0.5, body = range > 0 ? ((b.close - b.open) / range + 1) * 0.5 : 0.5;
        delta = vol * (2 * (clv * 0.6 + body * 0.4) - 1);
      }
      var d = flowDay(b.time * 1000);
      if (d !== day) { cvd = 0; day = d; }
      cvd += delta;
      out.push({ buy: est ? null : buy, sell: est ? null : sell, delta: delta, cvd: cvd, est: est });
    }
    return out;
  }
  /* Net buying over the last `minutes`: the volume traded at the offer against the volume traded at the bid (the app's own trade
     classification), as buy, sell, n (how many classified trades) and share = (buy - sell) / (buy + sell), -1 to +1. null with no ticks, no volume, or less than minVol. */
  /* The next (dir 1) or previous (-1) key in the watchlist's order, wrapping round; null when `cur` is not in it or there is nowhere to go. */
  function stepKey(keys, cur, dir) {
    var i = keys ? keys.indexOf(cur) : -1;
    return i < 0 || keys.length < 2 ? null : keys[(i + (dir < 0 ? -1 : 1) + keys.length) % keys.length];
  }
  function deltaShare(ticks, nowMs, minutes, minVol) {
    var from = nowMs - minutes * 60000, buy = 0, sell = 0, n = 0;
    for (var i = ticks.length - 1; i > 0 && ticks[i].ms > from; i--) {
      if (ticks[i].ms > nowMs) continue;
      var q = tradeQty(ticks[i - 1], ticks[i]);
      if (q > 0) { if (ticks[i].s > 0) { buy += q; n++; } else if (ticks[i].s < 0) { sell += q; n++; } }
    }
    return buy + sell > 0 && buy + sell >= (minVol || 0) ? { buy: buy, sell: sell, share: (buy - sell) / (buy + sell), n: n } : null;
  }
  /* Unusually large prints: a trade of at least mult times the median trade size today; the maxN largest, in time order. */
  function bigTrades(ticks, mult, maxN) {
    var trades = [];
    for (var i = 1; i < ticks.length; i++) { var q = tradeQty(ticks[i - 1], ticks[i]); if (q > 0) trades.push({ ms: ticks[i].ms, p: ticks[i].p, q: q, side: ticks[i].s || 0 }); }
    if (!trades.length) return [];
    var qs = trades.map(function (t) { return t.q; }).sort(function (x, y) { return x - y; }), median = qs[(qs.length - 1) >> 1];
    return trades.filter(function (t) { return t.q >= mult * median; }).sort(function (x, y) { return y.q - x.q; }).slice(0, maxN)
      .sort(function (x, y) { return x.ms - y.ms; });
  }
  /* Open-interest build-up between two bars: price and OI both up is long buildup, and so on. */
  function oiBuildup(prev, cur) {
    if (!prev || !cur || !(prev.oi > 0) || !(cur.oi > 0) || cur.oi === prev.oi || cur.close === prev.close) return null;
    var up = cur.close > prev.close, oiUp = cur.oi > prev.oi;
    return up ? (oiUp ? 'Long buildup' : 'Short covering') : (oiUp ? 'Short buildup' : 'Long unwinding');
  }

  /* ---------- CSV export ---------- */
  /* Cells with commas, quotes or line breaks are quoted; numbers keep up to 4 decimals; missing values are empty.
     Lines end in CRLF so Excel and Google Sheets open the file cleanly. */
  function csvCell(v) {
    if (v === null || v === undefined || (typeof v === 'number' && !isFinite(v))) return '';
    var s = typeof v === 'number' ? String(Math.round(v * 10000) / 10000) : String(v);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function csv(header, rows) { return [header].concat(rows).map(function (r) { return r.map(csvCell).join(','); }).join('\r\n') + '\r\n'; }
  function istStamp(ms) { var d = new Date(ms + IST_OFFSET_S * 1000).toISOString(); return { day: d.slice(0, 10), time: d.slice(11, 23) }; }
  /* Candle rows: IST date and time (tick candles use their first tick's real time, with seconds), OHLC, volume, OI,
     then extra columns such as indicators and signals, each { name, values } aligned with the bars. */
  function candleRows(bars, extra, seconds) {
    return bars.map(function (b, i) {
      var st = istStamp(b.startMs != null ? b.startMs : b.time * 1000);
      return [st.day, st.time.slice(0, seconds ? 8 : 5), b.open, b.high, b.low, b.close, b.volume, b.oi == null ? null : b.oi]
        .concat(extra.map(function (col) { return col.values[i]; }));
    });
  }
  function tickRows(ticks) { return ticks.map(function (e) { var st = istStamp(e.ms); return [st.day, st.time, e.p, e.v]; }); }

  /* ---------- tick candles ---------- */
  /* A tick is a feed update with a new price or a new trade (day volume went up). Repeats and older updates are not ticks. */
  function isNewTick(last, e) {
    if (!(e.p > 0)) return false;
    if (!last) return true;
    if (e.ms < last.ms) return false;
    return e.p !== last.p || e.v > last.v;
  }
  /* Candles of n ticks each; the last may still be forming. A candle's time is its first tick's second, nudged forward
     when needed so every candle has its own slot on the time axis. Volume counts the trades between ticks. */
  /* Second candles from ticks: clock-aligned buckets of sec seconds; a bucket with no tick has no candle. */
  function secBars(ticks, sec) {
    var out = [], cur = null;
    for (var i = 0; i < ticks.length; i++) {
      var e = ticks[i], prev = ticks[i - 1], vol = prev && e.v >= prev.v ? e.v - prev.v : 0, t = Math.floor(e.ms / 1000 / sec) * sec;
      if (!cur || t > cur.time) { cur = { time: t, open: e.p, high: e.p, low: e.p, close: e.p, volume: 0, oi: null, startMs: e.ms, count: 0 }; out.push(cur); }
      cur.high = Math.max(cur.high, e.p); cur.low = Math.min(cur.low, e.p); cur.close = e.p; cur.volume += vol; cur.count++;
    }
    return out;
  }
  function tickBars(ticks, n) {
    var out = [], cur = null, count = 0, last = -Infinity;
    for (var i = 0; i < ticks.length; i++) {
      var e = ticks[i], prev = ticks[i - 1], vol = prev && e.v >= prev.v ? e.v - prev.v : 0;
      if (!cur || count >= n) {
        last = Math.max(Math.floor(e.ms / 1000), last + 1);
        cur = { time: last, open: e.p, high: e.p, low: e.p, close: e.p, volume: 0, oi: null, startMs: e.ms, count: 0 };
        out.push(cur); count = 0;
      }
      cur.high = Math.max(cur.high, e.p); cur.low = Math.min(cur.low, e.p); cur.close = e.p; cur.volume += vol;
      count++; cur.count = count;
    }
    return out;
  }

  function aggregate(m1, tfMin, exch) {
    var out = [];
    m1.forEach(function (c) {
      var b = bucketStart(c.time * 1000, tfMin, exch), last = out[out.length - 1];
      if (!last || last.time !== b) out.push({ time: b, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume, oi: c.oi == null ? null : c.oi });
      else {
        last.high = Math.max(last.high, c.high); last.low = Math.min(last.low, c.low); last.close = c.close;
        last.volume += c.volume; if (c.oi != null) last.oi = c.oi;
      }
    });
    return out;
  }
  /* History wins for closed minutes; the live candle wins at formingTime. */
  function mergeHistory(history, live, formingTime) {
    var map = {};
    live.forEach(function (c) { map[c.time] = c; });
    history.forEach(function (c) { if (c.time !== formingTime) map[c.time] = c; });
    return Object.keys(map).map(Number).sort(function (a, b) { return a - b; }).map(function (k) { return map[k]; });
  }
  /* The chart library throws, on every repaint, at a candle whose price is empty: such candles are left out. */
  function goodBars(bars) {
    var ok = function (v) { return typeof v === 'number' && isFinite(v); }, bad = 0, firstBad = null;
    var out = (bars || []).filter(function (b) {
      if (ok(b.open) && ok(b.high) && ok(b.low) && ok(b.close)) return true;
      bad++; if (firstBad == null) firstBad = b.time; return false;
    });
    return { bars: bad ? out : bars, bad: bad, firstBad: firstBad };
  }
  function parseCandleRows(rows) {
    return (rows || []).map(function (r) {
      return { time: Math.floor(Date.parse(r[0]) / 1000), open: +r[1], high: +r[2], low: +r[3], close: +r[4], volume: +r[5] || 0, oi: null };
    });
  }
  function toChartTime(sec) { return sec + IST_OFFSET_S; }

  /* ---------- options maths: Black-76 ---------- */
  function normCdf(x) {
    var a = Math.abs(x);
    if (a > 37) return x > 0 ? 1 : 0;
    var e = Math.exp(-a * a / 2), c;
    if (a < 7.07106781186547) {
      var n = 3.52624965998911e-02 * a + 0.700383064443688; n = n * a + 6.37396220353165; n = n * a + 33.912866078383;
      n = n * a + 112.079291497871; n = n * a + 221.213596169931; n = n * a + 220.206867912376;
      var d = 8.83883476483184e-02 * a + 1.75566716318264; d = d * a + 16.064177579207; d = d * a + 86.7807322029461;
      d = d * a + 296.564248779674; d = d * a + 637.333633378831; d = d * a + 793.826512519948; d = d * a + 440.413735824752;
      c = e * n / d;
    } else {
      var b = a + 0.65; b = a + 4 / b; b = a + 3 / b; b = a + 2 / b; b = a + 1 / b; c = e / b / 2.506628274631;
    }
    return x > 0 ? 1 - c : c;
  }
  function b76Price(f, k, t, r, s, type) {
    var sq = s * Math.sqrt(t), d1 = (Math.log(f / k) + 0.5 * s * s * t) / sq, d2 = d1 - sq, df = Math.exp(-r * t);
    return type === 'CE' ? df * (f * normCdf(d1) - k * normCdf(d2)) : df * (k * normCdf(-d2) - f * normCdf(-d1));
  }
  function b76Vega(f, k, t, r, s) {
    var sq = s * Math.sqrt(t), d1 = (Math.log(f / k) + 0.5 * s * s * t) / sq;
    return Math.exp(-r * t) * f * Math.exp(-d1 * d1 / 2) / Math.sqrt(2 * Math.PI) * Math.sqrt(t);
  }
  function impliedVol(price, f, k, t, r, type) {
    if (!(t > 0) || !(price > 0) || !(f > 0) || !(k > 0)) return null;
    var intrinsic = Math.exp(-r * t) * Math.max(type === 'CE' ? f - k : k - f, 0);
    if (price < intrinsic - 1e-9) return null;
    var lo = 0.01, hi = 3.0;
    if (price < b76Price(f, k, t, r, lo, type) - 1e-9 || price > b76Price(f, k, t, r, hi, type) + 1e-9) return null;
    var s = 0.2;
    for (var i = 0; i < 100; i++) {
      var diff = b76Price(f, k, t, r, s, type) - price;
      if (Math.abs(diff) < 1e-6) return s;
      if (diff > 0) hi = s; else lo = s;
      var v = b76Vega(f, k, t, r, s), next = v > 1e-8 ? s - diff / v : NaN;
      s = next > lo && next < hi ? next : (lo + hi) / 2;
    }
    return s;
  }
  function forwardFromParity(strike, call, put, r, t) { return strike + (call - put) * Math.exp(r * t); }
  function chooseForward(futPrice, futExpiry, optExpiry, parity) {
    if (futPrice != null && futExpiry === optExpiry) return futPrice;
    if (parity != null) return parity;
    return futPrice != null ? futPrice : null;
  }
  function yearsToExpiry(nowMs, expiry, exch) {
    var p = expiry.split('-').map(Number), s = session(exch, p[0], p[1], p[2]);
    var closeMs = (istMidnightSec(p[0], p[1], p[2]) + s.closeMin * 60) * 1000;
    return (closeMs - nowMs) / 60000 / 525600;
  }
  function nearestExpiry(expiries, nowMs, exch) {
    for (var i = 0; i < expiries.length; i++) if (yearsToExpiry(nowMs, expiries[i], exch) > 0) return expiries[i];
    return null;
  }

  /* ---------- ATM tracker with a 10% buffer ---------- */
  function AtmTracker(strikes, buffer) {
    this.k = strikes.slice().sort(function (a, b) { return a - b; });
    this.buf = buffer == null ? 0.1 : buffer; this.i = -1;
  }
  AtmTracker.prototype.update = function (price) {
    var k = this.k;
    if (!k.length) return null;
    if (this.i < 0) {
      var best = 0;
      for (var j = 1; j < k.length; j++) if (Math.abs(k[j] - price) < Math.abs(k[best] - price)) best = j;
      this.i = best; return k[best];
    }
    for (;;) {
      var cur = k[this.i];
      if (this.i + 1 < k.length) { var up = k[this.i + 1] - cur; if (price >= cur + up / 2 + this.buf * up) { this.i++; continue; } }
      if (this.i > 0) { var dn = cur - k[this.i - 1]; if (price < cur - dn / 2 - this.buf * dn) { this.i--; continue; } }
      return k[this.i];
    }
  };
  AtmTracker.prototype.window = function (n) {
    return this.k.slice(Math.max(0, this.i - n), Math.min(this.k.length - 1, this.i + n) + 1);
  };

  /* ---------- contract list (Angel One scrip master) ---------- */
  function parseExpiry(s) {
    var m = /^(\d{2})([A-Z]{3})(\d{4})$/.exec(s || '');
    return m && MONTHS[m[2]] ? m[3] + '-' + pad2(MONTHS[m[2]]) + '-' + m[1] : null;
  }
  /* MCX quotes gold per 10 grams (gold petal per gram, guinea per 8 grams) and silver per kg, while Angel One's contract list
     gives the trading unit (100 for Gold Mini's 100 grams). P&L and margin need the multiplier per rupee of quoted price,
     so these contracts take MCX's published multipliers: Gold Mini 100 g / 10 g = 10. */
  var MCX_MULT = { GOLD: 100, GOLDM: 10, GOLDTEN: 1, GOLDGUINEA: 1, GOLDPETAL: 1, SILVER: 30, SILVERM: 5, SILVERMIC: 1 };
  function fixLot(i) { if (i && i.exch === 'MCX' && MCX_MULT[i.name] != null) i.lot = MCX_MULT[i.name]; return i; }
  function fixLots(list) { list.forEach(fixLot); return list; }
  function toInstrument(r) {
    var exch = r.exch_seg, t = r.instrumenttype, kind;
    if (exch === 'CDS' && !(t === 'FUTCUR' && r.name === 'USDINR')) return null;   // currency: only USD/INR futures, a market-mood input
    if (exch !== 'NSE' && exch !== 'NFO' && exch !== 'MCX' && exch !== 'BSE' && exch !== 'BFO' && exch !== 'CDS') return null;
    if (exch === 'NSE') { if (t === 'AMXIDX') kind = 'INDEX'; else if (/-EQ$/.test(r.symbol)) kind = 'EQUITY'; else return null; }
    else if (exch === 'BSE') { if (t === 'AMXIDX') kind = 'INDEX'; else return null; }   // BSE: only its indices (Sensex), not its shares
    else if (t === 'FUTIDX' || t === 'FUTSTK' || t === 'FUTCOM' || t === 'FUTCUR') kind = 'FUTURE';
    else if (t === 'OPTIDX' || t === 'OPTSTK' || t === 'OPTFUT') kind = 'OPTION';
    else return null;
    var opt = kind === 'OPTION' ? r.symbol.slice(-2) : null;
    if (kind === 'OPTION' && opt !== 'CE' && opt !== 'PE') return null;
    return fixLot({ token: r.token, symbol: r.symbol, name: r.name, exch: exch, kind: kind, expiry: parseExpiry(r.expiry),
      strike: kind === 'OPTION' ? parseFloat(r.strike) / 100 : null, opt: opt,
      lot: parseInt(r.lotsize, 10) || 0, tick: (parseFloat(r.tick_size) || 0) / 100 });
  }
  /* Scans the big JSON text without parsing it all; keep(rowText) pre-filters cheaply. */
  function parseScripText(text, keep) {
    var out = [], re = /\{[^{}]*\}/g, m;
    while ((m = re.exec(text)) !== null) {
      if (keep && !keep(m[0])) continue;
      try { var inst = toInstrument(JSON.parse(m[0])); if (inst) out.push(inst); } catch (e) { /* skip a malformed row */ }
    }
    return out;
  }
  function byExpiry(a, b) { return a.expiry < b.expiry ? -1 : a.expiry > b.expiry ? 1 : 0; }
  /* A Pine / TradingView symbol to an instrument: "NSE:BANKNIFTY", "RELIANCE", "BANKNIFTY1!" (the nearest future, 2! the next),
     "BANKNIFTY261124C52000" (TradingView's option code) or Angel One's own symbol. Null when nothing matches. */
  function pineSymbol(sym, all, today) {
    var s = String(sym || '').trim().toUpperCase(), pre = null, m;
    if (!s) return null;
    if ((m = /^([A-Z]+):(.+)$/.exec(s))) { pre = m[1]; s = m[2]; }
    var hit = all.filter(function (i) { return String(i.symbol).toUpperCase() === s; })[0];
    if (hit) return hit;
    if ((m = /^([A-Z&-]+?)(\d)!$/.exec(s))) {
      var futs = all.filter(function (i) { return i.kind === 'FUTURE' && i.name === m[1] && i.expiry >= today && (pre !== 'MCX' || i.exch === 'MCX'); }).sort(byExpiry);
      return futs[+m[2] - 1] || null;
    }
    if ((m = /^([A-Z&-]+?)(\d\d)(\d\d)(\d\d)([CP])(\d+(?:\.\d+)?)$/.exec(s))) {
      var exp = '20' + m[2] + '-' + m[3] + '-' + m[4], opt = m[5] === 'C' ? 'CE' : 'PE', k = +m[6];
      return all.filter(function (i) { return i.kind === 'OPTION' && i.name === m[1] && i.expiry === exp && i.opt === opt && i.strike === k; })[0] || null;
    }
    return all.filter(function (i) { return i.kind === 'INDEX' && (String(i.name).toUpperCase() === s || String(i.symbol).toUpperCase().replace(/\s+/g, '') === s); })[0] ||
      all.filter(function (i) { return i.kind === 'EQUITY' && String(i.name).toUpperCase() === s; })[0] || null;
  }
  /* The future an option series is written on (MCX: commodity options settle into a future): the first one expiring on or after the options. */
  function optionFuture(all, name, exch, optExpiry) {
    return all.filter(function (i) { return i.kind === 'FUTURE' && i.name === name && i.exch === exch && i.expiry >= optExpiry; }).sort(byExpiry)[0] || null;
  }
  function nearestFuture(all, name, exch, today) {
    return all.filter(function (i) { return i.kind === 'FUTURE' && i.name === name && i.exch === exch && i.expiry >= today; }).sort(byExpiry)[0] || null;
  }
  /* The nearest monthly future (its symbol carries a month code: USDINR26DECFUT), skipping weeklies (USDINR26D04FUT). */
  function monthlyFuture(all, name, exch, today) {
    return all.filter(function (i) { return i.kind === 'FUTURE' && i.name === name && i.exch === exch && i.expiry >= today && /\d{2}(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)FUT$/.test(i.symbol); }).sort(byExpiry)[0] || null;
  }
  function optionExpiries(all, name, exch, today) {
    var set = {};
    all.forEach(function (i) { if (i.kind === 'OPTION' && i.name === name && i.exch === exch && i.expiry >= today) set[i.expiry] = 1; });
    return Object.keys(set).sort();
  }
  function strikesFor(all, name, exch, expiry) {
    var set = {};
    all.forEach(function (i) { if (i.kind === 'OPTION' && i.name === name && i.exch === exch && i.expiry === expiry) set[i.strike] = 1; });
    return Object.keys(set).map(Number).sort(function (a, b) { return a - b; });
  }
  /* The at-the-money call or put: the nearest expiry still trading, the listed strike closest to spot. */
  function atmOption(all, name, exch, spot, opt, today, nowMs) {
    if (!(spot > 0)) return null;
    var ex = optionExpiries(all, name, exch, today).filter(function (e) { return yearsToExpiry(nowMs, e, exch) > 0; })[0];
    if (!ex) return null;
    var ks = strikesFor(all, name, exch, ex);
    if (!ks.length) return null;
    var k = ks.reduce(function (b, x) { return Math.abs(x - spot) < Math.abs(b - spot) ? x : b; }, ks[0]);
    return findOption(all, name, exch, ex, k, opt);
  }
  var _optIdx = typeof WeakMap === 'function' ? new WeakMap() : null;
  function findOption(all, name, exch, expiry, strike, opt) {
    if (!all || !all.length) return null;
    if (_optIdx) {
      var rec = _optIdx.get(all);
      if (!rec || rec.n !== all.length) {
        var map = Object.create(null);
        for (var i = 0; i < all.length; i++) {
          var x = all[i];
          if (x && x.kind === 'OPTION') {
            var kk = x.name + '|' + x.exch + '|' + x.expiry + '|' + (+x.strike) + '|' + x.opt;
            if (!map[kk]) map[kk] = x;
          }
        }
        rec = { n: all.length, map: map };
        _optIdx.set(all, rec);
      }
      return rec.map[name + '|' + exch + '|' + expiry + '|' + (+strike) + '|' + opt] || null;
    }
    for (var j = 0; j < all.length; j++) {
      var y = all[j];
      if (y.kind === 'OPTION' && y.name === name && y.exch === exch && y.expiry === expiry && y.strike === strike && y.opt === opt) return y;
    }
    return null;
  }
  function dayChange(ltp, prevClose) { return prevClose > 0 ? { abs: ltp - prevClose, pct: (ltp - prevClose) / prevClose * 100 } : null; }

  /* ---------- full-app helpers ---------- */
  var MAX_DAYS_PER_CALL = { 1: 30, 3: 60, 5: 100, 15: 200, 60: 400, 1440: 2000 };
  function historyChunks(fromMs, toMs, tfMin) {
    var step = (MAX_DAYS_PER_CALL[tfMin] || 30) * 86400000, out = [], a = fromMs;
    while (a < toMs) { var b = Math.min(a + step, toMs); out.push([a, b]); a = b; }
    return out;
  }
  function shiftDate(day, days, years) {
    var p = day.split('-').map(Number), d = new Date(Date.UTC(p[0] - (years || 0), p[1] - 1, p[2] - (days || 0)));
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }
  function retentionCutoffs(today, m1Days, optDays, d1Years, atmDays) {
    return { m1: shiftDate(today, m1Days || 60), optionsExpiredBefore: shiftDate(today, optDays || 30),
      d1: shiftDate(today, 0, d1Years || 2), atm: shiftDate(today, atmDays || 60) };
  }
  function noData(lastTickMs, liveSinceMs, nowMs, marketOpen, thresholdMs) {
    if (!marketOpen) return false;
    var ref = lastTickMs != null ? lastTickMs : liveSinceMs;
    return nowMs - ref > (thresholdMs || 300000);
  }
  function clockOff(deviceMs, exchangeMs, toleranceMs) { return Math.abs(deviceMs - exchangeMs) > (toleranceMs || 60000); }
  function listStale(downloaded, today, maxDays) {
    if (!downloaded) return true;
    return (Date.parse(today) - Date.parse(downloaded)) / 86400000 > (maxDays || 3);
  }
  function parseOiRows(rows) {
    var out = [];
    (rows || []).forEach(function (r) {
      var t = Array.isArray(r) ? r[0] : r && (r.time || r.Time), oi = Array.isArray(r) ? r[1] : r && (r.oi != null ? r.oi : r.OI);
      var ms = Date.parse(t);
      if (!isNaN(ms) && oi != null && !isNaN(+oi)) out.push({ time: Math.floor(ms / 1000), oi: +oi });
    });
    return out.sort(function (a, b) { return a.time - b.time; });
  }
  /* Open interest per bar: the bar's own OI when the live feed gave it one, else the latest point known by the bar's close
     (tfSec after its start), carried forward; null before anything is known. */
  /* Where a 1-minute history fetch should start: after the last saved candle only when today's saved candles start at
     the open (within 10 minutes; a thin contract may not trade at once) and run without a gap of more than 3 minutes,
     and earlier days are saved too. A gap: from the candle before it. Anything else: the whole window (fullFromMs).
     Saved candles can be just a few built from live ticks, e.g. when the app was opened mid-session. */
  function historyFrom(m1, day, openSec, fullFromMs) {
    var ist = function (t) { return new Date((t + 19800) * 1000).toISOString().slice(0, 10); };
    var todays = (m1 || []).filter(function (b) { return ist(b.time) === day; });
    if (!todays.length || todays[0].time > openSec + 600) return fullFromMs;
    for (var i = 1; i < todays.length; i++) if (todays[i].time - todays[i - 1].time > 180) return todays[i - 1].time * 1000;
    return todays[todays.length - 1].time * 1000;
  }
  function oiSeries(bars, points, tfSec) {
    var out = [], j = 0, cur = null, pts = points || [], step = tfSec || 60;
    for (var i = 0; i < bars.length; i++) {
      var close = bars[i].time + step - 1;
      while (j < pts.length && pts[j].time <= close) { cur = pts[j].oi; j++; }
      if (bars[i].oi > 0) cur = bars[i].oi;
      out.push(cur);
    }
    return out;
  }
  /* Two lists of OI points joined in time order; for the same time the second list's value wins. */
  function oiMerge(a, b) {
    var m = {};
    (a || []).concat(b || []).forEach(function (p) { m[p.time] = p.oi; });
    return Object.keys(m).map(Number).sort(function (x, y) { return x - y; }).map(function (t) { return { time: t, oi: m[t] }; });
  }
  function prevDayOi(points, todayStartSec) {
    var v = null;
    points.forEach(function (p) { if (p.time < todayStartSec) v = p.oi; });
    return v;
  }
  var KIND_RANK = { INDEX: 0, FUTURE: 1, EQUITY: 2, OPTION: 3 };
  function searchContracts(list, query, limit, today) {
    var q = String(query || '').trim().toUpperCase();
    if (!q) return [];
    today = today || istDateStr(Date.now());
    return list.filter(function (i) {
      return (!i.expiry || i.expiry >= today) && (i.symbol.toUpperCase().indexOf(q) === 0 || String(i.name).toUpperCase().indexOf(q) === 0);
    }).sort(function (a, b) {
      return KIND_RANK[a.kind] - KIND_RANK[b.kind] || (a.expiry || '').localeCompare(b.expiry || '') || (a.symbol < b.symbol ? -1 : a.symbol > b.symbol ? 1 : 0);
    }).slice(0, limit || 50);
  }
  /* Part 2 groundwork: a continuous ATM CE or PE series; % change compares each bar with its own contract's previous candle. */
  function atmSeries(record, side, byToken) {
    var index = {}, out = [];
    Object.keys(byToken).forEach(function (tok) { var m = {}; byToken[tok].forEach(function (c, i) { m[c.time] = i; }); index[tok] = m; });
    record.forEach(function (r) {
      var tok = side === 'CE' ? r.ce : r.pe, list = byToken[tok], at = index[tok] ? index[tok][r.time] : undefined;
      if (!list || at == null) return;
      var c = list[at], prev = at > 0 ? list[at - 1] : null;
      out.push({ candle: c, strike: r.strike, token: tok, pct: prev ? (c.close / prev.close - 1) * 100 : null });
    });
    return out;
  }

  /* The signals that should raise an alert now: only one on the candle that just closed, and never one already alerted.
     Older signals of the day (seen again when a chart reopens, or once history loads) stay quiet. */
  function alertsDue(sigs, closedT, alertedT) { return sigs.filter(function (s) { return s.t === closedT && s.t > (alertedT || 0); }); }
  return { optionFuture: optionFuture, fixLots: fixLots, MCX_MULT: MCX_MULT, alertsDue: alertsDue,
    decodeTickRecords: decodeTickRecords, tickDaysFrom: tickDaysFrom,
    IST_OFFSET_S: IST_OFFSET_S, istParts: istParts, istDateStr: istDateStr, istMidnightSec: istMidnightSec, usDst: usDst,
    session: session, isOpen: isOpen, sessionCandles: sessionCandles, alertHit: alertHit, classifyTrade: classifyTrade, flowBars: flowBars, stepKey: stepKey, deltaShare: deltaShare, bigTrades: bigTrades, oiBuildup: oiBuildup, csv: csv, candleRows: candleRows, tickRows: tickRows, isNewTick: isNewTick, tickBars: tickBars, secBars: secBars, tradingTime: tradingTime, feedFresh: feedFresh, feedPlan: feedPlan, bucketStart: bucketStart,
    base32Decode: base32Decode, sha1: sha1, hmacSha1: hmacSha1, totp: totp,
    decodePacket: decodePacket, feedMessage: feedMessage, reconnectDelay: reconnectDelay, TYPE_BY_EXCH: TYPE_BY_EXCH,
    CandleBuilder: CandleBuilder, aggregate: aggregate, mergeHistory: mergeHistory, goodBars: goodBars, parseCandleRows: parseCandleRows, toChartTime: toChartTime,
    normCdf: normCdf, b76Price: b76Price, b76Vega: b76Vega, impliedVol: impliedVol,
    forwardFromParity: forwardFromParity, chooseForward: chooseForward, yearsToExpiry: yearsToExpiry, nearestExpiry: nearestExpiry,
    AtmTracker: AtmTracker, parseExpiry: parseExpiry, toInstrument: toInstrument, parseScripText: parseScripText, feedType: feedType, monthlyFuture: monthlyFuture,
    nearestFuture: nearestFuture, pineSymbol: pineSymbol, optionExpiries: optionExpiries, strikesFor: strikesFor, findOption: findOption, atmOption: atmOption, dayChange: dayChange,
    historyChunks: historyChunks, shiftDate: shiftDate, retentionCutoffs: retentionCutoffs, noData: noData, clockOff: clockOff,
    listStale: listStale, parseOiRows: parseOiRows, prevDayOi: prevDayOi, historyFrom: historyFrom, oiSeries: oiSeries, oiMerge: oiMerge, searchContracts: searchContracts, atmSeries: atmSeries
  };
});
