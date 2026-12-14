/* NeonDesk On-Device ML (brainml.js): deterministic L2-regularized online logistic regression with
   AdaGrad step scaling, Brier-score tracking, and strictly-causal walk-forward training directly from
   NeonDesk's mood journal / backtest rows. Zero external dependencies, zero look-ahead. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BRAINML = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var STORE_KEY = 'cd_brainml_v1';
  var FEAT_KEYS = ['flow', 'vwapZ', 'emaSlope', 'rsiZ', 'oiBias', 'oimBias', 'wmpcr', 'breadth', 'bninv', 'busyPen', 'chasePen'];
  // Empirical priors grounded in audited Nov-Dec 2026 live/backtest datasets
  var PRIOR_W = { flow: 0.42, vwapZ: 0.08, emaSlope: 0.16, rsiZ: 0.05, oiBias: 0.18, oimBias: 0.34, wmpcr: 0.22, breadth: 0.20, bninv: 0.48, busyPen: -0.22, chasePen: -0.26 };

  function clamp(x, lo, hi) { return x < lo ? lo : x > hi ? hi : x; }
  function sigmoid(z) { return 1 / (1 + Math.exp(-clamp(z, -12, 12))); }
  function r3(x) { return Math.round(x * 1000) / 1000; }

  function defaultState() {
    var w = {}, g2 = {};
    FEAT_KEYS.forEach(function (k) { w[k] = PRIOR_W[k] || 0; g2[k] = 1.0; });
    return { v: 1, bias: 0, bg2: 1.0, w: w, g2: g2, n: 0, brierSum: 0, logLossSum: 0, hits: 0, updatedAt: 0 };
  }
  function load() {
    try {
      var raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORE_KEY) : null;
      if (!raw) return defaultState();
      var st = JSON.parse(raw);
      if (!st || !st.w) return defaultState();
      FEAT_KEYS.forEach(function (k) { if (st.w[k] == null) st.w[k] = PRIOR_W[k] || 0; if (!st.g2 || st.g2[k] == null) (st.g2 = st.g2 || {})[k] = 1.0; });
      return st;
    } catch (e) { return defaultState(); }
  }
  function save(st) {
    try { if (typeof localStorage !== 'undefined') localStorage.setItem(STORE_KEY, JSON.stringify(st)); } catch (e) { /* quota */ }
    return st;
  }
  function reset() { return save(defaultState()); }

  function vecOf(feat) {
    feat = feat || {};
    var dir = feat.flow > 0.1 ? 1 : feat.flow < -0.1 ? -1 : 0;
    return {
      flow: clamp(feat.flow || 0, -1, 1),
      vwapZ: clamp((feat.vwapZ || 0) / 2, -1.5, 1.5),
      emaSlope: clamp((feat.emaSlope || 0) / 2, -1.5, 1.5),
      rsiZ: clamp((feat.rsiZ || 0) / 2, -1.5, 1.5),
      oiBias: clamp(feat.oiBias || 0, -1, 1),
      oimBias: clamp(feat.oimBias || 0, -1, 1),
      wmpcr: clamp(feat.wmpcr || 0, -1, 1),
      breadth: clamp(feat.breadth || 0, -1, 1),
      bninv: clamp(feat.bninv || 0, -1, 1),
      busyPen: dir * Math.max(0, (feat.busyRatio || 0) - 0.9),
      chasePen: dir * Math.max(0, (feat.chaseZ || 0) - 1.3)
    };
  }

  function predict(feat, st) {
    st = st || load();
    var x = vecOf(feat), z = st.bias || 0, contrib = [];
    FEAT_KEYS.forEach(function (k) {
      var c = (st.w[k] || 0) * x[k];
      z += c;
      if (Math.abs(c) >= 0.03) contrib.push({ key: k, impact: r3(c) });
    });
    contrib.sort(function (a, b) { return Math.abs(b.impact) - Math.abs(a.impact); });
    // Shrinkage towards 0.5 when sample size is small (prevents overconfident probabilities)
    var shrink = st.n >= 40 ? 1.0 : 0.72 + 0.28 * (st.n / 40);
    var pUp = clamp(sigmoid(z * shrink), 0.08, 0.92);
    return {
      pUp: r3(pUp), pDown: r3(1 - pUp), logit: r3(z),
      edge: r3(Math.abs(pUp - 0.5) * 2),
      n: st.n || 0,
      brier: st.n > 0 ? r3(st.brierSum / st.n) : null,
      hitRate: st.n > 0 ? Math.round((st.hits / st.n) * 1000) / 10 : null,
      calibrated: (st.n || 0) >= 30,
      topDrivers: contrib.slice(0, 4)
    };
  }

  /* Single online AdaGrad L2 logistic step (strictly out-of-sample evaluation BEFORE weight update). */
  function update(feat, yUp, st) {
    st = st || load();
    var x = vecOf(feat), pred = predict(feat, st), p = pred.pUp, y = yUp ? 1 : 0;
    var err = p - y, lr = 0.08, l2 = 0.02;
    st.brierSum = (st.brierSum || 0) + err * err;
    st.logLossSum = (st.logLossSum || 0) - (y ? Math.log(Math.max(1e-6, p)) : Math.log(Math.max(1e-6, 1 - p)));
    if ((p >= 0.5 && y === 1) || (p < 0.5 && y === 0)) st.hits = (st.hits || 0) + 1;
    st.n = (st.n || 0) + 1;
    st.bg2 = (st.bg2 || 1) + err * err;
    st.bias = clamp((st.bias || 0) - (lr / Math.sqrt(st.bg2)) * err, -1.5, 1.5);
    FEAT_KEYS.forEach(function (k) {
      var gk = err * x[k] + l2 * ((st.w[k] || 0) - (PRIOR_W[k] || 0));
      st.g2[k] = (st.g2[k] || 1) + gk * gk;
      st.w[k] = clamp((st.w[k] || 0) - (lr / Math.sqrt(st.g2[k])) * gk, -2.0, 2.0);
    });
    st.updatedAt = Date.now();
    return st;
  }

  /* Strictly-causal walk-forward training on NeonDesk mood rows (non-overlapping windows spaced by h min). */
  function trainFromRows(rows, h, resetFirst) {
    var st = resetFirst ? defaultState() : load();
    if (!rows || rows.length < 30) return { state: st, trained: 0, brier: st.n ? r3(st.brierSum / st.n) : null, hitRate: st.n ? Math.round(st.hits / st.n * 1000) / 10 : null };
    var sorted = rows.slice().sort(function (a, b) { return a[0] - b[0]; });
    var horizonMs = (h || 15) * 60000, lastTrainT = -1e18, trained = 0, j = 0;
    var dayOf = function (ms) { return new Date(ms + 19800000).toISOString().slice(0, 10); };
    for (var i = 0; i < sorted.length; i++) {
      var r = sorted[i];
      if (!(r[1] > 0) || r[0] < lastTrainT + horizonMs) continue;
      if (j < i) j = i;
      while (j < sorted.length && sorted[j][0] < r[0] + horizonMs) j++;
      var f = sorted[j];
      if (!f || f[0] - r[0] > horizonMs + 300000 || dayOf(f[0]) !== dayOf(r[0]) || !(f[1] > 0)) continue;
      var ret = f[1] - r[1];
      if (Math.abs(ret / r[1]) < 0.00015) continue;   // skip pure flat noise
      var pcrw = r[33], pcrm = r[34], wmpcr = pcrw > 0 && pcrm > 0 ? (pcrw / pcrm >= 1.15 ? 1 : pcrw / pcrm <= 1 / 1.15 ? -1 : 0) : 0;
      var feat = {
        flow: r[4] != null ? r[4] : 0,
        vwapZ: r[6] != null ? r[6] * 0.8 : 0,
        emaSlope: r[5] != null ? r[5] * 0.7 : 0,
        rsiZ: 0,
        oiBias: r[3] != null ? r[3] : 0,
        oimBias: r[20] != null ? r[20] : 0,
        wmpcr: wmpcr,
        breadth: r[7] != null ? r[7] : 0,
        bninv: r[17] != null ? r[17] : 0,
        busyRatio: 0, chaseZ: 0
      };
      update(feat, ret > 0 ? 1 : 0, st);
      lastTrainT = r[0];
      trained++;
    }
    save(st);
    return { state: st, trained: trained, total: st.n, brier: st.n ? r3(st.brierSum / st.n) : null, hitRate: st.n ? Math.round(st.hits / st.n * 1000) / 10 : null };
  }

  return { FEAT_KEYS: FEAT_KEYS, load: load, save: save, reset: reset, predict: predict, update: update, trainFromRows: trainFromRows };
}));
