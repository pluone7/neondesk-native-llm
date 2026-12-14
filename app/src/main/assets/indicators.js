/* ChartDesk indicators: ports of the user's Pine v6 scripts.
   - twoInOneOverlay / pctPane: "BankNifty 2-in-1 Suite" (ORB, SD bands, TWAP, VWAP; % comparability pane)
   - apexLevels: "Apex Institutional: Supertrend + CPR + ORB + SD Master" (CPR, PDH/PDL, VWAP bands, ORB)
   - apexSignals: "Apex Institutional: High-Win-Rate Indian Market Master" signal engine, with the indicator's
     breadth filter. The pasted scripts were cut off; trade management after a signal is reconstructed. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'));
  else root.IND = factory(root.CD);
})(typeof self !== 'undefined' ? self : this, function (CD) {
  'use strict';
  function na(x) { return x === null || x === undefined || (typeof x === 'number' && isNaN(x)); }
  function nz(x, d) { return na(x) ? (d === undefined ? 0 : d) : x; }
  function fill(n) { var a = new Array(n); for (var i = 0; i < n; i++) a[i] = null; return a; }

  /* ---------- Pine built-ins (reference implementations from the Pine manual) ---------- */
  function sma(src, len) {
    var out = fill(src.length);
    for (var i = len - 1; i < src.length; i++) {
      var s = 0, ok = true;
      for (var j = i - len + 1; j <= i; j++) { if (na(src[j])) { ok = false; break; } s += src[j]; }
      if (ok) out[i] = s / len;
    }
    return out;
  }
  function seeded(src, len, alpha) {  // sum := na(sum[1]) ? sma(src, len) : alpha * src + (1 - alpha) * nz(sum[1])
    var base = sma(src, len), out = fill(src.length), prev = null;
    for (var i = 0; i < src.length; i++) {
      prev = prev === null ? base[i] : (na(src[i]) ? null : alpha * src[i] + (1 - alpha) * prev);
      out[i] = prev;
    }
    return out;
  }
  function ema(src, len) { return seeded(src, len, 2 / (len + 1)); }
  function rma(src, len) { return seeded(src, len, 1 / len); }
  function stdev(src, len) {
    var avg = sma(src, len), out = fill(src.length);
    for (var i = 0; i < src.length; i++) {
      if (na(avg[i])) continue;
      var s = 0;
      for (var j = i - len + 1; j <= i; j++) { var d = src[j] - avg[i]; s += d * d; }
      out[i] = Math.sqrt(s / len);
    }
    return out;
  }
  function atr(b, len) {
    return rma(b.map(function (x, i) {
      return i === 0 ? x.high - x.low : Math.max(x.high - x.low, Math.abs(x.high - b[i - 1].close), Math.abs(x.low - b[i - 1].close));
    }), len);
  }
  function rsi(src, len) {
    var up = src.map(function (x, i) { return i === 0 ? null : Math.max(x - src[i - 1], 0); });
    var dn = src.map(function (x, i) { return i === 0 ? null : Math.max(src[i - 1] - x, 0); });
    var u = rma(up, len), d = rma(dn, len);
    return u.map(function (uu, i) { var dd = d[i]; return na(uu) || na(dd) ? null : dd === 0 ? 100 : uu === 0 ? 0 : 100 - 100 / (1 + uu / dd); });
  }
  function supertrend(b, factor, period) {
    var a = atr(b, period), n = b.length, st = fill(n), dir = new Array(n), lowerPrev = null, upperPrev = null, stPrev = null;
    for (var i = 0; i < n; i++) {
      var src = (b[i].high + b[i].low) / 2, pc = i > 0 ? b[i - 1].close : null;
      var lower = na(a[i]) ? null : src - factor * a[i], upper = na(a[i]) ? null : src + factor * a[i];
      var pl = nz(lowerPrev), pu = nz(upperPrev);
      lower = (!na(lower) && lower > pl) || (!na(pc) && pc < pl) ? lower : pl;
      upper = (!na(upper) && upper < pu) || (!na(pc) && pc > pu) ? upper : pu;
      var d;
      if (i === 0 || na(a[i - 1])) d = 1;
      else if (stPrev !== null && stPrev === pu) d = b[i].close > upper ? -1 : 1;
      else d = b[i].close < lower ? 1 : -1;
      var s = d === -1 ? lower : upper;
      st[i] = na(a[i]) ? null : s; dir[i] = d;
      lowerPrev = lower; upperPrev = upper; stPrev = s;
    }
    return { st: st, dir: dir, atr: a };
  }
  function crossover(a, b, i) { return i > 0 && !na(a[i]) && !na(b[i]) && !na(a[i - 1]) && !na(b[i - 1]) && a[i] > b[i] && a[i - 1] <= b[i - 1]; }
  function crossunder(a, b, i) { return i > 0 && !na(a[i]) && !na(b[i]) && !na(a[i - 1]) && !na(b[i - 1]) && a[i] < b[i] && a[i - 1] >= b[i - 1]; }

  /* ---------- IST time helpers ---------- */
  function dayIndex(sec) { return Math.floor((sec + 19800) / 86400); }
  function weekIndex(sec) { return Math.floor((dayIndex(sec) + 3) / 7); }   // weeks start on Monday
  function minuteOfDay(sec) { return Math.floor(((sec + 19800) % 86400) / 60); }
  function istMonth(sec) { return new Date((sec + 19800) * 1000).getUTCMonth() + 1; }
  function inWin(sec, w) { var m = minuteOfDay(sec); return m >= w[0] && m < w[1]; }
  function hlc3(x) { return (x.high + x.low + x.close) / 3; }
  function dayHLC(m1) {
    var d = {};
    m1.forEach(function (c) {
      var k = dayIndex(c.time), r = d[k];
      if (!r) d[k] = { h: c.high, l: c.low, c: c.close };
      else { r.h = Math.max(r.h, c.high); r.l = Math.min(r.l, c.low); r.c = c.close; }
    });
    return d;
  }
  function prevDayOf(days, k) {   // the latest earlier trading day present in the data
    var best = null;
    Object.keys(days).forEach(function (x) { x = +x; if (x < k && (best === null || x > best)) best = x; });
    return best === null ? null : days[best];
  }
  function effVolumes(b, volBy, tick) {
    return b.map(function (x) {
      var v = x.volume > 0 ? x.volume : nz(volBy && volBy[x.time]);
      return v > 0 ? v : Math.max(x.high - x.low, tick) / tick;
    });
  }

  /* ---------- BankNifty 2-in-1 Suite: overlay ---------- */
  function twoInOneOverlay(b, m1, exch, opt) {
    var n = b.length, tf = opt.tfSec || 60, tick = opt.tick || 0.05, mults = opt.mults || { 1: 1, 2: 2, 3: 3 };
    var firsts = {};
    m1.forEach(function (c) { var k = dayIndex(c.time); (firsts[k] = firsts[k] || []).push(c); });
    var orb = {};
    Object.keys(firsts).forEach(function (k) {
      var day = firsts[k], f = day[0], bucket = CD.bucketStart(f.time * 1000, 5, exch), h = -Infinity, l = Infinity;
      day.forEach(function (c) { if (c.time >= bucket && c.time < bucket + 300) { h = Math.max(h, c.high); l = Math.min(l, c.low); } });
      orb[k] = { t1: f.time, h1: f.high, l1: f.low, t5: bucket, h5: h, l5: l };
    });
    var sd20 = stdev(b.map(function (x) { return x.close; }), 20);
    var o = { o1h: fill(n), o1l: fill(n), o1m: fill(n), o5h: fill(n), o5l: fill(n), o5m: fill(n), sd: {},
      twapD: fill(n), twapW: fill(n), vwapD: fill(n), vwapW: fill(n) };
    [1, 2, 3].forEach(function (k) { o.sd[k] = { up: fill(n), dn: fill(n) }; });
    var tw = { d: [0, 0], w: [0, 0] }, vw = { d: [0, 0], w: [0, 0] };
    for (var i = 0; i < n; i++) {
      var x = b[i], k = dayIndex(x.time), r = orb[k];
      if (r && x.time + tf >= r.t1 + 60) { o.o1h[i] = r.h1; o.o1l[i] = r.l1; o.o1m[i] = (r.h1 + r.l1) / 2; }
      if (r && isFinite(r.h5) && x.time + tf >= r.t5 + 300) { o.o5h[i] = r.h5; o.o5l[i] = r.l5; o.o5m[i] = (r.h5 + r.l5) / 2; }
      var bh = opt.sdBase === '1m' ? o.o1h[i] : o.o5h[i], bl = opt.sdBase === '1m' ? o.o1l[i] : o.o5l[i];
      var unit = opt.sdMethod === 'stdev' ? sd20[i] : (na(bh) || na(bl) ? null : Math.max(bh - bl, tick));
      if (!na(bh) && !na(unit)) [1, 2, 3].forEach(function (m) { o.sd[m].up[i] = bh + mults[m] * unit; o.sd[m].dn[i] = bl - mults[m] * unit; });
      var newDay = i === 0 || dayIndex(b[i - 1].time) !== k, newWeek = i === 0 || weekIndex(b[i - 1].time) !== weekIndex(x.time);
      var src = hlc3(x), v = x.volume > 0 ? x.volume : nz(opt.volBy && opt.volBy[x.time]);
      [['d', newDay], ['w', newWeek]].forEach(function (p) {
        var t = tw[p[0]], q = vw[p[0]];
        if (p[1] || t[1] === 0) { t[0] = src; t[1] = 1; } else { t[0] += src; t[1] += 1; }
        if (p[1]) { q[0] = src * v; q[1] = v; } else { q[0] += src * v; q[1] += v; }
        o['twap' + p[0].toUpperCase()][i] = t[0] / t[1];
        o['vwap' + p[0].toUpperCase()][i] = q[1] > 0 ? q[0] / q[1] : null;
      });
    }
    return o;
  }

  /* ---------- BankNifty 2-in-1 Suite: % comparability pane ---------- */
  function pctPane(times, roles, opt) {
    var n = times.length, out = {};
    function series(bars) {
      var raw = fill(n), closes = fill(n), anchors = fill(n);
      if (!bars || !bars.length) return { raw: raw, closes: closes, anchors: anchors };
      var j = -1, dayOpen = {}, prevClose = {}, lastClose = null, lastDay = null;
      bars.forEach(function (c) {
        var k = dayIndex(c.time);
        if (k !== lastDay) { dayOpen[k] = c.open; prevClose[k] = lastClose !== null ? lastClose : c.open; lastDay = k; }
        lastClose = c.close;
      });
      for (var i = 0; i < n; i++) {
        while (j + 1 < bars.length && bars[j + 1].time <= times[i]) j++;
        if (j < 0) continue;
        var k = dayIndex(bars[j].time), anchor = opt.anchor === 'prev' ? prevClose[k] : dayOpen[k];
        closes[i] = bars[j].close; anchors[i] = anchor;
        raw[i] = anchor ? (bars[j].close - anchor) / anchor * 100 : null;
      }
      return { raw: raw, closes: closes, anchors: anchors };
    }
    function scale(raw, mult) {
      if (opt.scale === 'z') {
        var mean = sma(raw, 20), sd = stdev(raw, 20);
        return raw.map(function (v, i) { return na(sd[i]) || sd[i] === 0 ? null : (v - mean[i]) / sd[i] * 10; });
      }
      return raw.map(function (v) { return na(v) ? null : opt.scale === 'lev' ? v * mult : v; });
    }
    var s = {};
    ['spot', 'fut', 'ce', 'pe'].forEach(function (r) { s[r] = series(roles[r]); });
    var lev = opt.lev || 30;
    out.spot = scale(s.spot.raw, lev); out.fut = scale(s.fut.raw, lev); out.ce = scale(s.ce.raw, 1); out.pe = scale(s.pe.raw, 1);
    var inv = s.pe.raw.map(function (v, i) {
      if (opt.inv === 'recip') { var c = s.pe.closes[i], a = s.pe.anchors[i]; return c && a ? (1 / c - 1 / a) / (1 / a) * 100 : null; }
      return na(v) ? null : -v;
    });
    var comb = s.ce.closes.map(function (c, i) {
      var p = s.pe.closes[i], ca = s.ce.anchors[i], pa = s.pe.anchors[i];
      return na(c) || na(p) || na(ca) || na(pa) || ca + pa === 0 ? null : (c + p - ca - pa) / (ca + pa) * 100;
    });
    out.invPe = scale(inv, 1); out.comb = scale(comb, 1); out.sell = scale(comb.map(function (v) { return na(v) ? null : -v; }), 1);
    return out;
  }

  /* ---------- Apex indicator: CPR, PDH/PDL, session VWAP ±σ, 15-minute ORB ---------- */
  function apexLevels(b, m1, exch, opt) {
    var n = b.length, days = dayHLC(m1), ev = effVolumes(b, opt.volBy, opt.tick || 0.05);
    var orbWin = exch === 'MCX' ? [540, 570] : [555, 570], sd1 = opt.sdMult1 || 1, sd2 = opt.sdMult2 || 2;
    var L = {}; ['p', 'tc', 'bc', 'r1', 's1', 'pdh', 'pdl', 'vwap', 'vUp1', 'vDn1', 'vUp2', 'vDn2', 'orbH', 'orbL', 'orbM', 'orbSdUp1', 'orbSdDn1', 'orbSdUp2', 'orbSdDn2'].forEach(function (k) { L[k] = fill(n); });
    var cum = 0, vwap = 0, m2 = 0, oh = null, ol = null, sum = 0, sumSq = 0, cnt = 0, std = null, ready = false;
    for (var i = 0; i < n; i++) {
      var x = b[i], k = dayIndex(x.time), pd = prevDayOf(days, k), h = hlc3(x);
      if (pd) {
        var piv = (pd.h + pd.l + pd.c) / 3, bc = (pd.h + pd.l) / 2, tc = 2 * piv - bc;
        L.p[i] = piv; L.tc[i] = Math.max(tc, bc); L.bc[i] = Math.min(tc, bc); L.r1[i] = 2 * piv - pd.l; L.s1[i] = 2 * piv - pd.h; L.pdh[i] = pd.h; L.pdl[i] = pd.l;
      }
      if (i === 0 || dayIndex(b[i - 1].time) !== k) {
        cum = ev[i]; vwap = h; m2 = 0; oh = null; ol = null; sum = 0; sumSq = 0; cnt = 0; std = null; ready = false;
      } else {
        var nv = cum + ev[i], dv = h - vwap;
        vwap = nv > 0 ? vwap + ev[i] / nv * dv : h; m2 += ev[i] * dv * (h - vwap); cum = nv;
      }
      if (inWin(x.time, orbWin)) {
        oh = oh === null ? x.high : Math.max(oh, x.high); ol = ol === null ? x.low : Math.min(ol, x.low);
        sum += h; sumSq += h * h; cnt++; ready = false;
      } else if (!ready && cnt > 0 && oh !== null) {
        var mean = sum / cnt, sd = Math.sqrt(Math.max(0, sumSq / cnt - mean * mean));
        std = sd > 0 ? sd : (oh - ol) * 0.35; ready = true;
      }
      var vs = cum > 0 ? Math.sqrt(Math.max(0, m2 / cum)) : 0;
      L.vwap[i] = vwap; L.vUp1[i] = vwap + vs * sd1; L.vDn1[i] = vwap - vs * sd1; L.vUp2[i] = vwap + vs * sd2; L.vDn2[i] = vwap - vs * sd2;
      if (oh !== null) { L.orbH[i] = oh; L.orbL[i] = ol; L.orbM[i] = (oh + ol) / 2; }
      if (ready) { L.orbSdUp1[i] = oh + std * sd1; L.orbSdDn1[i] = ol - std * sd1; L.orbSdUp2[i] = oh + std * sd2; L.orbSdDn2[i] = ol - std * sd2; }
    }
    return L;
  }

  /* ---------- Apex strategy: signal engine ---------- */
  var MODES = { Sniper: { rvol: 0.95, clv: 0.58, score: 75 }, Balanced: { rvol: 0.75, clv: 0.50, score: 65 }, Scalper: { rvol: 0.50, clv: 0.42, score: 50 } };
  var RISK = { NIFTY: [1.40, 1.00, 2.60], BANKNIFTY: [1.55, 1.10, 3.00], BULLION: [1.35, 1.00, 2.80] };   // SL, TP1, TP2 in ATRs
  function profileFor(name, exch) {
    var u = String(name || '').toUpperCase();
    if (/GOLD|SILVER/.test(u)) return 'BULLION';
    if (/CRUDE|NATURALGAS|NATGAS|COPPER|ZINC|ALUMIN/.test(u)) return 'ENERGY';
    if (exch === 'MCX') return 'BULLION';
    if (/SENSEX|BANKEX/.test(u)) return 'BSE_INDEX';
    if (/BANK/.test(u)) return 'BANKNIFTY';
    if (/FINNIFTY|MIDCP|MIDCAP/.test(u)) return 'FIN_MID';
    if (/NIFTY/.test(u)) return 'NIFTY';
    return 'STOCK';
  }
  function sessions(exch, sec) {
    if (exch === 'MCX') {
      var m = istMonth(sec), winter = m >= 11 || m <= 2;
      return { orb: [540, 560], trade: winter ? [545, 1400] : [545, 1375], sq: winter ? [1415, 1435] : [1390, 1410] };
    }
    return { orb: [555, 570], trade: [555, 900], sq: [915, 930] };
  }
  function stepTrade(t, x, lockBe) {
    if (t.done) return;
    var long = t.side === 'long';
    if (long ? x.low <= t.sl : x.high >= t.sl) {
      var kind = t.tp1Hit && t.sl === t.entry ? 'BE' : 'SL';
      t.events.push({ time: x.time, kind: kind }); t.done = kind; return;
    }
    if (!t.tp1Hit && (long ? x.high >= t.tp1 : x.low <= t.tp1)) { t.tp1Hit = true; t.events.push({ time: x.time, kind: 'TP1' }); if (lockBe) t.sl = t.entry; }
    if (long ? x.high >= t.tp2 : x.low <= t.tp2) { t.events.push({ time: x.time, kind: 'TP2' }); t.done = 'TP2'; }
  }
  function apexSignals(b, exch, opt) {
    var n = b.length, md = MODES[opt.mode] || MODES.Balanced, scalp = opt.mode === 'Scalper';
    var stFactor = opt.mode === 'Sniper' ? 2.5 : scalp ? Math.max(1.3, 1.8) : 2.2;
    var risk = RISK[opt.profile] || [1.45, 1.05, 2.80], lockBe = opt.lockBe !== false, waitTp1 = opt.waitTp1 !== false;
    var ev = effVolumes(b, opt.volBy, opt.tick || 0.05), close = b.map(function (x) { return x.close; });
    var fast = atr(b, 14), slow = sma(fast, 40), atrVal = fast.map(function (f, i) { return na(slow[i]) ? f : f * 0.75 + slow[i] * 0.25; });
    var st = supertrend(b, stFactor, 10), emaF = ema(close, 9), emaS = ema(close, 21), rsiV = rsi(close, 14);
    var days = dayHLC(b), pdH = fill(n), pdL = fill(n), vwap = fill(n), vStd = fill(n), orbH = fill(n), orbL = fill(n);
    var orbReadyA = [], inOrbA = [], inTradeA = [], inSqA = [], newDayA = [], barsTodayA = [], cumA = [], cvd = fill(n), delta = fill(n);
    var cum = 0, vw = 0, m2 = 0, bt = 0, oh = null, ol = null, ready = false, cv = 0;
    for (var i = 0; i < n; i++) {
      var x = b[i], k = dayIndex(x.time), s = sessions(exch, x.time), h = hlc3(x), nd = i === 0 || dayIndex(b[i - 1].time) !== k, pd = prevDayOf(days, k);
      if (pd) { pdH[i] = pd.h; pdL[i] = pd.l; }
      if (nd) { bt = 1; cum = ev[i]; vw = h; m2 = 0; oh = null; ol = null; ready = false; }
      else { bt++; var nv = cum + ev[i], dv = h - vw; vw = nv > 0 ? vw + ev[i] / nv * dv : h; m2 += ev[i] * dv * (h - vw); cum = nv; }
      var inOrb = inWin(x.time, s.orb);
      if (inOrb) { oh = oh === null ? x.high : Math.max(oh, x.high); ol = ol === null ? x.low : Math.min(ol, x.low); ready = false; }
      else if (!ready && oh !== null && ol !== null) ready = true;
      var range = x.high - x.low, clvB = range > 0 ? (x.close - x.low) / range : 0.5, body = range > 0 ? ((x.close - x.open) / range + 1) * 0.5 : 0.5;
      delta[i] = ev[i] * (2 * (clvB * 0.6 + body * 0.4) - 1);
      cv = nd ? delta[i] : cv + delta[i]; cvd[i] = cv;
      vwap[i] = vw; vStd[i] = cum > 0 ? Math.sqrt(Math.max(0, m2 / cum)) : 0; orbH[i] = oh; orbL[i] = ol;
      orbReadyA[i] = ready; inOrbA[i] = inOrb; inTradeA[i] = inWin(x.time, s.trade); inSqA[i] = inWin(x.time, s.sq); newDayA[i] = nd; barsTodayA[i] = bt; cumA[i] = cum;
    }
    var cvdEma = ema(cvd, 14), volSma = sma(ev, 14);
    var lastBrkL = null, lastBrkS = null, trades = [], active = null, daily = 0, lastSig = -1e9, lastDayStart = 0;
    for (i = 0; i < n; i++) {
      x = b[i];
      if (newDayA[i]) { daily = 0; lastDayStart = x.time; }
      var dir = st.dir[i], prevDir = i > 0 ? nz(st.dir[i - 1], dir) : dir, bull = dir < 0, bear = dir > 0;
      var range2 = x.high - x.low, clvBull = range2 > 0 ? (x.close - x.low) / range2 : 0.5, clvBear = range2 > 0 ? (x.high - x.close) / range2 : 0.5;
      var sess = barsTodayA[i] > 0 ? cumA[i] / barsTodayA[i] : volSma[i], baseVol = na(volSma[i]) ? null : volSma[i] * 0.65 + sess * 0.35;
      var rvol = !na(baseVol) && baseVol > 0 ? ev[i] / baseVol : 1;
      var r = rsiV[i], bullCandle = x.close > x.open && clvBull >= md.clv && range2 <= atrVal[i] * 2.4;
      var bearCandle = x.close < x.open && clvBear >= md.clv && range2 <= atrVal[i] * 2.4;
      var bullFlow = (delta[i] > 0 || (!na(cvdEma[i]) && cvd[i] > cvdEma[i])) && rvol >= md.rvol && !na(r) && r >= 51 && r <= 78;
      var bearFlow = (delta[i] < 0 || (!na(cvdEma[i]) && cvd[i] < cvdEma[i])) && rvol >= md.rvol && !na(r) && r <= 49 && r >= 22;
      var aboveV = x.close > vwap[i], belowV = x.close < vwap[i], fUp = !na(emaF[i]) && !na(emaS[i]) && emaF[i] >= emaS[i], fDn = !na(emaF[i]) && !na(emaS[i]) && emaF[i] <= emaS[i];
      var bullScore = (bull ? 25 : 0) + (aboveV ? 20 : 0) + (fUp ? 15 : 0) + (bullCandle ? 15 : 0) + (bullFlow ? 15 : 0) + (rvol >= 1.05 ? 10 : 0);
      var bearScore = (bear ? 25 : 0) + (belowV ? 20 : 0) + (fDn ? 15 : 0) + (bearCandle ? 15 : 0) + (bearFlow ? 15 : 0) + (rvol >= 1.05 ? 10 : 0);
      var brkL = (bull && prevDir > 0) || crossover(close, orbH, i) || crossover(close, pdH, i) || (crossover(close, vwap, i) && bull);
      var brkS = (bear && prevDir < 0) || crossunder(close, orbL, i) || crossunder(close, pdL, i) || (crossunder(close, vwap, i) && bear);
      if (brkL) lastBrkL = i;
      if (brkS) lastBrkS = i;
      var sinceL = lastBrkL === null ? null : i - lastBrkL, sinceS = lastBrkS === null ? null : i - lastBrkS;
      var freshL = sinceL !== null && sinceL <= 1 && sinceL < barsTodayA[i], freshS = sinceS !== null && sinceS <= 1 && sinceS < barsTodayA[i];
      var notOrb = !inOrbA[i], gate = md.score, ph = i > 0 ? b[i - 1].high : x.high, pl = i > 0 ? b[i - 1].low : x.low;
      var brkLong = notOrb && freshL && bull && aboveV && bullCandle && bullFlow && bullScore >= gate;
      var brkShrt = notOrb && freshS && bear && belowV && bearCandle && bearFlow && bearScore >= gate;
      var dip = x.low <= emaF[i] || x.low <= vwap[i] || (orbReadyA[i] && x.low <= orbH[i] * 1.0015 && x.close > orbH[i]);
      var rip = x.high >= emaF[i] || x.high >= vwap[i] || (orbReadyA[i] && x.high >= orbL[i] * 0.9985 && x.close < orbL[i]);
      var resB = (x.close > ph || crossover(close, emaF, i)) && x.close > emaF[i], resS = (x.close < pl || crossunder(close, emaF, i)) && x.close < emaF[i];
      var pullLong = opt.pull !== false && notOrb && bull && aboveV && fUp && dip && resB && bullCandle && bullFlow && bullScore >= gate;
      var pullShrt = opt.pull !== false && notOrb && bear && belowV && fDn && rip && resS && bearCandle && bearFlow && bearScore >= gate;
      var up2 = vwap[i] + vStd[i] * 2, dn2 = vwap[i] - vStd[i] * 2;
      var revShrt = opt.rev !== false && notOrb && vStd[i] > 0 && x.high >= up2 && x.high >= ph && x.close < ph && x.close < up2 && bearCandle && delta[i] < 0;
      var revLong = opt.rev !== false && notOrb && vStd[i] > 0 && x.low <= dn2 && x.low <= pl && x.close > pl && x.close > dn2 && bullCandle && delta[i] > 0;
      var rawLong = brkLong || pullLong || revLong, rawShort = brkShrt || pullShrt || revShrt;

      if (active && !active.done && active.index < i) stepTrade(active, x, lockBe);
      if (active && !active.done && (inSqA[i] || (i + 1 < n && newDayA[i + 1]))) { active.events.push({ time: x.time, kind: 'EOD' }); active.done = 'EOD'; }
      if (active && active.done) active = null;
      var bs = opt.useBreadth && opt.breadthBy ? nz(opt.breadthBy[x.time]) : 0;
      var longOk = rawLong && (!opt.useBreadth || (scalp ? bs >= -2 : bs >= 0));
      var shortOk = rawShort && (!opt.useBreadth || (scalp ? bs <= 2 : bs <= 0));
      if (waitTp1 && active && !active.tp1Hit) { if (active.side === 'long') longOk = false; else shortOk = false; }
      if (longOk && shortOk) { if (bullScore >= bearScore) shortOk = false; else longOk = false; }
      var canSig = inTradeA[i] && (!opt.limitDaily || daily < opt.maxDaily) && i - lastSig >= (opt.cooldown || 2);
      if (canSig && (longOk || shortOk)) {
        var side = longOk ? 'long' : 'short', a = atrVal[i], e = x.close, sgn = side === 'long' ? 1 : -1;
        if (active) {
          if (active.side !== side && opt.allowFlip === false) continue;
          active.events.push({ time: x.time, kind: active.side !== side ? 'FLIP' : 'NEW' }); active.done = active.side !== side ? 'FLIP' : 'NEW';
        }
        active = { index: i, time: x.time, side: side, entry: e, sl: e - sgn * risk[0] * a, tp1: e + sgn * risk[1] * a, tp2: e + sgn * risk[2] * a,
          setup: side === 'long' ? (brkLong ? 'BRK' : pullLong ? 'PULL' : 'REV') : (brkShrt ? 'BRK' : pullShrt ? 'PULL' : 'REV'),
          score: side === 'long' ? bullScore : bearScore, tp1Hit: false, done: null, events: [] };
        trades.push(active); daily++; lastSig = i;
      }
    }
    var closed = trades.filter(function (t) { return t.done; }), wins = closed.filter(function (t) { return t.tp1Hit; });
    var stats = { signals: trades.length, today: trades.filter(function (t) { return t.time >= lastDayStart; }).length, closed: closed.length,
      tp1: trades.filter(function (t) { return t.tp1Hit; }).length, tp2: trades.filter(function (t) { return t.done === 'TP2'; }).length,
      sl: closed.filter(function (t) { return t.done === 'SL'; }).length, winRate: closed.length ? wins.length / closed.length : null };
    return { trades: trades, active: active && !active.done ? active : null, stats: stats,
      st: { bull: st.st.map(function (v, j) { return st.dir[j] < 0 ? v : null; }), bear: st.st.map(function (v, j) { return st.dir[j] > 0 ? v : null; }) } };
  }

  /* Heavyweight breadth (Apex indicator): each leader scores +1/-1 for close vs its session VWAP and vs EMA 9. */
  function leaderFlow(b) {
    var close = b.map(function (x) { return x.close; }), e9 = ema(close, 9), out = {}, cum = 0, pv = 0;
    b.forEach(function (x, i) {
      if (i === 0 || dayIndex(b[i - 1].time) !== dayIndex(x.time)) { cum = 0; pv = 0; }
      cum += x.volume; pv += hlc3(x) * x.volume;
      var v = cum > 0 ? pv / cum : null;
      out[x.time] = (!na(v) && x.close >= v ? 1 : -1) + (!na(e9[i]) && x.close >= e9[i] ? 1 : -1);
    });
    return out;
  }

  return { ta: { sma: sma, ema: ema, rma: rma, stdev: stdev, atr: atr, rsi: rsi, supertrend: supertrend, crossover: crossover, crossunder: crossunder },
    twoInOneOverlay: twoInOneOverlay, pctPane: pctPane, apexLevels: apexLevels, apexSignals: apexSignals, stepTrade: stepTrade,
    leaderFlow: leaderFlow, profileFor: profileFor, dayIndex: dayIndex };
});
