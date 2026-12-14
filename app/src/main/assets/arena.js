/* NeonDesk Strategy & Option-Structure Arena (arena.js): deterministically scores and ranks
   candidate option structures (Naked ATM, Debit Spread, Credit Spread, Iron Condor, Delta-1 Futures,
   Stand Aside) using Black-76 Greeks, IV/RV drag, expected move, and calibrated win probability. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ARENA = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function r1(x) { return Math.round(x * 10) / 10; }
  function r2(x) { return Math.round(x * 100) / 100; }

  function stepFor(u, spot) {
    if (/BANKNIFTY|BANKEX|SENSEX/.test(u || '')) return 100;
    if (/GOLD/.test(u || '')) return 100;
    if (spot > 15000) return 50;
    return spot > 2000 ? 20 : 10;
  }

  function scoreStructures(snap, riskRes) {
    snap = snap || {};
    var u = snap.underlying || 'NIFTY', spot = snap.spot || 0, g = snap.greeks || null;
    var ivRv = snap.ivRv || {}, reg = snap.regime || {}, pWin = snap.pWin || 0.5, dir = snap.dir || 0;
    var em60 = (snap.expectedMove60m && snap.expectedMove60m.pts) || (spot * 0.003);
    var edgePts = snap.edgePts60 || 0, dragBps = ivRv.totalDragBps || 12;
    var dragPts = spot > 0 ? (spot * dragBps / 10000) : 5;
    var ratio = ivRv.ivRvRatio != null ? ivRv.ivRvRatio : 1.0;
    var kAtm = g ? g.strike : Math.round(spot / stepFor(u, spot)) * stepFor(u, spot);
    var step = stepFor(u, spot), sideOpt = dir >= 0 ? 'CE' : 'PE', oppOpt = dir >= 0 ? 'PE' : 'CE';
    var dirLabel = dir > 0 ? 'Bullish' : dir < 0 ? 'Bearish' : 'Neutral';
    var blocked = !!(riskRes && riskRes.hardBlock);
    var busy = reg.code === 'CHOP_BUSY' || reg.code === 'SHOCK_EVENT';

    var candidates = [];

    // 1. Long ATM Option (Directional Debit)
    var atmPrem = g ? (dir >= 0 ? g.ce.price : g.pe.price) : em60 * 0.85;
    var atmThetaHr = g ? Math.abs(dir >= 0 ? g.ce.theta : g.pe.theta) / 6.25 : 2;
    var atmEv = (2 * pWin - 1) * (em60 * 0.52) - atmThetaHr * 1.2 - dragPts * 0.55;
    var atmScore = blocked ? -100 : (dir === 0 ? -25 : (atmEv / Math.max(1, em60 * 0.25)) * 45 + (ratio < 0.95 ? 18 : ratio > 1.25 ? -22 : 0) + (reg.buyOptOk ? 14 : -12));
    candidates.push({
      id: 'LONG_ATM_OPTION',
      name: 'Long ATM ' + sideOpt,
      bias: dirLabel,
      legs: 'BUY ' + kAtm + ' ' + sideOpt,
      evPts: r1(atmEv),
      dragPts: r1(atmThetaHr * 1.2 + dragPts * 0.55),
      rr: '1 : 1.8',
      score: Math.round(Math.max(-99, Math.min(99, atmScore))),
      why: ratio > 1.2 ? 'Penalized by rich IV/RV (' + ratio + 'x) & theta bleed' : dir === 0 ? 'Needs clear directional lean' : 'Clean gamma convexity with manageable vol cost'
    });

    // 2. Debit Vertical Spread (Cuts Theta & Vega Drag by ~55%)
    var otmK = dir >= 0 ? kAtm + 2 * step : kAtm - 2 * step;
    var dvEv = (2 * pWin - 1) * (em60 * 0.44) - atmThetaHr * 0.45 - dragPts * 0.40;
    var dvScore = blocked ? -100 : (dir === 0 ? -15 : (dvEv / Math.max(1, em60 * 0.25)) * 45 + (ratio >= 1.05 && ratio <= 1.55 ? 20 : 6) + (busy ? -15 : 8));
    candidates.push({
      id: 'DEBIT_VERTICAL',
      name: (dir >= 0 ? 'Bull Call' : 'Bear Put') + ' Debit Spread',
      bias: dirLabel,
      legs: 'BUY ' + kAtm + ' ' + sideOpt + ' / SELL ' + otmK + ' ' + sideOpt,
      evPts: r1(dvEv),
      dragPts: r1(atmThetaHr * 0.45 + dragPts * 0.40),
      rr: '1 : 1.4',
      score: Math.round(Math.max(-99, Math.min(99, dvScore))),
      why: 'Offsets ~55% of theta & IV crush while keeping directional payoff'
    });

    // 3. Credit Vertical Spread (Harvests Rich IV with Directional Tilt)
    var crShort = dir >= 0 ? kAtm - step : kAtm + step;
    var crLong = dir >= 0 ? kAtm - 3 * step : kAtm + 3 * step;
    var crEv = (pWin - 0.36) * (em60 * 0.35) + atmThetaHr * 0.55 - dragPts * 0.25;
    var crScore = blocked ? -100 : (dir === 0 ? 5 : (crEv / Math.max(1, em60 * 0.25)) * 38 + (ratio >= 1.15 ? 24 : -14) + (reg.sellOptOk ? 12 : -6));
    candidates.push({
      id: 'CREDIT_VERTICAL',
      name: (dir >= 0 ? 'Bull Put' : 'Bear Call') + ' Credit Spread',
      bias: dirLabel,
      legs: 'SELL ' + crShort + ' ' + oppOpt + ' / BUY ' + crLong + ' ' + oppOpt,
      evPts: r1(crEv),
      dragPts: r1(-atmThetaHr * 0.55 + dragPts * 0.25),
      rr: '1 : 0.6',
      score: Math.round(Math.max(-99, Math.min(99, crScore))),
      why: ratio >= 1.15 ? 'Positive theta + rich IV/RV (' + ratio + 'x) tailwind' : 'Limited vol premium (IV/RV ' + ratio + 'x)'
    });

    // 4. Iron Condor (Neutral Theta Harvest in Range/Decay)
    var icCall = kAtm + 2 * step, icPut = kAtm - 2 * step;
    var icEv = (1 - Math.abs(pWin - 0.5) * 4) * (em60 * 0.22) + atmThetaHr * 0.85 - dragPts * 0.40;
    var icScore = blocked ? -100 : (dir !== 0 ? -18 : 18 + (ratio >= 1.15 ? 26 : -10) + (reg.code === 'RANGE_DECAY' ? 22 : 0) - (busy ? 20 : 0));
    candidates.push({
      id: 'IRON_CONDOR',
      name: 'Iron Condor (Defined Risk)',
      bias: 'Neutral',
      legs: 'SELL ' + icPut + ' PE & ' + icCall + ' CE (wings ±' + (2 * step) + ')',
      evPts: r1(icEv),
      dragPts: r1(-atmThetaHr * 0.85 + dragPts * 0.40),
      rr: '1 : 0.5',
      score: Math.round(Math.max(-99, Math.min(99, icScore))),
      why: dir === 0 && ratio >= 1.15 ? 'Neutral flow + rich IV favours range theta harvest' : 'Risky when directional flow is active'
    });

    // 5. Delta-1 Futures (Zero Theta / Zero IV Crush)
    var futEv = (2 * pWin - 1) * em60 - dragPts * 0.20;
    var futScore = blocked ? -100 : (dir === 0 ? -20 : (futEv / Math.max(1, em60 * 0.35)) * 42 + (ratio >= 1.35 ? 18 : 2) + (g && g.dteDays <= 0.8 ? 14 : 0) - (busy ? 18 : 0));
    candidates.push({
      id: 'FUTURES_DELTA1',
      name: (dir >= 0 ? 'Long' : 'Short') + ' Near Futures (Δ1)',
      bias: dirLabel,
      legs: (dir >= 0 ? 'BUY ' : 'SELL ') + u + ' FUT',
      evPts: r1(futEv),
      dragPts: r1(dragPts * 0.20),
      rr: '1 : 1.5',
      score: Math.round(Math.max(-99, Math.min(99, futScore))),
      why: 'Zero theta & IV crush; best when options are overpriced or 0-DTE'
    });

    // 6. Stand Aside / Cash
    var cashScore = blocked ? 100 : (dir === 0 && ratio < 1.15 ? 55 : busy ? 48 : edgePts < dragPts ? 42 : 10);
    candidates.push({
      id: 'STAND_ASIDE',
      name: 'Stand Aside (Cash)',
      bias: 'Flat',
      legs: 'No new risk',
      evPts: 0,
      dragPts: 0,
      rr: '—',
      score: Math.round(cashScore),
      why: blocked ? 'Hard risk gate active — capital preservation' : edgePts < dragPts ? 'Expected edge (' + r1(edgePts) + ' pts) < drag (' + r1(dragPts) + ' pts)' : 'Optional capital preservation'
    });

    candidates.sort(function (a, b) { return b.score - a.score; });
    return { best: candidates[0], ranked: candidates, edgePts: r1(edgePts), dragPts: r1(dragPts) };
  }

  /* Tournament leaderboard over historical closed trades (grouped by source/setup). */
  function tournament(trades) {
    var by = {};
    (trades || []).forEach(function (t) {
      if (t.pnl == null) return;
      var k = t.source || t.setup || (t.inst && t.inst.kind) || 'Manual';
      var g = by[k] = by[k] || { name: k, n: 0, wins: 0, net: 0, gp: 0, gl: 0 };
      g.n++; g.net += t.pnl;
      if (t.pnl > 0) { g.wins++; g.gp += t.pnl; } else g.gl -= t.pnl;
    });
    return Object.keys(by).map(function (k) {
      var g = by[k];
      return { name: g.name, n: g.n, winRate: g.n ? r1(g.wins / g.n * 100) : 0, pf: g.gl > 0 ? r2(g.gp / g.gl) : (g.gp > 0 ? 9.9 : 0), net: r2(g.net) };
    }).sort(function (a, b) { return b.net - a.net; });
  }

  return { scoreStructures: scoreStructures, tournament: tournament };
}));
