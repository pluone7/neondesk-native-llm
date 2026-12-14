/* ChartDesk crypto: BTCUSD (Binance's BTC/USDT, which tracks BTC/USD) from Binance's public market data, with no account and
   no key. History comes from the REST klines (1000 bars a page), live prices from the combined trade + best bid/offer stream.
   A Market keeps one-minute bars (with the taker-buy volume) and turns them into ticks shaped like Angel One's, so the
   chart, the watchlist and the mood treat BTCUSD like any other instrument. The session is the IST day (from 00:00 IST),
   so the VWAP, the day's volume and the change reset there. Viewing only: BTCUSD cannot be traded from ChartDesk. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CX = factory();
}(this, function () {
  'use strict';
  var IST = 19800000;
  var INST = { exch: 'CRYPTO', token: 'BTCUSDT', symbol: 'BTCUSD', name: 'BTCUSD', kind: 'SPOT', lot: 1, tick: 0.01, expiry: '' };
  var REST = ['https://data-api.binance.vision', 'https://api.binance.com'], WS = ['wss://data-stream.binance.vision', 'wss://stream.binance.com:9443'];
  var IV = { ONE_MINUTE: ['1m', 1], THREE_MINUTE: ['3m', 3], FIVE_MINUTE: ['5m', 5], TEN_MINUTE: ['5m', 5], FIFTEEN_MINUTE: ['15m', 15], THIRTY_MINUTE: ['30m', 30], ONE_HOUR: ['1h', 60], ONE_DAY: ['1d', 1440] };
  function isCrypto(inst) { return !!inst && inst.exch === 'CRYPTO'; }
  function intervalOf(iv) { return (IV[iv] || IV.ONE_MINUTE)[0]; }
  function pages(iv, fromMs, toMs) {   // [from, to] ranges of at most 1000 bars
    var step = (IV[iv] || IV.ONE_MINUTE)[1] * 60000 * 1000, out = [];
    for (var a = fromMs; a < toMs; a += step) out.push([a, Math.min(a + step, toMs)]);
    return out;
  }
  function klineUrl(base, iv, fromMs, toMs) {
    return base + '/api/v3/klines?symbol=' + INST.token + '&interval=' + intervalOf(iv) + '&startTime=' + fromMs + '&endTime=' + toMs + '&limit=1000';
  }
  function parseKlines(rows) {
    return (rows || []).map(function (r) { return { time: Math.floor(r[0] / 1000), open: +r[1], high: +r[2], low: +r[3], close: +r[4], volume: +r[5] || 0, tbv: +r[9] || 0, oi: null }; });
  }
  function streamUrl(base) { var s = INST.token.toLowerCase(); return base + '/stream?streams=' + s + '@aggTrade/' + s + '@bookTicker'; }
  function parseStream(text) {
    var j; try { j = JSON.parse(text); } catch (e) { return null; }
    var d = j && j.data;
    if (!d) return null;
    if (/@aggTrade$/.test(j.stream || '') || d.e === 'aggTrade') return { type: 'trade', price: +d.p, qty: +d.q, t: +d.T, takerBuy: !d.m };   // m: the buyer was the maker, so the seller hit the bid
    if (/@bookTicker$/.test(j.stream || '') || (d.b != null && d.a != null)) return { type: 'book', bid: +d.b, ask: +d.a };
    return null;
  }
  function dayStart(ms) { return Math.floor((ms + IST) / 86400000) * 86400000 - IST; }

  /* One-minute bars from the history (seed) and the live trades; tick() is the latest state as an Angel-style tick. */
  function Market() { this.m = []; this.bid = null; this.ask = null; this.last = null; this.lastT = 0; }
  Market.prototype.seed = function (bars) {
    var by = {};
    this.m.concat(bars || []).forEach(function (b) { by[b.time] = b; });
    this.m = Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) { return a.time - b.time; }).slice(-3000);
    var lb = this.m[this.m.length - 1];
    if (lb && (!this.lastT || lb.time * 1000 >= this.lastT)) { this.last = lb.close; this.lastT = lb.time * 1000; }
  };
  Market.prototype.trade = function (x) {
    if (!(x.price > 0)) return;
    var t = Math.floor(x.t / 60000) * 60, b = this.m[this.m.length - 1];
    if (!b || b.time < t) { b = { time: t, open: x.price, high: x.price, low: x.price, close: x.price, volume: 0, tbv: 0, oi: null }; this.m.push(b); if (this.m.length > 3000) this.m.shift(); }
    if (b.time === t) {
      b.high = Math.max(b.high, x.price); b.low = Math.min(b.low, x.price); b.close = x.price;
      b.volume += x.qty || 0; if (x.takerBuy) b.tbv += x.qty || 0;
    }
    this.last = x.price; this.lastT = x.t;
  };
  Market.prototype.book = function (x) { if (x.bid > 0) this.bid = x.bid; if (x.ask > 0) this.ask = x.ask; };
  Market.prototype.bars = function () { return this.m; };
  Market.prototype.tick = function (nowMs) {
    var d0 = dayStart(nowMs) / 1000, pv = 0, v = 0, open = null, hi = -Infinity, lo = Infinity, prev = null;
    this.m.forEach(function (b) {
      if (b.time < d0) { prev = b.close; return; }
      if (open == null) open = b.open;
      pv += b.close * b.volume; v += b.volume; hi = Math.max(hi, b.high); lo = Math.min(lo, b.low);
    });
    return { exch: INST.exch, token: INST.token, mode: 3, ltp: this.last, timeMs: this.lastT, dayVolume: v, avgPrice: v > 0 ? pv / v : null,
      open: open, high: isFinite(hi) ? hi : null, low: isFinite(lo) ? lo : null, prevClose: prev, close: prev, bid: this.bid, ask: this.ask, oi: null };
  };

  /* BTC flow inputs (no OI or breadth for a coin): who is aggressive, and where the price went. Starting thresholds, to be
     scored by the mood journal like every other input. */
  function windowBars(bars, nowMs, win) { var cut = nowMs / 1000 - win * 60; return (bars || []).filter(function (b) { return b.time > cut && b.time <= nowMs / 1000; }); }
  function takerSide(bars, nowMs, win, hi, lo) {
    var w = windowBars(bars, nowMs, win || 15).filter(function (b) { return b.tbv != null; }), v = 0, tb = 0;   // candles made from ticks carry no taker volume
    if (w.length < 10) return { state: null, share: null };
    w.forEach(function (b) { v += b.volume || 0; tb += b.tbv || 0; });
    if (!(v > 0)) return { state: null, share: null };
    var s = tb / v;
    return { state: s >= (hi || 0.55) ? 1 : s <= (lo || 0.45) ? -1 : 0, share: s };
  }
  function momentum(bars, nowMs, win, thr) {
    var cut = nowMs / 1000 - (win || 15) * 60, base = null, cur = null;
    (bars || []).forEach(function (b) { if (b.time <= cut) base = b; if (b.time <= nowMs / 1000) cur = b; });
    if (!base || !cur || base === cur || !(base.close > 0)) return { state: null, ret: null };
    var r = (cur.close / base.close - 1) * 100, t = thr || 0.15;
    return { state: r >= t ? 1 : r <= -t ? -1 : 0, ret: r };
  }

  return { INST: INST, key: INST.exch + ':' + INST.token, REST: REST, WS: WS, isCrypto: isCrypto, intervalOf: intervalOf, pages: pages, klineUrl: klineUrl,
    parseKlines: parseKlines, streamUrl: streamUrl, parseStream: parseStream, dayStart: dayStart, Market: Market, takerSide: takerSide, momentum: momentum };
}));
