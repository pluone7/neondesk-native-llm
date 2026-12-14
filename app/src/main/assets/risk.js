/* NeonDesk Hard Risk Gates (risk.js): unbypassable deterministic risk math.
   The Local LLM can ONLY veto or downsize — it can NEVER override a HARD_BLOCK returned here. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RISK = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var STORE_KEY = 'cd_risk_cfg_v1';
  var DEFAULTS = {
    enabled: true,
    maxDailyLossPct: 2.0,      // Hard block new entries once daily drawdown hits -2.0% of capital
    maxTradeRiskPct: 1.0,      // Max capital at risk per trade
    maxConsecLosses: 3,        // Cooldown trigger after 3 straight closed losses
    cooldownMin: 15,           // Minutes to stand aside after loss streak
    maxSpreadPct: 1.5,         // Hard block option entries if bid-ask spread > 1.5%
    maxThetaPctDay: 1.5,       // Warn/reduce if net portfolio theta bleed exceeds 1.5%/day of capital
    maxChaseSigma: 1.8,        // Anti-chase guard (blocks/reduces stretched VWAP entries)
    cutoffMin: 780,            // 13:00 IST afternoon cutoff for fresh NSE entries
    strictAgree: false         // Optional: require Mood 'agree' (skip 'Both ways' entries)
  };

  function loadCfg() {
    try {
      var raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORE_KEY) : null;
      return Object.assign({}, DEFAULTS, raw ? JSON.parse(raw) : {});
    } catch (e) { return Object.assign({}, DEFAULTS); }
  }
  function saveCfg(patch) {
    var c = Object.assign({}, loadCfg(), patch || {});
    try { if (typeof localStorage !== 'undefined') localStorage.setItem(STORE_KEY, JSON.stringify(c)); } catch (e) { /* quota */ }
    return c;
  }

  function evaluate(ctx, cfg) {
    ctx = ctx || {};
    cfg = Object.assign({}, loadCfg(), cfg || {});
    var hard = [], warn = [], sizeMult = 1.0;
    var capital = Math.max(10000, ctx.capital || 1000000);
    var dayPnl = ctx.dayPnl || 0;
    var dayLossPct = dayPnl < 0 ? (-dayPnl / capital) * 100 : 0;
    var consecLosses = ctx.consecLosses || 0;
    var minsSinceLoss = ctx.minsSinceLoss != null ? ctx.minsSinceLoss : 999;
    var snap = ctx.snap || {}, feat = snap.features || {}, ivRv = snap.ivRv || {};
    var mood = ctx.mood || {}, g = mood.gate || {}, ev = mood.event || {};
    var req = ctx.req || null, reducing = !!ctx.reducing;

    // Never block risk-reducing exits!
    if (reducing) {
      return { ok: true, hardBlock: false, sizeMult: 1, maxLots: 999, violations: [], warnings: [], metrics: { dayLossPct: +dayLossPct.toFixed(2), consecLosses: consecLosses } };
    }

    // 1. Tier-1 Macro Shock Hard-Block (RBI policy, US Fed, Union Budget -15m/+20m) or Stand Aside gate
    if (ev.block || g.label === 'Stand aside') {
      hard.push('Tier-1 shock / Stand aside gate active' + (ev.name ? ' (' + ev.name + ')' : ''));
    } else if (ev.active || g.size < 1) {
      sizeMult = Math.min(sizeMult, 0.5);
      warn.push('Elevated event/VIX regime: size capped at 0.5x');
    }

    // 2. Daily Drawdown Hard Limit
    if (dayLossPct >= cfg.maxDailyLossPct) {
      hard.push('Daily loss limit reached (-' + dayLossPct.toFixed(2) + '% vs -' + cfg.maxDailyLossPct + '% cap)');
    } else if (dayLossPct >= cfg.maxDailyLossPct * 0.7) {
      sizeMult = Math.min(sizeMult, 0.5);
      warn.push('Approaching daily loss cap (-' + dayLossPct.toFixed(2) + '%): half size');
    }

    // 3. Consecutive Loss Tilt Cooldown
    if (consecLosses >= cfg.maxConsecLosses && minsSinceLoss < cfg.cooldownMin) {
      hard.push(consecLosses + ' straight losses: ' + Math.ceil(cfg.cooldownMin - minsSinceLoss) + 'm cooldown remaining');
    } else if (consecLosses >= Math.max(2, cfg.maxConsecLosses - 1)) {
      sizeMult = Math.min(sizeMult, 0.5);
      warn.push('Loss streak (' + consecLosses + '): size reduced to 0.5x');
    }

    // 4. Liquidity / Bid-Ask Spread Hard Filter
    var sp = ctx.spreadPct != null ? ctx.spreadPct : 0;
    if (sp > cfg.maxSpreadPct) {
      hard.push('Wide bid-ask spread (' + sp.toFixed(2) + '% > ' + cfg.maxSpreadPct + '% limit)');
    } else if (sp > cfg.maxSpreadPct * 0.65) {
      warn.push('Elevated bid-ask friction (' + sp.toFixed(2) + '%)');
    }

    // 5. Anti-Chase Extension Gate (critical for high-beta BANKNIFTY)
    var isBn = /BANKNIFTY|BANKEX/.test(String(ctx.underlying || '').toUpperCase());
    var chaseLim = isBn ? Math.min(cfg.maxChaseSigma, 1.55) : cfg.maxChaseSigma;
    if (feat.chaseZ >= chaseLim + 0.6) {
      hard.push('Extreme VWAP extension (' + feat.chaseZ.toFixed(2) + 'σ): anti-chase block');
    } else if (feat.chaseZ >= chaseLim) {
      sizeMult = Math.min(sizeMult, 0.5);
      warn.push('Stretched entry (' + feat.chaseZ.toFixed(2) + 'σ from VWAP): wait for pullback or half size');
    }

    // 6. Strict Mood Agree Filter (optional) & Counter-Mood Guard
    if (req && req.inst && ctx.dirSign) {
      var counter = (g.label === 'Longs only' && ctx.dirSign < 0) || (g.label === 'Shorts only' && ctx.dirSign > 0);
      if (counter) {
        sizeMult = Math.min(sizeMult, 0.5);
        warn.push('Trade is counter-mood (' + g.label + ')');
      } else if (cfg.strictAgree && g.label === 'Both ways') {
        hard.push('Strict Agree mode: skipping Both ways entry');
      }
    }

    // 7. Portfolio Theta Bleed & IV/RV Drag Warning
    var pg = ctx.portGreeks || null;
    if (pg && pg.netTheta < 0 && (-pg.netTheta / capital) * 100 >= cfg.maxThetaPctDay) {
      sizeMult = Math.min(sizeMult, 0.5);
      warn.push('Portfolio theta bleed is high (₹' + Math.round(Math.abs(pg.netTheta)) + '/day)');
    }
    if (ivRv.volRegime === 'EXTREME_IV' && req && req.side === 'BUY' && req.inst && req.inst.kind === 'OPTION') {
      sizeMult = Math.min(sizeMult, 0.5);
      warn.push('Extreme IV/RV (' + ivRv.ivRvRatio + 'x): prefer spread over naked long option');
    }

    // 8. Expiry-day late-gamma check (0-DTE after 13:30 IST)
    var nowMs = ctx.nowMs || Date.now(), dIst = new Date(nowMs + 19800000), mIst = dIst.getUTCHours() * 60 + dIst.getUTCMinutes();
    if (snap.greeks && snap.greeks.dteDays <= 0.6 && mIst >= 810 && ctx.exch !== 'MCX' && ctx.exch !== 'CRYPTO') {
      sizeMult = Math.min(sizeMult, 0.5);
      warn.push('0-DTE late-session gamma window: half size');
    }

    // Compute max allowed lots from per-trade risk budget
    var riskRs = capital * (cfg.maxTradeRiskPct / 100) * sizeMult;
    var stopRsPerLot = ctx.stopRsPerLot > 0 ? ctx.stopRsPerLot : 0;
    var maxLots = stopRsPerLot > 0 ? Math.max(1, Math.floor(riskRs / stopRsPerLot)) : 99;
    var hardBlock = cfg.enabled && hard.length > 0;
    if (hardBlock) { sizeMult = 0; maxLots = 0; }

    return {
      ok: !hardBlock,
      hardBlock: hardBlock,
      sizeMult: +sizeMult.toFixed(2),
      maxLots: maxLots,
      violations: hard,
      warnings: warn,
      metrics: {
        dayLossPct: +dayLossPct.toFixed(2),
        consecLosses: consecLosses,
        spreadPct: +sp.toFixed(2),
        chaseSigma: +(feat.chaseZ || 0).toFixed(2),
        riskBudgetRs: Math.round(riskRs)
      }
    };
  }

  return { DEFAULTS: DEFAULTS, loadCfg: loadCfg, saveCfg: saveCfg, evaluate: evaluate };
}));
