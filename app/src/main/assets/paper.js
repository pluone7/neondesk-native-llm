/* ChartDesk paper trading engine (pure). Orders fill against live quotes the way a broker would: market orders at the
   ask or bid, limit orders only when the market reaches them, stop orders once the last price crosses the trigger.
   Statutory rates (STT from 1 April 2026: futures 0.05%, option premium 0.15% on the sell side) are editable defaults. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PAPER = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  // per segment: stt [buy, sell], exchange charge, stamp duty [buy, sell]; fractions of turnover (premium for options)
  var RATES = {
    OPT: { stt: [0, 0.0015], exch: 0.0003503, stamp: [0.00003, 0] }, FUT: { stt: [0, 0.0005], exch: 0.0000173, stamp: [0.00002, 0] },
    EQ_MIS: { stt: [0, 0.00025], exch: 0.0000297, stamp: [0.00003, 0] }, EQ_NRML: { stt: [0.001, 0.001], exch: 0.0000297, stamp: [0.00015, 0] },
    MCX_FUT: { stt: [0, 0.0001], exch: 0.000021, stamp: [0.00002, 0] }, MCX_OPT: { stt: [0, 0.0005], exch: 0.000418, stamp: [0.00003, 0] }
  };
  var DEFAULTS = { brokerage: 20, slip: 0.0001, futPct: 12, optPct: 12, gst: 0.18, sebi: 0.000001, scanPct: 8, expPct: 1 };
  /* An account's settings with every field present: accounts saved by older versions lack fields added since
     (scanPct and expPct came with option strategies), and a missing field must never turn a margin into NaN. */
  function opts(set) {
    var s = Object.assign({}, DEFAULTS);
    Object.keys(set || {}).forEach(function (k) { if (typeof set[k] === 'number' && isFinite(set[k])) s[k] = set[k]; });
    return s;
  }
  function migrate(acct) {
    if (acct) {
      acct.settings = opts(acct.settings);
      if (!acct.uid) acct.uid = newUid();
      if (acct.trades) acct.trades.forEach(function (t) { if (!t.n) t.n = acct.tseq = (acct.tseq || 0) + 1; });   // fills numbered in the order they happened
    }
    return acct;
  }
  function r2(x) { return Math.round(x * 100) / 100; }
  function sign(x) { return x > 0 ? 1 : x < 0 ? -1 : 0; }
  function onTick(p, tick) { return Math.abs(p / tick - Math.round(p / tick)) < 1e-6; }
  function roundTick(p, tick) { return r2(Math.round(p / tick) * tick); }
  function segment(inst, product) {
    var opt = inst.kind === 'OPTION', fut = inst.kind === 'FUTURE';
    if (inst.exch === 'MCX') return opt ? 'MCX_OPT' : 'MCX_FUT';
    if (opt) return 'OPT';
    if (fut) return 'FUT';
    return product === 'MIS' ? 'EQ_MIS' : 'EQ_NRML';
  }
  function charges(seg, side, qty, price, set) {
    var R = RATES[seg], v = qty * price, b = side === 'BUY' ? 0 : 1, s = opts(set);
    var brk = s.brokerage, stt = v * R.stt[b], exch = v * R.exch, sebi = v * s.sebi, stamp = v * R.stamp[b], gst = (brk + exch + sebi) * s.gst;
    return { total: r2(brk + stt + exch + sebi + stamp + gst), brokerage: r2(brk), stt: r2(stt), exch: r2(exch), sebi: r2(sebi), stamp: r2(stamp), gst: r2(gst) };
  }
  /* Approximate margin to hold |qty| (signed by side): option buyers pay the premium; option sellers and futures post a
     percentage of contract value (strike for options); intraday equity 20%, delivery 100%. */
  function margin(inst, product, qty, price, set) {
    var s = opts(set), n = Math.abs(qty);
    if (!n) return 0;
    if (inst.kind === 'OPTION') return qty > 0 ? n * price : Math.max(n * price, n * (inst.strike || price) * s.optPct / 100);
    if (inst.kind === 'FUTURE') return n * price * s.futPct / 100;
    return n * price * (product === 'MIS' ? 0.2 : 1);
  }
  /* ---------- option strategies ---------- */
  // legs: { type 'CE'|'PE', strike, qty (+ bought, - sold), price (premium) }; values are at expiry
  function legPnl(legs, S) {
    var t = 0;
    legs.forEach(function (l) { t += l.qty * ((l.type === 'CE' ? Math.max(S - l.strike, 0) : Math.max(l.strike - S, 0)) - l.price); });
    return t;
  }
  /* Exact: the payoff is straight between strikes, so it is checked at 0, every strike, and by its slope above the top strike. */
  function optionStats(legs) {
    var ks = [0];
    legs.forEach(function (l) { if (ks.indexOf(l.strike) < 0) ks.push(l.strike); });
    ks.sort(function (a, b) { return a - b; });
    var vals = ks.map(function (S) { return legPnl(legs, S); }), callNet = 0, net = 0, be = [];
    legs.forEach(function (l) { if (l.type === 'CE') callNet += l.qty; net -= l.qty * l.price; });
    for (var i = 1; i < ks.length; i++) {
      var a = vals[i - 1], b = vals[i];
      if ((a < 0 && b > 0) || (a > 0 && b < 0)) be.push(r2(ks[i - 1] - a * (ks[i] - ks[i - 1]) / (b - a)));
    }
    var top = ks[ks.length - 1], vTop = vals[vals.length - 1];
    if (callNet && vTop && sign(vTop) !== sign(callNet)) be.push(r2(top - vTop / callNet));
    return { maxProfit: callNet > 0 ? Infinity : r2(Math.max.apply(null, vals)), maxLoss: callNet < 0 ? -Infinity : r2(Math.min.apply(null, vals)), breakevens: be, net: r2(net) };
  }
  /* Margin: the worst loss if the underlying moves up to scanPct% either way, plus expPct% of contract value on short legs.
     Bought options block their premium; hedged spreads need far less than naked selling. */
  function optionMargin(legs, und, set) {
    var s = opts(set), lo = und * (1 - s.scanPct / 100), hi = und * (1 + s.scanPct / 100), exposure = 0;
    var pts = [lo, hi].concat(legs.map(function (l) { return l.strike; }).filter(function (k) { return k > lo && k < hi; }));
    var worst = Math.min.apply(null, pts.map(function (S) { return legPnl(legs, S); }));
    legs.forEach(function (l) { if (l.qty < 0) exposure += -l.qty * l.strike * s.expPct / 100; });
    return r2(Math.max(0, -worst) + exposure);
  }
  var STRATEGIES = [   // [id, name, group, legs: [side, type, strikes from ATM ('w' = width), ratio]]; bought legs first
    ['buycall', 'Buy call', 'Single leg', [['BUY', 'CE', 0, 1]]], ['buyput', 'Buy put', 'Single leg', [['BUY', 'PE', 0, 1]]],
    ['sellcall', 'Sell call', 'Single leg', [['SELL', 'CE', 0, 1]]], ['sellput', 'Sell put', 'Single leg', [['SELL', 'PE', 0, 1]]],
    ['lstraddle', 'Long straddle', 'Neutral', [['BUY', 'CE', 0, 1], ['BUY', 'PE', 0, 1]]],
    ['sstraddle', 'Short straddle', 'Neutral', [['SELL', 'CE', 0, 1], ['SELL', 'PE', 0, 1]]],
    ['lstrangle', 'Long strangle', 'Neutral', [['BUY', 'CE', 'w', 1], ['BUY', 'PE', '-w', 1]]],
    ['sstrangle', 'Short strangle', 'Neutral', [['SELL', 'CE', 'w', 1], ['SELL', 'PE', '-w', 1]]],
    ['ironcondor', 'Iron condor', 'Neutral', [['BUY', 'CE', '2w', 1], ['BUY', 'PE', '-2w', 1], ['SELL', 'CE', 'w', 1], ['SELL', 'PE', '-w', 1]]],
    ['ironfly', 'Iron butterfly', 'Neutral', [['BUY', 'CE', 'w', 1], ['BUY', 'PE', '-w', 1], ['SELL', 'CE', 0, 1], ['SELL', 'PE', 0, 1]]],
    ['bullcall', 'Bull call spread', 'Bullish', [['BUY', 'CE', 0, 1], ['SELL', 'CE', 'w', 1]]],
    ['bullput', 'Bull put spread', 'Bullish', [['BUY', 'PE', '-2w', 1], ['SELL', 'PE', '-w', 1]]],
    ['callratio', 'Call ratio spread', 'Bullish', [['BUY', 'CE', 0, 1], ['SELL', 'CE', 'w', 2]]],
    ['bearput', 'Bear put spread', 'Bearish', [['BUY', 'PE', 0, 1], ['SELL', 'PE', '-w', 1]]],
    ['bearcall', 'Bear call spread', 'Bearish', [['BUY', 'CE', '2w', 1], ['SELL', 'CE', 'w', 1]]],
    ['putratio', 'Put ratio spread', 'Bearish', [['BUY', 'PE', 0, 1], ['SELL', 'PE', '-w', 2]]]
  ];
  function buildStrategy(id, strikes, atm, width) {
    var s = STRATEGIES.filter(function (x) { return x[0] === id; })[0];
    if (!s) return { error: 'Unknown strategy' };
    var ks = strikes.slice().sort(function (a, b) { return a - b; }), i0 = ks.indexOf(atm), step = ks.length > 1 ? ks[1] - ks[0] : 1, legs = [];
    if (i0 < 0) return { error: 'No at-the-money strike' };
    for (var i = 0; i < s[3].length; i++) {
      var L = s[3][i], n = L[2] === 0 ? 0 : L[2] === 'w' ? width : L[2] === '-w' ? -width : L[2] === '2w' ? 2 * width : -2 * width, j = i0 + n;
      if (j < 0 || j >= ks.length) return { error: 'No ' + (atm + n * step) + ' ' + L[1] + ' in this expiry' };
      legs.push({ side: L[0], type: L[1], strike: ks[j], ratio: L[3] });
    }
    return { id: id, name: s[1], legs: legs };
  }
  function optLeg(inst, qty, price) { return { type: String(inst.symbol).slice(-2), strike: inst.strike, qty: qty, price: price }; }
  function groupKey(inst) { return inst.name + '|' + inst.expiry; }
  function undOf(name, legs, quotes) {
    var u = quotes && quotes.__und && quotes.__und[name];
    if (u > 0) return u;
    var s = 0; legs.forEach(function (l) { s += l.strike; });
    return legs.length ? s / legs.length : 0;
  }
  /* Margin of all option positions of one underlying and expiry, optionally with one more order; legs on the same contract
     are netted first, so closing a position never needs margin. */
  function groupMargin(acct, gk, extra, quotes) {
    var map = {}, name = null;
    function add(inst, qty, price) {
      var k = inst.symbol, cur = map[k];
      name = inst.name;
      if (!cur) { map[k] = optLeg(inst, qty, price); return; }
      if (sign(cur.qty) === sign(qty)) cur.price = (cur.price * Math.abs(cur.qty) + price * Math.abs(qty)) / (Math.abs(cur.qty) + Math.abs(qty));
      cur.qty += qty;
    }
    Object.keys(acct.pos).forEach(function (k) { var p = acct.pos[k]; if (p.qty && p.inst.kind === 'OPTION' && groupKey(p.inst) === gk) add(p.inst, p.qty, p.avg); });
    if (extra) add(extra.inst, extra.qty, extra.price);
    var legs = Object.keys(map).map(function (k) { return map[k]; }).filter(function (l) { return l.qty; });
    return legs.length ? optionMargin(legs, undOf(name, legs, quotes), acct.settings) : 0;
  }
  /* A strategy's legs with the strikes the user picked, by leg number; a strike that is not listed is ignored. */
  function applyStrikes(legs, strikes, over) {
    var edited = false;
    return { legs: legs.map(function (l, i) {
      var c = Object.assign({}, l), k = over ? over[i] : null;
      if (k != null && strikes.indexOf(+k) >= 0 && +k !== l.strike) { c.strike = +k; edited = true; }
      return c;
    }), edited: edited };
  }
  /* One strike up (d = 1) or down (d = -1) in the expiry's list, stopping at either end. */
  function stepStrike(strikes, cur, d) { var i = strikes.indexOf(cur); return i < 0 ? cur : strikes[Math.max(0, Math.min(strikes.length - 1, i + d))]; }
  function newUid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }   // keeps journal entries of different accounts apart
  function newAccount(capital, set) { return { uid: newUid(), capital: capital, cash: capital, orders: [], trades: [], pos: {}, seq: 0, day: null, history: [], settings: Object.assign({}, DEFAULTS, set || {}) }; }
  function quoteOk(q) { return q && q.ltp > 0; }
  function bookOk(q, side) { var p = side === 'BUY' ? q.ask : q.bid; return p > 0 && Math.abs(p - q.ltp) / q.ltp < 0.05; }
  function marketPrice(q, side, tick, slip) {
    if (bookOk(q, side)) return side === 'BUY' ? q.ask : q.bid;
    var x = q.ltp * (side === 'BUY' ? 1 + slip : 1 - slip) / tick;   // round against the trader: buys up, sells down
    return r2((side === 'BUY' ? Math.ceil(x - 1e-6) : Math.floor(x + 1e-6)) * tick);
  }
  /* One strategy's margin on its own: its option legs (netted, per underlying and expiry, at the live underlying) and any
     future or other leg at its own margin. The account's total can be lower when other positions hedge it. */
  function strategyMargin(acct, keys, quotes) {
    var groups = {}, used = 0, m = marks(acct, quotes);
    keys.forEach(function (k) {
      var p = acct.pos[k]; if (!p || !p.qty) return;
      if (p.inst.kind === 'OPTION') { var gk = groupKey(p.inst), g = groups[gk] = groups[gk] || { name: p.inst.name, legs: {} }, l = g.legs[p.inst.symbol];
        if (l) l.qty += p.qty; else g.legs[p.inst.symbol] = optLeg(p.inst, p.qty, p.avg); }
      else used += margin(p.inst, p.product, p.qty, m[k], acct.settings);
    });
    Object.keys(groups).forEach(function (gk) {
      var legs = Object.keys(groups[gk].legs).map(function (s) { return groups[gk].legs[s]; }).filter(function (l) { return l.qty; });
      if (legs.length) used += optionMargin(legs, undOf(groups[gk].name, legs, quotes), acct.settings);
    });
    return r2(used);
  }
  function marks(acct, quotes) { var m = {}; Object.keys(acct.pos).forEach(function (k) { var q = quotes[k]; m[k] = quoteOk(q) ? q.ltp : acct.pos[k].avg; }); return m; }
  function funds(acct, quotes) {
    var m = marks(acct, quotes), used = 0, unreal = 0, set = acct.settings;
    var groups = {};
    Object.keys(acct.pos).forEach(function (k) {
      var p = acct.pos[k];
      if (!p.qty) return;
      unreal += (m[k] - p.avg) * p.qty;
      if (p.inst.kind === 'OPTION') groups[groupKey(p.inst)] = 1;
      else used += margin(p.inst, p.product, p.qty, m[k], set);
    });
    Object.keys(groups).forEach(function (gk) { used += groupMargin(acct, gk, null, quotes); });
    acct.orders.forEach(function (o) { if (o.status === 'OPEN' || o.status === 'TRIGGER') used += orderMargin(acct, o, quotes); });
    return { cash: r2(acct.cash), used: r2(used), unrealized: r2(unreal), available: r2(acct.cash - used + Math.min(0, unreal)) };
  }
  /* Margin an order adds: only the part that opens or extends a position; closing quantity needs none. */
  function orderMargin(acct, o, quotes) {
    var p = acct.pos[o.key], cur = p ? p.qty : 0, q = o.side === 'BUY' ? o.qty : -o.qty, after = cur + q;
    if (o.inst.kind === 'OPTION') {   // what the order adds to its underlying and expiry group (hedges can even lower it)
      var opx = o.type === 'LIMIT' || o.type === 'SL' ? o.price : (quoteOk(quotes[o.key]) ? quotes[o.key].ltp : o.price || 0), gk = groupKey(o.inst);
      return Math.max(0, groupMargin(acct, gk, { inst: o.inst, qty: q, price: opx }, quotes) - groupMargin(acct, gk, null, quotes));
    }
    var extra = sign(after) === sign(cur) || !cur ? Math.max(0, Math.abs(after) - Math.abs(cur)) : Math.abs(after);
    if (!extra) return 0;
    var px = o.type === 'LIMIT' || o.type === 'SL' ? o.price : (quoteOk(quotes[o.key]) ? quotes[o.key].ltp : o.price || 0);
    return margin(o.inst, o.product, sign(q) * extra, px, acct.settings);
  }
  function reject(o, why) { o.status = 'REJECTED'; o.reason = why; return o; }
  function refPrice(o, q) { return o.type === 'LIMIT' || o.type === 'SL' ? o.price : o.type === 'SLM' ? o.trigger : (quoteOk(q) ? q.ltp : 0); }
  function bracketError(side, ref, sl, tp, tick) {
    if (sl && !onTick(sl, tick)) return 'Stop-loss must be a multiple of the tick size (' + tick + ')';
    if (tp && !onTick(tp, tick)) return 'Target must be a multiple of the tick size (' + tick + ')';
    if (!ref) return '';
    var buy = side === 'BUY';
    if (sl && (buy ? sl >= ref : sl <= ref)) return 'Stop-loss must be ' + (buy ? 'below' : 'above') + ' the entry for a ' + (buy ? 'buy' : 'sell');
    if (tp && (buy ? tp <= ref : tp >= ref)) return 'Target must be ' + (buy ? 'above' : 'below') + ' the entry for a ' + (buy ? 'buy' : 'sell');
    return '';
  }
  /* Exit orders for a position: an SL-M stop and a limit target that cancel each other (same oco group). */
  function addExit(acct, key, inst, side, qty, product, role, level, group, now, parentId) {
    var x = { id: ++acct.seq, key: key, inst: inst, side: side, qty: qty, type: role === 'sl' ? 'SLM' : 'LIMIT', product: product,
      price: role === 'tp' ? level : 0, trigger: role === 'sl' ? level : 0, status: role === 'sl' ? 'TRIGGER' : 'OPEN', placed: now, reason: '', oco: group, role: role };
    if (parentId) x.parent = parentId;
    acct.orders.push(x);
    return x;
  }
  function cancelWhere(acct, test, why) { acct.orders.forEach(function (x) { if ((x.status === 'OPEN' || x.status === 'TRIGGER') && test(x)) { x.status = 'CANCELLED'; x.reason = why; } }); }
  /* Place an order with a broker's checks. quote: { ltp, bid, ask, open }. Returns the order (it may already be filled). */
  function place(acct, req, quote, now, ctxQuotes) {
    var inst = req.inst, lot = inst.lot || 1, tick = inst.tick || 0.05;
    var o = { id: ++acct.seq, key: req.key, inst: inst, side: req.side, qty: req.qty, type: req.type, product: req.product || 'MIS', tag: req.tag || '',
      price: req.price || 0, trigger: req.trigger || 0, status: 'OPEN', placed: now, reason: '' };
    acct.orders.push(o);
    if (!(o.qty > 0) || o.qty % lot) return reject(o, 'Quantity must be a multiple of the lot size (' + lot + ')');
    if ((o.type === 'LIMIT' || o.type === 'SL') && !(o.price > 0 && onTick(o.price, tick))) return reject(o, 'Price must be a multiple of the tick size (' + tick + ')');
    if (o.type === 'SL' || o.type === 'SLM') {
      if (!(o.trigger > 0 && onTick(o.trigger, tick))) return reject(o, 'Trigger price must be a multiple of the tick size (' + tick + ')');
      if (quoteOk(quote) && (o.side === 'BUY' ? o.trigger <= quote.ltp : o.trigger >= quote.ltp))
        return reject(o, 'Trigger price for a ' + (o.side === 'BUY' ? 'buy stop must be above' : 'sell stop must be below') + ' the last price');
      if (o.type === 'SL' && (o.side === 'BUY' ? o.price < o.trigger : o.price > o.trigger)) return reject(o, 'Limit price must be ' + (o.side === 'BUY' ? 'at or above' : 'at or below') + ' the trigger price');
      o.status = 'TRIGGER';
    }
    if (req.sl || req.tp) {   // bracket: SL and target become a pair of exit orders once the entry fills
      o.sl = req.sl || 0; o.tp = req.tp || 0;
      var why = bracketError(o.side, refPrice(o, quote), o.sl, o.tp, tick);
      if (why) return reject(o, why);
    }
    var qs = Object.assign({}, ctxQuotes || {}); qs[o.key] = quote;
    var need = orderMargin(acct, o, qs), f = funds(acct, qs);
    if (need > 0 && f.available < 0) return reject(o, 'Insufficient funds: required ₹' + r2(need).toLocaleString('en-IN') + ', available ₹' + r2(f.available + need).toLocaleString('en-IN'));
    if (!quoteOk(quote) || !quote.open) { if (o.type === 'MARKET') o.reason = 'Market closed: fills when trading resumes'; return o; }
    tryFill(acct, o, quote, now);
    return o;
  }
  function fill(acct, o, price, now) {
    var p = acct.pos[o.key] || (acct.pos[o.key] = { key: o.key, inst: o.inst, product: o.product, qty: 0, avg: 0, realized: 0, charges: 0 });
    var q = o.side === 'BUY' ? o.qty : -o.qty, realized = 0, closeQty = 0;
    if (!p.qty || sign(p.qty) === sign(q)) { p.avg = (p.avg * Math.abs(p.qty) + price * Math.abs(q)) / (Math.abs(p.qty) + Math.abs(q)); p.qty += q; }
    else {
      var closing = Math.min(Math.abs(q), Math.abs(p.qty)); closeQty = closing;
      realized = closing * (price - p.avg) * sign(p.qty);
      p.qty += q;
      if (!p.qty) p.avg = 0; else if (sign(p.qty) === sign(q)) p.avg = price;
    }
    var ch = charges(segment(o.inst, o.product), o.side, o.qty, price, acct.settings);
    p.realized = r2(p.realized + realized); p.charges = r2(p.charges + ch.total); p.product = o.product;
    if (!p.qty || (closeQty && sign(p.qty) === sign(q))) { p.spotSl = null; p.spotTp = null; p.undAt = null; }   // closed or reversed: its spot levels go
    acct.cash = r2(acct.cash + realized - ch.total);
    o.status = 'COMPLETE'; o.avgPrice = price; o.filledAt = now; o.charges = ch.total;
    var t = { id: o.id, key: o.key, symbol: o.inst.symbol, side: o.side, qty: o.qty, price: price, time: now, day: acct.day, realized: r2(realized), charges: ch.total,
      n: acct.tseq = (acct.tseq || 0) + 1, inst: o.inst, product: o.product, tag: o.tag || '', closeQty: closeQty, chg: { brokerage: ch.brokerage, stt: ch.stt, exch: ch.exch, sebi: ch.sebi, stamp: ch.stamp, gst: ch.gst } };
    acct.trades.push(t);
    if (o.oco) cancelWhere(acct, function (x) { return x !== o && x.oco === o.oco; }, 'The other side of the bracket filled');
    if (!p.qty) cancelWhere(acct, function (x) { return x.key === o.key && x.role; }, 'Position closed');
    if ((o.sl || o.tp) && !o.role && p.qty) {
      var exitSide = o.side === 'BUY' ? 'SELL' : 'BUY';
      if (o.sl) addExit(acct, o.key, o.inst, exitSide, o.qty, o.product, 'sl', o.sl, o.id, now, o.id);
      if (o.tp) addExit(acct, o.key, o.inst, exitSide, o.qty, o.product, 'tp', o.tp, o.id, now, o.id);
    }
    return t;
  }
  /* Move a working order (or a pending bracket's SL and target), with the same checks as placing it. */
  function modify(acct, id, ch, quote, now) {
    var o = acct.orders.filter(function (x) { return x.id === id; })[0];
    if (!o || !(o.status === 'OPEN' || o.status === 'TRIGGER')) return { ok: false, reason: 'This order is no longer working' };
    var tick = o.inst.tick || 0.05, price = 'price' in ch ? ch.price : o.price, trigger = 'trigger' in ch ? ch.trigger : o.trigger;
    if ((o.type === 'LIMIT' || o.type === 'SL') && !(price > 0 && onTick(price, tick))) return { ok: false, reason: 'Price must be a multiple of the tick size (' + tick + ')' };
    if ((o.type === 'SL' || o.type === 'SLM') && o.status === 'TRIGGER') {
      if (!(trigger > 0 && onTick(trigger, tick))) return { ok: false, reason: 'Trigger price must be a multiple of the tick size (' + tick + ')' };
      if (quoteOk(quote) && (o.side === 'BUY' ? trigger <= quote.ltp : trigger >= quote.ltp))
        return { ok: false, reason: 'Trigger price for a ' + (o.side === 'BUY' ? 'buy stop must be above' : 'sell stop must be below') + ' the last price' };
    }
    var sl = 'sl' in ch ? ch.sl : o.sl, tp = 'tp' in ch ? ch.tp : o.tp;
    if (sl || tp) { var why = bracketError(o.side, refPrice({ type: o.type, price: price, trigger: trigger }, quote), sl, tp, tick); if (why) return { ok: false, reason: why }; }
    if ('qty' in ch && !(ch.qty > 0 && ch.qty % 1 === 0)) return { ok: false, reason: 'Quantity must be a whole number above zero' };
    o.price = price; o.trigger = trigger;
    if ('qty' in ch) o.qty = ch.qty;
    if ('sl' in ch || 'tp' in ch) { o.sl = sl || 0; o.tp = tp || 0; }
    if (quoteOk(quote) && quote.open) tryFill(acct, o, quote, now);
    return { ok: true };
  }
  /* Add or move the SL and target of an open position (an SL-M stop and a limit target that cancel each other). */
  function protect(acct, key, ch, quote, now) {
    var p = acct.pos[key];
    if (!p || !p.qty) return { ok: false, reason: 'There is no open position' };
    var tick = p.inst.tick || 0.05, long = p.qty > 0, ltp = quoteOk(quote) ? quote.ltp : p.avg, kind = long ? 'long' : 'short';
    if (ch.sl && !onTick(ch.sl, tick)) return { ok: false, reason: 'Stop-loss must be a multiple of the tick size (' + tick + ')' };
    if (ch.tp && !onTick(ch.tp, tick)) return { ok: false, reason: 'Target must be a multiple of the tick size (' + tick + ')' };
    if (ch.sl && (long ? ch.sl >= ltp : ch.sl <= ltp)) return { ok: false, reason: 'Stop-loss must be ' + (long ? 'below' : 'above') + ' the last price for a ' + kind + ' position' };
    if (ch.tp && (long ? ch.tp <= ltp : ch.tp >= ltp)) return { ok: false, reason: 'Target must be ' + (long ? 'above' : 'below') + ' the last price for a ' + kind + ' position' };
    var mine = acct.orders.filter(function (x) { return x.key === key && x.role && (x.status === 'OPEN' || x.status === 'TRIGGER'); });
    var cur = { sl: mine.filter(function (x) { return x.role === 'sl'; })[0], tp: mine.filter(function (x) { return x.role === 'tp'; })[0] };
    var group = (cur.sl || cur.tp || {}).oco || 'p' + (++acct.seq), side = long ? 'SELL' : 'BUY';
    if (ch.sl) { if (cur.sl) cur.sl.trigger = ch.sl; else addExit(acct, key, p.inst, side, Math.abs(p.qty), p.product, 'sl', ch.sl, group, now); }
    if (ch.tp) { if (cur.tp) cur.tp.price = ch.tp; else addExit(acct, key, p.inst, side, Math.abs(p.qty), p.product, 'tp', ch.tp, group, now); }
    return { ok: true };
  }
  function tryFill(acct, o, q, now) {
    var tick = o.inst.tick || 0.05, slip = opts(acct.settings).slip;
    if (o.status === 'TRIGGER') {
      if (!(o.side === 'BUY' ? q.ltp >= o.trigger : q.ltp <= o.trigger)) return null;
      if (o.type === 'SLM') return fill(acct, o, marketPrice(q, o.side, tick, slip), now);
      o.status = 'OPEN';   // a triggered stop-limit becomes a limit order
    }
    if (o.type === 'MARKET' || o.type === 'SLM') return fill(acct, o, marketPrice(q, o.side, tick, slip), now);
    var px = bookOk(q, o.side) ? (o.side === 'BUY' ? q.ask : q.bid) : q.ltp;
    if (o.side === 'BUY' ? px <= o.price : px >= o.price) return fill(acct, o, o.side === 'BUY' ? Math.min(o.price, px) : Math.max(o.price, px), now);
    return null;
  }
  /* A live quote for one contract: try every working order on it. Returns the trades it caused. */
  function onQuote(acct, key, q, now) {
    if (!quoteOk(q) || !q.open) return [];
    var out = [];
    acct.orders.forEach(function (o) { if (o.key === key && (o.status === 'OPEN' || o.status === 'TRIGGER')) { var t = tryFill(acct, o, q, now); if (t) out.push(t); } });
    return out;
  }
  /* Replay: the path a candle's price is assumed to take (open, nearer extreme, other extreme, close), with every order
     price it passes on the way inserted, so orders fill at their own price and a gap fills at the open. */
  function pathPoints(bar, levels) {
    var bull = bar.close >= bar.open, pts = [bar.open, bull ? bar.low : bar.high, bull ? bar.high : bar.low, bar.close], out = [pts[0]];
    for (var i = 1; i < pts.length; i++) {
      var a = pts[i - 1], b = pts[i], lo = Math.min(a, b), hi = Math.max(a, b);
      levels.filter(function (l) { return l > lo && l < hi; }).sort(function (x, y) { return b > a ? x - y : y - x; }).forEach(function (l) { out.push(l); });
      out.push(b);
    }
    return out;
  }
  /* Replay one revealed candle of a contract against its working orders. Fills are stamped with the candle's time. */
  function replayBar(acct, key, bar) {
    var levels = [], now = bar.time * 1000, out = [];
    acct.orders.forEach(function (o) {
      if (o.key === key && (o.status === 'OPEN' || o.status === 'TRIGGER')) { if (o.price) levels.push(o.price); if (o.trigger) levels.push(o.trigger); }
    });
    pathPoints(bar, levels).forEach(function (px) { out = out.concat(onQuote(acct, key, { ltp: px, open: true }, now)); });
    return out;
  }
  function cancel(acct, id, why) {
    var o = acct.orders.filter(function (x) { return x.id === id; })[0];
    if (o && (o.status === 'OPEN' || o.status === 'TRIGGER')) { o.status = 'CANCELLED'; o.reason = why || 'Cancelled by you'; return true; }
    return false;
  }
  /* Close a position at market (used by Exit, Exit all and the intraday square-off). */
  function exitPosition(acct, key, q, now, product, tag) {
    var p = acct.pos[key];
    if (!p || !p.qty) return null;
    return place(acct, { key: key, inst: p.inst, side: p.qty > 0 ? 'SELL' : 'BUY', qty: Math.abs(p.qty), type: 'MARKET', product: product || p.product, tag: tag || '' }, q, now);
  }
  /* Spot levels: a stop-loss and target on an option (or future) position, set on its underlying's price.
     spotBias: +1 when the position gains as the underlying rises (long call, short put, long future), −1 when it falls. */
  function spotBias(inst, qty) {
    if (!qty) return 0;
    if (inst.kind !== 'OPTION') return sign(qty);
    var pe = /PE$/.test(String(inst.opt || inst.symbol));
    return (pe ? -1 : 1) * sign(qty);
  }
  /* Sets (or, with 0, removes) a position's spot stop-loss and target, given the underlying's price now. */
  function setSpotLevels(acct, key, lv, spot) {
    var p = acct.pos[key];
    if (!p || !p.qty) return { ok: false, reason: 'No open position' };
    var b = spotBias(p.inst, p.qty), sl = lv.sl === undefined ? p.spotSl : lv.sl, tp = lv.tp === undefined ? p.spotTp : lv.tp;
    var up = b > 0 ? 'below' : 'above', dn = b > 0 ? 'above' : 'below';
    if (sl && spot && (b > 0 ? sl >= spot : sl <= spot)) return { ok: false, reason: 'The spot stop-loss must be ' + up + ' the spot price (' + spot + ') for this position' };
    if (tp && spot && (b > 0 ? tp <= spot : tp >= spot)) return { ok: false, reason: 'The spot target must be ' + dn + ' the spot price (' + spot + ') for this position' };
    p.spotSl = sl || null; p.spotTp = tp || null;
    return { ok: true };
  }
  /* Positions on this underlying whose spot stop-loss or target the price has reached. */
  function spotHits(acct, name, spot) {
    var out = [];
    Object.keys(acct.pos).forEach(function (k) {
      var p = acct.pos[k];
      if (!p.qty || !p.inst || p.inst.name !== name || !(p.spotSl || p.spotTp)) return;
      var b = spotBias(p.inst, p.qty);
      if (p.spotSl && (b > 0 ? spot <= p.spotSl : spot >= p.spotSl)) out.push({ key: k, kind: 'sl', level: p.spotSl });
      else if (p.spotTp && (b > 0 ? spot >= p.spotTp : spot <= p.spotTp)) out.push({ key: k, kind: 'tp', level: p.spotTp });
    });
    return out;
  }
  /* Intraday square-off, like a broker's risk system: cancel working MIS orders on these contracts, close MIS positions. */
  function squareOffMis(acct, keys, quotes, now) {
    acct.orders.forEach(function (o) { if (keys.indexOf(o.key) >= 0 && o.product === 'MIS' && (o.status === 'OPEN' || o.status === 'TRIGGER')) { o.status = 'CANCELLED'; o.reason = 'Intraday square-off'; } });
    return keys.map(function (k) { var p = acct.pos[k]; return p && p.qty && p.product === 'MIS' ? exitPosition(acct, k, quotes[k], now, 'MIS') : null; }).filter(Boolean);
  }
  /* New trading day: day orders lapse, and yesterday's result goes into the history. */
  function rollover(acct, day) {
    if (acct.day === day) return false;
    if (acct.day) {
      var today = acct.trades.filter(function (t) { return t.day === acct.day; });
      acct.history.push({ day: acct.day, trades: today.length, realized: r2(today.reduce(function (s, t) { return s + t.realized; }, 0)), charges: r2(today.reduce(function (s, t) { return s + t.charges; }, 0)) });
    }
    acct.orders.forEach(function (o) { if (o.status === 'OPEN' || o.status === 'TRIGGER') { o.status = 'CANCELLED'; o.reason = 'Day order expired'; } });
    acct.day = day;
    return true;
  }
  return { spotBias: spotBias, setSpotLevels: setSpotLevels, spotHits: spotHits, strategyMargin: strategyMargin, applyStrikes: applyStrikes, stepStrike: stepStrike, migrate: migrate, RATES: RATES, DEFAULTS: DEFAULTS, segment: segment, charges: charges, margin: margin, newAccount: newAccount, funds: funds,
    place: place, onQuote: onQuote, modify: modify, protect: protect, optionStats: optionStats, optionMargin: optionMargin, STRATEGIES: STRATEGIES, buildStrategy: buildStrategy, pathPoints: pathPoints, replayBar: replayBar, cancel: cancel, exitPosition: exitPosition, squareOffMis: squareOffMis, rollover: rollover, roundTick: roundTick };
});
