/* ChartDesk bot: trades a chart's Apex signals by itself in the paper trading account, one engine per chart.
   A buy signal buys the ATM call, a sell signal the ATM put. The signal's stop, TP1 and TP2 are levels on the chart's price,
   watched through hooks.ref(); by default every lot is kept at TP1 with a stop at cost (the option's buy price), and TP2, the stop or a
   mood that turns against the trade (hooks.mood(): { long, short }) closes it; with holdTp1 off, half the lots are sold at TP1 and the stop at cost protects the rest
   until TP2. The engine only talks to an executor (the app gives it the paper-trading one):
     exec.place({ inst, side, qty, type: 'LIMIT' | 'SL', price, trigger })  -> Promise<order id>
     exec.modify(id, { qty, price, trigger }) -> Promise;  exec.cancel(id) -> Promise
     exec.status(id) -> Promise<{ state: 'open' | 'trigger' | 'complete' | 'rejected' | 'cancelled', filled, avg, reason }>
     exec.quote(inst) -> { ltp, bid, ask } or null
   hooks: now(), ref() (the chart's price, 0 if none), fresh() (prices under 2 minutes old), pickInst(kind, sig) ->
   { inst, lot, tick, side, option }, log(text, important), save(state).
   One order call per step at most, so the bot can never flood the broker. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BOT = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var SCHEMA = [
    ['Each trade', [
      ['lots', 'Lots per trade', 'int', 4, 1, 20],
      ['holdTp1', 'At TP1 keep every lot and move the stop to cost; TP2, the stop or the mood closes the trade (off: sell half at TP1)', 'bool', true],
      ['moodExit', 'Exit when the mood turns against the trade (Shorts only for a long, Longs only for a short)', 'bool', true],
      ['reverse', 'On an opposite signal, exit and take the new trade', 'bool', true],
      ['sides', 'Trade direction: both (longs and shorts), buy only (longs; a Sell exits the long and never goes short), sell only (shorts; a Buy covers the short and never goes long)', 'select', 'both', ['both', 'buy', 'sell']],
      ['continuous', 'Run continuously: keep flipping all day; the trade count and the last entry time do not stop it (square-off and the loss limit still do)', 'bool', true]
    ]],
    ['Safety limits', [
      ['maxTrades', 'Most trades per day', 'int', 3, 1, 20],
      ['maxLoss', 'Stop for the day once the day’s loss reaches (₹, 0 = off)', 'int', 10000, 0, 10000000],
      ['maxValue', 'Most premium or stock value per trade, all lots together (₹, 0 = off; futures are not limited)', 'int', 100000, 0, 100000000],
      ['targetRs', 'Target profit per trade (₹, 0 = off): the trade is closed once it is up this much', 'int', 0, 0, 10000000],
      ['stopRs', 'Stop loss per trade (₹, 0 = off): the trade is closed once it is down this much', 'int', 0, 0, 10000000],
      ['start', 'First entry at (HHMM, IST)', 'time', '0920'],
      ['lastEntry', 'No new entries after (HHMM)', 'time', '1300'],
      ['squareOff', 'Close everything at (HHMM)', 'time', '1510'],
      ['entryWait', 'Cancel an unfilled entry after (seconds)', 'int', 20, 5, 120],
      ['buffer', 'Limit price buffer (% of price)', 'float', 1, 0.2, 5]
    ]]
  ];
  function fields() { var f = []; SCHEMA.forEach(function (g) { f = f.concat(g[1]); }); return f; }
  function defaults() { var o = {}; fields().forEach(function (f) { o[f[0]] = f[3]; }); return o; }
  function validTime(s) { return /^\d{4}$/.test(s) && +s.slice(0, 2) < 24 && +s.slice(2) < 60; }
  function clean(raw) {
    var o = {};
    raw = raw || {};
    fields().forEach(function (f) {
      var v = raw[f[0]], d = f[3];
      if (f[2] === 'bool') o[f[0]] = v === undefined ? d : !!v;
      else if (f[2] === 'select') o[f[0]] = f[4].indexOf(v) >= 0 ? v : d;
      else if (f[2] === 'time') o[f[0]] = validTime(String(v)) ? String(v) : d;
      else {
        var n = parseFloat(v);
        if (!isFinite(n)) n = d;
        if (f[2] === 'int') n = Math.round(n);
        o[f[0]] = Math.min(f[5], Math.max(f[4], n));
      }
    });
    return o;
  }

  function mins(hhmm) { return +hhmm.slice(0, 2) * 60 + +hhmm.slice(2); }
  function istMin(ms) { var d = new Date(ms + 19800000); return d.getUTCHours() * 60 + d.getUTCMinutes(); }
  function istDay(ms) { return new Date(ms + 19800000).toISOString().slice(0, 10); }
  function roundTick(p, tick, dir) {
    var t = tick || 0.05, n = p / t;
    n = dir > 0 ? Math.ceil(n - 1e-9) : dir < 0 ? Math.floor(n + 1e-9) : Math.round(n);
    return +(n * t).toFixed(4);
  }
  /* A limit a little through the market: fills like a market order, but never at a silly price. */
  function limitFor(side, q, buffer, tick) {
    var ref = side === 'BUY' ? (q.ask > 0 ? q.ask : q.ltp) : (q.bid > 0 ? q.bid : q.ltp);
    var p = side === 'BUY' ? ref * (1 + buffer / 100) : ref * (1 - buffer / 100);
    return Math.max(tick || 0.05, roundTick(p, tick, side === 'BUY' ? 1 : -1));
  }
  /* Stop-limit for an exit (exchanges block stop-market orders on options): limit twice the buffer beyond the trigger. */
  function stopFor(exitSide, trigger, buffer, tick) {
    var sell = exitSide === 'SELL', t = Math.max(tick || 0.05, roundTick(trigger, tick, sell ? -1 : 1));
    return { trigger: t, price: Math.max(tick || 0.05, roundTick(sell ? t * (1 - 2 * buffer / 100) : t * (1 + 2 * buffer / 100), tick, sell ? -1 : 1)) };
  }
  /* Stop and targets for the actual fill: option premium points from the script, or the signal's levels moved by the future's basis. */
  /* An Apex trade ({ time, side: 'long' | 'short', entry, sl, tp1, tp2 }) as a bot signal. */
  function fromApex(t, label) {
    var buy = t.side === 'long';
    return { kind: buy ? 'buy' : 'sell', time: t.time, price: t.entry, sl: t.sl, tp1: t.tp1, tp2: t.tp2, text: label + (buy ? ' BUY' : ' SELL') };
  }
  /* The nearest expiry (ascending YYYY-MM-DD list), never one expiring today. */
  function pickExpiry(exps, today) {
    var later = exps.filter(function (e) { return e >= today; });
    if (later[0] === today) later.shift();
    return later[0] || null;
  }
  /* Replay with real option prices: a past day can be traded only while the option the bot would have bought that day is
     still listed, i.e. the day is on or after the latest expiry. For a weekly list that is the first listed expiry minus
     7 days; for a monthly list, the last Tuesday of the month before it. */
  function addDays(day, n) { return new Date(Date.parse(day + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10); }
  function lastTuesday(y, m) {   // m: 1-12
    var d = new Date(Date.UTC(y, m, 0));
    while (d.getUTCDay() !== 2) d = new Date(d.getTime() - 86400000);
    return d.toISOString().slice(0, 10);
  }
  function realPricesCover(day, exps) {
    if (!exps.length) return false;
    var e0 = exps[0], prev;
    if (exps.length > 1 && (Date.parse(exps[1]) - Date.parse(e0)) / 86400000 <= 8) prev = addDays(e0, -7);
    else { var y = +e0.slice(0, 4), m = +e0.slice(5, 7) - 1; if (m < 1) { m = 12; y--; } prev = lastTuesday(y, m); }
    return day >= prev;
  }
  function fresh(day) { return { day: day, trades: 0, realized: 0, halted: '', lastSigT: 0, pos: null, next: null, log: [], fills: [] }; }
  /* What a fill was, for the chart marks: entry, TP1, TP2, stop (the chart stop), cost (the stop at cost) or exit. */
  function fillKind(why, tp1Done) {
    if (/^TP1/.test(why)) return 'TP1';
    if (/^TP2/.test(why)) return 'TP2';
    if (/^chart stop/.test(why)) return 'stop';
    if (why === 'stop' || /at or below cost/.test(why)) return tp1Done ? 'cost' : 'stop';
    return 'exit';
  }
  function money(x) { return (x < 0 ? '−₹' : '₹') + Math.abs(Math.round(x)).toLocaleString('en-IN'); }

  function Engine(cfg, saved, exec, hooks) {
    this.cfg = clean(cfg);
    this.exec = exec;
    this.h = hooks;
    this.st = saved && saved.day ? saved : fresh(istDay(hooks.now()));
    this.busy = false;
  }
  var E = Engine.prototype;
  E.fill = function (kind, qty, px) {
    var f = this.st.fills = this.st.fills || [];   // states saved before fills were recorded have none
    f.push({ t: this.h.now(), kind: kind, qty: qty, px: px, sym: this.st.pos.inst.symbol, side: this.st.pos.side });
    if (f.length > 40) f.splice(0, f.length - 40);
  };
  E.note = function (text, important) {
    this.st.log.push([this.h.now(), text]);
    if (this.st.log.length > 80) this.st.log.splice(0, this.st.log.length - 80);
    if (this.h.log) this.h.log(text, !!important);
  };
  E.save = function () { if (this.h.save) this.h.save(this.st); };
  E.rollDay = function () {
    var day = istDay(this.h.now()), st = this.st;
    if (st.day === day) return;
    var keep = st.pos, last = st.lastSigT;
    this.st = fresh(day); this.st.pos = keep; this.st.lastSigT = last;
  };
  /* Why a new entry is not allowed right now ('' when it is). */
  E.entryBlock = function () {
    var cfg = this.cfg, st = this.st, m = istMin(this.h.now());
    if (st.halted) return 'the bot stopped for today (' + st.halted + ')';
    if (this.h.fresh && !this.h.fresh()) return 'prices are more than 2 minutes old';
    if (m < mins(cfg.start)) return 'before the first entry time (' + cfg.start + ')';
    if (m >= mins(cfg.squareOff)) return 'after the square-off time (' + cfg.squareOff + ')';
    if (!cfg.continuous && m > mins(cfg.lastEntry)) return 'after the last entry time (' + cfg.lastEntry + ')';
    if (!cfg.continuous && st.trades >= cfg.maxTrades) return 'the daily trade limit (' + cfg.maxTrades + ') is reached';
    if (cfg.maxLoss > 0 && st.realized <= -cfg.maxLoss) return 'the daily loss limit is reached';
    return '';
  };
  E.signal = function (sig) {
    this.rollDay();
    var st = this.st, p = st.pos;
    if (!(sig.time > st.lastSigT)) return false;
    st.lastSigT = sig.time;
    var sides = this.cfg.sides || 'both', isSell = sig.kind === 'sell';
    // A Sell that only closes the buy never opens a put; a Buy that only covers a short never opens a call. Buy only and Sell only make that the rule for every signal of the other side.
    var closeOnly = !!sig.close || (sides === 'buy' && isSell) || (sides === 'sell' && !isSell);
    if (closeOnly) {
      st.next = null;
      var closes = isSell ? 'buy' : 'sell';
      if (!p || p.dir !== closes) { this.note('Signal ' + sig.text + ' skipped: no open trade to ' + (isSell ? 'sell' : 'cover')); this.save(); return false; }
      if (!p.want) { p.want = 'exit'; p.exitReason = (isSell ? 'sell' : 'buy') + ' signal ' + sig.text; }
      this.note((isSell ? 'Sell' : 'Buy') + ' signal ' + sig.text + ': closing the trade'); this.save();
      return true;
    }
    if (p && p.dir === sig.kind) { this.note('Signal ' + sig.text + ' skipped: already in this trade'); this.save(); return false; }
    if (p) {
      if (!p.want) { p.want = 'exit'; p.exitReason = 'opposite signal ' + sig.text; }
      st.next = this.cfg.reverse ? sig : null;
      this.note('Opposite signal ' + sig.text + ': closing the trade' + (this.cfg.reverse ? ', then taking the new one' : ''));
      this.save();
      return true;
    }
    var why = this.entryBlock();
    if (why) { this.note('Signal ' + sig.text + ' not taken: ' + why); this.save(); return false; }
    st.next = sig;
    this.save();
    return true;
  };
  E.exitNow = function (reason) {
    var p = this.st.pos;
    this.st.next = null;
    if (p && !p.want && p.stage !== 'exiting') { p.want = 'exit'; p.exitReason = reason; }
    this.save();
  };
  E.step = function () {
    if (this.busy) return Promise.resolve(false);
    this.busy = true;
    var self = this;
    return Promise.resolve().then(function () { return self.run(); })
      .catch(function (e) { self.note('Bot error: ' + (e && e.message || e), true); })
      .then(function () { self.busy = false; self.save(); return true; });
  };
  E.run = function () {
    this.rollDay();
    var st = this.st, p = st.pos, m = istMin(this.h.now());
    if (p && !p.want && p.stage !== 'exiting' && m >= mins(this.cfg.squareOff)) { p.want = 'exit'; p.exitReason = 'square-off time ' + this.cfg.squareOff; }
    if (!p) {
      if (!st.next) return null;
      if (st.fundsPaused) { st.next = null; return null; }   // paused until the bot is restarted, so each signal is not logged again
      if (m >= mins(this.cfg.squareOff)) { st.next = null; return null; }
      var why = this.entryBlock();   // checked again here: a reversal waits for the exit, and the limits may have changed meanwhile
      if (why) { this.note('Signal ' + st.next.text + ' not taken: ' + why); st.next = null; this.save(); return null; }
      return this.enter(st.next);
    }
    if (p.stage === 'entering') return this.checkEntry();
    if (p.stage === 'protect') return this.placeStop();
    if (p.stage === 'open') return this.manage();
    return this.checkExit();
  };
  E.enter = function (sig) {
    var st = this.st, cfg = this.cfg, self = this, now = this.h.now(), pick = this.h.pickInst(sig.kind, sig);
    if (!pick || !pick.inst) { st.next = null; this.note('Signal ' + sig.text + ' not taken: no contract found', true); return null; }
    var q = this.exec.quote(pick.inst);
    if (!q || !(q.ltp > 0)) {   // wait up to 10 s for the contract's first live price
      sig.waitSince = sig.waitSince || now;
      if (now - sig.waitSince > 10000) { st.next = null; this.note('Signal ' + sig.text + ' not taken: no live price for ' + pick.inst.symbol, true); }
      return null;
    }
    st.next = null;
    var qty = cfg.lots * pick.lot;
    if (cfg.maxValue > 0 && !pick.future && q.ltp * qty > cfg.maxValue) {   // a future is paid by margin, not its full value
      this.note('Signal ' + sig.text + ' not taken: ' + cfg.lots + ' lots of ' + pick.inst.symbol + ' cost ' + money(q.ltp * qty) + ', above the limit of ' + money(cfg.maxValue), true);
      return null;
    }
    var price = limitFor(pick.side, q, cfg.buffer, pick.tick);
    var p = st.pos = { dir: sig.kind, inst: pick.inst, lot: pick.lot, tick: pick.tick, option: !!pick.option, side: pick.side, qty: qty, open: 0, entry: 0,
      stage: 'entering', since: now, sig: sig, entryId: null, stopId: null, exitId: null, tp1Done: false, want: '' };
    this.note('Signal ' + sig.text + ': ' + (pick.side === 'BUY' ? 'buying ' : 'selling ') + qty + ' ' + pick.inst.symbol + ' (limit ' + price + ')');
    return this.exec.place({ inst: pick.inst, side: pick.side, qty: qty, type: 'LIMIT', price: price }).then(function (id) { p.entryId = id; }, function (e) {
      st.pos = null;
      if (/^Insufficient funds/.test(e.message)) {
        st.fundsPaused = true; st.next = null;
        self.note('Entry refused: ' + e.message + '. Bot paused: lower the lots or raise the paper capital, then restart it', true);
      } else self.note('Entry refused: ' + e.message, true);
    });
  };
  E.checkEntry = function () {
    var st = this.st, p = st.pos, cfg = this.cfg, self = this, now = this.h.now();
    if (!p.entryId) { st.pos = null; return null; }
    return this.exec.status(p.entryId).then(function (s) {
      if (s.state === 'complete' || ((s.state === 'cancelled' || s.state === 'rejected') && s.filled > 0)) {
        p.open = p.qty = s.filled > 0 ? s.filled : p.qty;
        p.entry = s.avg;
        st.trades++;
        self.fill('entry', p.open, p.entry);
        p.lv = { sl: p.sig.sl, tp1: p.sig.tp1, tp2: p.sig.tp2 };
        p.sl = 0;
        p.stage = 'open';
        self.note((p.side === 'SELL' ? 'Sold short ' : 'Bought ') + p.open + ' ' + p.inst.symbol + ' at ' + p.entry + (p.lv.sl == null ? (p.side === 'SELL' ? '. Holding until the Buy signal (or square-off)' : '. Holding until the Sell signal (or square-off)') : '. Chart stop ' + p.lv.sl + ', TP1 ' + p.lv.tp1 + ', TP2 ' + p.lv.tp2), true);
        return null;
      }
      if (s.state === 'rejected' || s.state === 'cancelled') {
        st.pos = null;
        self.note('Entry ' + s.state + (s.reason ? ': ' + s.reason : ''), s.state === 'rejected');
        return null;
      }
      if (!p.cancelAsked && (p.want === 'exit' || now - p.since > cfg.entryWait * 1000)) {
        p.cancelAsked = true;
        self.note(p.want === 'exit' ? 'Cancelling the unfilled entry (' + p.exitReason + ')' : 'Entry not filled within ' + cfg.entryWait + ' s: cancelling it');
        return self.exec.cancel(p.entryId).catch(function (e) { p.cancelAsked = false; self.note('Cancelling the entry failed: ' + e.message, true); });
      }
      return null;
    });
  };
  E.exitSide = function () { return this.st.pos.side === 'BUY' ? 'SELL' : 'BUY'; };
  E.placeStop = function () {
    var p = this.st.pos, self = this, sp = stopFor(this.exitSide(), p.sl, this.cfg.buffer, p.tick), q = this.exec.quote(p.inst);
    if (p.tp1Done && q && q.ltp > 0 && (this.exitSide() === 'SELL' ? q.ltp <= sp.trigger : q.ltp >= sp.trigger)) {
      p.stage = 'open'; p.want = 'exit'; p.exitReason = 'the price is already at or below cost (' + sp.trigger + ')';   // a stop there would fire at once
      this.note('After TP1 ' + p.inst.symbol + ' is already at or below cost: selling the rest now', true);
      return null;
    }
    return this.exec.place({ inst: p.inst, side: this.exitSide(), qty: p.open, type: 'SL', price: sp.price, trigger: sp.trigger }).then(function (id) {
      p.stopId = id; p.stage = 'open'; p.stopTries = 0;
      self.note('Stop placed on the exchange: trigger ' + sp.trigger + ', limit ' + sp.price);
    }, function (e) {
      p.stopTries = (p.stopTries || 0) + 1;
      if (p.stopTries < 3) { self.note('Stop refused (' + e.message + '): trying again', true); return; }
      self.note('Stop refused three times (' + e.message + '): closing the trade rather than holding it unprotected', true);
      p.stage = 'open'; p.stopId = null; p.want = 'exit'; p.exitReason = 'no stop could be placed';
    });
  };
  E.pnl = function (px, qty) { var p = this.st.pos; return (p.side === 'BUY' ? px - p.entry : p.entry - px) * qty; };
  E.booked = function (qty, px, why) {
    var st = this.st, p = st.pos, gain = this.pnl(px, qty);
    this.fill(fillKind(why, p.tp1Done), qty, px);
    st.realized += gain;
    p.open -= qty;
    this.note((why === 'stop' ? 'Stopped out: ' : 'Closed ') + qty + ' ' + p.inst.symbol + ' at ' + px + ' (' + (why === 'stop' ? 'stop ' + p.sl : why) + '), ' + money(gain) + '. Today ' + money(st.realized), true);
    if (this.cfg.maxLoss > 0 && st.realized <= -this.cfg.maxLoss && !st.halted) { st.halted = 'daily loss limit ' + money(-this.cfg.maxLoss); this.note('Daily loss limit reached: no more trades today', true); }
    if (p.open <= 0) st.pos = null;
  };
  E.manage = function () {
    var p = this.st.pos, self = this;
    if (!p.stopId) return this.targets();
    return this.exec.status(p.stopId).then(function (s) {
      if (s.state === 'complete') { self.booked(p.open, s.avg, 'stop'); return null; }
      if (s.state === 'rejected' || s.state === 'cancelled') {
        self.note('The stop order was ' + s.state + (s.reason ? ' (' + s.reason + ')' : '') + ': placing it again', true);
        p.stopId = null; p.stage = 'protect';
        return null;
      }
      return self.targets();
    });
  };
  E.targets = function () {
    var st = this.st, p = st.pos, cfg = this.cfg;
    if (p.want === 'exit') return this.startExit(p.open, p.exitReason || 'exit');
    if (cfg.moodExit && this.h.mood) {   // only the opposite verdict closes it: Stand aside or Both ways leave it to the stop and the targets
      var g = this.h.mood();
      if (g && (p.dir === 'buy' ? g.short && !g.long : g.long && !g.short)) return this.startExit(p.open, 'the mood turned against the trade (' + (p.dir === 'buy' ? 'Shorts only' : 'Longs only') + ')');
    }
    if (p.tp1Done && !p.stopId) { p.sl = p.entry; p.stage = 'protect'; return null; }   // the stop at cost goes in after TP1
    var q = this.exec.quote(p.inst), px = q && q.ltp > 0 ? q.ltp : 0;
    if (px && cfg.maxLoss > 0 && st.realized + this.pnl(px, p.open) <= -cfg.maxLoss) {
      st.halted = 'daily loss limit ' + money(-cfg.maxLoss);
      return this.startExit(p.open, 'the daily loss limit (' + money(cfg.maxLoss) + ') was reached');
    }
    if (px && cfg.stopRs > 0 && this.pnl(px, p.open) <= -cfg.stopRs) return this.startExit(p.open, 'stop loss ' + money(cfg.stopRs) + ' a trade (' + money(this.pnl(px, p.open)) + ')');
    if (px && cfg.targetRs > 0 && this.pnl(px, p.open) >= cfg.targetRs) return this.startExit(p.open, 'target ' + money(cfg.targetRs) + ' a trade (' + money(this.pnl(px, p.open)) + ')');
    // live: one price; replay: the replayed minute's low and high, so a touch inside the minute counts (the stop is checked first)
    var ref = this.h.ref ? this.h.ref() : 0, sp = this.h.span ? this.h.span() : null, lo = sp ? sp.lo : ref, hi = sp ? sp.hi : ref, lv = p.lv, up = p.dir === 'buy';
    if (!(lo > 0 && hi > 0) || !lv || lv.sl == null) return null;   // no levels: held until the Sell signal
    var reached = function (lvl) { return up ? hi >= lvl : lo <= lvl; }, broke = function (lvl) { return up ? lo <= lvl : hi >= lvl; };
    if (!p.tp1Done) {
      if (broke(lv.sl)) return this.startExit(p.open, 'chart stop ' + lv.sl);
      if (!reached(lv.tp1)) return null;
      if (cfg.holdTp1) {   // trend days pay the held lots: keep them all, the stop at cost goes in next
        p.tp1Done = true;
        this.note('TP1 ' + lv.tp1 + ' reached: keeping all ' + p.open + ', stop moved to cost (' + p.entry + ')');
        return null;
      }
      var part = Math.floor(p.open / p.lot / 2) * p.lot;
      return part < p.lot ? this.startExit(p.open, 'TP1 ' + lv.tp1) : this.startExit(part, 'TP1 ' + lv.tp1 + ', half', true);
    }
    return reached(lv.tp2) ? this.startExit(p.open, 'TP2 ' + lv.tp2) : null;
  };
  E.startExit = function (qty, reason, partial) {
    var p = this.st.pos, self = this;
    p.exitQty = qty; p.exitReason = reason; p.partial = !!partial; p.exitId = null; p.exitTries = 0;
    p.stage = 'exiting'; p.since = this.h.now(); p.want = '';
    this.note('Exiting ' + qty + ' ' + p.inst.symbol + ': ' + reason);
    if (!p.stopId) return null;
    if (partial) {   // keep the stop for the rest, moved to the entry price
      var be = stopFor(this.exitSide(), p.entry, this.cfg.buffer, p.tick);
      return this.exec.modify(p.stopId, { qty: p.open - qty, trigger: be.trigger, price: be.price }).then(function () {
        p.sl = be.trigger;
        self.note('Stop moved to the entry price (' + be.trigger + ') for the remaining ' + (p.open - qty));
      }, function (e) { self.note('Moving the stop failed (' + e.message + ')', true); });
    }
    return this.exec.cancel(p.stopId).catch(function (e) { self.note('Cancelling the stop failed (' + e.message + '): checking it', true); });
  };
  E.checkExit = function () {
    var p = this.st.pos, self = this, now = this.h.now();
    if (!p.exitId) {
      if (p.stopId && !p.partial) {   // a full exit waits until the stop is gone, or both could fill and open a new position
        return this.exec.status(p.stopId).then(function (s) {
          if (s.state === 'complete') { self.booked(p.open, s.avg, 'stop'); return null; }
          if (s.state === 'cancelled' || s.state === 'rejected') { p.stopId = null; return self.placeExit(); }
          if (now - p.since > 5000) { p.since = now; return self.exec.cancel(p.stopId).catch(function () { return null; }); }
          return null;
        });
      }
      return this.placeExit();
    }
    return this.exec.status(p.exitId).then(function (s) {
      if (s.state === 'complete') {
        var qty = p.exitQty;
        self.booked(qty, s.avg, p.exitReason);
        if (self.st.pos) {
          p.exitId = null;
          if (p.partial) { p.tp1Done = true; p.sl = p.entry; p.stage = p.stopId ? 'open' : 'protect'; }   // TP1 half sold: stop at cost next
          else p.stage = 'open';
          p.partial = false;
        }
        return null;
      }
      if (s.state === 'rejected' || s.state === 'cancelled') {
        if (s.filled > 0) { self.booked(s.filled, s.avg, p.exitReason + ', part'); if (!self.st.pos) return null; p.exitQty -= s.filled; }
        p.exitId = null; p.exitTries++;
        self.note('Exit order ' + s.state + (s.reason ? ' (' + s.reason + ')' : '') + ': trying again', true);
        return null;
      }
      if (now - p.since > 8000) {   // not filled yet: move the limit further through the market
        var q = self.exec.quote(p.inst);
        if (!q || !(q.ltp > 0)) return null;
        p.since = now; p.exitTries++;
        if (p.exitTries === 4) self.note('The exit is still not filled: please check the position in Angel One', true);
        return self.exec.modify(p.exitId, { qty: p.exitQty, price: limitFor(self.exitSide(), q, self.cfg.buffer * (1 + p.exitTries), p.tick) }).catch(function (e) { self.note('Moving the exit price failed: ' + e.message); });
      }
      return null;
    });
  };
  E.placeExit = function () {
    var p = this.st.pos, self = this, q = this.exec.quote(p.inst);
    if (!q || !(q.ltp > 0)) { if (!p.noPriceNoted) { p.noPriceNoted = true; this.note('Waiting for a live price to exit', true); } return null; }
    var price = limitFor(this.exitSide(), q, this.cfg.buffer * (1 + (p.exitTries || 0)), p.tick);
    return this.exec.place({ inst: p.inst, side: this.exitSide(), qty: p.exitQty, type: 'LIMIT', price: price }).then(function (id) {
      p.exitId = id; p.since = self.h.now();
    }, function (e) { p.exitTries = (p.exitTries || 0) + 1; self.note('Exit refused (' + e.message + '): trying again', true); });
  };

  return { SCHEMA: SCHEMA, defaults: defaults, clean: clean, mins: mins, istMin: istMin, istDay: istDay,
    roundTick: roundTick, limitFor: limitFor, stopFor: stopFor, money: money, fromApex: fromApex, pickExpiry: pickExpiry, realPricesCover: realPricesCover, Engine: Engine };
}));
