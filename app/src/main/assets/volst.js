/* ChartDesk port of the user's Pine v6 strategy "Apex Institutional: Volume-Adaptive Supertrend x VWAP / SD / ORB / CPR".
   SCHEMA lists every input (the settings panel is built from it); compute() runs the script bar by bar.
   na is NaN here, so arithmetic and comparisons behave as in Pine. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./indicators.js'));
  else root.VOLST = factory(root.IND);
})(typeof self !== 'undefined' ? self : this, function (IND) {
  'use strict';
  var GEARS = ['Sniper (strict quad-confluence)', 'Balanced (accuracy and frequency)', 'Scalper (maximum signals)'];
  var SCHEMA = [
    ['Signals', [
      ['confirmOnClose', 'Zero repaint: confirm signals on bar close', 'bool', true],
      ['dupLock', 'Duplicate signal prevention', 'select', 'Strict alternating BUY/SELL', ['Strict alternating BUY/SELL', 'One signal per Supertrend leg', 'Block same level repeat only']],
      ['stPriceMode', 'Supertrend price line', 'select', 'Plotted line + flip cross', ['Plotted line + flip cross', 'Plotted line, ratchet only', 'Kalman core line (anchor)']],
      ['enableStCross', 'Setup 1: Supertrend crosses a level', 'bool', true], ['enableStReverse', 'Setup 2: Supertrend reverses at a level', 'bool', true],
      ['trigVwap', 'Trigger at session VWAP', 'bool', true], ['trigSd1', 'Trigger at VWAP ±1σ', 'bool', true], ['trigSd2', 'Trigger at VWAP ±2σ', 'bool', true],
      ['trigOrb', 'Trigger at ORB high, mid, low', 'bool', true], ['trigCpr', 'Trigger at CPR TC, P, BC', 'bool', true],
      ['revProx', 'Reversal proximity zone (ATR ×)', 'float', 0.35, 0.10, 1.20], ['requireCandleFlow', 'Require strict order-flow and candle filter', 'bool', false],
      ['limitDaily', 'Limit trades per day', 'bool', true], ['maxDaily', 'Max trades per day', 'int', 5, 1, 50],
      ['gear', 'Signal precision gear', 'select', GEARS[1], GEARS], ['cooldown', 'Min cooldown bars between signals', 'int', 5, 1, 100],
      ['closeAtEod', 'Square off at session end', 'bool', true], ['alerts', 'Phone notification on each signal', 'bool', false]]],
    ['Market and sessions', [
      ['profile', 'Market segment', 'select', 'Auto-detect', ['Auto-detect', 'NIFTY 50', 'BANKNIFTY', 'FINNIFTY / MIDCAP', 'SENSEX / BANKEX', 'F&O stock', 'MCX gold / silver', 'MCX crude / gas / metals', 'Manual custom']],
      ['useBreadth', 'Require 3-leader heavyweight alignment', 'bool', false], ['middayGuard', 'Tighten conviction in the midday lull', 'bool', true],
      ['leader1', 'Custom leader 1 (NSE symbol)', 'text', 'HDFCBANK'], ['leader2', 'Custom leader 2', 'text', 'ICICIBANK'], ['leader3', 'Custom leader 3', 'text', 'SBIN'],
      ['enforceSession', 'Only signal inside the active session', 'bool', true],
      ['orbSess', 'ORB window (NSE/BSE)', 'session', '0915-0930'], ['mcxOrbSess', 'ORB window (MCX)', 'session', '0900-0930'],
      ['lullSess', 'Midday lull window', 'session', '1200-1315'], ['tradeSess', 'Signal window (NSE/BSE)', 'session', '0920-1505'],
      ['eodNse', 'Square-off window (NSE/BSE)', 'session', '1515-1530'], ['eodMcx', 'Square-off window (MCX)', 'session', '2320-2355']]],
    ['Supertrend, CPR, ORB and SD', [
      ['stAtrLen', 'Supertrend ATR length', 'int', 10, 5, 100], ['stBaseMult', 'Supertrend base multiplier', 'float', 2.0, 1.0, 5.0],
      ['useVolSt', 'Volume-weighted ATR and RVOL adaptation', 'bool', true], ['volStSens', 'Volume sensitivity', 'float', 0.28, 0.05, 0.60],
      ['useDeltaRatchet', 'Order-flow delta ratchet', 'bool', true], ['useAdaptiveSt', 'Adapt multiplier to CPR width and efficiency', 'bool', true],
      ['sdMult1', 'SD band 1 (σ)', 'float', 1.0, 0.5, 10], ['sdMult2', 'SD band 2 (σ)', 'float', 2.0, 1.0, 20],
      ['sdExhaustGate', 'Block non-SD breakouts beyond ±2σ', 'bool', true], ['useSupplyDemand', 'Supply and demand zones', 'bool', true],
      ['sdDisp', 'Min displacement for a zone (ATR ×)', 'float', 1.15, 0.70, 2.50], ['wallGuard', 'Block signals into an uncrossed wall', 'bool', false],
      ['narrowCpr', 'Narrow CPR threshold (% of price)', 'float', 0.25, 0.05, 1.00], ['wideCpr', 'Wide CPR threshold (% of price)', 'float', 0.60, 0.25, 2.00],
      ['kerLen', 'Kaufman efficiency lookback', 'int', 14, 5, 100], ['dmiLen', 'DMI / ADX length', 'int', 14, 5, 100],
      ['flowLen', 'Order-flow and RVOL length', 'int', 14, 5, 100], ['rsiLen', 'RSI length', 'int', 14, 5, 100]]],
    ['Targets', [
      ['smartSnap', 'Snap TP1 inside PDH/PDL, R1/S1, S&D or vCPR', 'bool', true], ['tp1Book', 'TP1 booking quantity (%)', 'float', 50, 10, 90],
      ['tp1Atr', 'TP1 (ATR ×)', 'float', 0.90, 0.40, 2.50], ['tp2Atr', 'TP2 (ATR ×)', 'float', 2.00, 1.00, 5.00],
      ['slAtr', 'Stop-loss (ATR ×)', 'float', 1.30, 0.50, 3.00], ['lockBe', 'Breakeven and Supertrend trail after TP1', 'bool', true]]],
    ['Show on chart', [
      ['showTargets', 'Entry, SL, TP1, TP2 and risk/reward boxes', 'bool', true], ['showBadges', 'TP1 / TP2 / SL badges', 'bool', true],
      ['showCpr', 'CPR zone', 'bool', true], ['showVcpr', 'Virgin CPR magnet', 'bool', true], ['showOrb', 'ORB zone', 'bool', true],
      ['showVwap', 'VWAP and SD bands', 'bool', true], ['showOrbSd', 'ORB SD target bands', 'bool', false], ['showZones', 'Supply and demand zones', 'bool', true],
      ['showPdh', 'Previous day high and low', 'bool', true], ['showHud', 'Stats panel', 'bool', true]]]
  ];
  function defaults() { var o = {}; SCHEMA.forEach(function (g) { g[1].forEach(function (f) { o[f[0]] = f[3]; }); }); return o; }
  function field(key) { for (var i = 0; i < SCHEMA.length; i++) for (var j = 0; j < SCHEMA[i][1].length; j++) if (SCHEMA[i][1][j][0] === key) return SCHEMA[i][1][j]; return null; }
  /* Settings as stored, cleaned: numbers clamped to the input's range, sessions checked, unknown keys dropped. */
  function clean(raw) {
    var o = defaults();
    Object.keys(raw || {}).forEach(function (k) {
      var f = field(k), v = raw[k];
      if (!f) return;
      if (f[2] === 'bool') o[k] = !!v;
      else if (f[2] === 'int' || f[2] === 'float') { var n = +v; if (isFinite(n)) o[k] = Math.min(f[5], Math.max(f[4], f[2] === 'int' ? Math.round(n) : n)); }
      else if (f[2] === 'select') { if (f[4].indexOf(v) >= 0) o[k] = v; }
      else if (f[2] === 'session') { if (parseSession(v)) o[k] = v; }
      else o[k] = String(v).toUpperCase().replace(/[^A-Z0-9&-]/g, '').slice(0, 20) || o[k];
    });
    return o;
  }
  function parseSession(s) {
    var m = /^(\d{2})(\d{2})-(\d{2})(\d{2})$/.exec(String(s || ''));
    if (!m) return null;
    var a = +m[1] * 60 + +m[2], b = +m[3] * 60 + +m[4];
    return a < b && b <= 1440 ? [a, b] : null;
  }
  function snapBull(entry, rawTp, atr, wall, tick) { return !isNaN(wall) && wall > entry + atr * 0.55 && wall < rawTp ? wall - tick * 2 : rawTp; }
  function snapBear(entry, rawTp, atr, wall, tick) { return !isNaN(wall) && wall < entry - atr * 0.55 && wall > rawTp ? wall + tick * 2 : rawTp; }
  function dupAllow(mode, st, side, key) {
    if (mode === 'Strict alternating BUY/SELL') return st.lastSide !== side;
    if (mode === 'One signal per Supertrend leg') return st.lastLeg !== side;
    return st.lastKey !== key;
  }
  function nz(x, d) { return x === null || x === undefined || isNaN(x) ? d : x; }
  function arr(a) { return a.map(function (v) { return v === null || v === undefined ? NaN : v; }); }
  function msum(src, n, i) { if (i < n - 1) return NaN; var s = 0; for (var j = i - n + 1; j <= i; j++) { if (isNaN(src[j])) return NaN; s += src[j]; } return s; }
  function dayIdx(sec) { return Math.floor((sec + 19800) / 86400); }
  function minuteOf(sec) { return Math.floor(((sec + 19800) % 86400) / 60); }
  function inWin(sec, w) { var m = minuteOf(sec); return !!w && m >= w[0] && m < w[1]; }
  var SEG = { 'NIFTY 50': 'NIFTY', BANKNIFTY: 'BANKNIFTY', 'FINNIFTY / MIDCAP': 'FIN_MID', 'SENSEX / BANKEX': 'BSE_INDEX', 'F&O stock': 'NSE_EQUITY',
    'MCX gold / silver': 'MCX_BULLION', 'MCX crude / gas / metals': 'MCX_ENERGY', 'Manual custom': 'CUSTOM' };
  var AUTO = { BULLION: 'MCX_BULLION', ENERGY: 'MCX_ENERGY', STOCK: 'NSE_EQUITY', BSE_INDEX: 'BSE_INDEX', BANKNIFTY: 'BANKNIFTY', FIN_MID: 'FIN_MID', NIFTY: 'NIFTY' };
  function segmentFor(cfg, name, exch) { return SEG[cfg.profile] || AUTO[IND.profileFor(name, exch)] || 'NSE_EQUITY'; }
  /* The three heavyweight leaders the script reads for each segment (NSE: equities, MCX and "1!" names: nearest futures). */
  function leadersFor(seg, cfg) {
    return ({ BANKNIFTY: ['HDFCBANK', 'ICICIBANK', 'SBIN'], FIN_MID: ['HDFCBANK', 'ICICIBANK', 'BAJFINANCE'], MCX_BULLION: ['MCX:GOLD', 'MCX:SILVER', 'MCX:CRUDEOIL'],
      MCX_ENERGY: ['MCX:CRUDEOIL', 'MCX:NATURALGAS', 'MCX:COPPER'], NSE_EQUITY: ['INDEX:NIFTY', 'NFO:BANKNIFTY', 'HDFCBANK'], CUSTOM: [cfg.leader1, cfg.leader2, cfg.leader3] })[seg] ||
      ['HDFCBANK', 'RELIANCE', 'ICICIBANK'];
  }
  function dmi(b, len, smooth) {
    var ta = IND.ta, n = b.length, up = [], dn = [], tr = [];
    for (var i = 0; i < n; i++) {
      var u = i ? b[i].high - b[i - 1].high : NaN, d = i ? b[i - 1].low - b[i].low : NaN;
      up.push(isNaN(u) ? null : (u > d && u > 0 ? u : 0)); dn.push(isNaN(d) ? null : (d > u && d > 0 ? d : 0));
      tr.push(i ? Math.max(b[i].high - b[i].low, Math.abs(b[i].high - b[i - 1].close), Math.abs(b[i].low - b[i - 1].close)) : null);
    }
    var trur = ta.rma(tr, len), ru = ta.rma(up, len), rd = ta.rma(dn, len), plus = [], minus = [], lp = NaN, lm = NaN, ratio = [];
    for (i = 0; i < n; i++) {
      if (ru[i] !== null && trur[i]) lp = 100 * ru[i] / trur[i];
      if (rd[i] !== null && trur[i]) lm = 100 * rd[i] / trur[i];
      plus.push(lp); minus.push(lm);
      ratio.push(isNaN(lp) || isNaN(lm) ? null : Math.abs(lp - lm) / (lp + lm === 0 ? 1 : lp + lm));
    }
    return { plus: plus, minus: minus, adx: arr(ta.rma(ratio, smooth)).map(function (v) { return v * 100; }) };
  }

  /* ctx: { exch, name, symbol, tick, intraday, lastConfirmed, volBy {time: futures volume}, days {dayIndex: {h,l,c}},
           dailyAtr {dayIndex: ATR(14) of daily bars up to that day}, leaders [ {time: score}, ... ] } */
  function compute(b, cfg, ctx) {
    cfg = clean(cfg);
    var n = b.length, ta = IND.ta, tick = ctx.tick || 0.05, seg = segmentFor(cfg, ctx.name, ctx.exch);
    var isNifty = seg === 'NIFTY', isBank = seg === 'BANKNIFTY', isFin = seg === 'FIN_MID', isBse = seg === 'BSE_INDEX', isStock = seg === 'NSE_EQUITY';
    var isBull = seg === 'MCX_BULLION', isEnergy = seg === 'MCX_ENERGY', isMcx = isBull || isEnergy, intraday = ctx.intraday !== false;
    var gi = GEARS.indexOf(cfg.gear), sniper = gi === 0, scalp = gi === 2;
    var gearAdj = sniper ? 0.20 : scalp ? -0.30 : 0, minRvolGate = sniper ? 0.90 : scalp ? 0.45 : 0.65, minClv = sniper ? 0.58 : scalp ? 0.44 : 0.52, baseScore = sniper ? 70 : scalp ? 45 : 55;
    var slMult = isNifty ? 1.30 : isBank ? 1.35 : isBull ? 1.25 : cfg.slAtr, tp1Mult = isNifty ? 0.85 : isBank ? 0.95 : isBull ? 0.90 : cfg.tp1Atr, tp2Mult = isNifty ? 1.90 : isBank ? 2.10 : isBull ? 2.00 : cfg.tp2Atr;
    var up = String(ctx.symbol || ctx.name || '').toUpperCase(), core = cfg.stPriceMode === 'Kalman core line (anchor)', ratchetOnly = cfg.stPriceMode === 'Plotted line, ratchet only';
    var orbWin = parseSession(isMcx ? cfg.mcxOrbSess : cfg.orbSess), lullWin = parseSession(cfg.lullSess), eodWin = parseSession(isMcx ? cfg.eodMcx : cfg.eodNse);
    var close = b.map(function (x) { return x.close; }), hlc3 = b.map(function (x) { return (x.high + x.low + x.close) / 3; });
    // effective volume: own volume, else futures volume, else a synthetic one from the range
    var ev = b.map(function (x) { var v = x.volume > 0 ? x.volume : nz(ctx.volBy && ctx.volBy[x.time], 0); return v > 0 ? v : Math.max(x.high - x.low, tick) / tick; });
    var tr = b.map(function (x, i) { return i ? Math.max(x.high - x.low, Math.abs(x.high - b[i - 1].close), Math.abs(x.low - b[i - 1].close)) : x.high - x.low; });
    var fast = arr(ta.atr(b, cfg.stAtrLen)), slow = arr(ta.sma(fast.map(function (v) { return isNaN(v) ? null : v; }), 40));
    var volSma = arr(ta.sma(ev, cfg.flowLen)), rsi = arr(ta.rsi(close, cfg.rsiLen)), D = dmi(b, cfg.dmiLen, cfg.dmiLen), trv = tr.map(function (t, i) { return t * ev[i]; });
    var O = {}; ['stLine', 'stBullLine', 'stBearLine', 'anchor', 'vwap', 'up1', 'dn1', 'up2', 'dn2', 'up25', 'dn25', 'cprTop', 'cprP', 'cprBot', 'vcpr', 'orbH', 'orbM', 'orbL',
      'orbUp1', 'orbDn1', 'orbUp2', 'orbDn2', 'pdh', 'pdl', 'supTop', 'supBot', 'demTop', 'demBot', 'sigEntry', 'sigSl', 'sigTp1', 'sigTp2'].forEach(function (k) { O[k] = new Array(n).fill(NaN); });
    O.slColor = new Array(n).fill(null); O.cprNarrow = new Array(n).fill(false); O.dir = new Array(n).fill(1);
    var markers = [], boxes = [], st = { lastSide: 0, lastLeg: 0, lastKey: 0 }, stats = { tracked: 0, tp1: 0, tp2: 0, sl: 0 };
    var cum = 0, vw = 0, m2 = 0, bt = 0, oh = NaN, ol = NaN, om = NaN, osum = 0, osq = 0, obars = 0, ostd = NaN, oready = false, orbVol = 0, orbRvol = 1, orbHist = [];
    var cvd = 0, cvdArr = [], delta = [], kf = NaN, kv = 0, rawAdj = [], upB = NaN, dnB = NaN, dir = 1, demTop = NaN, demBot = NaN, supBot = NaN, supTop = NaN;
    var vMit = false, daily = 0, lastSig = -999, sig = { dir: 0, tp1: false, tp2: false, entry: NaN, sl: NaN, t1: NaN, t2: NaN, bar: -1, hit1: false };
    var stLineArr = [], anchorArr = [], vwapArr = [], hud = null, last = {};
    var cvdEma = null, cvdEmaVals = [], deltaMean = [], deltaStd = [], smoothAdj = [];
    function emaStep(prev, v, len, i, buf) {   // ta.ema seeded with the SMA of the first len values
      buf.push(v);
      if (prev === null || isNaN(prev)) { if (buf.length < len) return NaN; var s = 0; for (var j = buf.length - len; j < buf.length; j++) s += buf[j]; return s / len; }
      var a = 2 / (len + 1); return a * v + (1 - a) * prev;
    }
    var cvdEmaPrev = NaN, adjPrev = NaN, cvdBuf = [], adjBuf = [];
    for (var i = 0; i < n; i++) {
      var x = b[i], k = dayIdx(x.time), newDay = i === 0 || dayIdx(b[i - 1].time) !== k, pd = ctx.days && prevDays(ctx.days, k), month = new Date((x.time + 19800) * 1000).getUTCMonth() + 1;
      var winter = month >= 11 || month <= 2, tradeWin = isMcx ? (winter ? [550, 1400] : [550, 1375]) : parseSession(cfg.tradeSess);
      var pdH = pd && pd[0] ? pd[0].h : NaN, pdL = pd && pd[0] ? pd[0].l : NaN, pdC = pd && pd[0] ? pd[0].c : NaN;
      var ppH = pd && pd[1] ? pd[1].h : NaN, ppL = pd && pd[1] ? pd[1].l : NaN, ppC = pd && pd[1] ? pd[1].c : NaN, dAtr = pd && pd[0] ? nz(ctx.dailyAtr && ctx.dailyAtr[pd[0].k], NaN) : NaN;
      var breadth = 0;
      (ctx.leaders || []).forEach(function (m) { breadth += nz(m && m[x.time], 0); });
      var bBull = !cfg.useBreadth || (scalp ? breadth >= -2 : breadth >= 0), bBear = !cfg.useBreadth || (scalp ? breadth <= 2 : breadth <= 0);
      var strongL = breadth >= 4, strongS = breadth <= -4;
      // CPR, previous CPR and the virgin CPR magnet
      var hasD = !isNaN(pdH) && !isNaN(pdL) && !isNaN(pdC), piv = (pdH + pdL + pdC) / 3, bc = (pdH + pdL) / 2, tc = 2 * piv - bc;
      var cTop = hasD ? Math.max(tc, bc) : NaN, cBot = hasD ? Math.min(tc, bc) : NaN, r1 = hasD ? 2 * piv - pdL : NaN, s1 = hasD ? 2 * piv - pdH : NaN, cP = hasD ? piv : NaN;
      var hasPp = hasD && !isNaN(ppH), ppv = (ppH + ppL + ppC) / 3, pbc = (ppH + ppL) / 2, ptc = 2 * ppv - pbc, pTop = hasPp ? Math.max(ptc, pbc) : NaN, pBot = hasPp ? Math.min(ptc, pbc) : NaN;
      var virgin = hasPp && (pdL > pTop || pdH < pBot);
      if (newDay) vMit = false;
      if (virgin && !vMit && x.high >= pBot && x.low <= pTop) vMit = true;
      var vActive = virgin && !vMit, vMid = vActive ? ppv : NaN;
      var cprW = hasD && x.close > 0 ? (cTop - cBot) / x.close * 100 : 0.35, narrow = cprW <= cfg.narrowCpr, wide = cprW >= cfg.wideCpr;
      var aboveCpr = !hasD || x.close > cTop, belowCpr = !hasD || x.close < cBot, insideCpr = hasD && x.close <= cTop && x.close >= cBot;
      var inOrb = intraday && inWin(x.time, orbWin), lull = cfg.middayGuard && !isMcx && !scalp && intraday && inWin(x.time, lullWin);
      var inTrade = !(cfg.enforceSession && intraday) || inWin(x.time, tradeWin), inEod = cfg.closeAtEod && intraday && inWin(x.time, eodWin);
      // session VWAP and the opening range
      if (newDay) { bt = 1; cum = ev[i]; vw = hlc3[i]; m2 = 0; oh = NaN; ol = NaN; om = NaN; osum = 0; osq = 0; obars = 0; ostd = NaN; oready = false; orbVol = 0; orbRvol = 1; }
      else { bt++; var nv = cum + ev[i], dv = hlc3[i] - vw; vw = nv > 0 ? vw + ev[i] / nv * dv : hlc3[i]; m2 += ev[i] * dv * (hlc3[i] - vw); cum = nv; }
      if (inOrb) { oh = isNaN(oh) ? x.high : Math.max(oh, x.high); ol = isNaN(ol) ? x.low : Math.min(ol, x.low); om = (oh + ol) / 2; osum += hlc3[i]; osq += hlc3[i] * hlc3[i]; obars++; orbVol += ev[i]; oready = false; }
      else if (!oready && obars > 0 && !isNaN(oh) && !isNaN(ol)) {
        om = (oh + ol) / 2;
        var mean = osum / obars, sd = Math.sqrt(Math.max(0, osq / obars - mean * mean));
        ostd = sd > 0 ? sd : (oh - ol) * 0.35;
        var avgO = orbHist.length ? orbHist.reduce(function (s2, v) { return s2 + v; }, 0) / orbHist.length : orbVol;
        orbRvol = avgO > 0 ? orbVol / avgO : 1; orbHist.push(orbVol); if (orbHist.length > 10) orbHist.shift();
        oready = true;
      }
      // relative volume and intrabar order flow
      var sessAvg = bt > 0 ? cum / bt : volSma[i], baseVol = volSma[i] * 0.65 + sessAvg * 0.35, rvol = baseVol > 0 ? ev[i] / baseVol : 1;
      var range = x.high - x.low, body = Math.abs(x.close - x.open), disp = range > 0 ? body / range : 0;
      var clvB = range > 0 ? (x.close - x.low) / range : 0.5, clvS = range > 0 ? (x.high - x.close) / range : 0.5, bodyR = range > 0 ? ((x.close - x.open) / range + 1) * 0.5 : 0.5;
      delta[i] = ev[i] * (2 * (clvB * 0.65 + bodyR * 0.35) - 1);
      cvd = newDay ? delta[i] : cvd + delta[i]; cvdArr[i] = cvd;
      cvdEmaPrev = emaStep(cvdEmaPrev, cvd, cfg.flowLen, i, cvdBuf);
      var dWin = delta.slice(Math.max(0, i - cfg.flowLen + 1), i + 1), dMean = dWin.length === cfg.flowLen ? dWin.reduce(function (s2, v) { return s2 + v; }, 0) / cfg.flowLen : NaN;
      var dStd = isNaN(dMean) ? NaN : Math.sqrt(dWin.reduce(function (s2, v) { return s2 + (v - dMean) * (v - dMean); }, 0) / cfg.flowLen);
      var cvdZ = dStd > 0 ? (delta[i] - dMean) / dStd : 0;
      // volume-weighted ATR blended with the stabilised ATR
      var stdAtr = !isNaN(slow[i]) ? fast[i] * 0.75 + slow[i] * 0.25 : fast[i], sTv = msum(trv, cfg.stAtrLen, i), sV = msum(ev, cfg.stAtrLen, i);
      var vwAtr = sV > 0 ? sTv / sV : stdAtr, atr = cfg.useVolSt ? vwAtr * 0.55 + stdAtr * 0.45 : stdAtr;
      var safeDAtr = nz(dAtr, atr * 4.5), orbRange = oready && !isNaN(oh) ? oh - ol : 0, orbDay = safeDAtr > 0 ? orbRange / safeDAtr : 0.35, compactOrb = oready && orbDay <= 0.42;
      var vs = cum > 0 ? Math.sqrt(Math.max(0, m2 / cum)) : 0;
      var u1 = vw + vs * cfg.sdMult1, d1 = vw - vs * cfg.sdMult1, u2 = vw + vs * cfg.sdMult2, d2 = vw - vs * cfg.sdMult2;
      var z = vs > 0 ? (x.close - vw) / vs : 0, bullSdZone = !cfg.sdExhaustGate || vs <= 0 || z <= cfg.sdMult2, bearSdZone = !cfg.sdExhaustGate || vs <= 0 || z >= -cfg.sdMult2;
      var aboveOrb = !intraday || (oready && x.close > oh), belowOrb = !intraday || (oready && x.close < ol), aboveMid = !intraday || (oready && x.close > om), belowMid = !intraday || (oready && x.close < om);
      // Kaufman efficiency and the volume-weighted Kalman anchor
      var c1 = i ? close[i - 1] : x.close, ker = 0;
      if (i >= cfg.kerLen) { var path = 0; for (var j = i - cfg.kerLen + 1; j <= i; j++) path += Math.abs(close[j] - close[j - 1]); ker = path > 0 ? Math.abs(x.close - close[i - cfg.kerLen]) / path : 0; }
      var boost = cfg.useVolSt ? Math.min(1.65, Math.max(0.55, 0.70 + rvol * 0.30)) : 1;
      if (isNaN(kf)) kf = x.close; else { var err = x.close - kf; kv = kv * 0.78 + err * 0.22 * boost; kf = kf + err * 0.45 * boost + kv * 0.50; }
      var raw = rvol >= 1.10 ? 1 - Math.min(rvol - 1, 1.5) * cfg.volStSens * (0.5 + disp * 0.5) : rvol < 0.85 ? 1 + (0.85 - rvol) * cfg.volStSens * 1.15 : 1;
      adjPrev = emaStep(adjPrev, Math.min(1.28, Math.max(0.74, raw)), 3, i, adjBuf);
      var volAdj = cfg.useVolSt ? adjPrev : 1;
      var regime = cfg.useAdaptiveSt ? ((narrow || compactOrb || ker >= 0.35) ? 0.88 : ((wide || ker <= 0.18) ? 1.15 : 1)) : 1;
      var mult = Math.max(1.15, (cfg.stBaseMult + gearAdj) * regime * volAdj);
      if (isNaN(mult)) mult = NaN;
      var bullBoost = cfg.useVolSt && cfg.useDeltaRatchet && delta[i] > 0 && cvdZ >= 0.5 ? Math.max(0.82, 1 - Math.min(cvdZ, 2.5) * 0.06) : 1;
      var bearBoost = cfg.useVolSt && cfg.useDeltaRatchet && delta[i] < 0 && cvdZ <= -0.5 ? Math.max(0.82, 1 - Math.min(Math.abs(cvdZ), 2.5) * 0.06) : 1;
      var anchor = kf * 0.55 + (x.high + x.low) / 2 * 0.25 + vw * 0.20, rawUp = anchor + atr * mult * bearBoost, rawDn = anchor - atr * mult * bullBoost;
      var prevUp = nz(upB, rawUp), prevDn = nz(dnB, rawDn);
      upB = rawUp < prevUp || c1 > prevUp ? rawUp : prevUp;
      dnB = rawDn > prevDn || c1 < prevDn ? rawDn : prevDn;
      var prevDir = dir;
      if (prevDir === -1 && x.close > prevUp) dir = 1; else if (prevDir === 1 && x.close < prevDn) dir = -1;
      var stBull = dir === 1, stBear = dir === -1, flipBull = stBull && prevDir === -1, flipBear = stBear && prevDir === 1, stLine = stBull ? dnB : upB;
      stLineArr[i] = stLine; anchorArr[i] = anchor; vwapArr[i] = vw;
      var adx = D.adx[i], adxActive = adx >= 15 || adx > nz(D.adx[i - 1], 0), dmiBull = D.plus[i] >= D.minus[i] && adxActive, dmiBear = D.minus[i] >= D.plus[i] && adxActive;
      // supply and demand zones from displacement candles
      var pH = i ? b[i - 1].high : x.high, pL = i ? b[i - 1].low : x.low, pO = i ? b[i - 1].open : x.open, pC = c1;
      var bullImp = x.close > x.open && body >= atr * cfg.sdDisp && rvol >= 1.10 && x.close > pH, bearImp = x.close < x.open && body >= atr * cfg.sdDisp && rvol >= 1.10 && x.close < pL;
      if (!isNaN(demBot) && x.close < demBot) { demTop = NaN; demBot = NaN; }
      if (!isNaN(supTop) && x.close > supTop) { supBot = NaN; supTop = NaN; }
      if (bullImp) { demBot = Math.min(x.low, pL); demTop = Math.min(demBot + atr * 0.55, Math.max(pO, pC)); }
      if (bearImp) { supTop = Math.max(x.high, pH); supBot = Math.max(supTop - atr * 0.55, Math.min(pO, pC)); }
      var inDem = cfg.useSupplyDemand && !isNaN(demTop) && x.low <= demTop + atr * 0.15 && x.close >= demBot;
      var inSup = cfg.useSupplyDemand && !isNaN(supBot) && x.high >= supBot - atr * 0.15 && x.close <= supTop;
      var wallOn = cfg.wallGuard && !scalp;
      var supWallL = wallOn && cfg.useSupplyDemand && !isNaN(supBot) && x.close < supBot && supBot - x.close <= atr * 0.5;
      var demWallS = wallOn && cfg.useSupplyDemand && !isNaN(demTop) && x.close > demTop && x.close - demTop <= atr * 0.5;
      var vWallL = wallOn && vActive && x.close < pBot && pBot - x.close <= atr * 0.5, vWallS = wallOn && vActive && x.close > pTop && x.close - pTop <= atr * 0.5;
      var effRvol = lull ? Math.max(1.05, minRvolGate) : minRvolGate, gate = lull ? baseScore + 8 : baseScore;
      var notClimax = range <= atr * 2.25;
      var bullCandle = x.close > x.open && clvB >= minClv && range >= atr * 0.25 && notClimax, bearCandle = x.close < x.open && clvS >= minClv && range >= atr * 0.25 && notClimax;
      var bullFlow = (delta[i] > 0 || cvd > cvdEmaPrev) && rvol >= effRvol && rsi[i] >= 50 && rsi[i] <= 76, bearFlow = (delta[i] < 0 || cvd < cvdEmaPrev) && rvol >= effRvol && rsi[i] <= 50 && rsi[i] >= 24;
      var cprWallL = wallOn && hasD && x.close < cTop && (cBot - x.close) > -(atr * 0.10) && (cTop - x.close) <= atr * 0.60;
      var cprWallS = wallOn && hasD && x.close > cBot && (x.close - cTop) > -(atr * 0.10) && (x.close - cBot) <= atr * 0.60;
      var clearL = !cprWallL && !supWallL && !vWallL, clearS = !cprWallS && !demWallS && !vWallS;
      // Supertrend price line crossing or reversing at each level
      var stPrice = core ? anchor : stLine, prevSt = i ? nz(core ? anchorArr[i - 1] : stLineArr[i - 1], stPrice) : stPrice, prox = atr * cfg.revProx, prevAnchor = i ? nz(anchorArr[i - 1], anchor) : anchor;
      var ev2 = function (on, lvl, prevLvl) {
        var r = [false, false, false, false];
        if (!on || isNaN(lvl) || isNaN(prevLvl)) return r;
        if (core) { r[0] = prevSt <= prevLvl && stPrice > lvl && stBull; r[1] = prevSt >= prevLvl && stPrice < lvl && stBear; }
        else if (ratchetOnly) { r[0] = stBull && !flipBull && prevSt <= prevLvl && stPrice > lvl; r[1] = stBear && !flipBear && prevSt >= prevLvl && stPrice < lvl; }
        else {
          r[0] = (stBull && !flipBull && prevSt <= prevLvl && stPrice > lvl) || (flipBull && ((x.low <= lvl && x.close > lvl) || (anchor > lvl && prevAnchor <= prevLvl)));
          r[1] = (stBear && !flipBear && prevSt >= prevLvl && stPrice < lvl) || (flipBear && ((x.high >= lvl && x.close < lvl) || (anchor < lvl && prevAnchor >= prevLvl)));
        }
        var sup = Math.abs(stPrice - lvl) <= prox || (x.low <= lvl + prox * 0.35 && x.close > lvl), res = Math.abs(stPrice - lvl) <= prox || (x.high >= lvl - prox * 0.35 && x.close < lvl);
        r[2] = stBull && sup && (flipBull || (stPrice > prevSt && x.close > x.open && x.close > pH));
        r[3] = stBear && res && (flipBear || (stPrice < prevSt && x.close < x.open && x.close < pL));
        return r;
      };
      var pv = function (a, v) { return i ? nz(a, v) : v; };
      var prevVw = pv(vwapArr[i - 1], vw), prevVs = i ? last.vs : vs;
      var lv = [
        [1, ev2(cfg.trigVwap, vw, prevVw)],
        [2, ev2(cfg.trigSd1 && vs > 0, u1, pv(last.u1, u1))], [2, ev2(cfg.trigSd1 && vs > 0, d1, pv(last.d1, d1))],
        [3, ev2(cfg.trigSd2 && vs > 0, u2, pv(last.u2, u2))], [3, ev2(cfg.trigSd2 && vs > 0, d2, pv(last.d2, d2))],
        [4, ev2(cfg.trigOrb && oready && !inOrb, oh, pv(last.oh, oh))], [4, ev2(cfg.trigOrb && oready && !inOrb, om, pv(last.om, om))], [4, ev2(cfg.trigOrb && oready && !inOrb, ol, pv(last.ol, ol))],
        [5, ev2(cfg.trigCpr && hasD, cTop, pv(last.cTop, cTop))], [5, ev2(cfg.trigCpr && hasD, cP, pv(last.cP, cP))], [5, ev2(cfg.trigCpr && hasD, cBot, pv(last.cBot, cBot))]
      ];
      void prevVs;
      var anyCU = false, anyCD = false, anyRU = false, anyRD = false, bullId = 0, bearId = 0;
      lv.forEach(function (e) {
        var r = e[1];
        anyCU = anyCU || r[0]; anyCD = anyCD || r[1]; anyRU = anyRU || r[2]; anyRD = anyRD || r[3];
        if (!bullId && (r[0] || r[2])) bullId = e[0];
        if (!bearId && (r[1] || r[3])) bearId = e[0];
      });
      var NAMES = ['', 'VWAP', 'SD1', 'SD2', 'ORB', 'CPR'], bullName = NAMES[bullId] || 'CPR', bearName = NAMES[bearId] || 'CPR';
      var zoneBonus = inDem || narrow || compactOrb || orbRvol >= 1.05, zoneBonusS = inSup || narrow || compactOrb || orbRvol >= 1.05;
      var bullScore = (stBull ? 25 : 0) + (aboveCpr ? 15 : (!insideCpr ? 10 : 0)) + (aboveOrb ? 15 : (aboveMid ? 10 : 0)) + (x.close > vw && dmiBull ? 15 : 0) +
        (bullCandle && bullFlow ? 15 : (rvol >= 1 ? 10 : 0)) + (strongL ? 10 : (bBull ? 5 : 0)) + (zoneBonus ? 5 : 0);
      var bearScore = (stBear ? 25 : 0) + (belowCpr ? 15 : (!insideCpr ? 10 : 0)) + (belowOrb ? 15 : (belowMid ? 10 : 0)) + (x.close < vw && dmiBear ? 15 : 0) +
        (bearCandle && bearFlow ? 15 : (rvol >= 1 ? 10 : 0)) + (strongS ? 10 : (bBear ? 5 : 0)) + (zoneBonusS ? 5 : 0);
      var flowL = !cfg.requireCandleFlow || (bullCandle && bullFlow), flowS = !cfg.requireCandleFlow || (bearCandle && bearFlow);
      var sdL = bullSdZone || bullId === 3, sdS = bearSdZone || bearId === 3;
      var crossL = cfg.enableStCross && !inOrb && anyCU && stBull && sdL && clearL && bBull && flowL && bullScore >= gate;
      var crossS = cfg.enableStCross && !inOrb && anyCD && stBear && sdS && clearS && bBear && flowS && bearScore >= gate;
      var revL = cfg.enableStReverse && !inOrb && anyRU && stBull && clearL && bBull && flowL && bullScore >= gate - 5;
      var revS = cfg.enableStReverse && !inOrb && anyRD && stBear && clearS && bBear && flowS && bearScore >= gate - 5;
      var rawLong = crossL || revL, rawShort = crossS || revS;
      // the active signal: stops, targets, breakeven and the Supertrend trail
      var hit1 = false, hit2 = false, hitSl = false;
      if (newDay) { daily = 0; sig.dir = 0; sig.tp1 = false; sig.tp2 = false; st.lastKey = 0; }
      if (sig.dir === 1) {
        if (x.low <= sig.sl) { if (!sig.tp1) { stats.sl++; hitSl = true; } sig.dir = 0; }
        else {
          if (!sig.tp1 && x.high >= sig.t1) { sig.tp1 = true; stats.tp1++; hit1 = true; if (cfg.lockBe) sig.sl = Math.max(sig.entry, stBull ? Math.min(sig.entry, stLine) : sig.entry); }
          if (sig.tp1 && cfg.lockBe && stBull && stLine > sig.sl && stLine < x.low) sig.sl = stLine;
          if (!sig.tp2 && x.high >= sig.t2) { sig.tp2 = true; stats.tp2++; hit2 = true; sig.dir = 0; }
        }
      } else if (sig.dir === -1) {
        if (x.high >= sig.sl) { if (!sig.tp1) { stats.sl++; hitSl = true; } sig.dir = 0; }
        else {
          if (!sig.tp1 && x.low <= sig.t1) { sig.tp1 = true; stats.tp1++; hit1 = true; if (cfg.lockBe) sig.sl = Math.min(sig.entry, stBear ? Math.max(sig.entry, stLine) : sig.entry); }
          if (sig.tp1 && cfg.lockBe && stBear && stLine < sig.sl && stLine > x.high) sig.sl = stLine;
          if (!sig.tp2 && x.low <= sig.t2) { sig.tp2 = true; stats.tp2++; hit2 = true; sig.dir = 0; }
        }
      }
      var keyL = 10 + bullId, keyS = -10 - bearId, allowL = dupAllow(cfg.dupLock, st, 1, keyL), allowS = dupAllow(cfg.dupLock, st, -1, keyS);
      if (flipBull && st.lastLeg === -1) st.lastLeg = 0;
      if (flipBear && st.lastLeg === 1) st.lastLeg = 0;
      var confirmed = !cfg.confirmOnClose || i < n - 1 || ctx.lastConfirmed;
      var common = inTrade && !inEod && (!cfg.limitDaily || daily < cfg.maxDaily) && i - lastSig >= cfg.cooldown && confirmed;
      var buy = common && allowL && rawLong && !rawShort, sell = common && allowS && rawShort && !rawLong;
      if (ctx.debug) ctx.debug.push({ i: i, stBull: stBull, anyCU: anyCU, anyRU: anyRU, bullScore: bullScore, gate: gate, inTrade: inTrade, crossL: crossL, revL: revL,
        common: common, allowL: allowL, atr: atr, stLine: stLine, vw: vw, mult: mult, sdL: sdL, bBull: bBull, flowL: flowL, clearL: clearL });
      if (inEod && cfg.closeAtEod) sig.dir = 0;
      if (buy || sell) {
        var L = buy, entry = x.close, prev2 = i > 1 ? b[i - 2] : x, tp1, tp2, sl;
        if (L) {
          var structL = Math.min(Math.min(pL, prev2.low), stLine) - atr * 0.15, atrStopL = entry - atr * slMult;
          tp1 = entry + atr * tp1Mult; tp2 = entry + atr * tp2Mult;
          if (cfg.smartSnap) [pdH, r1, supBot, vMid].forEach(function (w) { tp1 = snapBull(entry, tp1, atr, w, tick); });
          sl = Math.max(entry - atr * slMult * 1.20, Math.min(atrStopL, structL)); tp2 = Math.max(tp2, tp1 + atr * 0.60);
        } else {
          var structS = Math.max(Math.max(pH, prev2.high), stLine) + atr * 0.15, atrStopS = entry + atr * slMult;
          tp1 = entry - atr * tp1Mult; tp2 = entry - atr * tp2Mult;
          if (cfg.smartSnap) [pdL, s1, demTop, vMid].forEach(function (w) { tp1 = snapBear(entry, tp1, atr, w, tick); });
          sl = Math.min(entry + atr * slMult * 1.20, Math.max(atrStopS, structS)); tp2 = Math.min(tp2, tp1 - atr * 0.60);
        }
        daily++; stats.tracked++; lastSig = i;
        st.lastSide = L ? 1 : -1; st.lastLeg = L ? 1 : -1; st.lastKey = L ? keyL : keyS;
        sig = { dir: L ? 1 : -1, tp1: false, tp2: false, entry: entry, sl: sl, t1: tp1, t2: tp2, bar: i };
        var tag = ((L ? crossL : crossS) ? 'ST-X ' : 'ST-REV ') + (L ? bullName : bearName) + (L ? ' BUY' : ' SELL');
        markers.push({ i: i, kind: L ? 'buy' : 'sell', text: tag + ' #' + daily, price: entry, sl: sl, tp1: tp1, tp2: tp2, score: L ? bullScore : bearScore,
          optSl: Math.max(1, Math.abs(entry - sl) * 0.50), optTp1: Math.max(1, Math.abs(tp1 - entry) * 0.52), optTp2: Math.max(2, Math.abs(tp2 - entry) * 0.55), rvol: rvol });
        boxes = [{ i0: i, top: L ? entry : sl, bot: L ? sl : entry, risk: true }, { i0: i, top: L ? tp2 : entry, bot: L ? entry : tp2, risk: false }];
      }
      if (cfg.showBadges) {
        if (hit1 && !hit2) markers.push({ i: i, kind: 'tp1', text: '✔TP1' });
        if (hit2) markers.push({ i: i, kind: 'tp2', text: '✔TP2' });
        if (hitSl) markers.push({ i: i, kind: 'sl', text: '✖SL' });
      }
      if (sig.dir !== 0) boxes.forEach(function (bx) { bx.i1 = i + 2; });
      // outputs for this bar
      O.dir[i] = dir; O.stLine[i] = stLine; O.stBullLine[i] = stBull ? stLine : NaN; O.stBearLine[i] = stBear ? stLine : NaN; O.anchor[i] = core ? anchor : NaN;
      O.vwap[i] = vw; O.up1[i] = u1; O.dn1[i] = d1; O.up2[i] = u2; O.dn2[i] = d2; O.up25[i] = vw + vs * (cfg.sdMult2 + 0.5); O.dn25[i] = vw - vs * (cfg.sdMult2 + 0.5);
      O.cprTop[i] = cTop; O.cprP[i] = cP; O.cprBot[i] = cBot; O.cprNarrow[i] = narrow; O.vcpr[i] = vMid; O.pdh[i] = pdH; O.pdl[i] = pdL;
      if (oready) { O.orbH[i] = oh; O.orbM[i] = om; O.orbL[i] = ol; O.orbUp1[i] = oh + ostd * cfg.sdMult1; O.orbDn1[i] = ol - ostd * cfg.sdMult1; O.orbUp2[i] = oh + ostd * cfg.sdMult2; O.orbDn2[i] = ol - ostd * cfg.sdMult2; }
      if (cfg.useSupplyDemand) { O.supTop[i] = supTop; O.supBot[i] = supBot; O.demTop[i] = demTop; O.demBot[i] = demBot; }
      if (sig.dir !== 0) { O.sigEntry[i] = sig.entry; O.sigSl[i] = sig.sl; O.slColor[i] = sig.tp1 ? '#00E676' : '#F23645'; O.sigTp1[i] = sig.tp1 ? NaN : sig.t1; O.sigTp2[i] = sig.t2; }
      last = { vs: vs, u1: u1, d1: d1, u2: u2, d2: d2, oh: oh, om: om, ol: ol, cTop: cTop, cP: cP, cBot: cBot };
      var step = isBull ? (/GOLDM|SILVERM/.test(up) ? 100 : 1000) : isEnergy ? (/NAT/.test(up) ? 5 : 50) : (isBank || isBse) ? 100 : isFin ? (/MID/.test(up) ? 25 : 50) :
        isStock ? (x.close >= 5000 ? 50 : x.close >= 2000 ? 20 : x.close >= 1000 ? 10 : x.close >= 500 ? 5 : 2.5) : 50;
      hud = { segment: seg, bull: stBull, rvol: rvol, mult: mult, cvdZ: cvdZ, supBot: supBot, demTop: demTop, vActive: vActive, inDem: inDem, inSup: inSup, cprW: cprW, narrow: narrow, wide: wide,
        orbRvol: orbRvol, breadth: breadth, z: z, daily: daily, lull: lull, atm: Math.round(x.close / step) * step, optSl: Math.max(1, atr * slMult * 0.5),
        optTp1: Math.max(1, atr * tp1Mult * 0.52), optTp2: Math.max(1, atr * tp2Mult * 0.55), gate: gate, bullScore: bullScore, bearScore: bearScore };
    }
    var resolved = stats.tp1 + stats.sl;
    if (hud) { hud.winRate = resolved ? stats.tp1 / resolved * 100 : 0; hud.stats = stats; hud.cap = cfg.limitDaily ? cfg.maxDaily : null; }
    return { lines: O, markers: markers, boxes: boxes, hud: hud, active: sig.dir !== 0 ? sig : null, cfg: cfg, segment: seg };
  }
  function prevDays(days, k) {   // the two latest trading days before day k, newest first
    var ks = Object.keys(days).map(Number).filter(function (d) { return d < k; }).sort(function (a, b) { return b - a; });
    return [ks[0] !== undefined ? Object.assign({ k: ks[0] }, days[ks[0]]) : null, ks[1] !== undefined ? Object.assign({ k: ks[1] }, days[ks[1]]) : null];
  }
  return { SCHEMA: SCHEMA, defaults: defaults, clean: clean, parseSession: parseSession, snapBull: snapBull, snapBear: snapBear, dupAllow: dupAllow,
    segmentFor: segmentFor, leadersFor: leadersFor, compute: compute };
});
