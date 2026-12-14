/* ChartDesk market mood: a five-layer gate in the spirit of hierarchical filtering. Each input has one job and a coarse state:
     1. Regime    India VIX          level and the day's change: position size and the kind of setup that tends to work
     2. Event     news headlines     a veto: bad news blocks longs, good news blocks shorts (never an entry on its own)
     3. Structure ATM open interest  put writing outpacing call writing is support (no shorts), the reverse is resistance (no longs)
     4. Flow      live feed          futures buildup, VWAP, heavyweight breadth, option-band OI, IV skew, order book: a weighted vote
     5. Trigger   price action       your own entries (signals, one-tap B/S): the only layer that trades
   Headlines are scored on the phone with finance-specific rules (rates, inflation, growth, foreign flows; negation), decayed with a
   20-minute half-life and bucketed into -1 / 0 / +1. Pure logic, no screen code. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MOOD = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var GAP = '[^.;:|!?]{0,40}?';
  /* Economic and policy news, read for what it means to Indian stocks (and removed before the word list is applied). */
  var RULES = [
    [new RegExp('\\b(inflation|cpi|wpi|bond yields?|yields)\\b' + GAP + '\\b(higher than expected|above (estimates|expectations|forecasts?)|accelerat\\w*|rises?|rising|jumps?|surges?|spikes?|hotter|soars?)', 'i'), -1.5],
    [new RegExp('\\b(inflation|cpi|wpi|bond yields?|yields)\\b' + GAP + '\\b(eases?|easing|cools?|cooling|lower than expected|below (estimates|expectations|forecasts?)|falls?|slows?|softens?|dips?|declines?)', 'i'), 1.5],
    [new RegExp('\\b(gdp|growth|profits?|earnings|revenues?|pmi|iip|sales|exports|results)\\b' + GAP + '\\b(beats?|higher than expected|above (estimates|expectations|forecasts?)|strong|surges?|jumps?|accelerat\\w*|expands?)', 'i'), 1.5],
    [new RegExp('\\b(gdp|growth|profits?|earnings|revenues?|pmi|iip|sales|exports|results)\\b' + GAP + '\\b(miss(es|ed)?|lower than expected|below (estimates|expectations|forecasts?)|weak|slows?|contracts?|falls?|declines?|disappoints?)', 'i'), -1.5],
    [new RegExp('\\b(rbi|fed|central bank|mpc|ecb|repo)\\b' + GAP + '\\b(cuts?|cut rates|rate cut|eases?|dovish|lowers? rates?)', 'i'), 2],
    [new RegExp('\\b(rbi|fed|central bank|mpc|ecb|repo)\\b' + GAP + '\\b(hikes?|rate hike|hawkish|raises? rates?|tightens?)', 'i'), -2],
    [new RegExp('\\b(fiis?|fpis?|foreign (investors|funds|portfolio investors))\\b' + GAP + '\\b(buy|buying|buyers|bought|inflows?|pour)', 'i'), 1.5],
    [new RegExp('\\b(fiis?|fpis?|foreign (investors|funds|portfolio investors))\\b' + GAP + '\\b(sell|selling|sellers|sold|outflows?|pull out|dump)', 'i'), -1.5],
    [/\b(rising|higher|surging|spiking|hardening)\b[^.;:|!?]{0,20}?\b(bond yields?|treasury yields?|yields)\b/i, -1.5],
    [new RegExp('\\b(india vix|vix|volatility)\\b' + GAP + '\\b(down|falls?|drops?|eases?|cools?|declines?|lower)\\b', 'i'), 0.5],
    [new RegExp('\\b(india vix|vix|volatility)\\b' + GAP + '\\b(up|jumps?|surges?|spikes?|rises?|soars?|higher)\\b', 'i'), -1],
    [new RegExp('\\b(tensions?|fears?|worries|concerns|risks?|uncertainty|jitters)\\b' + GAP + '\\b(rise|rises|rising|mount|mounts|grow|grows|escalat\\w*|deepen\\w*|flare\\w*)', 'i'), -1.5],
    [/\b(snaps?|snapped|breaks?|broke|ends?|ended)\b[^.;:|!?]{0,25}?\blosing streak\b/i, 1.5],
    [/\b(snaps?|snapped|breaks?|broke|ends?|ended)\b[^.;:|!?]{0,25}?\bwinning streak\b/i, -1.5]
  ];
  /* Oil, seen from Indian stocks (a big importer): dearer crude hurts, cheaper crude helps. For a crude chart the words apply as they are. */
  var OIL = [
    [new RegExp('\\b(crude|oil|brent)\\b' + GAP + '\\b(surges?|jumps?|spikes?|rises?|rising|soars?|rall\\w*|climbs?|gains?)', 'i'), -1.5],
    [new RegExp('\\b(crude|oil|brent)\\b' + GAP + '\\b(pullback|pulls back|falls?|drops?|eases?|cools?|slides?|declines?|slumps?|plunges?|retreats?)', 'i'), 1.5],
    [/\b(oil|crude) (price )?(surge|spike|jump|rally)\b/i, -1.5]
  ];
  var PHRASES = [['top gainers', 0], ['top losers', 0], ['among gainers', 0], ['among losers', 0], ['gap-down', -1.5], ['gap down', -1.5], ['gap-up', 1.5], ['gap up', 1.5],
    ['losing streak', -1], ['winning streak', 1], ['open higher', 1], ['opens higher', 1], ['opened higher', 1], ['end higher', 1], ['ends higher', 1], ['ended higher', 1],
    ['close higher', 1], ['closes higher', 1], ['trade higher', 1], ['trades higher', 1], ['open lower', -1], ['opens lower', -1], ['opened lower', -1], ['end lower', -1],
    ['ends lower', -1], ['ended lower', -1], ['close lower', -1], ['closes lower', -1], ['trade lower', -1], ['trades lower', -1], ['record high', 2], ['all-time high', 2], ['lifetime high', 2], ['52-week high', 1], ['rate cut', 1.5], ['rate hike', -1.5], ['profit booking', -0.5],
    ['sell-off', -2], ['selloff', -2], ['circuit breaker', -2.5], ['lower circuit', -2], ['upper circuit', 1.5], ['short covering', 1], ['risk-off', -1.5], ['risk-on', 1.5]];
  var WORDS = {
    rally: 2, rallies: 2, rallied: 2, surge: 2, surges: 2, surged: 2, soar: 2, soars: 2, soared: 2, zoom: 1.5, zooms: 1.5, jump: 1.5, jumps: 1.5, jumped: 1.5,
    gain: 1, gains: 1, gained: 1, rise: 1, rises: 1, rose: 1, rising: 1, climb: 1, climbs: 1, climbed: 1, advance: 1, advances: 1, up: 0.3,
    shine: 1, shines: 1, outperforms: 1, sheds: -1, shed: -1, dips: -1, dip: -1, dipped: -1, tensions: -1, tension: -1, bull: 1.5, bulls: 1.5, bullish: 1.5, upbeat: 1, recover: 1, recovers: 1, recovery: 1, rebound: 1.5, rebounds: 1.5, rebounded: 1.5, lifts: 1, lift: 1,
    upgrade: 1.5, upgrades: 1.5, optimism: 1, optimistic: 1, boost: 1, boosts: 1, stimulus: 1.5, ceasefire: 1.5, dovish: 1.5, outperform: 1, strong: 0.5,
    buyers: 1, inflows: 1, cheer: 1, cheers: 1, green: 0.5, positive: 0.5, robust: 0.5,
    crash: -3, crashes: -3, crashed: -3, plunge: -2.5, plunges: -2.5, plunged: -2.5, tank: -2, tanks: -2, tanked: -2, slump: -2, slumps: -2, slumped: -2,
    tumble: -2, tumbles: -2, tumbled: -2, fall: -1, falls: -1, fell: -1, falling: -1, drop: -1, drops: -1, dropped: -1, decline: -1, declines: -1, declined: -1,
    slide: -1.5, slides: -1.5, slid: -1.5, slip: -1, slips: -1, slipped: -1, sink: -1.5, sinks: -1.5, sank: -1.5, bloodbath: -3, bear: -1.5, bears: -1.5, bearish: -1.5,
    fear: -1.5, fears: -1.5, panic: -2.5, worries: -1, worry: -1, concerns: -1, weak: -1, weakness: -1, downgrade: -1.5, downgrades: -1.5, outflows: -1.5,
    hawkish: -1.5, recession: -2, war: -2, tariff: -1.5, tariffs: -1.5, sanctions: -1, default: -2, losses: -1, lose: -1, loses: -1, slowdown: -1.5,
    drags: -1, drag: -1, dragged: -1, rattles: -1.5, rattled: -1.5, jitters: -1.5, volatile: -0.5, turmoil: -2, red: -0.5, down: -0.3, pressure: -0.5, sellers: -1
  };
  var METALS = /^(GOLD|GOLDM|GOLDGUINEA|GOLDPETAL|GOLDTEN|SILVER|SILVERM|SILVERMIC)$/, ENERGY = /^(CRUDEOIL|CRUDEOILM|NATURALGAS|NATGASMINI)$/;
  var NEG = { not: 1, no: 1, never: 1, fail: 1, fails: 1, failed: 1, unable: 1, without: 1, hardly: 1, nor: 1 };
  function tokens(s) { return s.toLowerCase().replace(/[^a-z0-9\- ]+/g, ' ').split(/\s+/).filter(Boolean); }
  /* { s: -1..+1, w: weight (urgent or macro news weighs more), hits: what counted } */
  function scoreHeadline(title, und) {
    var text = ' ' + String(title || '') + ' ', sum = 0, hits = [], u = String(und || '').toUpperCase();
    text = text.replace(/\bdespite\b[^.;:|!?]*/gi, ' ');   // what comes after "despite" is what did not happen
    (ENERGY.test(u) ? [] : OIL).concat(RULES).forEach(function (r) {
      var m = r[0].exec(text);
      if (m) { sum += r[1]; hits.push(m[0].trim()); text = text.slice(0, m.index) + ' ' + text.slice(m.index + m[0].length); }
    });
    var low = text.toLowerCase();
    PHRASES.forEach(function (p) { var k = low.indexOf(p[0]); if (k >= 0) { sum += p[1]; hits.push(p[0]); low = low.slice(0, k) + ' ' + low.slice(k + p[0].length); } });
    var tk = tokens(low);
    tk.forEach(function (t, i) {
      if (!WORDS.hasOwnProperty(t)) return;
      var v = WORDS[t];
      for (var j = Math.max(0, i - 3); j < i; j++) if (NEG[tk[j]]) { v = -v; break; }
      sum += v; hits.push(t);
    });
    // a backward-looking market wrap ("Nifty ends higher") reports a move already made: about a third of the weight
    var isRecap = /\b(market close|close highlights|closing bell|opening bell|market wrap|end(s|ed)? (higher|lower|flat))\b/i.test(title);
    var w = (isRecap ? 0.35 : 1) + (/\b(breaking|flash|just in)\b/i.test(title) ? 0.5 : 0) + (/\b(rbi|fed|cpi|inflation|gdp|budget|repo|policy|war|tariffs?|fomc)\b/i.test(title) ? 0.5 : 0);
    return { s: Math.tanh(sum / 2.5), w: w, hits: hits };
  }
  var EQUITY_WORDS = /\b(nifty|sensex|stocks?|shares?|markets?|equit\w*|dalal|fiis?|fpis?|rbi|banks?|banking|ipo|smallcaps?|midcaps?|d-street)\b/i;
  /* How much a headline matters to an underlying: 0 not at all, 1 normal, more for Bank Nifty's own news. */
  function relevance(title, und) {
    var t = String(title || ''), u = String(und || '').toUpperCase();
    if (METALS.test(u)) return /\b(gold|silver|bullion|precious metals?)\b/i.test(t) ? 1 : 0;
    if (ENERGY.test(u)) return /\b(crude|oil|brent|wti|opec|natural gas)\b/i.test(t) ? 1 : 0;
    if (/\b(gold|silver|bullion|crude|brent|opec)\b/i.test(t) && !EQUITY_WORDS.test(t)) return 0;
    if (u === 'BANKNIFTY') return /\b(banks?|banking|lenders?|psu banks?|rbi|repo|nbfcs?|credit|hdfc|icici|sbi|axis|kotak|indusind|deposits?|loans?)\b/i.test(t) ? 1.5 : 0.7;
    return 1;
  }
  var HALF = 20, MAXAGE = 6 * 60;
  function newsMood(items, nowMs, und, opt) {
    var half = (opt && opt.halfLifeMin) || HALF, sw = 0, sws = 0, top = [];
    (items || []).forEach(function (x) {
      if (!x || !x.time) return;
      var age = (nowMs - x.time) / 60000;
      if (age < 0 || age > MAXAGE) return;
      var r = relevance(x.title, und);
      if (!r) return;
      var sc = scoreHeadline(x.title, und), w = r * sc.w * Math.pow(2, -age / half);
      sw += w; sws += w * sc.s;
      top.push({ title: x.title, source: x.source || '', s: sc.s, w: w, ageMin: Math.round(age) });
    });
    var mood = sws / Math.max(sw, 1);
    top.sort(function (a, b) { return Math.abs(b.w * b.s) - Math.abs(a.w * a.s); });
    return { mood: mood, weight: sw, state: mood >= 0.2 ? 1 : mood <= -0.2 ? -1 : 0, top: top.slice(0, 6) };
  }
  /* The mood at each bar's time (null before the first headline that matters), for Pine's newsmood. */
  function moodSeries(bars, items, und, opt) {
    var rel = (items || []).filter(function (x) { return x && x.time && relevance(x.title, und); });
    var first = rel.reduce(function (m, x) { return Math.min(m, x.time); }, Infinity);
    return bars.map(function (b) { var t = b.time * 1000; return t < first ? null : newsMood(rel, t, und, opt).mood; });
  }
  function r2(x) { return Math.round(x * 100) / 100; }
  function vixRegime(vix, prevClose) {
    if (!(vix > 0)) return null;
    var chg = prevClose > 0 ? r2((vix / prevClose - 1) * 100) : 0;
    return { vix: vix, chg: chg, level: vix < 12 ? 'Low' : vix <= 18 ? 'Normal' : 'Elevated', spike: chg >= 5, crush: chg <= -5 };
  }
  /* hist: [{ t (ms), ce, pe }] (ATM band OI totals), oldest first. Change over the last `win` minutes. */
  function oiStructure(hist, nowMs, winMin) {
    var win = (winMin || 15) * 60000, base = null, cur = hist && hist[hist.length - 1];
    (hist || []).forEach(function (h) { if (h.t <= nowMs - win + 30000) base = h; });
    if (!cur || !base || base === cur || !(base.ce > 0) || !(base.pe > 0) || !(cur.ce > 0)) return { state: null, ceChg: 0, peChg: 0, pcr: cur && cur.ce > 0 ? cur.pe / cur.ce : 0, crowd: '', kind: '' };
    var ceChg = (cur.ce / base.ce - 1) * 100, peChg = (cur.pe / base.pe - 1) * 100, d = peChg - ceChg, pcr = cur.pe / cur.ce;
    var state = d >= 2 ? 1 : d <= -2 ? -1 : 0;
    // what drives it: fresh writing (new positions) or unwinding (old ones closed)
    var kind = state === 1 ? (peChg > 0 ? 'put_write' : 'call_unwind') : state === -1 ? (ceChg > 0 ? 'call_write' : 'put_unwind') : '';
    return { state: state, ceChg: ceChg, peChg: peChg, pcr: pcr, crowd: pcr >= 1.5 ? 'puts' : pcr <= 0.6 ? 'calls' : '', kind: kind, since: base.t };
  }
  /* legs: [{ side: 'CE' | 'PE', hist: [{ t, oi }] }], each contract's own OI history. A two-point history for oiStructure: the summed OI
     about `win` minutes ago and now, over the legs that have both (so legs come and go without breaking the comparison). */
  function legsHist(legs, nowMs, winMin) {
    var b = { t: 0, ce: 0, pe: 0 }, c = { t: 0, ce: 0, pe: 0 }, n = { CE: 0, PE: 0 };
    (legs || []).forEach(function (l) {
      var x = baseOf(l.hist, nowMs, winMin), side = l.side === 'CE' ? 'ce' : 'pe';
      if (!x.base || !x.cur || x.base === x.cur || !(x.base.oi > 0) || !(x.cur.oi > 0)) return;
      b[side] += x.base.oi; c[side] += x.cur.oi; n[l.side === 'CE' ? 'CE' : 'PE']++;
      b.t = Math.max(b.t, x.base.t); c.t = Math.max(c.t, x.cur.t);
    });
    return n.CE && n.PE ? [b, c] : [];
  }
  /* 15-minute OI candles ({ time: start, sec; oi }) as observations at each candle's close, today's closed candles only. */
  function seedOi(points, nowMs, dayStartMs) {
    return (points || []).filter(function (p) { return p.time * 1000 >= dayStartMs && (p.time + 900) * 1000 <= nowMs; })
      .map(function (p) { return { t: (p.time + 900) * 1000, oi: p.oi }; });
  }
  /* ---- the flow layer: what money is doing right now, from the live feed (no extra API calls) ---- */
  function baseOf(hist, nowMs, winMin) {   // the last point at least `win` minutes old, and the newest point
    var win = (winMin || 15) * 60000, base = null, cur = hist && hist[hist.length - 1];
    (hist || []).forEach(function (h) { if (h.t <= nowMs - win + 30000) base = h; });
    return { base: base, cur: cur };
  }
  /* Near-month future, price and OI over 15 minutes: the classic buildup read. hist: [{ t, px, oi }]. */
  /* India VIX scales the futures and VWAP deadbands: a busy market needs a bigger move to count (0.7x to 1.6x of VIX 15;
     1x without VIX, so MCX and old callers are unchanged). vix: a number or a vixRegime() result. */
  function vixScale(vix) {
    var v = vix && typeof vix === 'object' ? vix.vix : vix;
    return v > 0 ? Math.max(0.7, Math.min(1.6, v / 15)) : 1;
  }
  function futBuildup(hist, nowMs, winMin, vix) {
    var b = baseOf(hist, nowMs, winMin), x = b.base, c = b.cur;
    if (!x || !c || x === c || !(x.px > 0) || !(x.oi > 0) || !(c.px > 0) || !(c.oi > 0)) return { state: null, pxChg: 0, oiChg: 0, label: '' };
    var pxChg = (c.px / x.px - 1) * 100, oiChg = (c.oi / x.oi - 1) * 100, st = 0, label = 'No clear buildup';
    if (Math.abs(pxChg) >= 0.08 * vixScale(vix) && Math.abs(oiChg) >= 0.2) {
      if (pxChg > 0 && oiChg > 0) { st = 1; label = 'Long buildup'; } else if (pxChg < 0 && oiChg > 0) { st = -1; label = 'Short buildup'; }
      else if (pxChg > 0) { st = 0.5; label = 'Short covering'; } else { st = -0.5; label = 'Long unwinding'; }
    }
    return { state: st, pxChg: pxChg, oiChg: oiChg, label: label };
  }
  /* Futures basis (future minus spot) change over 15 minutes, normalized by spot: expanding basis reads bullish. hist: [{ t, basis, spot }]. */
  function futBasis(hist, nowMs, winMin) {
    var b = baseOf(hist, nowMs, winMin), x = b.base, c = b.cur;
    if (!x || !c || x === c || !isFinite(x.basis) || !isFinite(c.basis) || !(c.spot > 0)) return { state: null, chg: 0, chgPct: 0, basis: c && isFinite(c.basis) ? c.basis : null };
    var chg = c.basis - x.basis, chgPct = (chg / c.spot) * 100;
    return { state: chgPct >= 0.02 ? 1 : chgPct <= -0.02 ? -1 : 0, chg: r2(chg), chgPct: chgPct, basis: r2(c.basis) };
  }
  /* Price against the exchange's own VWAP (the average traded price in the feed). */
  function vwapSide(ltp, vwap, vix) {
    if (!(ltp > 0) || !(vwap > 0)) return null;
    var dev = (ltp / vwap - 1) * 100, thr = 0.05 * vixScale(vix);
    return { state: dev >= thr ? 1 : dev <= -thr ? -1 : 0, dev: dev };
  }
  /* stocks: [{ sym, w, ltp, vwap }]. The share of index weight trading above its own VWAP; needs 60% of the weight priced. */
  function breadth(stocks) {
    var all = 0, have = 0, up = 0, n = 0;
    (stocks || []).forEach(function (s) {
      all += s.w;
      if (!(s.ltp > 0) || !(s.vwap > 0)) return;
      have += s.w; n++;
      if (s.ltp > s.vwap) up += s.w;
    });
    if (!all || have / all < 0.6) return { state: null, up: 0, n: n };
    var f = up / have;
    return { state: f >= 0.65 ? 1 : f <= 0.35 ? -1 : 0, up: f, n: n };
  }
  /* ATM put IV minus call IV, in vol points, over 15 minutes. hist: [{ t, skew }]. Puts getting dearer is fear. */
  function ivSkew(hist, nowMs, winMin) {
    var b = baseOf(hist, nowMs, winMin), x = b.base, c = b.cur;
    if (!x || !c || x === c || !isFinite(x.skew) || !isFinite(c.skew)) return { state: null, skew: c && isFinite(c.skew) ? c.skew : null, chg: 0 };
    var chg = c.skew - x.skew;
    return { state: chg >= 0.5 ? -1 : chg <= -0.5 ? 1 : 0, skew: c.skew, chg: chg };
  }
  /* Pending buy against sell quantity. Orders can be pulled at will, so the flow vote gives it a small weight. */
  function bookImb(buy, sell) {
    if (!(buy > 0) || !(sell > 0)) return null;
    var r = buy / sell;
    return { state: r >= 1.5 ? 1 : r <= 1 / 1.5 ? -1 : 0, ratio: r };
  }
  /* usd and crude weigh 0: watch-only. The journal and the backtest score them; they join the vote only once they prove themselves. */
  var FLOW_W = { fut: 1, vwap: 1.5, breadth: 1.5, band: 1, skew: 0, book: 0.25, basis: 0.75, oi: 0, usd: 0, crude: 0, nvwap: 1.5, bninv: 0, taker: 1, mom: 1, oim: 0, ofl: 0 };   // taker, mom: BTCUSD only (no OI or breadth for a coin): who is aggressive, and where the price went   // bninv (gold): Bank Nifty's VWAP side turned over; no flow weight, it is gold's own gate vote (bnVote) instead   // nvwap: the Nifty futures vs their VWAP, read for Bank Nifty (it led Bank Nifty's own VWAP on the November data)
  /* Mood 2.0: the old table stays as it is. These weights give a vote only to the inputs that showed a positive result in the live journals
     and the backtests (Nov-Dec 2026); inputs with a negative or no result weigh 0 (watch only). The edges are small (a few basis points),
     so every weight is modest. Underlyings with no evidence yet (BTCUSD, Sensex, others) keep the old weights. */
  var FLOW_W2 = {
    NIFTY: { fut: 1, vwap: 1.5, breadth: 1.5, band: 0.5, oim: 1, wmpcr: 0.5 },
    BANKNIFTY: { fut: 1, vwap: 1, breadth: 1.5, band: 1, oi: 1, book: 0.5, nvwap: 1 },
    GOLDM: { fut: 1, vwap: 1, band: 1, oi: 1, ofl: 1 }
  };
  function weights2(u) {
    var base = Object.assign({ wmpcr: 0 }, FLOW_W), prof = FLOW_W2[u === 'GOLD' ? 'GOLDM' : u];
    if (!prof) return base;
    Object.keys(base).forEach(function (k) { base[k] = prof[k] != null ? prof[k] : 0; });
    return base;
  }
  /* Nifty's weekly vs monthly put/call: the weekly puts heavier (+1) or the weekly calls heavier (-1) by 15% or more. */
  function pcrGap(pw, pm) {
    if (!(pw > 0) || !(pm > 0)) return null;
    var q = pw / pm;
    return { state: q >= 1.15 ? 1 : q <= 1 / 1.15 ? -1 : 0, ratio: q };
  }
  /* A cross-market move over 15 minutes, read for Nifty: USD/INR up (a weaker rupee) or crude up reads bearish. hist: [{ t, px }]. */
  function crossAsset(hist, nowMs, thrPct, sign) {   // sign: how a rise reads for the chart (−1 for Nifty, +1 for MCX gold against USD/INR)
    var b = baseOf(hist, nowMs, 15), x = b.base, c = b.cur, sg = sign || -1;
    if (!x || !c || x === c || !(x.px > 0) || !(c.px > 0)) return { state: null, chg: 0 };
    var chg = (c.px / x.px - 1) * 100;
    return { state: chg >= thrPct ? sg : chg <= -thrPct ? -sg : 0, chg: chg };
  }
  /* ---- event risk: big scheduled releases, in IST, from the official calendars (RBI, Federal Reserve, BLS, MoSPI, Union Budget) ----
     Around each one (30 minutes either side) the gate halves size; earlier that day it gives a heads-up; after one that falls outside
     NSE hours, the next session's first 30 minutes are half size. Kept up to date with app releases. */
  function ev(d, hm, name, src, hard) { return { t: Date.parse(d + 'T' + hm + ':00+05:30'), name: name, src: src, hard: !!hard }; }
  var EVENTS = [
    ev('2026-12-04', '10:00', 'RBI policy', 'RBI MPC schedule 2026-27', true), ev('2026-12-04', '19:00', 'US jobs report', 'BLS'),
    ev('2026-12-10', '00:30', 'US Fed decision', 'Federal Reserve (Dec 8-9)', true), ev('2026-12-10', '19:00', 'US CPI', 'BLS'),
    ev('2026-12-12', '16:00', 'India CPI', 'MoSPI (12th; usual 4 pm)'),
    ev('2027-01-08', '19:00', 'US jobs report', 'BLS'), ev('2027-01-12', '16:00', 'India CPI', 'MoSPI (12th; usual 4 pm)'),
    ev('2027-01-13', '19:00', 'US CPI', 'BLS'), ev('2027-01-28', '00:30', 'US Fed decision', 'Federal Reserve (Jan 26-27)', true),
    ev('2027-02-01', '11:00', 'Union Budget (expected)', 'Finance Ministry: likely Feb 1, 11 am', true),
    ev('2027-02-05', '10:00', 'RBI policy', 'RBI MPC schedule 2026-27', true), ev('2027-02-05', '19:00', 'US jobs report', 'BLS'),
    ev('2027-02-11', '19:00', 'US CPI', 'BLS'), ev('2027-02-12', '16:00', 'India CPI', 'MoSPI (12th; usual 4 pm)'),
    ev('2027-03-10', '19:00', 'US CPI', 'BLS'), ev('2027-03-12', '16:00', 'India CPI', 'MoSPI (12th; usual 4 pm)'),
    ev('2027-03-18', '23:30', 'US Fed decision', 'Federal Reserve (Mar 16-17)', true)
  ];
  function hmIst(ms) { return new Date(ms + 19800000).toISOString().slice(11, 16); }
  function minIst(ms) { var d = new Date(ms + 19800000); return d.getUTCHours() * 60 + d.getUTCMinutes(); }
  function eventRisk(nowMs, events, anyHour) {   // anyHour: a 24-hour market (crypto), with no "next NSE open" rule
    var list = events || EVENTS, W = 30 * 60000, B_PRE = 15 * 60000, B_POST = 20 * 60000, day = istDay(nowMs), m = minIst(nowMs), out = { active: false, block: false, size: 1, name: '', tip: '' };
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (e.hard && nowMs >= e.t - B_PRE && nowMs <= e.t + B_POST)
        return { active: true, block: true, size: 0, name: e.name, tip: e.name + ' at ' + hmIst(e.t) + ': Tier-1 shock window; stand aside until ' + hmIst(e.t + B_POST) };
      if (Math.abs(nowMs - e.t) <= W) return { active: true, block: false, size: 0.5, name: e.name, tip: e.name + ' at ' + hmIst(e.t) + ': moves can be sharp either way; half size until ' + hmIst(e.t + W) };
    }
    for (var j = 0; !anyHour && j < list.length; j++) {   // came out outside NSE hours: the next session's first 30 minutes
      var f = list[j], fm = minIst(f.t);
      if ((fm < 555 || fm > 930) && f.t < nowMs && nowMs - f.t < 18 * 3600000 && m >= 555 && m < 585)
        return { active: true, size: 0.5, name: f.name, tip: f.name + ' came out at ' + hmIst(f.t) + ' (outside market hours): the open can gap and whipsaw; half size until 09:45' };
    }
    list.forEach(function (g) { if (!out.tip && g.t > nowMs && istDay(g.t) === day) out.tip = g.name + ' at ' + hmIst(g.t) + ' today: expect a jump then'; });
    return out;
  }
  /* A weighted vote of what is known; it needs 2.5 of the weight, a clear lean (0.35) and two inputs that agree to say anything. */
  function flow(parts, W, prevState) {
    var sw = 0, ss = 0, n = 0, list = [];
    W = W || FLOW_W;   // W: the weights tuned from this underlying's results (tune), else the defaults
    Object.keys(Object.assign({}, FLOW_W, W)).forEach(function (k) {   // W may bring an input the old table lacks (Mood 2.0's wmpcr)
      var p = parts && parts[k], wk = W[k] != null ? W[k] : FLOW_W[k];
      if (!p || p.state == null || !wk) return;   // watch-only inputs (weight 0) do not vote
      sw += wk; ss += wk * p.state; n++; list.push(p.state);
    });
    if (sw < 2.5) return { state: null, score: 0, n: n, agree: 0 };
    var score = ss / sw, sg = score > 0 ? 1 : score < 0 ? -1 : 0, agree = list.filter(function (s) { return s * sg > 0; }).length;
    // two inputs at least must point the way: on gold (no breadth) VWAP alone scored 0.4 and moved the gate, and the backtest showed no edge in it.
    // Hysteresis (prevState, the last flow state): from neutral a side needs two inputs and ±0.60; a held side stays while
    // the score is ±0.25 or more with one input still for it; reversing a held side needs two inputs and ±0.60 the other way.
    var st = 0;
    if (prevState === 1) {
      if (score >= 0.25 && agree >= 1) st = 1;
      else if (score <= -0.60 && agree >= 2) st = -1;
    } else if (prevState === -1) {
      if (score <= -0.25 && agree >= 1) st = -1;
      else if (score >= 0.60 && agree >= 2) st = 1;
    } else if (agree >= 2) st = score >= 0.60 ? 1 : score <= -0.60 ? -1 : 0;
    return { state: st, score: score, n: n, agree: agree };
  }
  /* An asymmetric exit debounce, one call a minute: a side is entered or reversed at once, but an active side drops back to
     neutral only after exitBars (default 5) neutral minutes in a row. mem: { state, zeroStreak }, kept per session. */
  function smoothFlow(rawState, mem, exitBars) {
    var req = exitBars || 5;
    if (rawState == null || !mem) return rawState;
    if (rawState !== 0 || mem.state === 0) { mem.state = rawState; mem.zeroStreak = 0; return rawState; }
    mem.zeroStreak = (mem.zeroStreak || 0) + 1;
    if (mem.zeroStreak >= req) { mem.state = 0; mem.zeroStreak = 0; }
    return mem.state;
  }
  /* The ATM straddle (call + put at the ATM strike), sampled once a minute: hist [{ t, px }]. Not a direction: it says whether premiums are
     growing (a real move; buying options pays) or decaying (a range; time eats bought options). o: { spotOpen, spot } for the expected move used. */
  function straddle(hist, nowMs, o) {
    if (!hist || !hist.length) return null;
    var b = baseOf(hist, nowMs, 15), x = b.base, c = b.cur, sum = 0;
    hist.forEach(function (h) { sum += h.px; });
    var avg = sum / hist.length, open = hist[0].px, opt = o || {};
    var used = opt.spotOpen > 0 && opt.spot > 0 && open > 0 ? Math.abs(opt.spot - opt.spotOpen) / open : 0;
    var r = { px: c.px, avg: avg, open: open, used: used, chg: 0, state: null, setup: 'Either' };
    if (!x || x === c || !(x.px > 0)) return r;
    r.chg = (c.px / x.px - 1) * 100;
    r.state = r.chg >= 2 ? 1 : r.chg <= -2 ? -1 : 0;
    r.setup = r.state === 1 && c.px >= avg ? 'Buy options' : r.state === -1 && c.px <= avg ? 'Sell / avoid buying' : 'Either';
    return r;
  }
  /* ---- the mood journal: one row a minute, later scored against what the price did next ---- */
  var LOG_COLS = ['t', 'px', 'news', 'oi', 'flow', 'fut', 'vwap', 'br', 'band', 'skew', 'book', 'sd', 'vix', 'gate', 'usd', 'crude', 'nvwap', 'bninv', 'taker', 'mom', 'oim', 'basis', 'vwapdev', 'nvdev', 'brup', 'skewv', 'skewchg', 'bookr', 'basisp', 'pcrb', 'wmoi', 'wmvol', 'pcrw', 'pcrm', 'ofl', 'oflv'];
  var LOG_NAMES = { news: 'News score', oi: 'ATM OI', flow: 'Flow vote', fut: 'Futures buildup', vwap: 'Future vs VWAP', br: 'Heavyweight breadth',
    band: 'Option band OI', skew: 'IV skew', book: 'Order book', basis: 'Futures basis (15 min)', sd: 'ATM straddle', vix: 'India VIX', usd: 'USD/INR (watch only)', crude: 'Crude oil (watch only)', nvwap: 'Nifty future vs VWAP', div15: 'Divergence: spot vs flow (15 min)', div30: 'Divergence: spot vs flow (30 min)', wmpcr: 'Divergence: weekly vs monthly put/call (Nifty, watch only)', wmoi15: 'Divergence: weekly vs monthly OI move (Nifty, watch only)', bninv: 'Bank Nifty VWAP, opposite (gold)', taker: 'Taker buying (BTC)', mom: '15-minute momentum (BTC)', oim: 'Monthly ATM OI (Nifty, watch only)', ofl: 'Order-flow delta, 15 min (watch only)' };
  /* Order-flow delta as a side: net buying of at least 15% of the volume traded in 15 minutes = +1, net selling = -1 (a round number picked before looking). */
  function deltaSide(share) { return share == null || !isFinite(share) ? null : { state: share >= 0.15 ? 1 : share <= -0.15 ? -1 : 0, share: share }; }
  function r3(x) { return Math.round(x * 1000) / 1000; }
  function snap(m, px, t) {
    var p = (m.flow && m.flow.parts) || {}, st = function (x) { return x && x.state != null ? x.state : null; };
    var g = m.gate || {}, lv = m.vix && m.vix.level, g2 = m.gap || null,
      raw = function (x, k) { return x && x[k] != null && isFinite(x[k]) ? r3(x[k]) : null; };   // the number behind an input's state, kept so it can be scored later
    return [t, px, m.news && isFinite(m.news.mood) ? r3(m.news.mood) : null, st(m.oi),
      m.flow && m.flow.state != null ? r3(m.flow.score) : null, st(p.fut), st(p.vwap), st(p.breadth), st(p.band), st(p.skew), st(p.book),
      st(m.strad), lv === 'Low' ? 0 : lv === 'Normal' ? 1 : lv === 'Elevated' ? 2 : null,
      g.long && g.short ? 0 : g.long ? 1 : g.short ? -1 : 2, st(p.usd), st(p.crude), st(p.nvwap), st(p.bninv), st(p.taker), st(p.mom), st(p.oim), st(p.basis),
      raw(p.vwap, 'dev'), raw(p.nvwap, 'dev'), raw(p.breadth, 'up'), raw(p.skew, 'skew'), raw(p.skew, 'chg'), raw(p.book, 'ratio'), raw(p.basis, 'chgPct'), raw(p.band, 'pcr'),
      g2 && g2.oi ? r3(g2.oi.mShare) : null, g2 && g2.vol ? r3(g2.vol.mShare) : null, g2 ? r3(g2.pcrW) : null, g2 ? r3(g2.pcrM) : null,
      st(p.ofl), raw(p.ofl, 'share')];
  }
  /* The day so far from the mood journal: runs of one gate (1 longs only, -1 shorts only, 0 both ways, 2 stand aside),
     the share of the time in each (percent), how often it changed, and the prices for a sparkline. */
  function timeline(rows, fromMs, toMs) {
    var rs = (rows || []).filter(function (r) { return r[0] >= fromMs && r[0] <= toMs && r[13] != null; });
    if (!rs.length) return null;
    var runs = [], share = { 1: 0, '-1': 0, 0: 0, 2: 0 }, px = [];
    rs.forEach(function (r) {
      var last = runs[runs.length - 1];
      if (last && last.gate === r[13]) return;
      if (last) last.to = r[0];
      runs.push({ gate: r[13], from: r[0], to: toMs });
    });
    var total = toMs - runs[0].from;
    runs.forEach(function (r) { share[r.gate] += r.to - r.from; });
    Object.keys(share).forEach(function (k) { share[k] = total > 0 ? Math.round(share[k] / total * 100) : 0; });
    if (!(total > 0)) share[runs[0].gate] = 100;   // a single row so far
    rs.forEach(function (r) { if (r[1] > 0) px.push([r[0], r[1]]); });
    var ps = px.map(function (p) { return p[1]; });
    return { runs: runs, share: share, changes: runs.length - 1, px: px, lo: Math.min.apply(null, ps), hi: Math.max.apply(null, ps), from: runs[0].from, to: toMs };
  }
  /* The journal's flow score and gate for each chart bar (the last row inside the bar), from `fromMs` on: the mood pane's data.
     bars: [{ time }] in seconds; a bar with no row, or from before `fromMs`, gives null. */
  function barSeries(rows, bars, tfSec, fromMs) {
    var rs = (rows || []).filter(function (r) { return r[0] >= fromMs && r[13] != null; }).sort(function (a, b) { return a[0] - b[0]; }), j = 0;
    return (bars || []).map(function (b) {
      var from = b.time * 1000, to = from + tfSec * 1000, last = null;
      if (from < fromMs) return null;
      while (j > 0 && rs[j - 1][0] >= from) j--;
      while (j < rs.length && rs[j][0] < to) { if (rs[j][0] >= from) last = rs[j]; j++; }
      return last ? { flow: last[4], gate: last[13] } : null;
    });
  }
  /* The weekly vs monthly put/call gap (weekMonth()[0]: +1 weekly puts heavier, -1 lighter, 0 level) for each chart bar: the last journal row in the bar
     with a reading; null before `fromMs` and where there is none. */
  function wmSeries(rows, bars, tfSec, fromMs) {
    var rs = (rows || []).filter(function (r) { return r[0] >= fromMs; }).sort(function (a, b) { return a[0] - b[0]; }), j = 0;
    return (bars || []).map(function (b) {
      var from = b.time * 1000, to = from + tfSec * 1000, last = null;
      if (from < fromMs) return null;
      while (j > 0 && rs[j - 1][0] >= from) j--;
      while (j < rs.length && rs[j][0] < to) { if (rs[j][0] >= from) { var w = weekMonth(rs[j])[0]; if (w != null) last = w; } j++; }
      return last;
    });
  }
  /* The bars where the gate changed from the last known one (the first reading and a gap in the journal are not flips). */
  function gateFlips(ms) {
    var out = [], prev = null;
    (ms || []).forEach(function (x, i) {
      if (!x || x.gate == null) return;
      if (prev != null && x.gate !== prev) out.push({ i: i, gate: x.gate, from: prev });
      prev = x.gate;
    });
    return out;
  }
  /* Whole IST hours after `fromMs`, up to `toMs`: the labels along the day's bar. Under 30 minutes of bar, none. */
  function hourTicks(fromMs, toMs) {
    var out = [];
    if (!(toMs - fromMs >= 1800000)) return out;
    for (var t = Math.floor((fromMs + 19800000) / 3600000) * 3600000 - 19800000 + 3600000; t <= toMs; t += 3600000) if (t > fromMs) out.push(t);
    return out;
  }
  /* What the timeline said at a touched time: the run that held then and the last price at or before it. */
  function timelineAt(tl, t) {
    if (!tl || !tl.runs.length) return null;
    t = Math.min(Math.max(t, tl.from), tl.to);
    var run = tl.runs[tl.runs.length - 1], px = null, i;
    for (i = 0; i < tl.runs.length; i++) if (t < tl.runs[i].to) { run = tl.runs[i]; break; }
    for (i = 0; i < tl.px.length; i++) { if (tl.px[i][0] <= t) px = tl.px[i][1]; else break; }
    return { t: t, gate: run.gate, px: px };
  }
  /* Adds a row (one a minute: a newer one within the minute replaces the last) and keeps 14 days. */
  function logAdd(log, row, nowMs) {
    var rows = ((log && log.rows) || []).filter(function (r) { return r[0] >= nowMs - 14 * 86400000; }), last = rows[rows.length - 1];
    if (last && Math.floor(row[0] / 60000) < Math.floor(last[0] / 60000)) return { rows: rows };   // older than the newest row: kept in time order
    if (last && Math.floor(row[0] / 60000) === Math.floor(last[0] / 60000)) rows[rows.length - 1] = row; else rows.push(row);   // one row per clock minute (a gap test would let a row drift forward and never add one)
    return { rows: rows };
  }
  /* Journal or backtest rows from two sources joined by clock minute (the second wins a tie), in time order: the permanent archive is built from this. */
  function mergeRows(a, b) {
    var by = {};
    (a || []).concat(b || []).forEach(function (r) { by[Math.floor(r[0] / 60000)] = r; });
    return Object.keys(by).map(Number).sort(function (x, y) { return x - y; }).map(function (k) { return by[k]; });
  }
  function istDay(t) { return new Date(t + 19800000).toISOString().slice(0, 10); }
  /* The price change (%) `h` minutes after each row, same session, from the first row at least h minutes later (within 5 more). */
  function forward(rows, h) {
    var out = [], j = 0, w = h * 60000;
    for (var i = 0; i < rows.length; i++) {
      if (j < i) j = i;
      while (j < rows.length && rows[j][0] < rows[i][0] + w) j++;
      var r = rows[j];
      out.push(r && r[0] - rows[i][0] <= w + 300000 && istDay(r[0]) === istDay(rows[i][0]) && rows[i][1] > 0 ? (r[1] / rows[i][1] - 1) * 100 : null);
    }
    return out;
  }
  function corr(xs, ys) {
    var n = xs.length;
    if (n < 10) return null;
    var mx = 0, my = 0, i;
    for (i = 0; i < n; i++) { mx += xs[i]; my += ys[i]; }
    mx /= n; my /= n;
    var sxy = 0, sxx = 0, syy = 0;
    for (i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) * (xs[i] - mx); syy += (ys[i] - my) * (ys[i] - my); }
    return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null;
  }
  var DIR_KEYS = ['news', 'oi', 'flow', 'fut', 'vwap', 'br', 'band', 'skew', 'book', 'basis', 'usd', 'crude', 'nvwap', 'bninv', 'taker', 'mom', 'oim', 'ofl', 'div15', 'div30', 'wmpcr', 'wmoi15'], CUT = { news: 0.2, flow: 0.60 };
  /* For each directional input: hit rate, average signed move (edge), the move after bullish and bearish readings, correlation with
     the move, and a t-score over independent windows (signals at least h minutes apart), so a minute-by-minute log does not count
     the same move fifteen times. Straddle and VIX are not directions: the size of the move per state. The gate: the move after each label. */
  /* Spot against the flow score. Over the last `lookMin` minutes: the price fell while the flow score rose = +1 (the money is turning up before
     the price), the price rose while the flow fell = -1, otherwise 0; null before there is that much history today. The two thresholds are
     round numbers picked before looking (5 basis points of price, 0.3 of flow score), not tuned. */
  var DIV = { px: 0.05, flow: 0.3 };
  function divergenceStates(rows, lookMin) {
    var out = [], j = 0, w = lookMin * 60000;
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i], f = r[4], p = r[1];
      while (j < i && rows[j + 1][0] <= r[0] - w) j++;   // the last row at or before `lookMin` minutes ago
      var b = rows[j];
      if (!b || b[0] > r[0] - w || istDay(b[0]) !== istDay(r[0]) || !(p > 0) || !(b[1] > 0) || f == null || b[4] == null) { out.push(null); continue; }
      var dp = (p / b[1] - 1) * 100, df = f - b[4];
      out.push(dp <= -DIV.px && df >= DIV.flow ? 1 : dp >= DIV.px && df <= -DIV.flow ? -1 : 0);
    }
    return out;
  }
  var DIV_COL = { div15: LOG_COLS.length, div30: LOG_COLS.length + 1, wmpcr: LOG_COLS.length + 2, wmoi15: LOG_COLS.length + 3 };
  /* Weekly against monthly ATM pair (Nifty), from the journal row. [0] put/call gap: the weekly pair's puts-to-calls ratio at least 15% above the
     monthly pair's = +1, at least 15% below = -1, else 0. [1] the 15-minute OI states: weekly state minus monthly state, as a side (the weekly
     moving up while the monthly does not = +1, the reverse = -1). Round numbers picked before looking; null when a side is missing. */
  function weekMonth(r) {
    var C = function (k) { return r[LOG_COLS.indexOf(k)]; }, pw = C('pcrw'), pm = C('pcrm'), w = C('oi'), m = C('oim');
    var pg = pcrGap(pw, pm);
    return [pg ? pg.state : null,
      w != null && m != null ? (w > m ? 1 : w < m ? -1 : 0) : null];
  }
  function evaluate(rows, h) {
    rows = (rows || []).slice().sort(function (a, b) { return a[0] - b[0]; });
    var d15 = divergenceStates(rows, 15), d30 = divergenceStates(rows, 30);
    rows = rows.map(function (r, i) { var c = r.slice(); while (c.length < LOG_COLS.length) c.push(null); var wm = weekMonth(c); c.push(d15[i], d30[i], wm[0], wm[1]); return c; });
    var fw = forward(rows, h), col = function (k) { return DIV_COL[k] != null ? DIV_COL[k] : LOG_COLS.indexOf(k); }, days = {}, used = 0, w = h * 60000;
    rows.forEach(function (r, i) { days[istDay(r[0])] = 1; if (fw[i] != null) used++; });
    var dir = DIR_KEYS.map(function (k) {
      var c = col(k), xs = [], ys = [], sg = [], up = [], dn = [], hits = 0, lastT = -Infinity, indep = 0, cut = CUT[k] || 0;
      rows.forEach(function (r, i) {
        var v = r[c], y = fw[i];
        if (v == null || y == null) return;
        xs.push(v); ys.push(y);
        if (Math.abs(v) < cut || v === 0) return;
        var s = v > 0 ? 1 : -1;
        sg.push(s * y); if (s * y > 0) hits++;
        (s > 0 ? up : dn).push(y);
        if (r[0] >= lastT + w) { indep++; lastT = r[0]; }
      });
      var mean = function (a) { return a.length ? a.reduce(function (x, y) { return x + y; }, 0) / a.length : null; };
      var edge = mean(sg), sd = 0;
      sg.forEach(function (x) { sd += (x - edge) * (x - edge); });
      sd = sg.length > 1 ? Math.sqrt(sd / (sg.length - 1)) : 0;
      var t = sd > 0 && indep > 1 ? edge / (sd / Math.sqrt(indep)) : 0;
      return { key: k, name: LOG_NAMES[k], n: sg.length, indep: indep, hit: sg.length ? hits / sg.length : null, edge: edge, up: mean(up), dn: mean(dn),
        corr: corr(xs, ys), t: t, verdict: indep < 20 ? 'Too little data' : t >= 2 ? 'Works' : t <= -2 ? 'Inverse' : 'No clear edge' };
    });
    var groups = function (c, labels, f) {
      var g = {};
      rows.forEach(function (r, i) { if (r[c] == null || fw[i] == null || labels[r[c]] == null) return; (g[r[c]] || (g[r[c]] = [])).push(fw[i]); });
      return Object.keys(labels).filter(function (k) { return g[k]; }).map(function (k) {
        return { label: labels[k], n: g[k].length, absMove: g[k].reduce(function (a, y) { return a + Math.abs(y); }, 0) / g[k].length, avgRet: g[k].reduce(function (a, y) { return a + y; }, 0) / g[k].length };
      });
    };
    return { h: h, rows: used, days: Object.keys(days).length, dir: dir,
      vol: [{ key: 'sd', name: LOG_NAMES.sd, groups: groups(col('sd'), { 1: 'Expanding', 0: 'Steady', '-1': 'Decaying' }) },
        { key: 'vix', name: LOG_NAMES.vix, groups: groups(col('vix'), { 0: 'Low', 1: 'Normal', 2: 'Elevated' }) }],
      gate: groups(col('gate'), { 1: 'Longs only', '-1': 'Shorts only', 0: 'Both ways', 2: 'Stand aside' }) };
  }
  /* Tuning the flow weights from what was measured (evaluate() results: the live journal and the backtest, pooled with
     Stouffer's method weighted by the independent signals). Per input: under 20 independent signals, the default; t ≥ 2,
     half as much weight again (at most 2.5); a watch-only input needs t ≥ 2.5 to get a small vote; t ≤ -1, watch only.
     Returns { w, notes, acc } where acc keeps each input's pooled hit rate, t and signals for the panel. */
  var J2W = { br: 'breadth' };
  function tune(evals) {
    var pool = {}, w = {}, notes = {}, acc = {};
    (evals || []).forEach(function (e) {
      ((e && e.dir) || []).forEach(function (d) {
        var k = J2W[d.key] || d.key;
        if (!(k in FLOW_W) || !(d.indep > 0)) return;
        var q = pool[k] || (pool[k] = { z: 0, n: 0, hit: 0 });
        q.z += (d.t || 0) * Math.sqrt(d.indep); q.n += d.indep; q.hit += (d.hit || 0) * d.indep;
      });
    });
    Object.keys(FLOW_W).forEach(function (k) {
      var base = FLOW_W[k], q = pool[k], t = q ? q.z / Math.sqrt(q.n) : 0;
      if (q) acc[k] = { t: +t.toFixed(2), indep: q.n, hit: +(q.hit / q.n).toFixed(3) };
      if (!q || q.n < 20) { w[k] = base; notes[k] = 'too little data yet'; return; }
      if (t >= 2) {
        w[k] = base > 0 ? Math.min(2.5, base * 1.5) : t >= 2.5 ? 0.75 : 0;
        notes[k] = 'works (t ' + t.toFixed(1) + ')' + (base > 0 ? ': more weight' : t >= 2.5 ? ': now votes a little' : ': needs t 2.5 to vote');
      } else if (t <= -1) { w[k] = 0; notes[k] = 'no edge (t ' + t.toFixed(1) + '): watch only'; }
      else { w[k] = base; notes[k] = 'no clear edge yet (t ' + t.toFixed(1) + ')'; }
    });
    return { w: w, notes: notes, acc: acc };
  }
  /* Nifty's weekly and monthly ATM pair side by side (display only): open interest, day volume and put/call ratio.
     Each side is { ceOi, peOi, ceVol, peVol }. */
  function expiryGap(w, m) {
    if (!w || !m) return null;
    var oiW = (w.ceOi || 0) + (w.peOi || 0), oiM = (m.ceOi || 0) + (m.peOi || 0);
    if (!(oiW > 0) || !(oiM > 0) || !(w.ceOi > 0) || !(m.ceOi > 0)) return null;
    var vW = (w.ceVol || 0) + (w.peVol || 0), vM = (m.ceVol || 0) + (m.peVol || 0);
    return { oi: { w: oiW, m: oiM, mShare: oiM / (oiW + oiM) }, vol: vW + vM > 0 ? { w: vW, m: vM, mShare: vM / (vW + vM) } : null, pcrW: w.peOi / w.ceOi, pcrM: m.peOi / m.ceOi };
  }
  /* The mood coach: which proposed weights differ from the ones in use (the approved set, or the defaults when none was approved). */
  function tuneChanges(proposed, applied) {
    var base = applied || FLOW_W, out = [];
    if (!proposed) return out;
    Object.keys(FLOW_W).forEach(function (k) { if (k in proposed && proposed[k] !== base[k]) out.push({ key: k, from: base[k], to: proposed[k] }); });
    return out;
  }
  /* Every chart signal against the mood at its minute: 'agree' (a buy under Longs only, a sell under Shorts only — the
     ones to take), 'allow' (Both ways), 'against' (the other way), 'aside' (Stand aside) or 'none' (no mood record within
     30 minutes). Each is scored h minutes later on the chart's bars (seconds), or at its day's last bar if the day ends
     first; still open when the data ends. gates: [[t ms, gate code]] sorted (1 longs only, -1 shorts only, 0 both, 2 aside).
     Returns { list, days: [{ day, agree, allow, against, aside, none, all }], total } with { n, hits, hitRate, pts, avg }. */
  function signalCheck(signals, bars, gates, h) {
    var gi = 0, list = [];
    var gateAt = function (ms) {
      var lo = 0, hi = gates.length - 1, at = -1;
      while (lo <= hi) { var mid = (lo + hi) >> 1; if (gates[mid][0] <= ms) { at = mid; lo = mid + 1; } else hi = mid - 1; }
      return at >= 0 && ms - gates[at][0] <= 30 * 60000 ? gates[at][1] : null;
    };
    var barAt = function (sec) {   // the first bar at or after sec
      var lo = 0, hi = bars.length - 1, at = -1;
      while (lo <= hi) { var mid = (lo + hi) >> 1; if (bars[mid].time >= sec) { at = mid; hi = mid - 1; } else lo = mid + 1; }
      return at;
    };
    (signals || []).slice().sort(function (a, b) { return a.time - b.time; }).forEach(function (sg) {
      var dir = sg.kind === 'buy' ? 1 : -1, g = gateAt(sg.time * 1000), i0 = barAt(sg.time), day = istDay(sg.time * 1000);
      var cls = g == null ? 'none' : g === 2 ? 'aside' : g === 0 ? 'allow' : g === dir ? 'agree' : 'against';
      var entry = sg.price > 0 ? sg.price : i0 >= 0 ? bars[i0].close : null, j = barAt(sg.time + h * 60), pts = null;
      if (j >= 0 && istDay(bars[j].time * 1000) !== day) { j = barAt(Math.floor(Date.parse(day + 'T00:00:00+05:30') / 1000) + 86400) - 1; if (j >= 0 && bars[j].time <= sg.time) j = -1; }
      if (j >= 0 && entry != null) pts = +((bars[j].close - entry) * dir).toFixed(2);
      list.push({ t: sg.time, day: day, kind: sg.kind, price: entry, gate: g, cls: cls, pts: pts, hit: pts == null ? null : pts > 0, text: sg.text || '' });
    });
    var blank = function () { return { n: 0, hits: 0, pts: 0 }; }, by = {}, tot = { agree: blank(), allow: blank(), against: blank(), aside: blank(), none: blank(), all: blank() };
    var fin = function (o) { o.pts = +o.pts.toFixed(2); o.hitRate = o.n ? o.hits / o.n : null; o.avg = o.n ? +(o.pts / o.n).toFixed(2) : null; return o; };
    list.forEach(function (x) {
      if (x.pts == null) return;
      var d = by[x.day] || (by[x.day] = { day: x.day, agree: blank(), allow: blank(), against: blank(), aside: blank(), none: blank(), all: blank() });
      [d[x.cls], d.all, tot[x.cls], tot.all].forEach(function (o) { o.n++; if (x.hit) o.hits++; o.pts += x.pts; });
    });
    var days = Object.keys(by).sort().map(function (k) { var d = by[k]; ['agree', 'allow', 'against', 'aside', 'none', 'all'].forEach(function (c) { fin(d[c]); }); return d; });
    Object.keys(tot).forEach(function (c) { fin(tot[c]); });
    return { list: list, days: days, total: tot, h: h };
  }
  /* The mood itself as the signal: rows [[t ms, price, gate]] sorted. Long when it turns Longs only, short when it turns
     Shorts only, at that minute's price. mode 'flat': Both ways or Stand aside closes the trade; 'hold': holds through Both ways
     until the opposite verdict, while Stand aside always closes the trade. Every trade is closed at its day's last row. With nowMs, a trade still running today is left open
     (its points so far count in today's total). Returns { trades, open, days: [{ day, trades, wins, pts }], total }. */
  var GATE_LBL = { 1: 'Longs only', '-1': 'Shorts only', 0: 'Both ways', 2: 'Stand aside' };
  function gateTrades(rows, mode, nowMs) {
    var trades = [], pos = null, prev = null;
    var close = function (r, why) { var pts = +((r[1] - pos.entry) * (pos.side === 'long' ? 1 : -1)).toFixed(2); trades.push({ side: pos.side, t0: pos.t0, t1: r[0], day: istDay(pos.t0), entry: pos.entry, exit: r[1], pts: pts, why: why }); pos = null; };
    (rows || []).forEach(function (r) {
      if (!(r[1] > 0) || r[2] == null) return;
      if (pos && prev && istDay(prev[0]) !== istDay(r[0])) close(prev, 'day end');
      var want = r[2] === 1 ? 'long' : r[2] === -1 ? 'short' : r[2] === 2 ? null : mode === 'hold' ? (pos && pos.side) : null;
      if ((pos && pos.side) !== want) {
        if (pos) close(r, GATE_LBL[r[2]]);
        if (want) pos = { side: want, entry: r[1], t0: r[0] };
      }
      prev = r;
    });
    var open = null;
    if (pos && prev) {
      if (nowMs != null && istDay(prev[0]) === istDay(nowMs)) open = { side: pos.side, entry: pos.entry, t0: pos.t0, day: istDay(pos.t0), last: prev[1], pts: +((prev[1] - pos.entry) * (pos.side === 'long' ? 1 : -1)).toFixed(2) };
      else close(prev, 'day end');
    }
    var by = {};
    var dayOf = function (d) { return by[d] || (by[d] = { day: d, trades: 0, wins: 0, pts: 0 }); };
    trades.forEach(function (x) { var d = dayOf(x.day); d.trades++; if (x.pts > 0) d.wins++; d.pts += x.pts; });
    if (open) dayOf(open.day).pts += open.pts;
    var days = Object.keys(by).sort().map(function (k) { by[k].pts = +by[k].pts.toFixed(2); return by[k]; });
    var tot = { trades: trades.length, wins: trades.filter(function (x) { return x.pts > 0; }).length, pts: +trades.reduce(function (a, x) { return a + x.pts; }, 0).toFixed(2) };
    return { trades: trades, open: open, days: days, total: tot, mode: mode };
  }
  /* ---- historical replay: the mood rebuilt from candles, one row a minute, in the journal's columns ----
     data: { spot: [bars], fut: [bars], futOi: [{ time, oi }], vix: [bars], heavy: [{ sym, w, bars }] }; bars { time (s), high, low, close, volume }.
     Replayed: the futures buildup, the future against its VWAP, heavyweight breadth, the VIX regime, and the flow vote and gate built from them.
     Not replayed (blank): news (no history of headlines), option OI, IV skew and the straddle (expired contracts have no history), the order book.
     Each minute uses only what was known at that minute's close. */
  function replay(data) {
    var spot = (data.spot || []).slice().sort(function (a, b) { return a.time - b.time; });
    var cursor = function (arr) {
      var list = (arr || []).slice().sort(function (a, b) { return a.time - b.time; }), i = -1;
      return function (t) { while (i + 1 < list.length && list[i + 1].time <= t) i++; return i >= 0 ? list[i] : null; };
    };
    var vwapAcc = function () { return { pv: 0, v: 0, last: null }; };
    var addBar = function (acc, b) {   // each bar once, into the session's VWAP
      if (!b || acc.last === b.time || !(b.volume > 0)) return;
      acc.last = b.time;
      var tp = b.high > 0 && b.low > 0 ? (b.high + b.low + b.close) / 3 : b.close;
      acc.pv += tp * b.volume; acc.v += b.volume;
    };
    var nfut = data.nfut ? cursor(data.nfut) : null, nv, bnfut = data.bnfut ? cursor(data.bnfut) : null, bv;   // the Nifty futures, for Bank Nifty
    var fut = cursor(data.fut), oi = cursor(data.futOi), vix = cursor(data.vix), usd = cursor(data.usd), crude = cursor(data.crude), uh = [], ch = [];
    var hv = (data.heavy || []).map(function (h) { return { sym: h.sym, w: h.w, at: cursor(h.bars) }; });
    var CXL = data.crypto ? ((typeof CX !== 'undefined' && CX) || (typeof require === 'function' ? require('./crypto.js') : null)) : null, kb = [];
    var rows = [], day = null, fh = [], bh = [], fv, hvAcc, vixPrev = null, vixLast = null, last = null, flMem = { state: 0, zeroStreak: 0 }, bnMem = { state: 0 };
    spot.forEach(function (sb) {
      var t = sb.time, ms = t * 1000, d = istDay(ms);
      if (d !== day) { day = d; fh = []; bh = []; uh = []; ch = []; fv = vwapAcc(); nv = vwapAcc(); bv = vwapAcc(); hvAcc = hv.map(vwapAcc); if (vixLast) vixPrev = vixLast; flMem = { state: 0, zeroStreak: 0 }; bnMem = { state: 0 }; }
      var ub = usd(t), cb = crude(t);
      if (ub && istDay(ub.time * 1000) === d) uh.push({ t: ms, px: ub.close });
      if (cb && istDay(cb.time * 1000) === d) ch.push({ t: ms, px: cb.close });
      var pu = data.usd ? crossAsset(uh, ms, 0.05, data.usdSign || -1) : null, pc = data.crude ? crossAsset(ch, ms, 0.4) : null;
      var fb = fut(t), ob = oi(t), vb = vix(t);
      var fOk = fb && istDay(fb.time * 1000) === d, oOk = ob && istDay(ob.time * 1000) === d;
      if (fOk) addBar(fv, fb);
      if (fOk && oOk && ob.oi > 0) fh.push({ t: ms, px: fb.close, oi: ob.oi });
      if (fOk && !data.crypto && sb.close > 0 && fb.close > 0) bh.push({ t: ms, basis: fb.close - sb.close, spot: sb.close });
      var vOk = vb && istDay(vb.time * 1000) === d, vr = vOk ? vixRegime(vb.close, vixPrev ? vixPrev.close : 0) : null;   // first: VIX scales the deadbands
      var pf = fOk && oOk ? futBuildup(fh, ms, 15, vr) : null;
      var pv = fOk && fv.v > 0 ? vwapSide(fb.close, fv.pv / fv.v, vr) : null;
      var pba = fOk && !data.crypto && bh.length ? futBasis(bh, ms, 15) : null;
      var nb = nfut && nfut(t), nOk = nb && istDay(nb.time * 1000) === d;
      if (nOk) addBar(nv, nb);
      var pn = nOk && nv.v > 0 ? vwapSide(nb.close, nv.pv / nv.v, vr) : null;
      var bb = bnfut && bnfut(t), bOk = bb && istDay(bb.time * 1000) === d && ms - bb.time * 1000 <= 120000;   // only while Bank Nifty trades
      if (bb && istDay(bb.time * 1000) === d) addBar(bv, bb);
      var bs = bOk && bv.v > 0 ? vwapSide(bb.close, bv.pv / bv.v, vr) : null, pbi = bs ? { state: bs.state ? -bs.state : 0, dev: -bs.dev } : null;
      var stocks = hv.map(function (h, k) {
        var b = h.at(t), ok = b && istDay(b.time * 1000) === d;
        if (ok) addBar(hvAcc[k], b);
        return { sym: h.sym, w: h.w, ltp: ok ? b.close : 0, vwap: ok && hvAcc[k].v > 0 ? hvAcc[k].pv / hvAcc[k].v : 0 };
      });
      var pb = hv.length ? breadth(stocks) : null, pt = null, pm = null;
      if (CXL) { kb.push(sb); if (kb.length > 30) kb.shift(); pt = CXL.takerSide(kb, ms, 15); pm = CXL.momentum(kb, ms, 15); }   // BTC
      if (vOk) vixLast = vb;
      var bnv = data.bnVote ? confirmSide(pbi ? pbi.state : null, bnMem, 5) : null;
      var fl = flow({ fut: pf, vwap: pv, breadth: pb, basis: pba, usd: pu, crude: pc, nvwap: pn, bninv: pbi, taker: pt, mom: pm }, data.weights, flMem.state);
      if (fl.state != null) {
        if (flMem.state === 0 && fl.state !== 0 && data.cutoffMin > 0 && minIst(ms) >= data.cutoffMin) fl.state = 0;
        fl.state = smoothFlow(fl.state, flMem, 5);
      }
      var g = gate({ news: 0, oi: null, flow: fl.state, flowInfo: !!data.flowInfo, bnVote: bnv, vix: vr, event: eventRisk(ms, null, !!data.crypto) });
      var st = function (x) { return x && x.state != null ? x.state : null; };
      rows.push([ms, sb.close, null, null, fl.state != null ? r3(fl.score) : null, st(pf), st(pv), st(pb), null, null, null, null,
        vr ? (vr.level === 'Low' ? 0 : vr.level === 'Normal' ? 1 : 2) : null, g.long && g.short ? 0 : g.long ? 1 : g.short ? -1 : 2, st(pu), st(pc), st(pn), st(pbi), st(pt), st(pm), null, st(pba)].concat(new Array(LOG_COLS.length - 22).fill(null)));   // oim: no option history in the backtest; the raw columns are kept by the live journal only
      last = { t: ms, gate: g, flow: fl, fut: pf, vwap: pv, breadth: pb, basis: pba, vix: vr, usd: pu, crude: pc, nvwap: pn, bninv: pbi, taker: pt, mom: pm };
    });
    rows.last = last;   // the readings at the final minute, for a replayed chart's mood
    return rows;
  }
  /* The recorder's strike band, live: PCR over ATM ±5 strikes and the ATM straddle, now and their change over the last
     win minutes, plus the ATM spread. Watch-only until a month of recordings shows whether they lead price. hist: the
     band summaries (t in seconds), oldest first. */
  function bandPreview(hist, now, win) {
    if (!hist || !hist.length) return null;
    var last = hist[hist.length - 1], cut = now / 1000 - win * 60, base = null;
    hist.forEach(function (h) { if (h.t <= cut + 1) base = h; });
    var dP = base && base.pcr != null && last.pcr != null ? +(last.pcr - base.pcr).toFixed(2) : null;
    if (base && base.oi && last.oi) {   // the change on the strikes in both bands: an ATM shift swaps strikes in and out, which is not a change in OI
      var c0 = 0, p0 = 0, c1 = 0, p1 = 0;
      Object.keys(last.oi).forEach(function (k) { if (base.oi[k]) { c0 += base.oi[k][0]; p0 += base.oi[k][1]; c1 += last.oi[k][0]; p1 += last.oi[k][1]; } });
      dP = c0 > 0 && c1 > 0 ? +(p1 / c1 - p0 / c0).toFixed(2) : null;
      if (dP === 0) dP = 0;   // no -0
    }
    var dS = base && base.straddle > 0 && last.straddle > 0 ? +((last.straddle / base.straddle - 1) * 100).toFixed(1) : null;
    var parts = [];
    if (last.pcr != null) parts.push('PCR ' + last.pcr.toFixed(2) + (dP != null ? ' (' + signed(dP) + ' in ' + win + ' min)' : ''));
    if (last.straddle > 0) parts.push('straddle ' + last.straddle + (dS != null ? ' (' + (dS > 0 ? '+' : '') + dS.toFixed(1) + '%)' : ''));
    if (last.spreadPct != null) parts.push('ATM spread ' + last.spreadPct.toFixed(2) + '%');
    return { pcr: last.pcr, dPcr: dP, straddle: last.straddle, dStraddlePct: dS, spreadPct: last.spreadPct,
      text: parts.join(', ') + ' — watch only until the recordings are tested' };
  }
  function signed(x) { var v = Math.abs(x) < 0.005 ? 0 : x; return (v > 0 ? '+' : '') + v.toFixed(2); }
  /* One call a minute: a new side (or neutral) takes over only after it has held n minutes in a row; no reading resets to
     neutral at once. mem: { state, cand, cnt }, kept per session. */
  function confirmSide(raw, mem, n) {
    if (raw == null) { mem.state = 0; mem.cand = 0; mem.cnt = 0; return 0; }
    if (raw === mem.cand) mem.cnt = (mem.cnt || 0) + 1; else { mem.cand = raw; mem.cnt = 1; }
    if (mem.cnt >= (n || 5)) mem.state = mem.cand;
    return mem.state || 0;
  }
  function gate(x) {
    var news = x.news || 0, oi = x.oi, fl = x.flow, v = x.vix, long = true, short = true, why = [], newsTip = '';
    /* News blocks a side only while the price does not argue against it: a bullish headline score did not stop Nifty falling 1% on
       1 December, and "no shorts" all day was the one thing the gate got wrong. vwap: the future's side of its VWAP (1 above, -1 below). */
    if (x.newsInfo) {   // Mood 2.0: the news showed no edge in the data, so it is a tip, never a block
      if (news === 1 || news === -1) newsTip = 'news reads ' + (news === 1 ? 'bullish' : 'bearish') + ' (a tip only in Mood 2.0: the news has not shown an edge)';
    } else if (news === 1) { if (x.vwap === -1) why.push('news is bullish but the price is below VWAP: shorts are not blocked'); else { short = false; why.push('news is bullish: no shorts'); } }
    if (!x.newsInfo && news === -1) { if (x.vwap === 1) why.push('news is bearish but the price is above VWAP: longs are not blocked'); else { long = false; why.push('news is bearish: no longs'); } }
    /* flowInfo (gold): the flow vote showed no edge on gold over the backtests, so there it is a tip and never a block. */
    var flowTip = '';
    if (x.flowInfo) { if (fl === 1 || fl === -1) flowTip = 'money flow leans ' + (fl === 1 ? 'bullish' : 'bearish') + ' (watch only on gold: it has not shown an edge here)'; }
    else {
      if (fl === 1) { short = false; why.push('money flow is bullish (futures, VWAP, breadth, options): no shorts'); }
      if (fl === -1) { long = false; why.push('money flow is bearish (futures, VWAP, breadth, options): no longs'); }
    }
    /* bnVote (gold): Bank Nifty's futures VWAP side turned over, held 5 minutes; it counts during NSE hours only */
    if (x.bnVote === 1) { short = false; why.push('Bank Nifty below its VWAP (gold leans up, the opposite way): no shorts'); }
    if (x.bnVote === -1) { long = false; why.push('Bank Nifty above its VWAP (gold leans down, the opposite way): no longs'); }
    /* masterGate (BANKNIFTY / SENSEX): NIFTY's Mood Gate as cross-index leader ('lead') or counter-trend veto ('filter'). */
    if (x.masterGate) {
      var mg = x.masterGate;
      if (x.masterMode === 'lead') {
        long = !!mg.long;
        short = !!mg.short;
        why = ['driven by NIFTY master gate (' + mg.label + ')'];
      } else {
        if (!mg.short) { short = false; why.push('NIFTY master gate is ' + mg.label + ': no shorts'); }
        if (!mg.long) { long = false; why.push('NIFTY master gate is ' + mg.label + ': no longs'); }
      }
    }
    if (news === -1 && v && v.spike) { long = false; short = false; why.push('bad news while India VIX spikes: a shock, stay out'); }
    var hot = !!(v && (v.level === 'Elevated' || v.spike)), calm = !!(v && (v.level === 'Low' || v.crush)), sd = x.straddle, tips = [];
    if (sd && sd.setup === 'Buy options') tips.push('the ATM straddle is expanding: premiums favour option buyers');
    if (sd && sd.setup === 'Sell / avoid buying') tips.push('the ATM straddle is decaying: time is eating bought options');
    if (sd && sd.used >= 0.8) tips.push('the spot has already moved ' + Math.round(sd.used * 100) + '% of the opening straddle (the day\'s expected move): late entries are stretched');
    if (flowTip) tips.push(flowTip);
    if (newsTip) tips.push(newsTip);
    var evr = x.event;
    if (evr && evr.block) { long = false; short = false; why.push(evr.name + ' window: stand aside'); }
    if (evr && evr.tip) tips.unshift(evr.tip);
    return { opt: sd ? sd.setup : 'Either', tips: tips, long: long, short: short, label: long && short ? 'Both ways' : long ? 'Longs only' : short ? 'Shorts only' : 'Stand aside',
      size: evr && evr.block ? 0 : hot || (evr && evr.active) ? 0.5 : 1, event: evr && evr.active ? evr.name : '', mode: hot ? 'Momentum' : calm ? 'Mean reversion' : 'Either', why: why };
  }
  /* The journal (or a backtest) re-read for a mood version. '1' returns the rows as they are. '2' rebuilds the flow score and the gate (columns 'flow' and
     'gate') from the logged inputs with Mood 2.0's weights, hysteresis, exit debounce and no news block, so every screen that reads the journal can show
     either mood without recording twice. 'both' keeps the old flow and allows a side only where the logged (old) gate and Mood 2.0 both allow it.
     Not replayed here: the Nifty master filter on Bank Nifty and Sensex, and event-risk sizing (neither changes which side is allowed on its own). */
  var GATE_SIDES = { 0: [true, true], 1: [true, false], '-1': [false, true], 2: [false, false] };
  function rowsFor(rows, u, ver, cutoffMin) {
    if (ver !== '2' && ver !== 'both') return rows;
    var C = function (r, k) { var v = r[LOG_COLS.indexOf(k)]; return v == null ? null : { state: v }; };
    var iFlow = LOG_COLS.indexOf('flow'), iGate = LOG_COLS.indexOf('gate'), W = weights2(u), gold = /^GOLD/.test(u || ''), btc = u === 'BTCUSD';
    var sorted = (rows || []).slice().sort(function (a, b) { return a[0] - b[0]; }), day = null, fm = { state: 0, zeroStreak: 0 }, bm = { state: 0 }, tm = trailMoves(sorted), priorTm = [], bc = null, idx = 0;
    return sorted.map(function (r) {
      var curTm = tm[idx]; idx++;
      var d = istDay(r[0]);
      if (d !== day) {
        if (day !== null && priorTm.length >= 300) { var sp = priorTm.slice().sort(function (a, b) { return a - b; }); bc = sp[Math.floor(sp.length * 2 / 3)]; }
        day = d; fm = { state: 0, zeroStreak: 0 }; bm = { state: 0 };
      }
      if (curTm != null) priorTm.push(curTm);
      var busy = bc != null && curTm != null && curTm > bc;
      var pg = pcrGap(r[LOG_COLS.indexOf('pcrw')], r[LOG_COLS.indexOf('pcrm')]);
      var parts = { fut: C(r, 'fut'), vwap: C(r, 'vwap'), breadth: C(r, 'br'), band: C(r, 'band'), skew: C(r, 'skew'), book: C(r, 'book'), oi: C(r, 'oi'), oim: C(r, 'oim'),
        usd: C(r, 'usd'), crude: C(r, 'crude'), nvwap: C(r, 'nvwap'), bninv: C(r, 'bninv'), taker: C(r, 'taker'), mom: C(r, 'mom'), basis: C(r, 'basis'), ofl: C(r, 'ofl'), wmpcr: pg };
      var fl = flow(parts, W, fm.state);
      if (fl.state != null) {
        if (busy) fl.state = 0;
        if (fm.state === 0 && fl.state !== 0 && cutoffMin > 0 && minIst(r[0]) >= cutoffMin) fl.state = 0;
        fl.state = smoothFlow(fl.state, fm, 5);
      }
      var lv = r[LOG_COLS.indexOf('vix')], vr = lv == null ? null : { level: lv === 0 ? 'Low' : lv === 1 ? 'Normal' : 'Elevated', spike: false };
      var bnv = gold ? confirmSide(parts.bninv ? parts.bninv.state : null, bm, 5) : null;
      var evr = eventRisk(r[0], null, btc);
      var g = gate({ news: 0, newsInfo: true, oi: null, flow: fl.state, vwap: parts.vwap ? parts.vwap.state : null, flowInfo: gold, bnVote: bnv, vix: vr, event: evr });
      var code = g.long && g.short ? 0 : g.long ? 1 : g.short ? -1 : 2, c = r.slice();
      if (ver === '2') { c[iFlow] = fl.state != null ? r3(fl.score) : null; c[iGate] = code; }
      else if (r[iGate] != null) { var o = GATE_SIDES[r[iGate]] || [true, true], l = o[0] && g.long, sh = o[1] && g.short; c[iGate] = l && sh ? 0 : l ? 1 : sh ? -1 : 2; }
      return c;
    });
  }
  /* ATM call and put: they should move against each other with spot (about half a point each per point of spot). Take that out and what is left,
     (call change - put change - spot change), is the call side outperforming the put side. As a share of the straddle it is the residual z.
     days: one array per day of recorded minutes { t (seconds), spot, atm, ce, pe, straddle }. For each minute with the same ATM strike w minutes ago, state +1 when
     z >= thr (calls outperform), -1 when z <= -thr; scored against the spot move over the next h minutes. Signals are counted at least h minutes apart (no
     overlapping windows) and the correlation uses every h-th minute, so the numbers are not inflated by the same move being counted many times. A hit rate under
     50% with a negative edge means the residual points the wrong way: a contrarian read. Watch-only: it only measures. */
  /* How much the price moved over the last 30 minutes (%, same session), per row; null before there is that much history. */
  function trailMoves(rows) {
    var out = [], look = 30 * 60000, j = 0;
    for (var i = 0; i < rows.length; i++) {
      while (j < i && rows[j + 1][0] <= rows[i][0] - look) j++;
      var b = rows[j];
      out.push(b && b[0] <= rows[i][0] - look && istDay(b[0]) === istDay(rows[i][0]) && b[1] > 0 && rows[i][1] > 0 ? Math.abs(rows[i][1] / b[1] - 1) * 100 : null);
    }
    return out;
  }
  /* A busy market: a 30-minute move in the top third of what this market's own journal has seen. The flow vote hit 50%, 49% and 45% after those
     half hours (Nifty, Bank Nifty, gold) against 59%, 55% and 59% after the quietest third, so Mood 2.0 does not follow the vote then.
     null when there are fewer than 300 half-hour readings to judge by (no rule). */
  function busyCut(rows) {
    var v = trailMoves(rows || []).filter(function (x) { return x != null; }).sort(function (a, b) { return a - b; });
    return v.length < 300 ? null : v[Math.floor(v.length * 2 / 3)];
  }
  function busyNow(rows, cut) {
    if (cut == null || !rows || !rows.length) return { busy: false, move: null, cut: cut };
    var last = rows[rows.length - 1][0], tail = rows.filter(function (r) { return r[0] >= last - 45 * 60000; }), mv = trailMoves(tail).pop();
    return { busy: mv != null && mv > cut, move: mv, cut: cut };
  }
  /* When to trade, not which way: the average size of the next move (bp) and the flow vote's hit rate, per IST hour and per band of how much
     the price moved in the last 30 minutes (the lowest, middle and highest third of the sample). A band or hour whose average move is
     smaller than the trading cost is a time to stand aside whatever the vote says. The vote is the flow score at its own 0.60 cut. */
  function regimeEval(rows, h) {
    rows = rows || [];
    var fw = forward(rows, h), tr = trailMoves(rows), i;
    var vals = tr.filter(function (v, k) { return v != null && fw[k] != null; }).sort(function (a, c) { return a - c; });
    var c1 = vals[Math.floor(vals.length / 3)], c2 = vals[Math.floor(vals.length * 2 / 3)];
    var slots = {}, vol = [0, 1, 2].map(function () { return { n: 0, sum: 0, sig: 0, win: 0, edge: 0 }; });
    function add(o, f, flow) {
      o.n++; o.sum += Math.abs(f) * 100;
      if (flow != null && Math.abs(flow) >= CUT.flow) { var sg = (flow > 0 ? 1 : -1) * f * 100; o.sig++; o.edge += sg; if (sg > 0) o.win++; }
    }
    for (i = 0; i < rows.length; i++) {
      if (fw[i] == null) continue;
      var hr = new Date(rows[i][0] + 19800000).getUTCHours();
      add(slots[hr] = slots[hr] || { n: 0, sum: 0, sig: 0, win: 0, edge: 0 }, fw[i], rows[i][4]);
      if (tr[i] != null) add(vol[tr[i] < c1 ? 0 : tr[i] < c2 ? 1 : 2], fw[i], rows[i][4]);
    }
    var fin = function (o, k) { return { slot: k, n: o.n, absMove: o.n ? o.sum / o.n : null, signals: o.sig, hit: o.sig ? o.win / o.sig : null, edge: o.sig ? o.edge / o.sig : null }; };
    return { slots: Object.keys(slots).map(Number).sort(function (a, c) { return a - c; }).map(function (k) { return fin(slots[k], k); }),
      vol: vol.map(function (o, k) { var r = fin(o, ['Quiet', 'Normal', 'Busy'][k]); r.band = r.slot; delete r.slot; return r; }) };
  }
  /* The live ATM call-vs-put divergence from the last `w` minutes of band readings ({ t (s), spot, atm, ce, pe, straddle }), as tips only (no vote in either
     mood: its history shows no steady direction). z: call change - put change - spot move, % of the straddle; d: call % change + put % change. */
  function cePeNow(hist, now, w, zThr, pThr) {
    var out = { z: null, d: null, tips: [] };
    if (!hist || hist.length < 2) return out;
    var last = hist[hist.length - 1], base = null;
    if (now / 1000 - last.t > 120) return out;
    hist.forEach(function (x) { if (x.t <= last.t - w * 60 + 1) base = x; });
    if (!base || base.atm !== last.atm || !(base.straddle > 0) || !(base.ce > 0) || !(base.pe > 0) || !(last.ce > 0) || !(last.pe > 0)) return out;
    out.z = ((last.ce - base.ce) - (last.pe - base.pe) - (last.spot - base.spot)) / base.straddle * 100;
    out.d = ((last.ce / base.ce - 1) + (last.pe / base.pe - 1)) * 100;
    var f = function (x) { return (x >= 0 ? '+' : '') + x.toFixed(1); };
    if (Math.abs(out.d) >= pThr) out.tips.push('ATM call and put are both ' + (out.d > 0 ? 'dearer' : 'cheaper') + ' (' + f(out.d) + '% together over ' + w + ' min): they should move against each other. Watch only, no vote');
    if (Math.abs(out.z) >= zThr) out.tips.push('ATM ' + (out.z > 0 ? 'calls are outperforming puts' : 'puts are outperforming calls') + ' beyond the spot move (' + f(out.z) + '% of the straddle over ' + w + ' min). Watch only, no vote');
    return out;
  }
  /* The same test in percent of each option's own price: the call's % change plus the put's % change over `w` minutes. A call and put at the same
     strike should move inversely, so the sum is near zero; above `thr` percent the pair has moved the same way (both dearer: +1, both cheaper: -1).
     Scored against the next `h` minutes' move in that direction, and the average size of that move whichever way it went. */
  function cePctEval(days, w, h, thr) {
    var sig = [], ab = [], ds = [];
    (days || []).forEach(function (day) {
      var by = {}, keys = [];
      (day || []).forEach(function (r) { var k = Math.floor(r.t / 60); if (by[k] == null) keys.push(k); by[k] = r; });
      keys.sort(function (a, b) { return a - b; });
      var skip = -1;
      keys.forEach(function (k) {
        var r = by[k], b = by[k - w], f = by[k + h];
        if (!b || !f || r.atm !== b.atm || !(r.ce > 0) || !(r.pe > 0) || !(b.ce > 0) || !(b.pe > 0) || !(r.spot > 0) || !(f.spot > 0)) return;
        var d = ((r.ce / b.ce - 1) + (r.pe / b.pe - 1)) * 100, fwd = (f.spot / r.spot - 1) * 1e4;
        ds.push(d);
        if (Math.abs(d) >= thr && k >= skip) { sig.push((d > 0 ? 1 : -1) * fwd); ab.push(Math.abs(fwd)); skip = k + h; }
      });
    });
    var n = sig.length, mean = function (a) { return a.length ? a.reduce(function (p, c) { return p + c; }, 0) / a.length : null; };
    var edge = mean(sig), sd = n > 1 ? Math.sqrt(sig.reduce(function (p, c) { return p + (c - edge) * (c - edge); }, 0) / (n - 1)) : null;
    return { n: n, hit: n ? sig.filter(function (v) { return v > 0; }).length / n : null, edge: edge, t: sd ? edge / (sd / Math.sqrt(n)) : null, absMove: mean(ab), d: mean(ds) };
  }
  function cePeEval(days, w, h, thr) {
    var sig = [], zs = [], xs = [], ys = [], every = 0;
    (days || []).forEach(function (day) {
      var by = {}, keys = [];
      (day || []).forEach(function (r) { var k = Math.floor(r.t / 60); if (by[k] == null) keys.push(k); by[k] = r; });
      keys.sort(function (a, b) { return a - b; });
      var skip = -1, i0 = 0;
      keys.forEach(function (k) {
        var r = by[k], b = by[k - w], f = by[k + h];
        if (!b || !f || !(r.straddle > 0) || !(b.straddle > 0) || r.atm !== b.atm || !(r.spot > 0) || !(f.spot > 0)) return;
        if (![r.ce, r.pe, b.ce, b.pe, r.spot, b.spot].every(function (v) { return typeof v === 'number' && isFinite(v); })) return;
        var z = ((r.ce - b.ce) - (r.pe - b.pe) - (r.spot - b.spot)) / b.straddle * 100, fwd = (f.spot / r.spot - 1) * 1e4;
        zs.push(z);
        if (every % h === 0) { xs.push(z); ys.push(fwd); }
        every++;
        if (Math.abs(z) >= thr && k >= skip) { sig.push((z > 0 ? 1 : -1) * fwd); skip = k + h; }
      });
    });
    var n = sig.length, mean = function (a) { return a.length ? a.reduce(function (p, c) { return p + c; }, 0) / a.length : null; };
    var edge = mean(sig), sd = n > 1 ? Math.sqrt(sig.reduce(function (p, c) { return p + (c - edge) * (c - edge); }, 0) / (n - 1)) : null;
    var mx = mean(xs), my = mean(ys), sxy = 0, sxx = 0, syy = 0;
    xs.forEach(function (x, i) { sxy += (x - mx) * (ys[i] - my); sxx += (x - mx) * (x - mx); syy += (ys[i] - my) * (ys[i] - my); });
    return { n: n, hit: n ? sig.filter(function (v) { return v > 0; }).length / n : null, edge: edge, t: sd ? edge / (sd / Math.sqrt(n)) : null,
      corr: xs.length > 2 && sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : null, samples: xs.length, z: mean(zs) };
  }
  /* Both moods at once: a side is allowed only where the old mood and Mood 2.0 both allow it. The smaller size wins; the reasons and tips of both are kept. */
  function bothGate(a, b) {
    var long = !!(a.long && b.long), short = !!(a.short && b.short), uniq = function (l) { return l.filter(function (x, i) { return x && l.indexOf(x) === i; }); };
    return { opt: b.opt, tips: uniq((a.tips || []).concat(b.tips || [])), long: long, short: short,
      label: long && short ? 'Both ways' : long ? 'Longs only' : short ? 'Shorts only' : 'Stand aside',
      size: Math.min(a.size, b.size), event: b.event || a.event, mode: b.mode, why: uniq((a.why || []).concat(b.why || [])) };
  }
  function dirOf(inst, side) {   // +1 a bullish trade, -1 a bearish one
    var sg = side === 'BUY' ? 1 : -1;
    if (!inst || inst.kind !== 'OPTION') return sg;
    return (/PE$/.test(String(inst.opt || inst.symbol)) ? -1 : 1) * sg;
  }
  /* '' when the trade goes with the gate, otherwise why it does not. */
  function against(g, inst, side) {
    if (!g) return '';
    var d = dirOf(inst, side);
    if (!g.long && !g.short) return 'The market mood says stand aside: ' + g.why.join('; ') + '.';
    if (d > 0 && !g.long) return 'A bullish trade against the market mood (' + g.label + '): ' + g.why.join('; ') + '.';
    if (d < 0 && !g.short) return 'A bearish trade against the market mood (' + g.label + '): ' + g.why.join('; ') + '.';
    if (inst && inst.kind === 'OPTION' && side === 'BUY' && g.opt === 'Sell / avoid buying') return 'Option premiums are decaying (the ATM straddle is falling and below its day average): a bought option can lose even when the direction is right.';
    if (inst && inst.kind === 'OPTION' && side === 'SELL' && g.opt === 'Buy options') return 'Option premiums are expanding (the ATM straddle is rising and above its day average): writing an option now runs against the move in premiums.';
    return '';
  }
  /* Nifty's monthly option expiry: the one on the near-month future's expiry day; without it, the last expiry in the month of the nearest one. */
  function monthlyExpiry(expiries, futExpiry) {
    if (!expiries || !expiries.length) return null;
    if (futExpiry && expiries.indexOf(futExpiry) >= 0) return futExpiry;
    var mo = expiries[0].slice(0, 7), same = expiries.filter(function (e) { return e.slice(0, 7) === mo; });
    return same[same.length - 1];
  }
  /* Nifty as master filter for Bank Nifty and Sensex: Nifty's one-sided verdict blocks the opposite side; Both ways or Stand aside on Nifty blocks nothing. */
  function masterFilter(g, ng) {
    if (!g || !ng || ng.long === ng.short) return g;
    var long = g.long && ng.long, short = g.short && ng.short;
    if (long === g.long && short === g.short) return g;
    var out = {}; Object.keys(g).forEach(function (k) { out[k] = g[k]; });
    out.long = long; out.short = short;
    out.label = long && short ? 'Both ways' : long ? 'Longs only' : short ? 'Shorts only' : 'Stand aside';
    out.why = (g.why || []).concat(['Nifty, the master filter, is ' + ng.label + ': ' + (ng.long ? 'no shorts' : 'no longs')]);
    return out;
  }
  return { cePeNow: cePeNow, mergeRows: mergeRows, trailMoves: trailMoves, busyCut: busyCut, busyNow: busyNow, cePctEval: cePctEval, regimeEval: regimeEval, cePeEval: cePeEval, rowsFor: rowsFor, bothGate: bothGate, weights2: weights2, pcrGap: pcrGap, FLOW_W2: FLOW_W2, masterFilter: masterFilter, LOG_NAMES: LOG_NAMES, monthlyExpiry: monthlyExpiry, scoreHeadline: scoreHeadline, relevance: relevance, newsMood: newsMood, moodSeries: moodSeries, vixRegime: vixRegime, oiStructure: oiStructure,
    gate: gate, against: against, dirOf: dirOf, HALF: HALF,
    gateTrades: gateTrades, signalCheck: signalCheck, confirmSide: confirmSide, smoothFlow: smoothFlow, tune: tune, tuneChanges: tuneChanges, expiryGap: expiryGap, timeline: timeline, hourTicks: hourTicks, deltaSide: deltaSide, weekMonth: weekMonth, divergenceStates: divergenceStates, barSeries: barSeries, wmSeries: wmSeries, gateFlips: gateFlips, timelineAt: timelineAt, bandPreview: bandPreview, vixScale: vixScale, futBuildup: futBuildup, futBasis: futBasis, vwapSide: vwapSide, breadth: breadth, ivSkew: ivSkew, bookImb: bookImb, flow: flow, FLOW_W: FLOW_W, signed: signed, straddle: straddle, legsHist: legsHist, seedOi: seedOi,
    LOG_COLS: LOG_COLS, snap: snap, logAdd: logAdd, evaluate: evaluate, forward: forward, replay: replay, crossAsset: crossAsset, eventRisk: eventRisk, EVENTS: EVENTS };
}));
