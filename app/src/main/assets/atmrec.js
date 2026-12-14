/* ChartDesk option recorder: one row a second for a call and a put of Nifty, Bank Nifty, Sensex and Gold. The strikes are
   chosen once at the start of the session (by default 2 strikes in the money: the call below the price, the put above)
   and kept all session. A row: [time (epoch seconds), spot, future, CE strike, CE ltp, bid, ask, day volume, OI, IV,
   PE strike, PE ltp, bid, ask, day volume, OI, IV]. A second with no new tick carries the last values forward; a side
   whose strike changes starts again. Days are saved in 10-minute chunks. Pine scripts read the rows as REC: symbols. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ATMREC = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var UNDERLYINGS = [
    { u: 'NIFTY', label: 'Nifty', exch: 'NFO', idx: { exch: 'NSE', name: 'NIFTY' } },
    { u: 'BANKNIFTY', label: 'Bank Nifty', exch: 'NFO', idx: { exch: 'NSE', name: 'BANKNIFTY' } },
    { u: 'SENSEX', label: 'Sensex', exch: 'BFO', idx: { exch: 'BSE', name: 'SENSEX' } },
    { u: 'GOLD', label: 'Gold', exch: 'MCX', idx: null }   // gold options are on the gold future
  ];
  var FIELDS = ['t', 'spot', 'fut', 'ceStrike', 'ceLtp', 'ceBid', 'ceAsk', 'ceVol', 'ceOi', 'ceIv', 'peStrike', 'peLtp', 'peBid', 'peAsk', 'peVol', 'peOi', 'peIv'];
  var N = FIELDS.length, IST = 19800, OPT = ['strike', 'ltp', 'bid', 'ask', 'vol', 'oi', 'iv'], SIDE = { ce: 3, pe: 10 };
  function ok(v) { return typeof v === 'number' && isFinite(v) && v > 0; }
  /* The strikes for a session: the ATM strike nearest the price, then the call `steps` strikes lower and the put `steps`
     strikes higher (both in the money), stopping at the ends of the listed strikes. */
  function itmStrikes(strikes, price, steps) {
    var ks = (strikes || []).slice().sort(function (a, b) { return a - b; });
    if (!ks.length || !(price > 0)) return null;
    var i = 0;
    ks.forEach(function (k, j) { if (Math.abs(k - price) < Math.abs(ks[i] - price)) i = j; });
    var n = Math.max(0, Math.round(steps || 0));
    return { atm: ks[i], ce: ks[Math.max(0, i - n)], pe: ks[Math.min(ks.length - 1, i + n)] };
  }
  function Recorder(u) { this.u = u; this.last = null; this.prevRow = null; this.pending = []; }
  Recorder.prototype.second = function (sec, s) {
    var same = !!this.last && this.last[0] === sec, prev = same ? this.prevRow : this.last, row = [sec];
    row[1] = ok(s.spot) ? s.spot : prev ? prev[1] : NaN;
    row[2] = ok(s.fut) ? s.fut : prev ? prev[2] : NaN;
    Object.keys(SIDE).forEach(function (side) {
      var o = s[side] || {}, at = SIDE[side], strike = ok(o.strike) ? o.strike : prev ? prev[at] : NaN, fresh = !prev || prev[at] !== strike;
      OPT.forEach(function (f, j) { row[at + j] = j === 0 ? strike : ok(o[f]) ? o[f] : fresh ? NaN : prev[at + j]; });
    });
    if (same) {   // the same second again: newer values replace it, and it is queued again if it was already saved
      for (var k = 0; k < N; k++) this.last[k] = row[k];
      if (this.pending.indexOf(this.last) < 0) this.pending.push(this.last);
    } else { this.prevRow = this.last; this.last = row; this.pending.push(row); }
    return this.last;
  };
  Recorder.prototype.drain = function () { var p = this.pending; this.pending = []; return p.map(function (r) { return r.slice(); }); };
  function pad(n, w) { n = String(n); while (n.length < w) n = '0' + n; return n; }
  function dayOf(sec) { var d = new Date((sec + IST) * 1000); return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1, 2) + '-' + pad(d.getUTCDate(), 2); }
  function chunkKey(u, sec) { return u + ':' + dayOf(sec) + ':' + pad(Math.floor(((sec + IST) % 86400) / 600), 3); }
  function pack(rows) { var a = new Float64Array(rows.length * N); rows.forEach(function (r, i) { for (var j = 0; j < N; j++) a[i * N + j] = r[j]; }); return a; }
  /* w: the saved row width. 4.0 saved 16 fields with one strike for both sides; those become today's 17-field rows. */
  function unpack(a, w) {
    var out = [];
    w = w || N;
    if (!a) return out;
    for (var i = 0; i + w <= a.length; i += w) {
      var r = Array.prototype.slice.call(a, i, i + w);
      if (w === 16) r.splice(10, 0, r[3]);
      out.push(r);
    }
    return out;
  }
  function merge(old, add) {   // by second; the newer row wins
    var by = {};
    old.concat(add).forEach(function (r) { by[r[0]] = r; });
    return Object.keys(by).map(Number).sort(function (x, y) { return x - y; }).map(function (k) { return by[k]; });
  }
  function num(v) { return v == null || v !== v ? '' : String(+(+v).toFixed(4)); }
  function toCsv(rows) {
    var lines = ['date,time,spot,future,ce_strike,ce_ltp,ce_bid,ce_ask,ce_volume,ce_oi,ce_iv,pe_strike,pe_ltp,pe_bid,pe_ask,pe_volume,pe_oi,pe_iv'];
    rows.forEach(function (r) {
      var d = new Date((r[0] + IST) * 1000);
      lines.push(dayOf(r[0]) + ',' + pad(d.getUTCHours(), 2) + ':' + pad(d.getUTCMinutes(), 2) + ':' + pad(d.getUTCSeconds(), 2) + ',' + r.slice(1).map(num).join(','));
    });
    return lines.join('\n');
  }
  /* Pine: request.security("REC:BANKNIFTY_CE", …) reads the recorded call; series: CE, PE (price, volume), CEIV, PEIV,
     CEOI, PEOI, SPOT, FUT. */
  var SERIES = { CE: [4, 7], PE: [11, 14], CEIV: [9], PEIV: [16], CEOI: [8], PEOI: [15], SPOT: [1], FUT: [2] };
  function parseSym(sym) {
    var m = /^REC:([A-Z]+)_([A-Z]+)$/.exec(String(sym || '').toUpperCase());
    if (!m || !SERIES[m[2]] || !UNDERLYINGS.some(function (x) { return x.u === m[1]; })) return null;
    return { u: m[1], s: m[2] };
  }
  /* The recorded seconds as bars at the chart's own bar times: each second goes to the chart bar it falls in. */
  function bars(rows, series, times) {
    var f = SERIES[series], out = [], cur = null, j = 0, prevVol = null, prevStrike = null;
    if (!f || !times || !times.length) return out;
    rows.forEach(function (r) {
      var v = r[f[0]], vol = f[1] != null ? r[f[1]] : null, strike = f[1] != null ? r[f[1] === 7 ? 3 : 10] : null;
      if (strike !== prevStrike) { prevVol = null; prevStrike = strike; }   // a new strike's day volume is a different count
      var dv = vol != null && vol === vol && prevVol != null && vol >= prevVol ? vol - prevVol : 0;
      if (vol != null && vol === vol) prevVol = vol;
      if (!(v === v) || r[0] < times[0]) return;
      while (j + 1 < times.length && times[j + 1] <= r[0]) j++;
      if (!cur || cur.time !== times[j]) { cur = { time: times[j], open: v, high: v, low: v, close: v, volume: 0 }; out.push(cur); }
      if (v > cur.high) cur.high = v; if (v < cur.low) cur.low = v;
      cur.close = v; cur.volume += dv;
    });
    return out;
  }

  /* ---- the strike band: the ATM strike and n strikes each side (calls and puts), sampled every few seconds, for the
     option-side mood inputs (band OI, PCR, straddle, spreads). The ATM strike follows the price. A row: [time, spot,
     future, ATM strike, then for each strike from the lowest: strike, CE ltp, bid, ask, OI, volume, PE ltp, bid, ask,
     OI, volume]. Saved in half-hour chunks under band:<underlying>:<day>:<n>. */
  var BAND_N = 5, SLOT = ['strike', 'ce_ltp', 'ce_bid', 'ce_ask', 'ce_oi', 'ce_volume', 'pe_ltp', 'pe_bid', 'pe_ask', 'pe_oi', 'pe_volume'], SW = SLOT.length;
  function bandWidth(n) { return 4 + (2 * n + 1) * SW; }
  function bandStrikes(strikes, price, n) {
    var ks = (strikes || []).slice().sort(function (a, b) { return a - b; });
    if (!ks.length || !(price > 0)) return null;
    var i = 0, out = [];
    ks.forEach(function (k, j) { if (Math.abs(k - price) < Math.abs(ks[i] - price)) i = j; });
    for (var j = i - n; j <= i + n; j++) out.push(j >= 0 && j < ks.length ? ks[j] : null);
    return { atm: ks[i], ks: out };
  }
  function bandRow(sec, s, n) {
    var row = [sec, ok(s.spot) ? s.spot : NaN, ok(s.fut) ? s.fut : NaN, ok(s.atm) ? s.atm : NaN], slots = s.slots || [];
    for (var j = 0; j < 2 * n + 1; j++) {
      var sl = slots[j] || {};
      row.push(ok(sl.strike) ? sl.strike : NaN);
      [sl.ce, sl.pe].forEach(function (o) {
        o = o || {};
        var bid = ok(o.bid) ? o.bid : NaN, ask = ok(o.ask) ? o.ask : NaN;
        if (bid > ask) { bid = NaN; ask = NaN; }   // a crossed quote is a bad read
        row.push(ok(o.ltp) ? o.ltp : NaN, bid, ask, ok(o.oi) ? o.oi : NaN, ok(o.vol) ? o.vol : NaN);
      });
    }
    return row;
  }
  function mid(r, at) { return r[at + 1] === r[at + 1] && r[at + 2] === r[at + 2] ? (r[at + 1] + r[at + 2]) / 2 : r[at]; }
  function round(v, d) { return v === v && v != null ? +v.toFixed(d) : null; }
  function bandSummary(r, n) {
    var c = 4 + n * SW, ce = mid(r, c + 1), pe = mid(r, c + 6), ceOi = 0, peOi = 0, sp = [], by = {};
    for (var j = 0; j < 2 * n + 1; j++) {
      var o = 4 + j * SW; if (r[o + 4] === r[o + 4]) ceOi += r[o + 4]; if (r[o + 9] === r[o + 9]) peOi += r[o + 9];
      if (r[o] === r[o] && r[o + 4] === r[o + 4] && r[o + 9] === r[o + 9]) by[r[o]] = [r[o + 4], r[o + 9]];   // each strike's OI, to compare like with like later
    }
    [c + 1, c + 6].forEach(function (at) { if (r[at + 1] === r[at + 1] && r[at + 2] === r[at + 2]) sp.push((r[at + 2] - r[at + 1]) / ((r[at + 1] + r[at + 2]) / 2) * 100); });
    return { t: r[0], spot: round(r[1], 2), fut: round(r[2], 2), atm: round(r[3], 2), ce: round(ce, 2), pe: round(pe, 2), straddle: round(ce + pe, 2),
      oi: by, ceOi: ceOi, peOi: peOi, pcr: ceOi > 0 ? round(peOi / ceOi, 3) : null, spreadPct: sp.length ? round(sp.reduce(function (a, b) { return a + b; }, 0) / sp.length, 3) : null };
  }
  function hhmm(sec) { var d = new Date((sec + IST) * 1000); return pad(d.getUTCHours(), 2) + ':' + pad(d.getUTCMinutes(), 2); }
  function bandMinutes(rows, n) {
    var by = {}, keys = [];
    rows.forEach(function (r) { var m = Math.floor(r[0] / 60); if (!by[m]) keys.push(m); by[m] = r; });
    return keys.sort(function (a, b) { return a - b; }).map(function (m) { var s = bandSummary(by[m], n); s.time = hhmm(by[m][0]); s.day = dayOf(by[m][0]); return s; });
  }
  function bandChunkKey(u, sec) { return 'band:' + u + ':' + dayOf(sec) + ':' + pad(Math.floor(((sec + IST) % 86400) / 1800), 2); }
  function bandCsv(rows, n) {
    var head = ['date', 'time', 'spot', 'future', 'atm'];
    for (var j = -n; j <= n; j++) SLOT.forEach(function (f) { head.push('s' + (j > 0 ? '+' + j : j === 0 ? '0' : j) + '_' + f); });
    return [head.join(',')].concat(rows.map(function (r) {
      var d = new Date((r[0] + IST) * 1000);
      return dayOf(r[0]) + ',' + pad(d.getUTCHours(), 2) + ':' + pad(d.getUTCMinutes(), 2) + ':' + pad(d.getUTCSeconds(), 2) + ',' + r.slice(1).map(num).join(',');
    })).join('\n');
  }

  /* How complete a day's band is: rows against what the session so far should have, and every hole of 2 minutes or more
     (a late start, the app killed, the feed down), so a month of recording is not lost without anyone noticing. */
  function bandHealth(rows, every, openSec, closeSec, nowSec) {
    var end = Math.min(closeSec, nowSec), expected = Math.max(0, Math.floor((end - openSec) / every)), gaps = [], lim = Math.max(120, 4 * every);
    var ts = rows.map(function (r) { return r[0]; }).filter(function (t) { return t >= openSec && t <= closeSec; }).sort(function (a, b) { return a - b; });
    var add = function (a, b) { if (b - a >= lim) gaps.push({ from: hhmm(a), to: hhmm(b), min: Math.round((b - a) / 60) }); };
    var prev = openSec;
    ts.forEach(function (t) { add(prev, t); prev = t; });
    add(prev, end);
    var cov = expected ? Math.min(100, Math.round(ts.length / expected * 100)) : 0, longest = gaps.reduce(function (m, g) { return Math.max(m, g.min); }, 0);
    return { rows: ts.length, expected: expected, coverage: cov, gaps: gaps, first: ts.length ? hhmm(ts[0]) : null, last: ts.length ? hhmm(ts[ts.length - 1]) : null,
      text: cov + '% of the session so far (' + ts.length + ' of ' + expected + ' samples)' + (gaps.length ? ', ' + gaps.length + ' gap' + (gaps.length > 1 ? 's' : '') + ', longest ' + longest + ' min' : ', no gaps') };
  }

  return { BAND_N: BAND_N, bandHealth: bandHealth, bandWidth: bandWidth, bandStrikes: bandStrikes, bandRow: bandRow, bandSummary: bandSummary, bandMinutes: bandMinutes,
    bandChunkKey: bandChunkKey, bandCsv: bandCsv, UNDERLYINGS: UNDERLYINGS, FIELDS: FIELDS, itmStrikes: itmStrikes, Recorder: Recorder, dayOf: dayOf, chunkKey: chunkKey, pack: pack, unpack: unpack,
    merge: merge, toCsv: toCsv, parseSym: parseSym, bars: bars };
}));
