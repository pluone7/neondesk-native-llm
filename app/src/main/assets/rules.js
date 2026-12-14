/* ChartDesk rules: tap-built conditions on the indicator menu's own calculations (STUDY.compute), turned into bot
   signals with an entry, stop, TP1 and TP2. Pure logic, no screen code.
   operand:   { kind: 'study', type, params, line } | { kind: 'price', field } | { kind: 'num', value }
   condition: { left, op: 'xa' (crosses above) | 'xb' (crosses below) | 'gt' (is above) | 'lt' (is below), right }
   rule:      { id, name, buy: { mode: 'all' | 'any', conds }, sell: { ... }, exit: { method: 'atr' | 'points' | 'cross', len, sl, tp1, tp2 } }
   method 'cross': buy only, with no stop or targets; the Sell rule closes the buy (its signals carry close: true).
   A cross means it happened on candle i against candle i - 1; a value that is not a finite number (warm-up) makes its
   condition false. Callers pass only closed candles: a candle's signal never depends on the candles after it. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./studies.js'), require('./indicators.js'));
  else root.RULES = factory(root.STUDY, root.IND);
}(typeof self !== 'undefined' ? self : this, function (STUDY, IND) {
  'use strict';
  var OPS = { xa: 'crosses above', xb: 'crosses below', gt: 'is above', lt: 'is below' };
  var FLIP = { xa: 'xb', xb: 'xa', gt: 'lt', lt: 'gt' };
  var PRICES = ['open', 'high', 'low', 'close'];
  var LINES = { sma: ['SMA'], ema: ['EMA'], bb: ['Basis', 'Upper', 'Lower'], vwap: ['VWAP'], st: ['Supertrend'], dc: ['Upper', 'Middle', 'Lower'],
    rsi: ['RSI'], macd: ['MACD', 'Signal', 'Histogram'], stoch: ['%K', '%D'], atr: ['ATR'], adx: ['ADX', '+DI', '−DI'], cci: ['CCI'] };
  var MAX_CONDS = 4;
  /* QuantCore Pure (Pine v6): fixed settings, as in the script's defaults. Risk is the stop distance; TP1 is 1.2R and TP2 2.5R of it. */
  var QC = { erMin: 0.28, baseLen: 20, tp1RR: 1.2, tp2RR: 2.5, tick: 0.05 };

  function copy(x) { return JSON.parse(JSON.stringify(x)); }
  function ok(v) { return v != null && isFinite(v); }
  function r2(x) { return +(+x).toFixed(2); }

  function study(type, params, line) { return { kind: 'study', type: type, params: params, line: line || 0 }; }
  var CLOSE = { kind: 'price', field: 'close' };
  function num(v) { return { kind: 'num', value: v }; }
  function side(mode, conds) { return { mode: mode, conds: conds }; }
  function cond(left, op, right) { return { left: left, op: op, right: right }; }
  function atrExit() { return { method: 'atr', len: 14, sl: 1, tp1: 1, tp2: 2 }; }
  function crossExit() { return { method: 'cross', len: 14, sl: 1, tp1: 1, tp2: 2 }; }
  /* Its stop and targets come from the signal (see at), so this exit is only shown and checked, not used for the levels. */
  function quantExit() { return { method: 'atr', len: 14, sl: 1.4, tp1: 1.68, tp2: 3.5 }; }
  var STARTERS = [
    { id: 'starter:ema', name: 'EMA 9/21 crossover', buy: side('all', [cond(study('ema', { len: 9 }), 'xa', study('ema', { len: 21 }))]),
      sell: side('all', [cond(study('ema', { len: 9 }), 'xb', study('ema', { len: 21 }))]), exit: atrExit() },
    { id: 'starter:st', name: 'Supertrend flip (10, 3)', buy: side('all', [cond(CLOSE, 'xa', study('st', { len: 10, mult: 3 }))]),
      sell: side('all', [cond(CLOSE, 'xb', study('st', { len: 10, mult: 3 }))]), exit: atrExit() },
    { id: 'starter:rsi', name: 'RSI reversal (30 / 70)', buy: side('all', [cond(study('rsi', { len: 14 }), 'xa', num(30))]),
      sell: side('all', [cond(study('rsi', { len: 14 }), 'xb', num(70))]), exit: atrExit() },
    { id: 'starter:macd', name: 'MACD crossover (12, 26, 9)', buy: side('all', [cond(study('macd', { fast: 12, slow: 26, sig: 9 }, 0), 'xa', study('macd', { fast: 12, slow: 26, sig: 9 }, 1))]),
      sell: side('all', [cond(study('macd', { fast: 12, slow: 26, sig: 9 }, 0), 'xb', study('macd', { fast: 12, slow: 26, sig: 9 }, 1))]), exit: atrExit() },
    { id: 'starter:vwap', name: 'VWAP trend with RSI', buy: side('all', [cond(CLOSE, 'xa', study('vwap', {})), cond(study('rsi', { len: 14 }), 'gt', num(50))]),
      sell: side('all', [cond(CLOSE, 'xb', study('vwap', {})), cond(study('rsi', { len: 14 }), 'lt', num(50))]), exit: atrExit() },
    { id: 'starter:ema9vwap', name: '9 EMA × VWAP: buy when 9 EMA crosses above VWAP, sell when it crosses below', buy: side('all', [cond(study('ema', { len: 9 }), 'xa', study('vwap', {}))]),
      sell: side('all', [cond(study('ema', { len: 9 }), 'xb', study('vwap', {}))]), exit: atrExit() },
    { id: 'starter:bb', name: 'Bollinger breakout (20, 2)', buy: side('all', [cond(CLOSE, 'xa', study('bb', { len: 20, mult: 2 }, 1))]),
      sell: side('all', [cond(CLOSE, 'xb', study('bb', { len: 20, mult: 2 }, 2))]), exit: atrExit() },
    /* Schwartz / Qullamaggie's 10 EMA against Linda Raschke's 20-period Holy Grail EMA. */
    { id: 'starter:ema1020', name: '10 EMA × 20 Grail EMA (Qullamaggie / Raschke)', buy: side('all', [cond(study('ema', { len: 10 }), 'xa', study('ema', { len: 20 }))]),
      sell: side('all', [cond(study('ema', { len: 10 }), 'xb', study('ema', { len: 20 }))]), exit: crossExit() },
    /* The same cross, taken only in a strong trend as Raschke's Holy Grail asks: ADX (14) above 30. */
    { id: 'starter:grail', name: '10 × 20 EMA, Holy Grail trend (ADX > 30)', buy: side('all', [cond(study('ema', { len: 10 }), 'xa', study('ema', { len: 20 })), cond(study('adx', { len: 14, smooth: 14 }, 0), 'gt', num(30))]),
      sell: side('all', [cond(study('ema', { len: 10 }), 'xb', study('ema', { len: 20 }))]), exit: crossExit() },
    /* QuantCore Pure: the Pine v6 script's trend breakout and liquidity sweep, run on closed candles. Its Buy and Sell come from quantcore(). */
    { id: 'starter:quantcore', name: 'QuantCore Pure (v6): trend breakout + liquidity sweep', custom: 'quantcore',
      buy: side('all', []), sell: side('all', []), exit: quantExit() }
  ];

  /* The QuantCore Pure signals on every candle: { buy, sell, buyRisk, sellRisk, tag } with the stop distance per side.
     Each value uses only that candle and the candles before it, as the Pine script does on confirmed bars. */
  function quantcore(b, ctx) {
    var n = b.length, C = [], H = [], L = [], O = [], V = [];
    for (var i = 0; i < n; i++) {
      C.push(b[i].close); H.push(b[i].high); L.push(b[i].low); O.push(b[i].open);
      V.push(b[i].volume > 0 ? b[i].volume : (ctx && ctx.volBy && ctx.volBy[b[i].time]) || 0);
    }
    var atr = IND.ta.atr(b, 14), hlc3 = b.map(function (x) { return (x.high + x.low + x.close) / 3; });
    var base = IND.ta.ema(hlc3, QC.baseLen), fast = IND.ta.ema(C, 9), volSma = IND.ta.sma(V, 20);
    var vwap = STUDY.compute('vwap', b, {}, ctx || {}).lines[0];
    var range = b.map(function (x) { return Math.max(x.high - x.low, QC.tick); });
    var raw = b.map(function (x, k) {
      var r = range[k], w = volSma[k] > 0 ? V[k] : r / QC.tick;
      var body = (x.close - x.open) / r, clv = ((x.close - x.low) - (x.high - x.close)) / r;
      return w * (0.55 * body + 0.45 * clv);
    });
    var dMean = IND.ta.sma(raw, 20), dStd = IND.ta.stdev(raw, 20);
    var out = [];
    for (var j = 0; j < n; j++) {
      var a = atr[j], up = base[j] + 0.85 * a, lo = base[j] - 0.85 * a;
      var dz = dStd[j] > 0 ? (raw[j] - dMean[j]) / dStd[j] : 0;
      var er = 0;
      if (j >= 14) {
        var path = 0; for (var k = 0; k < 14; k++) path += Math.abs(C[j - k] - C[j - k - 1]);
        if (path > 0) er = Math.abs(C[j] - C[j - 14]) / path;
      }
      var chop = er < QC.erMin, r0 = range[j], notEx = r0 <= a * 2.4 && Math.abs(C[j] - base[j]) <= a * 2.6;
      var vb = C[j] >= vwap[j], vs = C[j] <= vwap[j];
      var trendL = false, trendS = false, sweepL = false, sweepS = false, sHi = NaN, sLo = NaN;
      if (j >= 15) {
        sHi = -Infinity; sLo = Infinity;
        for (var q = j - 14; q <= j - 1; q++) { if (H[q] > sHi) sHi = H[q]; if (L[q] < sLo) sLo = L[q]; }
        var upPrev = base[j - 1] + 0.85 * atr[j - 1], loPrev = base[j - 1] - 0.85 * atr[j - 1];
        trendL = !chop && C[j] > up && (C[j - 1] <= upPrev || L[j] <= up) && fast[j] > base[j] && vb && dz >= 0.85 && C[j] > O[j] && notEx;
        trendS = !chop && C[j] < lo && (C[j - 1] >= loPrev || H[j] >= lo) && fast[j] < base[j] && vs && dz <= -0.85 && C[j] < O[j] && notEx;
        var lowerWick = (Math.min(O[j], C[j]) - L[j]) / r0, upperWick = (H[j] - Math.max(O[j], C[j])) / r0;
        sweepL = L[j] < sLo && C[j] > sLo && C[j] < base[j] && (lowerWick >= 0.38 || dz >= 0.5) && C[j] > O[j] && notEx;
        sweepS = H[j] > sHi && C[j] < sHi && C[j] > base[j] && (upperWick >= 0.38 || dz <= -0.5) && C[j] < O[j] && notEx;
      }
      var buy = trendL || sweepL, sell = trendS || sweepS;
      var bRisk = Math.max(C[j] - L[j], a * 1.4, QC.tick * 10), sRisk = Math.max(H[j] - C[j], a * 1.4, QC.tick * 10);
      out.push({ buy: buy, sell: sell, buyRisk: bRisk, sellRisk: sRisk,
        tag: buy ? (sweepL && !trendL ? 'SWEEP' : 'TREND') : (sweepS && !trendS ? 'SWEEP' : 'TREND') });
    }
    return out;
  }

  /* An operand's value on every candle. */
  function series(o, b, ctx) {
    if (!o) return b.map(function () { return null; });
    if (o.kind === 'num') return b.map(function () { return +o.value; });
    if (o.kind === 'price') return b.map(function (x) { return x[o.field]; });
    var r = STUDY.compute(o.type, b, o.params || {}, ctx || {});
    if (o.type === 'st') return r.lines[0].map(function (v, i) { return ok(v) ? v : r.lines[1][i]; });   // the active half
    if (o.type === 'macd' && o.line === 2) return r.hist;
    return r.lines[o.line || 0] || b.map(function () { return null; });
  }
  function condAt(c, L, R, i) {
    var a = L[i], z = R[i];
    if (!ok(a) || !ok(z)) return false;
    if (c.op === 'gt') return a > z;
    if (c.op === 'lt') return a < z;
    if (i < 1 || !ok(L[i - 1]) || !ok(R[i - 1])) return false;
    return c.op === 'xa' ? L[i - 1] <= R[i - 1] && a > z : L[i - 1] >= R[i - 1] && a < z;
  }
  function prepare(rule, b, ctx) {
    function sideSeries(s) { return (s && s.conds || []).map(function (c) { return { L: series(c.left, b, ctx), R: series(c.right, b, ctx) }; }); }
    var x = rule.exit || {};
    if (rule.custom === 'quantcore') return { buy: [], sell: [], atr: null, custom: quantcore(b, ctx) };
    return { buy: sideSeries(rule.buy), sell: sideSeries(rule.sell), atr: x.method === 'points' ? null : series(study('atr', { len: x.len || 14 }), b, ctx) };
  }
  function sideAt(s, P, i) {
    if (!s || !s.conds || !s.conds.length) return false;
    var res = s.conds.map(function (c, k) { return condAt(c, P[k].L, P[k].R, i); });
    return s.mode === 'any' ? res.some(Boolean) : res.every(Boolean);
  }
  function at(rule, b, P, i) {
    var cu = P.custom ? P.custom[i] : null;
    var buy = cu ? cu.buy : sideAt(rule.buy, P.buy, i), sell = cu ? cu.sell : sideAt(rule.sell, P.sell, i);
    if (buy && sell) return { conflict: true, time: b[i].time };
    if (!buy && !sell) return null;
    var kind = buy ? 'buy' : 'sell', x = rule.exit || {};
    if (cu) {   // QuantCore: the stop is the distance the script uses, and its targets are 1.2R and 2.5R of it
      var risk = kind === 'buy' ? cu.buyRisk : cu.sellRisk, pxq = b[i].close, dq = kind === 'buy' ? 1 : -1;
      return { kind: kind, i: i, time: b[i].time, price: pxq, sl: r2(pxq - dq * risk), tp1: r2(pxq + dq * QC.tp1RR * risk), tp2: r2(pxq + dq * QC.tp2RR * risk),
        text: rule.name + (kind === 'buy' ? ' BUY' : ' SELL') + ' [' + cu.tag + ']' };
    }
    if (x.method === 'cross') return { kind: kind, i: i, time: b[i].time, price: b[i].close, sl: null, tp1: null, tp2: null, close: kind === 'sell' || undefined, text: rule.name + (buy ? ' BUY' : ' SELL') };
    var unit = x.method === 'points' ? 1 : P.atr[i];
    if (!ok(unit) || !(unit > 0)) return null;   // ATR still warming up
    var px = b[i].close, d = kind === 'buy' ? 1 : -1;
    return { kind: kind, i: i, time: b[i].time, price: px, sl: r2(px - d * x.sl * unit), tp1: r2(px + d * x.tp1 * unit), tp2: r2(px + d * x.tp2 * unit),
      text: rule.name + (kind === 'buy' ? ' BUY' : ' SELL') };
  }
  /* The rule on candle i: a signal, a conflict (Buy and Sell both true) or null. */
  function signalAt(rule, b, ctx, i) { return b[i] ? at(rule, b, prepare(rule, b, ctx), i) : null; }
  /* Every candle's signal, for the chart preview. */
  function signals(rule, b, ctx) {
    var P = prepare(rule, b, ctx), out = [];
    for (var i = 0; i < b.length; i++) { var s = at(rule, b, P, i); if (s && !s.conflict) out.push(s); }
    return out;
  }

  function flip(s) {
    var c = copy(s || { mode: 'all', conds: [] });
    c.conds.forEach(function (x) { x.op = FLIP[x.op] || x.op; });
    return c;
  }
  function operandOk(o) {
    if (!o) return false;
    if (o.kind === 'num') return o.value !== '' && o.value != null && isFinite(+o.value);
    if (o.kind === 'price') return PRICES.indexOf(o.field) >= 0;
    return o.kind === 'study' && !!STUDY.find(o.type) && (o.line || 0) < (LINES[o.type] || [1]).length;
  }
  /* '' when the rule can be saved, otherwise what is missing. */
  function validate(r) {
    if (!r || !String(r.name || '').trim()) return 'Give the rule a name';
    if (r.custom) return '';
    var sides = [['Buy when', r.buy], ['Sell when', r.sell]];
    for (var s = 0; s < sides.length; s++) {
      var nm = sides[s][0], sd = sides[s][1];
      if (!sd || !sd.conds || !sd.conds.length) return nm + ' needs at least one condition';
      if (sd.conds.length > MAX_CONDS) return nm + ' can have at most ' + MAX_CONDS + ' conditions';
      for (var k = 0; k < sd.conds.length; k++) {
        var c = sd.conds[k], where = 'Condition ' + (k + 1) + ' of ' + nm;
        if (!operandOk(c.left) || c.left.kind === 'num') return where + ' needs an indicator or price on the left';
        if (!OPS[c.op]) return where + ' has no comparison';
        if (!operandOk(c.right)) return where + ' has no right side';
      }
    }
    var x = r.exit || {};
    if (x.method === 'cross') return '';
    if (x.method !== 'atr' && x.method !== 'points') return 'Pick how the stop and targets are set';
    if (!(x.sl > 0 && x.tp1 > 0 && x.tp2 > 0)) return 'The stop, TP1 and TP2 must all be above zero';
    if (x.tp2 < x.tp1) return 'TP2 must be at least as far as TP1';
    if (x.method === 'atr' && !(x.len >= 1)) return 'The ATR length must be at least 1';
    return '';
  }
  function describe(o) {
    if (!o) return '…';
    if (o.kind === 'num') return String(o.value);
    if (o.kind === 'price') return o.field.charAt(0).toUpperCase() + o.field.slice(1);
    var d = STUDY.find(o.type), p = Object.keys(o.params || {}).map(function (k) { return o.params[k]; }), ln = (LINES[o.type] || [])[o.line || 0];
    return (d ? d.name : o.type) + (p.length ? ' ' + p.join(', ') : '') + (ln && LINES[o.type].length > 1 ? ' ' + ln : '');
  }

  return { QC: QC, quantcore: quantcore, OPS: OPS, LINES: LINES, PRICES: PRICES, MAX_CONDS: MAX_CONDS, STARTERS: STARTERS, series: series, signalAt: signalAt, signals: signals,
    flip: flip, validate: validate, describe: describe, copy: copy };
}));
