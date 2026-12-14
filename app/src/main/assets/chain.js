/* ChartDesk option chain and cart: pure logic, no screen code.
   IV and delta use Black-76 on the forward price for the option's expiry (the standard for index options, and exact for
   MCX options on futures); the forward comes from spot and the future, compounding the future's carry to the option's
   expiry. Cart legs: { key, side: 'BUY' | 'SELL', lots, type: 'MARKET' | 'LIMIT', price, inst: { name, expiry, strike, opt, lot } }. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CHAIN = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var RATE = 0.065;   // a year, for discounting

  function ncdf(x) {   // standard normal distribution, accurate to about 1e-7
    var t = 1 / (1 + 0.2316419 * Math.abs(x)), d = 0.3989422804014327 * Math.exp(-x * x / 2);
    var p = d * t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
    return x > 0 ? 1 - p : p;
  }
  function npdf(x) { return 0.3989422804014327 * Math.exp(-0.5 * x * x); }
  function black76(F, K, T, sigma, type, r) {
    r = r == null ? RATE : r;
    var df = Math.exp(-r * Math.max(T, 0)), call = type === 'CE';
    var intr = Math.max(call ? F - K : K - F, 0);
    if (!(T > 0) || !(sigma > 0) || !(F > 0) || !(K > 0)) {
      return { price: df * intr, delta: call ? (F > K ? df : 0) : (F < K ? -df : 0), gamma: 0, theta: 0, vega: 0, rho: 0, intrinsic: intr, timeValue: 0 };
    }
    var sqT = Math.sqrt(T), v = sigma * sqT, d1 = (Math.log(F / K) + 0.5 * v * v) / v, d2 = d1 - v;
    var nd1 = ncdf(d1), nd2 = ncdf(d2), pdf1 = npdf(d1);
    var price = call ? df * (F * nd1 - K * nd2) : df * (K * ncdf(-d2) - F * ncdf(-d1));
    var delta = call ? df * nd1 : df * (nd1 - 1);
    var gamma = (df * pdf1) / (F * v);
    var vega = df * F * pdf1 * sqT / 100;   // per +1% IV point
    var thetaAnn = -(df * F * pdf1 * sigma) / (2 * sqT) + r * price;   // Black-76 dV/dt (negative for long options)
    var theta = thetaAnn / 365;   // per calendar day
    var rho = -T * price / 100;   // per +1% rate
    return { price: price, delta: delta, gamma: gamma, theta: theta, vega: vega, rho: rho, intrinsic: intr, timeValue: Math.max(0, price - intr) };
  }
  function greeks(F, K, T, sigma, type, r) { return black76(F, K, T, sigma, type, r); }
  /* Annualized Realized Volatility (Close-to-Close + Parkinson range blend) from intraday bars. */
  function realizedVol(bars, lookback, barMin, exch) {
    if (!bars || bars.length < 6) return null;
    var n = Math.min(bars.length, Math.max(10, lookback || 30));
    var slice = bars.slice(-n), bm = barMin || 1, dayMins = exch === 'MCX' ? 870 : exch === 'CRYPTO' ? 1440 : 375;
    var ann = Math.sqrt((252 * dayMins) / bm), rets = [], pkSum = 0, pkN = 0;
    for (var i = 1; i < slice.length; i++) {
      var a = slice[i - 1], b = slice[i];
      if (a && b && a.close > 0 && b.close > 0 && b.time - a.time <= bm * 60 * 5) {
        rets.push(Math.log(b.close / a.close));
      }
      if (b && b.high > 0 && b.low > 0 && b.high >= b.low) {
        var hl = Math.log(b.high / b.low);
        pkSum += hl * hl; pkN++;
      }
    }
    if (rets.length < 4) return null;
    var mean = rets.reduce(function (s, x) { return s + x; }, 0) / rets.length, vSum = 0;
    for (var j = 0; j < rets.length; j++) { var d = rets[j] - mean; vSum += d * d; }
    var ccVol = Math.sqrt(vSum / Math.max(1, rets.length - 1)) * ann;
    var pkVol = pkN >= 4 ? Math.sqrt(pkSum / (4 * pkN * Math.LN2)) * ann : ccVol;
    return Math.max(0.03, Math.min(2.5, 0.55 * ccVol + 0.45 * pkVol));
  }
  /* IV vs RV drag & premium efficiency metrics for option buyers vs sellers. */
  function ivRvDrag(o) {
    o = o || {};
    var iv = o.iv, rv = o.rv, prem = o.prem || 0, thetaDay = o.thetaDay || 0, spreadPct = o.spreadPct || 0, spot = o.spot || 0, delta = Math.abs(o.delta || 0.5);
    var ratio = iv > 0 && rv > 0 ? iv / rv : null;
    var spreadVol = iv > 0 && rv > 0 ? (iv - rv) * 100 : null;   // IV - RV in vol points
    var thetaHrPct = prem > 0 ? (Math.abs(thetaDay) / 6.25) / prem * 100 : 0;   // % of option premium burned per trading hour
    var thetaDragBps = spot > 0 ? (Math.abs(thetaDay) / 6.25) / (spot * Math.max(0.15, delta)) * 10000 : 0;   // equivalent underlying bps/hr
    var spreadBps = prem > 0 && spot > 0 ? (prem * (spreadPct / 100)) / (spot * Math.max(0.15, delta)) * 10000 : spreadPct * 15;
    var ivPremBps = spreadVol != null ? Math.max(0, spreadVol) * 1.2 : 0;
    var totalDragBps = +(thetaDragBps + spreadBps + ivPremBps).toFixed(1);
    var regime = ratio == null ? 'UNKNOWN' : ratio >= 1.45 ? 'EXTREME_IV' : ratio >= 1.18 ? 'RICH_VOL' : ratio <= 0.88 ? 'CHEAP_VOL' : 'FAIR_VOL';
    return { iv: iv, rv: rv, ivRvRatio: ratio != null ? +ratio.toFixed(2) : null, ivSpreadPts: spreadVol != null ? +spreadVol.toFixed(2) : null,
      thetaHrPct: +thetaHrPct.toFixed(2), thetaDragBps: +thetaDragBps.toFixed(1), spreadBps: +spreadBps.toFixed(1),
      totalDragBps: totalDragBps, volRegime: regime };
  }
  /* Aggregate net Delta, Gamma, Theta/day and Vega across all open positions. */
  function portfolioGreeks(posMap, quotes, spotFn, yearsFn, r) {
    var netDelta = 0, netGamma = 0, netTheta = 0, netVega = 0, grossNotional = 0, count = 0;
    Object.keys(posMap || {}).forEach(function (k) {
      var p = posMap[k];
      if (!p || !p.qty || !p.inst) return;
      var inst = p.inst, q = (quotes && quotes[k]) || {}, ltp = q.ltp || p.avg || 0;
      count++;
      if (inst.kind === 'OPTION' && inst.strike > 0) {
        var S = spotFn ? spotFn(inst) : 0, T = yearsFn ? yearsFn(inst) : 7 / 365;
        if (S > 0 && T > 0) {
          var iv = ltp > 0 ? (impliedVol(ltp, S, inst.strike, T, inst.opt, r) || 0.16) : 0.16;
          var g = black76(S, inst.strike, T, iv, inst.opt, r);
          netDelta += p.qty * g.delta; netGamma += p.qty * g.gamma;
          netTheta += p.qty * g.theta; netVega += p.qty * g.vega;
          grossNotional += Math.abs(p.qty * S);
        }
      } else {
        netDelta += p.qty;
        grossNotional += Math.abs(p.qty * ltp);
      }
    });
    return { count: count, netDelta: +netDelta.toFixed(2), netGamma: +netGamma.toFixed(4),
      netTheta: +netTheta.toFixed(2), netVega: +netVega.toFixed(2), grossNotional: Math.round(grossNotional) };
  }
  /* The volatility that prices the option at `price`, or null when no volatility can (below intrinsic value, at expiry). */
  function impliedVol(price, F, K, T, type, r) {
    r = r == null ? RATE : r;
    if (!(T > 0) || !(price > 0) || !(F > 0) || !(K > 0)) return null;
    var df = Math.exp(-r * T), call = type === 'CE', lowest = df * Math.max(call ? F - K : K - F, 0), highest = df * (call ? F : K);
    if (price <= lowest + 1e-9 || price >= highest) return null;
    var lo = 1e-4, hi = 5;
    for (var k = 0; k < 100; k++) {
      var mid = (lo + hi) / 2;
      if (black76(F, K, T, mid, type, r).price > price) hi = mid; else lo = mid;
    }
    return (lo + hi) / 2;
  }
  /* A strategy's P&L across underlying prices, for its graph. legs: { type: 'CE'|'PE'|'FUT', strike, qty (+ bought, − sold),
     avg (entry), ltp (now), T (years to expiry) }. "today" prices each option at the volatility its live price implies
     (Black-76 on the underlying), "expiry" at intrinsic value; realized adds a closed leg's booked P&L. */
  function stratCurve(legs, und, o) {
    o = o || {};
    var realized = o.realized || 0, opts = legs.filter(function (l) { return l.type !== 'FUT'; }), ks = opts.map(function (l) { return l.strike; });
    var ivs = legs.map(function (l) { return l.type === 'FUT' ? null : impliedVol(l.ltp, und, l.strike, l.T, l.type) || 0.15; });
    var expAt = function (S) { var v = realized; legs.forEach(function (l) { v += l.qty * ((l.type === 'FUT' ? S : l.type === 'CE' ? Math.max(S - l.strike, 0) : Math.max(l.strike - S, 0)) - l.avg); }); return v; };
    var todayAt = function (S) { var v = realized; legs.forEach(function (l, i) { v += l.qty * ((l.type === 'FUT' ? S : black76(S, l.strike, l.T, ivs[i], l.type).price) - l.avg); }); return v; };
    // breakevens and the extremes at expiry: the payoff is straight between strikes, so its kinks and both ends decide them
    var kinks = [0].concat(ks.concat(legs.filter(function (l) { return l.type === 'FUT'; }).map(function (l) { return l.avg; })).sort(function (a, b) { return a - b; })), kv = kinks.map(expAt), be = [];
    var slopeHi = legs.reduce(function (z, l) { return z + (l.type === 'CE' || l.type === 'FUT' ? l.qty : 0); }, 0);
    for (var j = 1; j < kinks.length; j++) { var a = kv[j - 1], b = kv[j]; if ((a < 0 && b > 0) || (a > 0 && b < 0)) be.push(+(kinks[j - 1] - a * (kinks[j] - kinks[j - 1]) / (b - a)).toFixed(2)); }
    var top = kinks[kinks.length - 1], vTop = kv[kv.length - 1];
    if (slopeHi && vTop && (vTop > 0) !== (slopeHi > 0)) be.push(+(top - vTop / slopeHi).toFixed(2));
    // the price range shown: two standard deviations to expiry, wide enough for every strike and breakeven
    var vol = 0, nv = 0, Tm = 0;
    opts.forEach(function (l) { var iv = ivs[legs.indexOf(l)]; vol += iv; nv++; Tm = Math.max(Tm, l.T || 0); });
    vol = nv ? vol / nv : 0.15; Tm = Tm || 7 / 365;
    var half = Math.max(und * 0.01, 2 * vol * Math.sqrt(Tm) * und);
    be.forEach(function (x) { half = Math.max(half, 1.5 * Math.abs(x - und)); });
    ks.forEach(function (k) { half = Math.max(half, 1.15 * Math.abs(k - und)); });
    var lo = Math.max(und * 0.5, und - half), hi = und + half, xs = [], n = 80;
    for (var i = 0; i <= n; i++) xs.push(lo + (hi - lo) * i / n);
    kinks.forEach(function (k) { if (k > lo && k < hi && xs.indexOf(k) < 0) xs.push(k); });
    xs.sort(function (a, b) { return a - b; });
    var now = 0;
    legs.forEach(function (l) { now += l.qty * (l.ltp - l.avg); });
    var r2 = function (v) { return Math.round(v * 100) / 100; };
    return { xs: xs, expiry: xs.map(expAt), today: xs.map(todayAt), now: r2(now + realized), und: und, lo: lo, hi: hi, breakevens: be,
      maxProfit: slopeHi > 0 ? Infinity : r2(Math.max.apply(null, kv)), maxLoss: slopeHi < 0 ? -Infinity : r2(Math.min.apply(null, kv)) };
  }
  function forward(spot, fut, tOpt, tFut) {
    if (!(spot > 0) || !(fut > 0) || !(tFut > 0)) return spot;
    return spot * Math.pow(fut / spot, Math.max(tOpt, 0) / tFut);
  }
  function oiChange(oi, pct) { return isFinite(pct) && pct > -100 ? oi - oi / (1 + pct / 100) : null; }
  function rows(options) {
    var by = {};
    options.forEach(function (o) { var r = by[o.strike] = by[o.strike] || { strike: o.strike, ce: null, pe: null }; if (o.opt === 'CE') r.ce = o; else if (o.opt === 'PE') r.pe = o; });
    return Object.keys(by).map(Number).sort(function (a, b) { return a - b; }).map(function (k) { return by[k]; });
  }
  function liveWindow(n, first, last, pad) { return [Math.max(0, first - pad), Math.min(n - 1, last + pad)]; }
  function batches(list, size) { var out = []; for (var i = 0; i < list.length; i += size) out.push(list.slice(i, i + size)); return out; }

  /* ---------- the cart ---------- */
  function cartAdd(cart, leg) {
    if (cart.length && cart[0].inst.name !== leg.inst.name) return { clash: cart[0].inst.name };
    return { cart: cart.concat([leg]) };
  }
  function executionOrder(legs) {   // hedges first: every bought leg before any sold one, otherwise as listed
    return legs.filter(function (l) { return l.side === 'BUY'; }).concat(legs.filter(function (l) { return l.side !== 'BUY'; }));
  }
  /* Places legs in order with placeFn(leg) -> { ok, reason }; stops at the first refusal so a sale is never left unhedged. */
  function execute(legs, placeFn) {
    var placed = [];
    for (var i = 0; i < legs.length; i++) {
      var r = placeFn(legs[i]);
      if (!r || !r.ok) return { placed: placed, rejected: { leg: legs[i], reason: (r && r.reason) || 'refused' } };
      placed.push(legs[i]);
    }
    return { placed: placed, rejected: null };
  }
  function expiredLegs(cart, today) { return cart.filter(function (l) { return l.inst.expiry && l.inst.expiry < today; }); }
  /* The legs as { type, strike, qty, price } for the paper account's stats and margin, or null while a price is missing. */
  function cartPl(cart, priceOf) {
    var out = [];
    for (var i = 0; i < cart.length; i++) {
      var l = cart[i], px = l.type === 'LIMIT' && l.price > 0 ? l.price : priceOf(l);
      if (!(px > 0)) return null;
      out.push({ type: l.inst.opt, strike: l.inst.strike, qty: (l.side === 'BUY' ? 1 : -1) * l.lots * (l.inst.lot || 1), price: px });
    }
    return out;
  }

  /* ---------- targets, stop-losses and colours ---------- */
  /* '' when a leg's stop-loss and target sit on the right side of its price (either may be left empty). */
  function levelCheck(side, price, sl, tp) {
    var buy = side === 'BUY';
    if (sl > 0 && (buy ? sl >= price : sl <= price)) return 'The stop-loss must be ' + (buy ? 'below' : 'above') + ' the price';
    if (tp > 0 && (buy ? tp <= price : tp >= price)) return 'The target must be ' + (buy ? 'above' : 'below') + ' the price';
    return '';
  }
  /* A group's P&L over its legs' positions: closed legs count through their realized P&L. */
  function groupPnl(keys, pos, marks) {
    var pnl = 0;
    keys.forEach(function (k) { var p = pos[k]; if (p) pnl += ((marks[k] > 0 ? marks[k] : p.avg) - p.avg) * p.qty + (p.realized || 0); });
    return pnl;
  }
  function groupHit(pnl, target, stop) { return target > 0 && pnl >= target ? 'target' : stop > 0 && pnl <= -stop ? 'stop' : ''; }
  /* The group's open legs, shorts first: a group is never left short and unhedged while it exits. */
  function exitOrder(keys, pos) {
    var open = keys.filter(function (k) { return pos[k] && pos[k].qty; });
    return open.filter(function (k) { return pos[k].qty < 0; }).concat(open.filter(function (k) { return pos[k].qty > 0; }));
  }
  function itm(strike, und, opt) { return opt === 'CE' ? strike < und : strike > und; }
  function maxOi(rows, oiOf) {
    var best = { ce: null, pe: null }, top = { ce: 0, pe: 0 };
    rows.forEach(function (r) { ['ce', 'pe'].forEach(function (s) { var v = r[s] ? oiOf(r[s]) : 0; if (v > top[s]) { top[s] = v; best[s] = r.strike; } }); });
    return best;
  }

  /* Put-call ratio: total put OI over total call OI across the chain. */
  function pcr(rows, oiOf) {
    var ce = 0, pe = 0;
    rows.forEach(function (r) { var a = +oiOf(r.ce) || 0, b = +oiOf(r.pe) || 0; ce += a; pe += b; });
    return { ce: ce, pe: pe, pcr: ce > 0 ? pe / ce : null };
  }
  /* Max pain: the strike where, if the index settled there, call and put buyers together would be paid the least. */
  function maxPain(rows, oiOf) {
    var best = null, any = rows.some(function (r) { return (+oiOf(r.ce) || 0) + (+oiOf(r.pe) || 0) > 0; });
    if (!any) return null;
    rows.forEach(function (s) {
      var pay = 0;
      rows.forEach(function (r) { pay += (+oiOf(r.ce) || 0) * Math.max(s.strike - r.strike, 0) + (+oiOf(r.pe) || 0) * Math.max(r.strike - s.strike, 0); });
      if (!best || pay < best.payout) best = { strike: s.strike, payout: pay };
    });
    return best;
  }
  /* PCR and max pain through the session: at each time, every option counts with its latest OI up to then.
     legs: [{ strike, ce: [{ time, oi }], pe: [...] }] (times ascending); times ascending. Null before any OI. */
  function sessionSeries(legs, times) {
    var at = legs.map(function () { return { ce: -1, pe: -1 }; });
    return times.map(function (t) {
      var rows = legs.map(function (l, i) {
        var p = at[i];
        while (p.ce + 1 < l.ce.length && l.ce[p.ce + 1].time <= t) p.ce++;
        while (p.pe + 1 < l.pe.length && l.pe[p.pe + 1].time <= t) p.pe++;
        return { strike: l.strike, ce: { oi: p.ce >= 0 ? l.ce[p.ce].oi : 0 }, pe: { oi: p.pe >= 0 ? l.pe[p.pe].oi : 0 } };
      });
      var oiOf = function (o) { return o.oi; }, pc = pcr(rows, oiOf);
      if (pc.ce + pc.pe <= 0) return null;
      var mp = maxPain(rows, oiOf);
      return { time: t, pcr: pc.pcr, maxPain: mp ? mp.strike : null, ce: pc.ce, pe: pc.pe };
    });
  }
  return { npdf: npdf, greeks: greeks, realizedVol: realizedVol, ivRvDrag: ivRvDrag, portfolioGreeks: portfolioGreeks, stratCurve: stratCurve, levelCheck: levelCheck, pcr: pcr, maxPain: maxPain, sessionSeries: sessionSeries, groupPnl: groupPnl, groupHit: groupHit, exitOrder: exitOrder, itm: itm, maxOi: maxOi, RATE: RATE, black76: black76, impliedVol: impliedVol, forward: forward, oiChange: oiChange, rows: rows, liveWindow: liveWindow, batches: batches,
    cartAdd: cartAdd, executionOrder: executionOrder, execute: execute, expiredLegs: expiredLegs, cartPl: cartPl };
}));
