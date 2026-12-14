/* NeonDesk Unified Quant Gate (gate.js): orchestrates BRAIN + BRAINML + CHAIN + RISK + ARENA
   into one deterministic decision packet, and enforces the Golden Hybrid Invariant:
   Local LLM can ONLY APPROVE, REDUCE_50, or VETO — it can NEVER override a deterministic HARD_BLOCK. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GATE = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function evaluate(ctx) {
    ctx = ctx || {};
    var B = ctx.BRAIN || (typeof BRAIN !== 'undefined' ? BRAIN : null);
    var R = ctx.RISK || (typeof RISK !== 'undefined' ? RISK : null);
    var A = ctx.ARENA || (typeof ARENA !== 'undefined' ? ARENA : null);
    var snap = ctx.snap || (B ? B.snapshot(ctx) : null);
    var risk = R ? R.evaluate(Object.assign({}, ctx, { snap: snap })) : { ok: true, hardBlock: false, sizeMult: 1, maxLots: 99, violations: [], warnings: [], metrics: {} };
    var arena = A ? A.scoreStructures(snap, risk) : { best: null, ranked: [], edgePts: 0, dragPts: 0 };
    var verdict = risk.hardBlock ? 'HARD_BLOCK' : (risk.sizeMult < 1 || (risk.warnings && risk.warnings.length > 0)) ? 'REDUCE' : 'ALLOW';
    var reasons = risk.hardBlock ? risk.violations.slice() : risk.warnings.slice();
    if (!reasons.length && snap) {
      reasons.push('Regime: ' + snap.regime.label + ' · P(win) ' + Math.round(snap.pWin * 100) + '% · Edge ' + arena.edgePts + ' vs Drag ' + arena.dragPts + ' pts');
    }
    var quantPacket = {
      underlying: snap ? snap.underlying : (ctx.underlying || ''),
      spot: snap ? snap.spot : 0,
      verdict: verdict,
      sizeMult: risk.sizeMult,
      maxLots: risk.maxLots,
      regime: snap ? snap.regime.code : 'UNKNOWN',
      pUp: snap ? snap.pUp : 0.5,
      pDown: snap ? snap.pDown : 0.5,
      pWin: snap ? snap.pWin : 0.5,
      dir: snap ? snap.dir : 0,
      rvPct: snap ? snap.rvPct : null,
      atmIvPct: snap ? snap.atmIvPct : null,
      ivRvRatio: snap && snap.ivRv ? snap.ivRv.ivRvRatio : null,
      volRegime: snap && snap.ivRv ? snap.ivRv.volRegime : 'UNKNOWN',
      dragBps: snap && snap.ivRv ? snap.ivRv.totalDragBps : 0,
      edgePts60: arena.edgePts,
      dragPts: arena.dragPts,
      chaseSigma: risk.metrics ? risk.metrics.chaseSigma : 0,
      spreadPct: risk.metrics ? risk.metrics.spreadPct : 0,
      dayLossPct: risk.metrics ? risk.metrics.dayLossPct : 0,
      consecLosses: risk.metrics ? risk.metrics.consecLosses : 0,
      topStructure: arena.best ? arena.best.id : 'STAND_ASIDE',
      candidates: arena.ranked.slice(0, 4).map(function (c) { return { id: c.id, name: c.name, legs: c.legs, evPts: c.evPts, dragPts: c.dragPts, score: c.score }; }),
      violations: risk.violations,
      warnings: risk.warnings
    };
    return {
      verdict: verdict,
      hardBlock: risk.hardBlock,
      sizeMult: risk.sizeMult,
      maxLots: risk.maxLots,
      snap: snap,
      risk: risk,
      arena: arena,
      topStructure: arena.best,
      reasons: reasons,
      quantPacket: quantPacket
    };
  }

  /* Golden Hybrid Invariant: Local LLM can ONLY VETO or REDUCE_50; NEVER unlock a deterministic HARD_BLOCK. */
  function combineWithLlm(gateRes, llmVeto) {
    if (!gateRes) return { finalDecision: 'VETO', sizeMult: 0, reason: 'Missing quant gate state' };
    if (gateRes.hardBlock) {
      return {
        finalDecision: 'HARD_BLOCK',
        sizeMult: 0,
        maxLots: 0,
        llmIgnored: true,
        reason: 'Deterministic hard risk block (Local LLM cannot override): ' + (gateRes.risk.violations || []).join('; ')
      };
    }
    var dec = llmVeto && llmVeto.decision ? llmVeto.decision : 'APPROVE';
    if (dec === 'VETO') {
      return { finalDecision: 'VETO', sizeMult: 0, maxLots: 0, llmIgnored: false, reason: llmVeto.reason || 'Vetoed by Local LLM' };
    }
    if (dec === 'REDUCE_50') {
      var sm = +(gateRes.sizeMult * 0.5).toFixed(2);
      return { finalDecision: 'REDUCE', sizeMult: sm, maxLots: Math.max(1, Math.floor(gateRes.maxLots * 0.5)), llmIgnored: false, reason: llmVeto.reason || 'Downsized 50% by Local LLM' };
    }
    return { finalDecision: gateRes.verdict, sizeMult: gateRes.sizeMult, maxLots: gateRes.maxLots, llmIgnored: false, reason: (llmVeto && llmVeto.reason) || gateRes.reasons[0] || 'Approved' };
  }

  return { evaluate: evaluate, combineWithLlm: combineWithLlm };
}));
