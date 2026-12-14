/* NeonDesk Quant Brain (brain.js): 100% deterministic math for feature normalization, market regime,
   expected moves, barrier touch probabilities, Kelly sizing, and the structured Quant Packet passed to
   GATE, RISK, ARENA, BRAINML, and the offline Local LLM. Pure logic, zero DOM/network code. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BRAIN = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function clamp(x, lo, hi) { return x < lo ? lo : x > hi ? hi : x; }
  function r2(x) { return Math.round(x * 100) / 100; }
  function r3(x) { return Math.round(x * 1000) / 1000; }
  function ncdf(x) {
    var t = 1 / (1 + 0.2316419 * Math.abs(x)), d = 0.3989422804014327 * Math.exp(-0.5 * x * x);
    var p = d * t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
    return x > 0 ? 1 - p : p;
  }
  function emaLast(vals, len) {
    if (!vals || !vals.length) return null;
    var k = 2 / (len + 1), e = vals[0];
    for (var i = 1; i < vals.length; i++) e = vals[i] * k + e * (1 - k);
    return e;
  }
  function rsiLast(vals, len) {
    if (!vals || vals.length < len + 1) return 50;
    var up = 0, dn = 0, start = Math.max(1, vals.length - len);
    for (var i = start; i < vals.length; i++) {
      var d = vals[i] - vals[i - 1];
      if (d > 0) up += d; else dn -= d;
    }
    return up + dn > 0 ? 100 * up / (up + dn) : 50;
  }
  function atrLast(bars, len) {
    if (!bars || bars.length < 3) return null;
    var n = Math.min(bars.length - 1, len || 14), sum = 0;
    for (var i = bars.length - n; i < bars.length; i++) {
      var c = bars[i], p = bars[i - 1];
      sum += Math.max(c.high - c.low, Math.abs(c.high - p.close), Math.abs(c.low - p.close));
    }
    return sum / n;
  }
  function sessionVwapStats(bars) {
    if (!bars || !bars.length) return { vwap: null, std: 0, z: 0, hi: null, lo: null };
    var last = bars[bars.length - 1], day = Math.floor((last.time + 19800) / 86400);
    var cum = 0, vw = 0, m2 = 0, hi = -Infinity, lo = Infinity;
    for (var i = 0; i < bars.length; i++) {
      var b = bars[i];
      if (Math.floor((b.time + 19800) / 86400) !== day) continue;
      var tp = (b.high + b.low + b.close) / 3, v = b.volume > 0 ? b.volume : 1;
      var nv = cum + v, dv = tp - vw;
      vw = nv > 0 ? vw + (v / nv) * dv : tp;
      m2 += v * dv * (tp - vw); cum = nv;
      if (b.high > hi) hi = b.high;
      if (b.low < lo) lo = b.low;
    }
    var std = cum > 0 ? Math.sqrt(Math.max(0, m2 / cum)) : 0;
    var z = std > 0 ? (last.close - vw) / std : 0;
    return { vwap: vw || null, std: std, z: clamp(z, -4, 4), hi: isFinite(hi) ? hi : null, lo: isFinite(lo) ? lo : null };
  }
  function trailMovePct(bars, mins) {
    if (!bars || bars.length < 2) return 0;
    var last = bars[bars.length - 1], cut = last.time - (mins || 30) * 60, day = Math.floor((last.time + 19800) / 86400), base = null;
    for (var i = bars.length - 1; i >= 0; i--) {
      if (Math.floor((bars[i].time + 19800) / 86400) !== day) break;
      base = bars[i];
      if (bars[i].time <= cut) break;
    }
    return base && base.close > 0 ? (last.close / base.close - 1) * 100 : 0;
  }

  /* Expected 1-sigma move over `horizonMin` minutes, plus probability of touching target/stop. */
  function expectedMove(spot, annVol, horizonMin, exch) {
    if (!(spot > 0) || !(annVol > 0)) return { pts: 0, pct: 0 };
    var dayMins = exch === 'MCX' ? 870 : exch === 'CRYPTO' ? 1440 : 375;
    var tYr = Math.max(1, horizonMin || 15) / (252 * dayMins);
    var pct = annVol * Math.sqrt(tYr) * 100;
    return { pts: r2(spot * pct / 100), pct: r3(pct) };
  }
  function touchProb(spot, targetDistPts, annVol, horizonMin, exch) {
    var em = expectedMove(spot, annVol, horizonMin, exch);
    if (!(em.pts > 0) || !(targetDistPts > 0)) return 0.5;
    var z = Math.abs(targetDistPts) / em.pts;
    return clamp(2 * (1 - ncdf(z)), 0.01, 0.99);
  }
  /* Fractional Quarter-Kelly sizing bounded by hard per-trade risk cap. */
  function kellySize(pWin, payoff, maxRiskFrac, mult) {
    var p = clamp(pWin || 0.5, 0.05, 0.95), b = Math.max(0.25, payoff || 1), q = 1 - p;
    var raw = (p * b - q) / b;
    var frac = raw <= 0 ? 0 : Math.min(maxRiskFrac || 0.01, raw * (mult || 0.25));
    return { rawKelly: r3(Math.max(0, raw)), allocFrac: r3(frac), edgePositive: raw > 0 };
  }

  /* Extract normalized feature vector for BRAINML & GATE. */
  function features(ctx) {
    ctx = ctx || {};
    var bars = ctx.bars || [], m = ctx.mood || {}, fl = m.flow || {}, parts = fl.parts || {}, g = m.gate || {};
    var closes = bars.slice(-40).map(function (b) { return b.close; });
    var spot = ctx.spot || (closes.length ? closes[closes.length - 1] : 0);
    var vs = sessionVwapStats(bars);
    var atr = atrLast(bars, 14), atrPct = spot > 0 && atr ? (atr / spot) * 100 : 0.12;
    var e9 = emaLast(closes, 9), e21 = emaLast(closes, 21);
    var emaSlope = spot > 0 && e9 && e21 ? clamp(((e9 - e21) / Math.max(atr || spot * 0.001, 1e-6)), -2.5, 2.5) : 0;
    var rsiZ = clamp((rsiLast(closes, 14) - 50) / 20, -2, 2);
    var tm30 = trailMovePct(bars, 30), busyCut = ctx.busyCut || 0.16;
    var busyRatio = busyCut > 0 ? clamp(Math.abs(tm30) / busyCut, 0, 3) : 0;
    var flowScore = fl.state != null && isFinite(fl.score) ? clamp(fl.score, -1, 1) : 0;
    var oiBias = m.oi && m.oi.state != null ? m.oi.state : 0;
    var oimBias = parts.oim && parts.oim.state != null ? parts.oim.state : 0;
    var wmpcr = parts.wmpcr && parts.wmpcr.state != null ? parts.wmpcr.state : 0;
    var breadth = parts.breadth && parts.breadth.state != null ? parts.breadth.state : 0;
    var bninv = parts.bninv && parts.bninv.state != null ? parts.bninv.state : 0;
    var nowMs = ctx.nowMs || Date.now(), dIst = new Date(nowMs + 19800000);
    var mIst = dIst.getUTCHours() * 60 + dIst.getUTCMinutes();
    var todFrac = clamp((mIst - 555) / 375, 0, 1);
    var chaseZ = clamp(Math.abs(vs.z), 0, 4);
    var ivRv = ctx.ivRv && ctx.ivRv.ivRvRatio != null ? ctx.ivRv.ivRvRatio : 1;
    var ivRvZ = clamp((ivRv - 1) * 2, -2, 2);
    return {
      flow: r3(flowScore), vwapZ: r3(vs.z), emaSlope: r3(emaSlope), rsiZ: r3(rsiZ),
      oiBias: oiBias, oimBias: oimBias, wmpcr: wmpcr, breadth: breadth, bninv: bninv,
      atrPct: r3(atrPct), busyRatio: r3(busyRatio), chaseZ: r3(chaseZ), ivRvZ: r3(ivRvZ),
      todFrac: r3(todFrac), tm30Pct: r3(tm30), vwap: vs.vwap, dayHi: vs.hi, dayLo: vs.lo,
      gateCode: g.label === 'Longs only' ? 1 : g.label === 'Shorts only' ? -1 : g.label === 'Stand aside' ? 2 : 0
    };
  }

  /* Deterministic regime classification. */
  function regime(ctx, feat, ivRv) {
    var m = (ctx && ctx.mood) || {}, g = m.gate || {}, vix = m.vix || {}, ev = m.event || {};
    if (ev.block || g.label === 'Stand aside' || (vix && vix.spike)) return { code: 'SHOCK_EVENT', label: 'Event / Shock', buyOptOk: false, sellOptOk: false };
    if (feat.busyRatio > 1.05) return { code: 'CHOP_BUSY', label: 'Extended / Busy', buyOptOk: false, sellOptOk: ivRv && ivRv.ivRvRatio >= 1.15 };
    if (Math.abs(feat.flow) >= 0.55 && Math.abs(feat.emaSlope) >= 0.45) {
      if (ivRv && ivRv.volRegime === 'CHEAP_VOL') return { code: 'TREND_QUIET', label: 'Clean Trend (Cheap IV)', buyOptOk: true, sellOptOk: false };
      return { code: 'TREND_EXPAND', label: 'Directional Trend', buyOptOk: !(ivRv && ivRv.volRegime === 'EXTREME_IV'), sellOptOk: !!(ivRv && ivRv.volRegime === 'RICH_VOL') };
    }
    if (ivRv && (ivRv.volRegime === 'RICH_VOL' || ivRv.volRegime === 'EXTREME_IV')) return { code: 'RANGE_DECAY', label: 'Range / Theta Decay', buyOptOk: false, sellOptOk: true };
    return { code: 'BALANCED', label: 'Balanced / Neutral', buyOptOk: false, sellOptOk: false };
  }

  /* Build the complete deterministic Quant Snapshot for a market. */
  function snapshot(ctx) {
    ctx = ctx || {};
    var C = ctx.CHAIN || (typeof CHAIN !== 'undefined' ? CHAIN : null);
    var ML = ctx.BRAINML || (typeof BRAINML !== 'undefined' ? BRAINML : null);
    var bars = ctx.bars || [], spot = ctx.spot || (bars.length ? bars[bars.length - 1].close : 0);
    var exch = ctx.exch || 'NSE', barMin = ctx.barMin || 1;
    var rv = C ? C.realizedVol(bars, 30, barMin, exch) : null;
    var atm = ctx.atm || null, atmIv = ctx.atmIv || null, atmGreeks = null, spreadPct = ctx.spreadPct || 0;
    if (C && atm && spot > 0) {
      var F = atm.futPx > 0 ? C.forward(spot, atm.futPx, atm.T || 7 / 365, atm.tFut || 20 / 365) : spot;
      var T = Math.max(1 / 365, atm.T || 7 / 365);
      var ceIv = atm.cePx > 0 ? C.impliedVol(atm.cePx, F, atm.strike, T, 'CE', ctx.rate) : null;
      var peIv = atm.pePx > 0 ? C.impliedVol(atm.pePx, F, atm.strike, T, 'PE', ctx.rate) : null;
      atmIv = ceIv && peIv ? (ceIv + peIv) / 2 : (ceIv || peIv || atmIv);
      var useIv = atmIv || rv || 0.16;
      var ceG = C.black76(F, atm.strike, T, useIv, 'CE', ctx.rate);
      var peG = C.black76(F, atm.strike, T, useIv, 'PE', ctx.rate);
      var skewPts = ceIv && peIv ? r2((peIv - ceIv) * 100) : null;
      if (atm.ceBid > 0 && atm.ceAsk > 0) spreadPct = ((atm.ceAsk - atm.ceBid) / ((atm.ceAsk + atm.ceBid) / 2)) * 100;
      atmGreeks = {
        strike: atm.strike, dteDays: r2(T * 365), ivPct: r2(useIv * 100), skewPts: skewPts,
        straddlePx: r2((atm.cePx || ceG.price) + (atm.pePx || peG.price)),
        ce: { price: r2(ceG.price), delta: r3(ceG.delta), gamma: r3(ceG.gamma * 100), theta: r2(ceG.theta), vega: r2(ceG.vega) },
        pe: { price: r2(peG.price), delta: r3(peG.delta), gamma: r3(peG.gamma * 100), theta: r2(peG.theta), vega: r2(peG.vega) }
      };
    }
    var avgPrem = atmGreeks ? atmGreeks.straddlePx / 2 : 0;
    var avgTheta = atmGreeks ? (Math.abs(atmGreeks.ce.theta) + Math.abs(atmGreeks.pe.theta)) / 2 : 0;
    var ivRv = C ? C.ivRvDrag({ iv: atmIv, rv: rv, prem: avgPrem, thetaDay: avgTheta, spreadPct: spreadPct, spot: spot, delta: 0.5 }) : { totalDragBps: 0, volRegime: 'UNKNOWN' };
    var feat = features(Object.assign({}, ctx, { spot: spot, ivRv: ivRv }));
    var reg = regime(ctx, feat, ivRv);
    var volForMove = atmIv || rv || (ctx.mood && ctx.mood.vix ? ctx.mood.vix.vix / 100 : 0.14);
    var em15 = expectedMove(spot, volForMove, 15, exch);
    var em60 = expectedMove(spot, volForMove, 60, exch);

    // Deterministic baseline probability from Mood + Momentum + Structure (before ML blend)
    var rawLogit = 0.65 * feat.flow + 0.35 * feat.oimBias + 0.25 * feat.wmpcr + 0.20 * feat.breadth + 0.18 * feat.emaSlope + 0.30 * feat.bninv;
    // Penalize confidence in busy/chased regimes (audited Nov-Dec finding: busy = 50% coin flip)
    var damp = feat.busyRatio > 1.0 ? 0.35 : feat.chaseZ > 1.8 ? 0.55 : 1.0;
    var pUpBase = 1 / (1 + Math.exp(-rawLogit * damp));
    var ml = ML ? ML.predict(feat) : null;
    // Blend deterministic prior (55%) with online calibrated BRAINML (45% once trained, else 25%)
    var mlW = ml && ml.n >= 30 ? 0.45 : ml ? 0.25 : 0;
    var pUp = clamp(ml ? (1 - mlW) * pUpBase + mlW * ml.pUp : pUpBase, 0.08, 0.92);
    var pDown = 1 - pUp;
    var dir = pUp >= 0.54 ? 1 : pDown >= 0.54 ? -1 : 0;
    var pWin = Math.max(pUp, pDown);
    var edgePts15 = r2((2 * pWin - 1) * em15.pts);
    var edgePts60 = r2((2 * pWin - 1) * em60.pts);
    var kelly = kellySize(pWin, 1.35, 0.01, 0.25);

    return {
      underlying: ctx.underlying || 'NIFTY',
      spot: r2(spot),
      at: ctx.nowMs || Date.now(),
      pUp: r3(pUp), pDown: r3(pDown), pWin: r3(pWin), dir: dir,
      confidence: r2(Math.abs(pUp - 0.5) * 200),   // 0..100
      expectedMove15m: em15, expectedMove60m: em60,
      edgePts15: edgePts15, edgePts60: edgePts60,
      rvPct: rv != null ? r2(rv * 100) : null,
      atmIvPct: atmIv != null ? r2(atmIv * 100) : null,
      ivRv: ivRv, greeks: atmGreeks, regime: reg,
      kelly: kelly, ml: ml, features: feat
    };
  }

  return { clamp: clamp, ncdf: ncdf, expectedMove: expectedMove, touchProb: touchProb, kellySize: kellySize, features: features, regime: regime, snapshot: snapshot };
}));
