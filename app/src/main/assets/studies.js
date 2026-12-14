/* ChartDesk indicator menu: standard study formulas, computed with the Pine-compatible primitives in indicators.js. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./indicators.js'));
  else root.STUDY = factory(root.IND);
})(typeof self !== 'undefined' ? self : this, function (IND) {
  'use strict';
  var ta = IND.ta;
  function na(x) { return x === null || x === undefined || (typeof x === 'number' && isNaN(x)); }

  // pane 'price' draws over the candles; 'own' gets a pane below. levels are dotted guide lines.
  var CATALOG = [
    { type: 'sma', name: 'SMA', pane: 'price', params: [['len', 'Length', 20]], colors: ['#F59E0B'] },
    { type: 'ema', name: 'EMA', pane: 'price', params: [['len', 'Length', 20]], colors: ['#06B6D4'] },
    { type: 'bb', name: 'Bollinger Bands', pane: 'price', params: [['len', 'Length', 20], ['mult', 'Std dev', 2]], colors: ['#8B5CF6', '#8B5CF6', '#8B5CF6'] },
    { type: 'vwap', name: 'VWAP (session)', pane: 'price', params: [], colors: ['#EC4899'] },
    { type: 'st', name: 'Supertrend', pane: 'price', params: [['len', 'ATR length', 10], ['mult', 'Factor', 3]], colors: ['#16A34A', '#DC2626'] },
    { type: 'dc', name: 'Donchian Channels', pane: 'price', params: [['len', 'Length', 20]], colors: ['#0EA5E9', '#7DD3FC', '#0EA5E9'] },
    { type: 'rsi', name: 'RSI', pane: 'own', params: [['len', 'Length', 14]], colors: ['#7C3AED'], levels: [70, 30] },
    { type: 'macd', name: 'MACD', pane: 'own', params: [['fast', 'Fast', 12], ['slow', 'Slow', 26], ['sig', 'Signal', 9]], colors: ['#2563EB', '#F97316'], hist: true },
    { type: 'stoch', name: 'Stochastic', pane: 'own', params: [['len', '%K length', 14], ['k', '%K smoothing', 3], ['d', '%D smoothing', 3]], colors: ['#2563EB', '#F97316'], levels: [80, 20] },
    { type: 'atr', name: 'ATR', pane: 'own', params: [['len', 'Length', 14]], colors: ['#B91C1C'] },
    { type: 'adx', name: 'ADX / DMI', pane: 'own', params: [['len', 'DI length', 14], ['smooth', 'ADX smoothing', 14]], colors: ['#F59E0B', '#16A34A', '#DC2626'] },
    { type: 'cci', name: 'CCI', pane: 'own', params: [['len', 'Length', 20]], colors: ['#0D9488'], levels: [100, -100] },
    { type: 'obv', name: 'OBV (On Balance Volume)', pane: 'own', params: [['ma', 'Signal SMA length', 20]], colors: ['#2563EB', '#F59E0B'] }
  ];
  function find(type) { for (var i = 0; i < CATALOG.length; i++) if (CATALOG[i].type === type) return CATALOG[i]; return null; }
  function defaults(type) { var p = {}; (find(type) || { params: [] }).params.forEach(function (x) { p[x[0]] = x[2]; }); return p; }
  function clean(type, p) {   // numbers only: whole bar counts, decimals allowed for multipliers
    var out = {};
    (find(type) || { params: [] }).params.forEach(function (x) {
      var v = +(p || {})[x[0]];
      out[x[0]] = isFinite(v) && v > 0 ? (x[0] === 'mult' ? v : Math.max(1, Math.round(v))) : x[2];
    });
    return out;
  }
  function zip(a, b, f) { return a.map(function (x, i) { return na(x) || na(b[i]) ? null : f(x, b[i]); }); }
  function highest(src, n) { return src.map(function (_, i) { return i < n - 1 ? null : Math.max.apply(null, src.slice(i - n + 1, i + 1)); }); }
  function lowest(src, n) { return src.map(function (_, i) { return i < n - 1 ? null : Math.min.apply(null, src.slice(i - n + 1, i + 1)); }); }
  function fixnan(src) { var last = null; return src.map(function (v) { if (!na(v)) last = v; return last; }); }
  function hlc3(x) { return (x.high + x.low + x.close) / 3; }

  function compute(type, b, raw, ctx) {
    var p = clean(type, raw), close = b.map(function (x) { return x.close; }), high = b.map(function (x) { return x.high; }), low = b.map(function (x) { return x.low; });
    ctx = ctx || {};
    switch (type) {
      case 'sma': return { lines: [ta.sma(close, p.len)] };
      case 'ema': return { lines: [ta.ema(close, p.len)] };
      case 'bb': {
        var m = ta.sma(close, p.len), d = ta.stdev(close, p.len);
        return { lines: [m, zip(m, d, function (x, y) { return x + p.mult * y; }), zip(m, d, function (x, y) { return x - p.mult * y; })] };
      }
      case 'dc': {
        var u = highest(high, p.len), l = lowest(low, p.len);
        return { lines: [u, zip(u, l, function (x, y) { return (x + y) / 2; }), l] };
      }
      case 'vwap': {
        var cum = 0, pv = 0;
        return { lines: [b.map(function (x, i) {
          if (i === 0 || IND.dayIndex(b[i - 1].time) !== IND.dayIndex(x.time)) { cum = 0; pv = 0; }
          var v = x.volume > 0 ? x.volume : (ctx.volBy && ctx.volBy[x.time] > 0 ? ctx.volBy[x.time] : 1);
          cum += v; pv += hlc3(x) * v;
          return pv / cum;
        })] };
      }
      case 'st': {
        var s = ta.supertrend(b, p.mult, p.len);
        return { lines: [s.st.map(function (v, i) { return s.dir[i] < 0 ? v : null; }), s.st.map(function (v, i) { return s.dir[i] > 0 ? v : null; })] };
      }
      case 'rsi': return { lines: [ta.rsi(close, p.len)] };
      case 'macd': {
        var mc = zip(ta.ema(close, p.fast), ta.ema(close, p.slow), function (x, y) { return x - y; }), sg = ta.ema(mc, p.sig);
        return { lines: [mc, sg], hist: zip(mc, sg, function (x, y) { return x - y; }) };
      }
      case 'stoch': {
        var hh = highest(high, p.len), ll = lowest(low, p.len);
        var k = ta.sma(close.map(function (c, i) { return na(hh[i]) || hh[i] === ll[i] ? null : 100 * (c - ll[i]) / (hh[i] - ll[i]); }), p.k);
        return { lines: [k, ta.sma(k, p.d)] };
      }
      case 'atr': return { lines: [ta.atr(b, p.len)] };
      case 'obv': {   // volume added on an up close, taken away on a down close; indices use the futures volume (ctx.volBy)
        var vb = (ctx && ctx.volBy) || {}, run = 0;
        var obv = b.map(function (x, i) {
          var v = x.volume > 0 ? x.volume : vb[x.time] || 0;
          if (i) run += x.close > b[i - 1].close ? v : x.close < b[i - 1].close ? -v : 0;
          return run;
        });
        return { lines: [obv, ta.sma(obv, p.ma)] };
      }
      case 'adx': {
        var up = high.map(function (h, i) { return i ? h - high[i - 1] : null; }), dn = low.map(function (x, i) { return i ? low[i - 1] - x : null; });
        var pdm = up.map(function (x, i) { return na(x) ? null : (x > dn[i] && x > 0 ? x : 0); });
        var mdm = dn.map(function (x, i) { return na(x) ? null : (x > up[i] && x > 0 ? x : 0); });
        var tr = b.map(function (x, i) { return i === 0 ? null : Math.max(x.high - x.low, Math.abs(x.high - b[i - 1].close), Math.abs(x.low - b[i - 1].close)); });
        var trur = ta.rma(tr, p.len);
        var plus = fixnan(zip(ta.rma(pdm, p.len), trur, function (a, t) { return 100 * a / t; }));
        var minus = fixnan(zip(ta.rma(mdm, p.len), trur, function (a, t) { return 100 * a / t; }));
        var ratio = zip(plus, minus, function (x, y) { return Math.abs(x - y) / (x + y === 0 ? 1 : x + y); });
        return { lines: [ta.rma(ratio, p.smooth).map(function (v) { return na(v) ? null : 100 * v; }), plus, minus] };
      }
      case 'cci': {
        var src = b.map(hlc3), ma = ta.sma(src, p.len);
        return { lines: [src.map(function (x, i) {
          if (na(ma[i])) return null;
          var dv = 0;
          for (var j = i - p.len + 1; j <= i; j++) dv += Math.abs(src[j] - ma[i]);
          dv /= p.len;
          return dv === 0 ? null : (x - ma[i]) / (0.015 * dv);
        })] };
      }
    }
    return { lines: [] };
  }
  return { CATALOG: CATALOG, find: find, defaults: defaults, clean: clean, compute: compute };
});
