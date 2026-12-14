/* ChartDesk Pine ta.*: every call site keeps a base state (after the previous bar) and a current state. Running the same
   bar again (a live tick) starts from the base, so nothing is counted twice. Each indicator is a pure step:
   step(state, inputs) -> [newState, value]; composite indicators chain steps. Warm-ups follow Pine's built-ins:
   EMA and RMA start from an SMA of their first values, and na inputs are skipped. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PINETA = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var NA = NaN, IST = 19800000;
  function isNa(v) { return v === null || v === undefined || (typeof v === 'number' && v !== v); }
  function W(w, v, len) { var a = w.length >= len ? w.slice(w.length - len + 1) : w.slice(); a.push(v); return a; }
  function hasNa(a) { for (var i = 0; i < a.length; i++) if (isNa(a[i])) return true; return false; }
  function sum(a) { var s = 0; for (var i = 0; i < a.length; i++) s += a[i]; return s; }
  function full(w, len) { return w.length === len && !hasNa(w); }

  var S = {};
  S.sma = function (s, x, len) { var w = W(s.w || [], x, len); return [{ w: w }, full(w, len) ? sum(w) / len : NA]; };
  S.ema = function (s, x, len, alpha) {
    var a = alpha || 2 / (len + 1), n = s.n || 0, sm = s.sum || 0, v = s.v === undefined ? NA : s.v;
    if (isNa(x)) return [s, n >= len ? v : NA];
    if (n < len) { n++; sm += x; v = n === len ? sm / len : NA; } else v = a * x + (1 - a) * v;
    return [{ n: n, sum: sm, v: v }, v];
  };
  S.rma = function (s, x, len) { return S.ema(s, x, len, 1 / len); };
  S.wma = function (s, x, len) {
    var w = W(s.w || [], x, len);
    if (!full(w, len)) return [{ w: w }, NA];
    var num = 0, den = 0;
    for (var i = 0; i < len; i++) { num += w[i] * (i + 1); den += i + 1; }
    return [{ w: w }, num / den];
  };
  S.vwma = function (s, x, vol, len) { var a = S.sma(s.a || {}, x * vol, len), b = S.sma(s.b || {}, vol, len); return [{ a: a[0], b: b[0] }, a[1] / b[1]]; };
  S.hma = function (s, x, len) {
    var a = S.wma(s.a || {}, x, Math.floor(len / 2)), b = S.wma(s.b || {}, x, len), c = S.wma(s.c || {}, 2 * a[1] - b[1], Math.floor(Math.sqrt(len)));
    return [{ a: a[0], b: b[0], c: c[0] }, c[1]];
  };
  S.alma = function (s, x, len, off, sig, fl) {
    var w = W(s.w || [], x, len);
    if (!full(w, len)) return [{ w: w }, NA];
    var m = fl ? Math.floor(off * (len - 1)) : off * (len - 1), sd = len / sig, num = 0, den = 0;
    for (var i = 0; i < len; i++) { var wt = Math.exp(-((i - m) * (i - m)) / (2 * sd * sd)); num += w[i] * wt; den += wt; }
    return [{ w: w }, num / den];
  };
  S.linreg = function (s, x, len, off) {
    var w = W(s.w || [], x, len);
    if (!full(w, len)) return [{ w: w }, NA];
    var sx = 0, sy = 0, sxy = 0, sxx = 0;
    for (var i = 0; i < len; i++) { sx += i; sy += w[i]; sxy += i * w[i]; sxx += i * i; }
    var slope = (len * sxy - sx * sy) / ((len * sxx - sx * sx) || 1), icp = (sy - slope * sx) / len;
    return [{ w: w }, icp + slope * (len - 1 - (off || 0))];
  };
  S.swma = function (s, x) { var w = W(s.w || [], x, 4); return [{ w: w }, full(w, 4) ? (w[0] + 2 * w[1] + 2 * w[2] + w[3]) / 6 : NA]; };
  function moments(w) { var m = sum(w) / w.length, v = 0, d = 0; for (var i = 0; i < w.length; i++) { v += (w[i] - m) * (w[i] - m); d += Math.abs(w[i] - m); } return { m: m, ss: v, ad: d / w.length }; }
  S.stdev = function (s, x, len, unbiased) { var w = W(s.w || [], x, len); if (!full(w, len)) return [{ w: w }, NA]; return [{ w: w }, Math.sqrt(moments(w).ss / (unbiased ? len - 1 : len))]; };
  S.variance = function (s, x, len, unbiased) { var w = W(s.w || [], x, len); if (!full(w, len)) return [{ w: w }, NA]; return [{ w: w }, moments(w).ss / (unbiased ? len - 1 : len)]; };
  S.dev = function (s, x, len) { var w = W(s.w || [], x, len); return [{ w: w }, full(w, len) ? moments(w).ad : NA]; };
  S.cci = function (s, x, len) { var w = W(s.w || [], x, len); if (!full(w, len)) return [{ w: w }, NA]; var mo = moments(w); return [{ w: w }, mo.ad === 0 ? NA : (x - mo.m) / (0.015 * mo.ad)]; };
  S.median = function (s, x, len) { var w = W(s.w || [], x, len); if (!full(w, len)) return [{ w: w }, NA]; var a = w.slice().sort(function (p, q) { return p - q; }); return [{ w: w }, len % 2 ? a[(len - 1) / 2] : (a[len / 2 - 1] + a[len / 2]) / 2]; };
  S.percentrank = function (s, x, len) { var w = W(s.w || [], x, len + 1); if (!full(w, len + 1)) return [{ w: w }, NA]; var c = 0; for (var i = 0; i < len; i++) if (w[i] <= x) c++; return [{ w: w }, 100 * c / len]; };
  S.rsi = function (s, x, len) {
    var ch = isNa(s.prev) || isNa(x) ? NA : x - s.prev;
    var u = S.rma(s.u || {}, isNa(ch) ? NA : Math.max(ch, 0), len), d = S.rma(s.d || {}, isNa(ch) ? NA : Math.max(-ch, 0), len);
    var r = isNa(u[1]) || isNa(d[1]) ? NA : d[1] === 0 ? 100 : u[1] === 0 ? 0 : 100 - 100 / (1 + u[1] / d[1]);
    return [{ prev: x, u: u[0], d: d[0] }, r];
  };
  S.macd = function (s, x, f, sl, sg) {
    var a = S.ema(s.a || {}, x, f), b = S.ema(s.b || {}, x, sl), m = a[1] - b[1], g = S.ema(s.g || {}, m, sg);
    return [{ a: a[0], b: b[0], g: g[0] }, [m, g[1], m - g[1]]];
  };
  S.stoch = function (s, x, h, l, len) {
    var hw = W(s.h || [], h, len), lw = W(s.l || [], l, len), st = { h: hw, l: lw };
    if (!full(hw, len) || !full(lw, len) || isNa(x)) return [st, NA];
    var hh = Math.max.apply(null, hw), ll = Math.min.apply(null, lw);
    return [st, hh === ll ? NA : 100 * (x - ll) / (hh - ll)];
  };
  S.extreme = function (s, x, len, hi, bars) {
    var w = W(s.w || [], x, len);
    if (!full(w, len)) return [{ w: w }, NA];
    var k = len - 1;
    for (var i = len - 1; i >= 0; i--) if (hi ? w[i] > w[k] : w[i] < w[k]) k = i;
    return [{ w: w }, bars ? k - (len - 1) : w[k]];
  };
  S.change = function (s, x, len) {
    var w = W(s.w || [], x, len + 1), st = { w: w };
    if (w.length < len + 1) return [st, typeof x === 'boolean' ? false : NA];
    return [st, typeof x === 'boolean' ? x !== w[0] : (isNa(x) || isNa(w[0]) ? NA : x - w[0])];
  };
  S.mom = function (s, x, len, roc) { var w = W(s.w || [], x, len + 1); if (!full(w, len + 1)) return [{ w: w }, NA]; return [{ w: w }, roc ? 100 * (x - w[0]) / w[0] : x - w[0]]; };
  S.cum = function (s, x) { var c = (s.c || 0) + (isNa(x) ? 0 : x); return [{ c: c }, c]; };
  S.cross = function (s, a, b, kind) {
    var ok = !isNa(a) && !isNa(b) && !isNa(s.a) && !isNa(s.b);
    var up = ok && a > b && s.a <= s.b, dn = ok && a < b && s.a >= s.b;
    return [{ a: a, b: b }, kind === 'over' ? up : kind === 'under' ? dn : up || dn];
  };
  S.trend = function (s, x, len, up) {
    var w = W(s.w || [], x, len + 1);
    if (!full(w, len + 1)) return [{ w: w }, false];
    for (var i = 0; i < len; i++) if (up ? !(x > w[i]) : !(x < w[i])) return [{ w: w }, false];
    return [{ w: w }, true];
  };
  S.barssince = function (s, c) { var n = c ? 0 : (isNa(s.n) || s.n === undefined ? NA : s.n + 1); return [{ n: n }, n]; };
  S.valuewhen = function (s, c, x, occ) {
    var v = s.v || [];
    if (c) { v = v.concat([x]); if (v.length > occ + 1) v = v.slice(v.length - occ - 1); }
    return [{ v: v }, v.length > occ ? v[v.length - 1 - occ] : NA];
  };
  S.pivot = function (s, x, left, right, hi) {
    var len = left + right + 1, w = W(s.w || [], x, len);
    if (!full(w, len)) return [{ w: w }, NA];
    var c = w[left], best = hi ? Math.max.apply(null, w) : Math.min.apply(null, w);
    return [{ w: w }, c === best ? c : NA];
  };
  S.correlation = function (s, a, b, len) {
    var wa = W(s.a || [], a, len), wb = W(s.b || [], b, len), st = { a: wa, b: wb };
    if (!full(wa, len) || !full(wb, len)) return [st, NA];
    var ma = sum(wa) / len, mb = sum(wb) / len, sab = 0, saa = 0, sbb = 0;
    for (var i = 0; i < len; i++) { sab += (wa[i] - ma) * (wb[i] - mb); saa += (wa[i] - ma) * (wa[i] - ma); sbb += (wb[i] - mb) * (wb[i] - mb); }
    return [st, saa && sbb ? sab / Math.sqrt(saa * sbb) : NA];
  };

  function install(RT) {
    var B = RT.BUILTIN, V = RT.VARS, argmap = RT.argmap;
    function stateful(en, node, ctx, step) {
      var st = en.state(node, ctx);
      if (st.bi !== en.bi) { st.base = st.cur === undefined ? {} : st.cur; st.bi = en.bi; }
      var r = step(st.base);
      st.cur = r[0];
      return r[1];
    }
    function bar(en, back) { return en.bars[en.bi - (back || 0)]; }
    function trOf(en, back, handleNa) {
      var b = bar(en, back), p = bar(en, (back || 0) + 1);
      if (!b) return NA;
      if (!p) return handleNa ? b.high - b.low : NA;
      return Math.max(b.high - b.low, Math.abs(b.high - p.close), Math.abs(b.low - p.close));
    }
    function day(en) { var b = bar(en); return b ? Math.floor((b.time * 1000 + IST) / 86400000) : NA; }
    function def(name, params, fn) {
      B['ta.' + name] = function (args, named, node, ctx) { var a = argmap(args, named, params); var en = this; return stateful(en, node, ctx, function (s) { return fn(s, a, en); }); };
    }
    def('sma', ['source', 'length'], function (s, a) { return S.sma(s, a.source, a.length); });
    def('ema', ['source', 'length'], function (s, a) { return S.ema(s, a.source, a.length); });
    def('rma', ['source', 'length'], function (s, a) { return S.rma(s, a.source, a.length); });
    def('wma', ['source', 'length'], function (s, a) { return S.wma(s, a.source, a.length); });
    def('vwma', ['source', 'length'], function (s, a, en) { var b = bar(en); return S.vwma(s, a.source, b ? b.volume : NA, a.length); });
    def('hma', ['source', 'length'], function (s, a) { return S.hma(s, a.source, a.length); });
    def('alma', ['series', 'length', 'offset', 'sigma', 'floor'], function (s, a) { return S.alma(s, a.series, a.length, a.offset == null ? 0.85 : a.offset, a.sigma == null ? 6 : a.sigma, !!a.floor); });
    def('linreg', ['source', 'length', 'offset'], function (s, a) { return S.linreg(s, a.source, a.length, a.offset || 0); });
    def('swma', ['source'], function (s, a) { return S.swma(s, a.source); });
    def('stdev', ['source', 'length', 'biased'], function (s, a) { return S.stdev(s, a.source, a.length, a.biased === false); });
    def('variance', ['source', 'length', 'biased'], function (s, a) { return S.variance(s, a.source, a.length, a.biased === false); });
    def('dev', ['source', 'length'], function (s, a) { return S.dev(s, a.source, a.length); });
    def('cci', ['source', 'length'], function (s, a) { return S.cci(s, a.source, a.length); });
    def('median', ['source', 'length'], function (s, a) { return S.median(s, a.source, a.length); });
    def('percentrank', ['source', 'length'], function (s, a) { return S.percentrank(s, a.source, a.length); });
    def('rsi', ['source', 'length'], function (s, a) { return S.rsi(s, a.source, a.length); });
    def('macd', ['source', 'fastlen', 'slowlen', 'siglen'], function (s, a) { return S.macd(s, a.source, a.fastlen, a.slowlen, a.siglen); });
    def('stoch', ['source', 'high', 'low', 'length'], function (s, a) { return S.stoch(s, a.source, a.high, a.low, a.length); });
    def('tr', ['handle_na'], function (s, a, en) { return [s, trOf(en, 0, !!a.handle_na)]; });
    def('atr', ['length'], function (s, a, en) { return S.rma(s, trOf(en, 0, true), a.length); });
    def('mom', ['source', 'length'], function (s, a) { return S.mom(s, a.source, a.length, false); });
    def('roc', ['source', 'length'], function (s, a) { return S.mom(s, a.source, a.length, true); });
    def('change', ['source', 'length'], function (s, a) { return S.change(s, a.source, a.length == null ? 1 : a.length); });
    def('cum', ['source'], function (s, a) { return S.cum(s, a.source); });
    ['highest', 'lowest', 'highestbars', 'lowestbars'].forEach(function (k) {
      B['ta.' + k] = function (args, named, node, ctx) {
        var one = args.length === 1 && !('source' in named), a = argmap(one ? [] : args, named, ['source', 'length']);
        if (one) { a.length = args[0]; var b = bar(this); a.source = b ? (k.indexOf('high') === 0 ? b.high : b.low) : NA; }
        return stateful(this, node, ctx, function (s) { return S.extreme(s, a.source, a.length, k.indexOf('high') === 0, /bars$/.test(k)); });
      };
    });
    def('crossover', ['source1', 'source2'], function (s, a) { return S.cross(s, a.source1, a.source2, 'over'); });
    def('crossunder', ['source1', 'source2'], function (s, a) { return S.cross(s, a.source1, a.source2, 'under'); });
    def('cross', ['source1', 'source2'], function (s, a) { return S.cross(s, a.source1, a.source2, 'any'); });
    def('rising', ['source', 'length'], function (s, a) { return S.trend(s, a.source, a.length, true); });
    def('falling', ['source', 'length'], function (s, a) { return S.trend(s, a.source, a.length, false); });
    def('barssince', ['condition'], function (s, a) { return S.barssince(s, RT.truthy(a.condition)); });
    def('valuewhen', ['condition', 'source', 'occurrence'], function (s, a) { return S.valuewhen(s, RT.truthy(a.condition), a.source, a.occurrence || 0); });
    ['pivothigh', 'pivotlow'].forEach(function (k) {
      B['ta.' + k] = function (args, named, node, ctx) {
        var two = args.length === 2 && !('source' in named), a = argmap(two ? [NA].concat(args) : args, named, ['source', 'leftbars', 'rightbars']);
        if (two) { var b = bar(this); a.source = b ? (k === 'pivothigh' ? b.high : b.low) : NA; }
        return stateful(this, node, ctx, function (s) { return S.pivot(s, a.source, a.leftbars, a.rightbars, k === 'pivothigh'); });
      };
    });
    def('correlation', ['source1', 'source2', 'length'], function (s, a) { return S.correlation(s, a.source1, a.source2, a.length); });
    def('mfi', ['series', 'length'], function (s, a, en) {
      var b = bar(en), ch = isNa(s.prev) ? NA : a.series - s.prev, vol = b ? b.volume : NA;
      var u = S.sma(s.u || {}, isNa(ch) ? NA : (ch <= 0 ? 0 : a.series) * vol, a.length), d = S.sma(s.d || {}, isNa(ch) ? NA : (ch >= 0 ? 0 : a.series) * vol, a.length);
      var up = u[1] * a.length, dn = d[1] * a.length;
      return [{ prev: a.series, u: u[0], d: d[0] }, isNa(up) || isNa(dn) ? NA : dn === 0 ? 100 : 100 - 100 / (1 + up / dn)];
    });
    def('wpr', ['length'], function (s, a, en) {
      var b = bar(en), h = S.extreme(s.h || {}, b.high, a.length, true), l = S.extreme(s.l || {}, b.low, a.length, false);
      return [{ h: h[0], l: l[0] }, isNa(h[1]) || h[1] === l[1] ? NA : 100 * (b.close - h[1]) / (h[1] - l[1])];
    });
    def('bb', ['series', 'length', 'mult'], function (s, a) {
      var m = S.sma(s.m || {}, a.series, a.length), d = S.stdev(s.d || {}, a.series, a.length);
      return [{ m: m[0], d: d[0] }, [m[1], m[1] + a.mult * d[1], m[1] - a.mult * d[1]]];
    });
    def('bbw', ['series', 'length', 'mult'], function (s, a) {
      var m = S.sma(s.m || {}, a.series, a.length), d = S.stdev(s.d || {}, a.series, a.length);
      return [{ m: m[0], d: d[0] }, 2 * a.mult * d[1] / m[1]];
    });
    function kc(s, a, en) {
      var b = bar(en), m = S.ema(s.m || {}, a.series, a.length), r = S.ema(s.r || {}, a.useTrueRange === false ? b.high - b.low : trOf(en, 0, true), a.length);
      return [{ m: m[0], r: r[0] }, [m[1], m[1] + a.mult * r[1], m[1] - a.mult * r[1]]];
    }
    def('kc', ['series', 'length', 'mult', 'useTrueRange'], kc);
    def('kcw', ['series', 'length', 'mult', 'useTrueRange'], function (s, a, en) { var r = kc(s, a, en); return [r[0], (r[1][1] - r[1][2]) / r[1][0]]; });
    def('supertrend', ['factor', 'atrPeriod'], function (s, a, en) {
      var b = bar(en), at = S.rma(s.a || {}, trOf(en, 0, true), a.atrPeriod), atr = at[1], src = (b.high + b.low) / 2;
      var up = src + a.factor * atr, lo = src - a.factor * atr, pLo = isNa(s.lo) ? 0 : s.lo, pUp = isNa(s.up) ? 0 : s.up, pc = s.close;
      lo = lo > pLo || pc < pLo ? lo : pLo;
      up = up < pUp || pc > pUp ? up : pUp;
      var dir = isNa(s.atr) ? 1 : s.st === s.up ? (b.close > up ? -1 : 1) : (b.close < lo ? 1 : -1), st = dir === -1 ? lo : up;
      return [{ a: at[0], atr: atr, up: up, lo: lo, st: st, close: b.close }, [isNa(atr) ? NA : st, dir]];
    });
    def('dmi', ['diLength', 'adxSmoothing'], function (s, a, en) {
      var b = bar(en), p = bar(en, 1), up = p ? b.high - p.high : NA, dn = p ? p.low - b.low : NA, len = a.diLength;
      var pdm = isNa(up) ? NA : (up > dn && up > 0 ? up : 0), mdm = isNa(dn) ? NA : (dn > up && dn > 0 ? dn : 0);
      var tr = S.rma(s.tr || {}, trOf(en, 0, false), len), rp = S.rma(s.p || {}, pdm, len), rm = S.rma(s.m || {}, mdm, len);
      var plus = 100 * rp[1] / tr[1], minus = 100 * rm[1] / tr[1];
      if (isNa(plus)) plus = s.plus === undefined ? NA : s.plus;
      if (isNa(minus)) minus = s.minus === undefined ? NA : s.minus;
      var sm = plus + minus, ax = S.rma(s.ax || {}, isNa(sm) ? NA : Math.abs(plus - minus) / (sm === 0 ? 1 : sm), a.adxSmoothing);
      return [{ tr: tr[0], p: rp[0], m: rm[0], ax: ax[0], plus: plus, minus: minus }, [plus, minus, isNa(ax[1]) ? NA : 100 * ax[1]]];
    });
    def('vwap', ['source', 'anchor', 'stdev_mult'], function (s, a, en) {
      var b = bar(en), d = day(en), src = a.source === undefined ? (b.high + b.low + b.close) / 3 : a.source, vol = b.volume || 0;
      var reset = d !== s.day || (a.anchor !== undefined && RT.truthy(a.anchor));
      var pv = (reset ? 0 : s.pv || 0) + src * vol, v = (reset ? 0 : s.v || 0) + vol, p2 = (reset ? 0 : s.p2 || 0) + src * src * vol;
      var vw = v ? pv / v : NA, st = { pv: pv, v: v, p2: p2, day: d };
      if (a.stdev_mult === undefined) return [st, vw];
      var dev = v ? Math.sqrt(Math.max(p2 / v - vw * vw, 0)) : NA;
      return [st, [vw, vw + a.stdev_mult * dev, vw - a.stdev_mult * dev]];
    });
    /* Parabolic SAR (Wilder): the stop trails the extreme point by an acceleration factor and flips when price crosses it. */
    def('sar', ['start', 'inc', 'max'], function (s, a, en) {
      var b = bar(en), p = bar(en, 1), p2 = bar(en, 2);
      if (!p) return [{}, NA];
      if (!s.dir) {   // the second bar sets the first trend
        var up = b.close >= p.close;
        return [{ dir: up ? 1 : -1, sar: up ? Math.min(p.low, b.low) : Math.max(p.high, b.high), ep: up ? b.high : b.low, af: a.start }, up ? Math.min(p.low, b.low) : Math.max(p.high, b.high)];
      }
      var dir = s.dir, ep = s.ep, af = s.af, sar = s.sar + af * (ep - s.sar);
      if (dir > 0) {
        sar = Math.min(sar, p.low, p2 ? p2.low : p.low);
        if (b.low < sar) { dir = -1; sar = ep; ep = b.low; af = a.start; }
        else if (b.high > ep) { ep = b.high; af = Math.min(af + a.inc, a.max); }
      } else {
        sar = Math.max(sar, p.high, p2 ? p2.high : p.high);
        if (b.high > sar) { dir = 1; sar = ep; ep = b.high; af = a.start; }
        else if (b.low < ep) { ep = b.low; af = Math.min(af + a.inc, a.max); }
      }
      return [{ dir: dir, sar: sar, ep: ep, af: af }, sar];
    });
    /* Window functions on a price series (high, close, hl2…) read that series' history, as TradingView does, so a call made
       only on some bars (inside "if barstate.islast", say) still sees the bars before it. Same values when called every bar. */
    function seriesArg(node, env, one) {
      var x = node.named && node.named.source ? node.named.source : node.args[0];
      if (one) return one;
      return x && x.t === 'Name' && RT.SERIES[x.path] && !(env && env.find(x.path)) ? x.path : null;
    }
    function fromHistory(en, nm, len, step) {
      len = Math.round(len);
      if (!(len >= 1)) return NaN;
      var s = {}, r = NaN;
      for (var k = len - 1; k >= 0; k--) { var b = en.bars[en.bi - k], o = step(s, b ? RT.SERIES[nm](b) : NaN); s = o[0]; r = o[1]; }
      return r;
    }
    var HIST = {
      sma: function (a) { return function (s, x) { return S.sma(s, x, a.length); }; }, wma: function (a) { return function (s, x) { return S.wma(s, x, a.length); }; },
      stdev: function (a) { return function (s, x) { return S.stdev(s, x, a.length, a.biased === false); }; },
      variance: function (a) { return function (s, x) { return S.variance(s, x, a.length, a.biased === false); }; },
      dev: function (a) { return function (s, x) { return S.dev(s, x, a.length); }; }, median: function (a) { return function (s, x) { return S.median(s, x, a.length); }; }
    };
    Object.keys(HIST).forEach(function (name) {
      var orig = B['ta.' + name];
      B['ta.' + name] = function (args, named, node, ctx, env) {
        var nm = seriesArg(node, env);
        if (!nm) return orig.apply(this, arguments);
        var a = argmap(args, named, ['source', 'length', 'biased']);
        return fromHistory(this, nm, a.length, HIST[name](a));
      };
    });
    ['highest', 'lowest', 'highestbars', 'lowestbars'].forEach(function (k) {
      var orig = B['ta.' + k], hi = k.indexOf('high') === 0, bars = /bars$/.test(k);
      B['ta.' + k] = function (args, named, node, ctx, env) {
        var one = args.length === 1 && !('source' in named), nm = seriesArg(node, env, one ? (hi ? 'high' : 'low') : null);
        if (!nm) return orig.apply(this, arguments);
        var len = one ? args[0] : argmap(args, named, ['source', 'length']).length;
        return fromHistory(this, nm, len, function (s, x) { return S.extreme(s, x, Math.round(len), hi, bars); });
      };
    });
    V['ta.tr'] = function (back) { return trOf(this, back || 0, false); };
    function cache(en, key, i, f) { var c = (en.cache = en.cache || {})[key] || (en.cache[key] = []); if (c[i] === undefined) c[i] = f(i); return c[i]; }
    V['ta.obv'] = function (back) {
      var en = this, i0 = en.bi - (back || 0);
      if (i0 < 0) return NA;
      for (var i = 0; i <= i0; i++) cache(en, 'obv', i, function (k) { var b = en.bars[k], p = en.bars[k - 1]; return (k ? en.cache.obv[k - 1] : 0) + (p ? Math.sign(b.close - p.close) * (b.volume || 0) : 0); });
      return en.cache.obv[i0];
    };
    V['ta.vwap'] = function (back) {
      var en = this, i0 = en.bi - (back || 0);
      if (i0 < 0) return NA;
      for (var i = 0; i <= i0; i++) cache(en, 'vwap', i, function (k) {
        var b = en.bars[k], p = en.bars[k - 1], src = (b.high + b.low + b.close) / 3, nd = !p || Math.floor((b.time * 1000 + IST) / 86400000) !== Math.floor((p.time * 1000 + IST) / 86400000);
        var acc = (en.cache.vwapAcc = en.cache.vwapAcc || []), pr = nd ? { pv: 0, v: 0 } : acc[k - 1];
        acc[k] = { pv: pr.pv + src * (b.volume || 0), v: pr.v + (b.volume || 0) };
        return acc[k].v ? acc[k].pv / acc[k].v : NA;
      });
      return en.cache.vwap[i0];
    };
  }

  return { install: install, S: S };
}));
