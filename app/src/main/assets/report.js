/* ChartDesk trade journal and P&L report: pure logic, no screen code.
   Every paper fill becomes a journal entry (entry()), kept for good in the phone's database, so resetting the paper
   account or a replay ending loses nothing. report() sums a set of entries into the P&L report; csv() exports them.
   A fill's "realized" is the gross P&L of the quantity it closed; its charges are its own (brokerage, taxes, fees). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.REPORT = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var SOURCES = ['Manual', 'Option strategy', 'Cart', 'Bot', 'Indicator', 'Replay'];
  function r2(x) { return Math.round(x * 100) / 100; }
  function sourceOf(tag, replay) {
    if (replay) return 'Replay';
    tag = String(tag || '');
    if (!tag) return 'Manual';
    if (/^Bot /.test(tag)) return 'Bot';
    if (/^Spot /.test(tag)) return 'Manual';   // your own spot stop-loss or target
    if (/^s\d+$/.test(tag)) return 'Option strategy';
    if (/^c\d+$/.test(tag)) return 'Cart';
    return 'Indicator';
  }
  function segOf(inst) {
    var k = inst && inst.kind, mcx = inst && inst.exch === 'MCX';
    return k === 'OPTION' ? (mcx ? 'Commodity options' : 'Options') : k === 'FUTURE' ? (mcx ? 'Commodity futures' : 'Futures') : 'Equity';
  }
  /* One fill as a journal entry. acct: the account it happened in (its uid keeps entries from different accounts apart,
     its strategies name the strategy a fill belongs to); replay: a replay practice account. */
  function entry(t, acct, replay) {
    var i = t.inst || {}, uid = (acct && acct.uid) || 'x', st = (acct && acct.strategies || []).filter(function (s) { return s.id === t.tag; })[0];
    var iso = new Date(t.time).toISOString();
    return {
      k: t.day + ':' + iso + ':' + uid + ':' + t.id, uid: uid, id: t.id, day: t.day, time: t.time, symbol: t.symbol || i.symbol, key: t.key,
      exch: i.exch || '', kind: i.kind || '', name: i.name || t.symbol, expiry: i.expiry || '', strike: i.strike != null && i.kind === 'OPTION' ? +i.strike : null,
      opt: i.kind === 'OPTION' ? (i.opt || String(i.symbol || t.symbol).slice(-2)) : '', seg: segOf(i), side: t.side, qty: t.qty, price: t.price,
      product: t.product || '', closeQty: t.closeQty || 0, realized: r2(t.realized || 0), charges: r2(t.charges || 0), chg: t.chg || null,
      tag: t.tag || '', source: sourceOf(t.tag, replay), strat: st ? st.name : '',
    };
  }
  function pick(entries, o) {
    o = o || {};
    var src = o.sources || SOURCES.filter(function (s) { return s !== 'Replay'; });
    return entries.filter(function (e) { return (!o.from || e.day >= o.from) && (!o.to || e.day <= o.to) && src.indexOf(e.source) >= 0; });
  }
  function closedOf(e) { return e.closeQty > 0 || e.realized !== 0; }
  function group(list, keyFn) {
    var m = {};
    list.forEach(function (e) {
      var k = keyFn(e), g = m[k] || (m[k] = { name: k, fills: 0, closed: 0, wins: 0, gross: 0, charges: 0, net: 0 });
      g.fills++; g.gross += e.realized; g.charges += e.charges;
      if (closedOf(e)) { g.closed++; if (e.realized > 0) g.wins++; }
    });
    return Object.keys(m).map(function (k) { var g = m[k]; g.gross = r2(g.gross); g.charges = r2(g.charges); g.net = r2(g.gross - g.charges); g.winRate = g.closed ? r2(g.wins / g.closed * 100) : 0; return g; });
  }
  /* The P&L report over entries (o: { from, to: 'YYYY-MM-DD', sources: [...] }; replay practice is left out unless asked). */
  function report(entries, o) {
    var list = pick(entries, o).slice().sort(function (a, b) { return a.time - b.time; });
    var closed = list.filter(closedOf), wins = closed.filter(function (e) { return e.realized > 0; }), losses = closed.filter(function (e) { return e.realized < 0; });
    var sum = function (a, k) { return a.reduce(function (s, e) { return s + e[k]; }, 0); };
    var gross = sum(list, 'realized'), charges = sum(list, 'charges'), gw = sum(wins, 'realized'), gl = sum(losses, 'realized');
    var byDay = group(list, function (e) { return e.day; }).sort(function (a, b) { return a.name < b.name ? -1 : 1; }).map(function (g) {
      return { day: g.name, fills: g.fills, closed: g.closed, wins: g.wins, gross: g.gross, charges: g.charges, net: g.net };
    });
    var cum = 0, peak = 0, dd = 0;
    byDay.forEach(function (d) { cum = r2(cum + d.net); d.cum = cum; peak = Math.max(peak, cum); dd = Math.min(dd, cum - peak); });
    var best = byDay.slice().sort(function (a, b) { return b.net - a.net; })[0] || null, worst = byDay.slice().sort(function (a, b) { return a.net - b.net; })[0] || null;
    var parts = { brokerage: 0, stt: 0, exch: 0, sebi: 0, stamp: 0, gst: 0 };
    list.forEach(function (e) { if (e.chg) Object.keys(parts).forEach(function (k) { parts[k] += e.chg[k] || 0; }); });
    Object.keys(parts).forEach(function (k) { parts[k] = r2(parts[k]); });
    var byNet = function (a, b) { return b.net - a.net; };
    return {
      summary: {
        fills: list.length, closed: closed.length, wins: wins.length, losses: losses.length, gross: r2(gross), charges: r2(charges), net: r2(gross - charges),
        winRate: closed.length ? r2(wins.length / closed.length * 100) : 0, avgWin: wins.length ? r2(gw / wins.length) : 0, avgLoss: losses.length ? r2(gl / losses.length) : 0,
        profitFactor: gl ? r2(gw / -gl) : null, maxDrawdown: r2(dd), bestDay: best, worstDay: worst, days: byDay.length,
        greenDays: byDay.filter(function (d) { return d.net > 0; }).length, from: list.length ? list[0].day : null, to: list.length ? list[list.length - 1].day : null,
      },
      byDay: byDay,
      byMonth: group(list, function (e) { return e.day.slice(0, 7); }).sort(function (a, b) { return a.name < b.name ? -1 : 1; }),
      byName: group(list, function (e) { return e.name; }).sort(byNet),
      bySeg: group(list, function (e) { return e.seg; }).sort(byNet),
      bySource: group(list, function (e) { return e.source; }).sort(byNet),
      byStrat: group(list.filter(function (e) { return e.strat; }), function (e) { return e.strat; }).sort(byNet),
      chargeParts: parts,
      trades: list,
    };
  }
  function istTime(ms) { var d = new Date(ms + 19800000); return d.toISOString().slice(11, 19); }
  function csvCell(v) { v = v == null ? '' : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
  function csv(entries) {
    var head = 'date,time,symbol,underlying,segment,side,qty,price,product,source,strategy,realized_pnl,charges,net_pnl,brokerage,stt,exchange,sebi,stamp,gst';
    return [head].concat(entries.slice().sort(function (a, b) { return a.time - b.time; }).map(function (e) {
      var c = e.chg || {};
      return [e.day, istTime(e.time), e.symbol, e.name, e.seg, e.side, e.qty, e.price, e.product, e.source, e.strat, e.realized, e.charges, r2(e.realized - e.charges),
        c.brokerage || 0, c.stt || 0, c.exch || 0, c.sebi || 0, c.stamp || 0, c.gst || 0].map(csvCell).join(',');
    })).join('\n');
  }
  return { SOURCES: SOURCES, entry: entry, report: report, csv: csv, sourceOf: sourceOf };
}));
