/* ChartDesk overnight straddle (paper): buy the ATM call and put of Nifty, Bank Nifty and Sensex at 15:29, on the nearest
   expiry after today, and sell both at the next trading day's opening (09:15:05). The timing and the record live here; the
   app places the paper orders. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ONS = factory();
}(this, function () {
  'use strict';
  var IST = 19800000;
  function istDay(ms) { return new Date(ms + IST).toISOString().slice(0, 10); }
  function istSec(ms) { return Math.floor(((ms + IST) % 86400000) / 1000); }
  var PREP = 15 * 3600 + 20 * 60, ENTRY = 15 * 3600 + 29 * 60, EXIT = 9 * 3600 + 15 * 60 + 5, LATE = 9 * 3600 + 20 * 60, EXIT_END = 15 * 3600 + 25 * 60;
  function prepDue(now) { var s = istSec(now); return s >= PREP && s < ENTRY + 60; }
  function entryDue(now, st, openToday) { var s = istSec(now); return !!openToday && s >= ENTRY && s < ENTRY + 60 && (st || {}).lastEntry !== istDay(now); }
  function exitDue(now, tr, openToday) { var s = istSec(now); return !!openToday && !!tr && tr.open && tr.day < istDay(now) && s >= EXIT && s < EXIT_END; }
  function exitLate(now) { return istSec(now) >= LATE; }
  function pickExpiry(expiries, day) { var e = (expiries || []).filter(function (x) { return x > day; }).sort(); return e[0] || null; }
  function atmStrike(strikes, px) {
    if (!strikes || !strikes.length || !(px > 0)) return null;
    return strikes.reduce(function (b, k) { return Math.abs(k - px) < Math.abs(b - px) ? k : b; }, strikes[0]);
  }
  function pnl(tr) { return Math.round(((tr.legs || []).reduce(function (s, l) { return s + (l.exit != null && l.entry != null ? (l.exit - l.entry) * l.qty : 0); }, 0)) * 100) / 100; }
  function summary(trades) {
    var by = {}, days = {}, total = { trades: 0, pnl: 0, wins: 0 };
    (trades || []).filter(function (t) { return !t.open && (t.legs || []).length; }).forEach(function (t) {
      var p = pnl(t), d = days[t.day] || (days[t.day] = { day: t.day, trades: 0, pnl: 0, wins: 0 }), u = by[t.u] || (by[t.u] = { trades: 0, pnl: 0, wins: 0 });
      [d, u, total].forEach(function (o) { o.trades++; o.pnl = Math.round((o.pnl + p) * 100) / 100; if (p > 0) o.wins++; });
    });
    return { days: Object.keys(days).sort().map(function (k) { return days[k]; }), by: by, total: total };
  }
  /* The full report over the closed trades, in entry order: gross (premium x quantity), charges (as the paper account
     charged them at each fill), net; win rate on net; average win and loss; best and worst; the net equity curve and its
     deepest drawdown; and the same split by underlying. */
  function report(trades) {
    var r2 = function (v) { return Math.round(v * 100) / 100; };
    var done = (trades || []).filter(function (t) { return !t.open && (t.legs || []).length; }).slice().sort(function (a, b) { return (a.at || 0) - (b.at || 0) || (a.day < b.day ? -1 : a.day > b.day ? 1 : 0); });
    var out = { trades: 0, wins: 0, gross: 0, charges: 0, net: 0, winRate: null, avgWin: null, avgLoss: null, best: null, worst: null, maxDD: 0, curve: [], by: {} }, eq = 0, peak = 0, wins = [], losses = [];
    done.forEach(function (t) {
      var g = pnl(t), ch = r2((t.legs || []).reduce(function (s, l) { return s + (l.chIn || 0) + (l.chOut || 0); }, 0)), n = r2(g - ch), b = out.by[t.u] || (out.by[t.u] = { trades: 0, wins: 0, gross: 0, charges: 0, net: 0 });
      [out, b].forEach(function (o) { o.trades++; if (n > 0) o.wins++; o.gross = r2(o.gross + g); o.charges = r2(o.charges + ch); o.net = r2(o.net + n); });
      (n > 0 ? wins : losses).push(n);
      out.best = out.best == null ? n : Math.max(out.best, n); out.worst = out.worst == null ? n : Math.min(out.worst, n);
      eq = r2(eq + n); peak = Math.max(peak, eq); out.maxDD = Math.min(out.maxDD, r2(eq - peak));
      out.curve.push({ day: t.day, u: t.u, net: eq });
    });
    var avg = function (a) { return a.length ? r2(a.reduce(function (s, v) { return s + v; }, 0) / a.length) : null; };
    out.winRate = out.trades ? out.wins / out.trades : null; out.avgWin = avg(wins); out.avgLoss = avg(losses);
    return out;
  }
  return { report: report, istDay: istDay, prepDue: prepDue, entryDue: entryDue, exitDue: exitDue, exitLate: exitLate, pickExpiry: pickExpiry, atmStrike: atmStrike, pnl: pnl, summary: summary };
}));
