/* ChartDesk chart types beyond plain candles.
   - Price-based bars (pure): Renko, Line break, Kagi, Point & Figure, Range. Indicators and exports use these bars.
   - Profiles (pure): session volume profile, TPO letters, volume footprint rows.
   - primitive(): paints the drawn types (volume candles, high-low, HLC area, P&F glyphs, footprint, TPO, profile). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./indicators.js'));
  else root.CTYPE = factory(root.IND);
})(typeof self !== 'undefined' ? self : this, function (IND) {
  'use strict';
  var TYPES = [
    ['candles', 'Candles', 'Standard'], ['hollow', 'Hollow candles', 'Standard'], ['volcandles', 'Volume candles', 'Standard'],
    ['bars', 'Bars', 'Standard'], ['line', 'Line', 'Standard'], ['linemarkers', 'Line with markers', 'Standard'],
    ['step', 'Step line', 'Standard'], ['area', 'Area', 'Standard'], ['hlcarea', 'HLC area', 'Standard'],
    ['baseline', 'Baseline', 'Standard'], ['columns', 'Columns', 'Standard'], ['highlow', 'High-low', 'Standard'],
    ['ha', 'Heikin Ashi', 'Price-based'], ['renko', 'Renko', 'Price-based'], ['linebreak', 'Line break', 'Price-based'],
    ['kagi', 'Kagi', 'Price-based'], ['pnf', 'Point & Figure', 'Price-based'], ['range', 'Range', 'Price-based'],
    ['footprint', 'Volume footprint', 'Volume'], ['tpo', 'Time Price Opportunity', 'Volume'], ['svp', 'Session volume profile', 'Volume']
  ];
  var TRANSFORM = { renko: 1, linebreak: 1, kagi: 1, pnf: 1, range: 1 };
  var DRAWN = { volcandles: 1, highlow: 1, hlcarea: 1, pnf: 1, footprint: 1, tpo: 1, svp: 1 };
  var UP = '#38D39F', DN = '#FF6B5E';

  function niceStep(x) {
    if (!(x > 0)) return 1;
    var p = Math.pow(10, Math.floor(Math.log10(x))), m = x / p;
    return (m < 1.5 ? 1 : m < 2.25 ? 2 : m < 3.75 ? 2.5 : m < 7.5 ? 5 : 10) * p;
  }
  /* Box size from the bars' 14-period ATR, rounded to a round number. */
  function autoBox(bars) {
    if (!bars.length) return 1;
    var a = IND.ta.atr(bars, 14), last = a[a.length - 1];
    if (!(last > 0)) { var hi = -Infinity, lo = Infinity; bars.forEach(function (b) { hi = Math.max(hi, b.high); lo = Math.min(lo, b.low); }); last = (hi - lo) / 20; }
    return niceStep(last);
  }
  function snap(x, box, up) { var k = x / box; return (up ? Math.ceil(k - 1e-9) : Math.floor(k + 1e-9)) * box; }
  function slotter() { var last = -Infinity; return function (t) { last = Math.max(t, last + 1); return last; }; }
  function bar(t, o, c, extra) { var b = { time: t, open: o, high: Math.max(o, c), low: Math.min(o, c), close: c, volume: 0, oi: null }; for (var k in extra) b[k] = extra[k]; return b; }

  /* Renko on closes: a brick each time the close moves a full box beyond the last brick; a reversal needs two boxes. */
  function renko(bars, box) {
    var out = [], slot = slotter(), top = null, bottom = null, vol = 0;
    bars.forEach(function (b) {
      vol += b.volume || 0;
      if (top === null) { top = bottom = snap(b.close, box, false); return; }
      while (b.close >= top + box) { out.push(bar(slot(b.time), top, top + box, { volume: vol, oi: b.oi })); vol = 0; bottom = top; top += box; }
      while (b.close <= bottom - box) { out.push(bar(slot(b.time), bottom, bottom - box, { volume: vol, oi: b.oi })); vol = 0; top = bottom; bottom -= box; }
    });
    return out;
  }
  /* Line break: a new line when the close goes past the last line; a reversal must go past the last n lines. */
  function lineBreak(bars, n) {
    var out = [], slot = slotter(), ref = null, vol = 0;
    bars.forEach(function (b) {
      vol += b.volume || 0;
      if (ref === null) { ref = b.close; return; }
      var L = out[out.length - 1], from = null;
      if (!L) { if (b.close !== ref) from = ref; }
      else {
        var up = L.close > L.open, recent = out.slice(-n);
        var hi = Math.max.apply(null, recent.map(function (x) { return x.high; })), lo = Math.min.apply(null, recent.map(function (x) { return x.low; }));
        if (up) from = b.close > L.close ? L.close : b.close < lo ? L.open : null;
        else from = b.close < L.close ? L.close : b.close > hi ? L.open : null;
      }
      if (from !== null) { out.push(bar(slot(b.time), from, b.close, { volume: vol, oi: b.oi })); vol = 0; }
    });
    return out;
  }
  /* Kagi on closes: the line follows price until it reverses by the reversal amount, then turns. Each bar is a turning
     point (open = previous turn); yang (thick, green) once a rise beats the previous shoulder, yin once a fall breaks the waist. */
  function kagi(bars, rev) {
    var out = [], slot = slotter(), dir = 0, shoulder = Infinity, waist = -Infinity, yang = true, vol = 0;
    bars.forEach(function (b) {
      vol += b.volume || 0;
      if (!out.length) { out.push(bar(slot(b.time), b.close, b.close, { yang: true })); return; }
      var L = out[out.length - 1], c = b.close;
      if (dir === 0) {
        if (Math.abs(c - L.close) >= rev) { dir = c > L.close ? 1 : -1; out.push(bar(slot(b.time), L.close, c, { volume: vol, yang: yang })); vol = 0; }
        return;
      }
      if ((dir > 0 && c > L.close) || (dir < 0 && c < L.close)) {   // the line extends
        L.close = c; L.high = Math.max(L.open, c); L.low = Math.min(L.open, c); L.volume += vol; vol = 0;
      } else if ((dir > 0 && c <= L.close - rev) || (dir < 0 && c >= L.close + rev)) {   // it turns
        if (dir > 0) shoulder = L.close; else waist = L.close;
        dir = -dir; out.push(bar(slot(b.time), L.close, c, { volume: vol, yang: yang })); vol = 0;
      } else return;
      var cur = out[out.length - 1];
      if (dir > 0 && cur.close > shoulder) yang = true;
      if (dir < 0 && cur.close < waist) yang = false;
      cur.yang = yang;
    });
    return out;
  }
  /* Point & Figure, high/low method: X columns rise a box at a time, O columns fall; turning needs `rev` boxes. */
  function pointFigure(bars, box, rev) {
    var out = [], slot = slotter(), cur = null;
    function col(type, top, bottom, b) {
      cur = bar(slot(b.time), type === 'X' ? bottom : top, type === 'X' ? top : bottom, { volume: b.volume || 0, pf: type });
      out.push(cur);
    }
    function set(top, bottom) { cur.high = top; cur.low = bottom; cur.open = cur.pf === 'X' ? bottom : top; cur.close = cur.pf === 'X' ? top : bottom; }
    bars.forEach(function (b) {
      var hi = snap(b.high, box, false), lo = snap(b.low, box, true);
      if (!cur) { col(b.close >= b.open ? 'X' : 'O', Math.max(hi, lo), Math.min(hi, lo), b); return; }
      cur.volume += b.volume || 0;
      if (cur.pf === 'X') {
        if (hi > cur.high) set(hi, cur.low);
        else if (lo <= cur.high - rev * box) { col('O', cur.high - box, lo, b); }
      } else {
        if (lo < cur.low) set(cur.high, lo);
        else if (hi >= cur.low + rev * box) { col('X', hi, cur.low + box, b); }
      }
    });
    return out;
  }
  /* Range bars: every bar spans the same price range. Within each source bar price is assumed to travel
     open, then the nearer extreme, then the other, then close. */
  function rangeBars(bars, R) {
    var out = [], slot = slotter(), cur = null;
    function start(p, b) { cur = bar(slot(b.time), p, p, { volume: 0 }); out.push(cur); }
    function feed(p, b) {
      if (!cur) { start(p, b); return; }
      for (var guard = 0; guard < 10000; guard++) {
        if (p > cur.low + R) { cur.high = cur.close = cur.low + R; start(cur.close, b); }
        else if (p < cur.high - R) { cur.low = cur.close = cur.high - R; start(cur.close, b); }
        else { cur.high = Math.max(cur.high, p); cur.low = Math.min(cur.low, p); cur.close = p; return; }
      }
    }
    bars.forEach(function (b) {
      var up = b.close >= b.open;
      [b.open, up ? b.low : b.high, up ? b.high : b.low, b.close].forEach(function (p) { feed(p, b); });
      if (cur) cur.volume += b.volume || 0;
    });
    return out;
  }
  function transform(type, bars, box) {
    if (type === 'renko') return renko(bars, box);
    if (type === 'linebreak') return lineBreak(bars, 3);
    if (type === 'kagi') return kagi(bars, box);
    if (type === 'pnf') return pointFigure(bars, box, 3);
    if (type === 'range') return rangeBars(bars, box);
    return bars;
  }

  /* ---------- profiles ---------- */
  function dayKey(sec) { return Math.floor((sec + 19800) / 86400); }
  function finishRows(map, row) {
    var rows = Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) { return a.p - b.p; });
    var total = 0, poc = null;
    rows.forEach(function (r) { total += r.v; if (!poc || r.v > poc.v) poc = r; });
    if (!poc) return null;
    var lo = rows.indexOf(poc), hi = lo, inVa = poc.v;   // value area: grow from the POC toward the busier side until 70%
    while (inVa < total * 0.7 && (lo > 0 || hi < rows.length - 1)) {
      var below = lo > 0 ? rows[lo - 1].v : -1, above = hi < rows.length - 1 ? rows[hi + 1].v : -1;
      if (above >= below) { hi++; inVa += above; } else { lo--; inVa += below; }
    }
    return { rows: rows, poc: poc.p, val: rows[lo].p, vah: rows[hi].p, total: total, row: row };
  }
  /* Session volume profile per IST day: each bar's volume is spread evenly over the price rows it covered. */
  function sessionProfiles(m1, row, volBy) {
    var days = {}, order = [];
    m1.forEach(function (b) {
      var d = dayKey(b.time), D = days[d];
      if (!D) { D = days[d] = { start: b.time, end: b.time, map: {} }; order.push(d); }
      D.end = b.time;
      var v = b.volume > 0 ? b.volume : (volBy && volBy[b.time]) || 0;
      if (!(v > 0)) return;
      var lo = snap(b.low, row, false), hi = snap(b.high, row, false), n = Math.round((hi - lo) / row) + 1;
      for (var i = 0; i < n; i++) { var p = +(lo + i * row).toFixed(6); (D.map[p] = D.map[p] || { p: p, v: 0 }).v += v / n; }
    });
    return order.map(function (d) { var D = days[d], f = finishRows(D.map, row); return f && Object.assign(f, { start: D.start, end: D.end }); }).filter(Boolean);
  }
  /* TPO: each 30-minute period of the day gets a letter (A, B, C ...) on every price row it traded through. */
  function tpo(m1, row, openMin, periodMin) {
    var days = {}, order = [], L = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
    m1.forEach(function (b) {
      var d = dayKey(b.time), D = days[d], minute = Math.floor(((b.time + 19800) % 86400) / 60);
      if (!D) { D = days[d] = { start: b.time, end: b.time, map: {} }; order.push(d); }
      D.end = b.time;
      var letter = L[Math.max(0, Math.min(L.length - 1, Math.floor((minute - openMin) / periodMin)))];
      var lo = snap(b.low, row, false), hi = snap(b.high, row, false);
      for (var p = lo; p <= hi + 1e-9; p += row) {
        var k = +p.toFixed(6), r = D.map[k] = D.map[k] || { p: k, v: 0, letters: '' };
        if (r.letters.indexOf(letter) < 0) { r.letters += letter; r.v++; }
      }
    });
    return order.map(function (d) { var D = days[d], f = finishRows(D.map, row); return f && Object.assign(f, { start: D.start, end: D.end }); }).filter(Boolean);
  }
  /* Footprint: buy and sell volume per price row inside each bar, from trades classified by the order flow code. */
  function footprint(bars, ticks, row) {
    var out = [], j = 0;
    function startOf(b) { return b.startMs != null ? b.startMs : b.time * 1000; }
    for (var i = 0; i < bars.length; i++) {
      var start = startOf(bars[i]), end = bars[i + 1] ? startOf(bars[i + 1]) : Infinity, map = {}, any = false;
      while (j < ticks.length && ticks[j].ms < start) j++;
      for (; j < ticks.length && ticks[j].ms < end; j++) {
        var a = ticks[j - 1], e = ticks[j], q = a && e.v > a.v ? e.v - a.v : 0;
        if (!(q > 0)) continue;
        var p = +snap(e.p, row, false).toFixed(6), r = map[p] = map[p] || { p: p, buy: 0, sell: 0 };
        if (e.s > 0) r.buy += q; else if (e.s < 0) r.sell += q;
        any = true;
      }
      out.push(any ? Object.keys(map).map(function (k) { return map[k]; }).sort(function (x, y) { return y.p - x.p; }) : null);
    }
    return out;
  }

  /* ---------- painting ---------- */
  function shortNum(v) { v = Math.round(v); return v >= 100000 ? (v / 100000).toFixed(1).replace(/\.0$/, '') + 'L' : v >= 1000 ? (v / 1000).toFixed(1).replace(/\.0$/, '') + 'K' : String(v); }
  function render(ctx, st, w, h) {
    var bars = st.bars, from = Math.max(0, st.from), to = Math.min(bars.length - 1, st.to), sp = Math.max(1, st.spacing);
    if (!bars.length || to < from) return;
    ctx.save();
    ctx.font = '10px system-ui, sans-serif'; ctx.textBaseline = 'middle';
    var i, b, x, col;
    if (st.type === 'volcandles' || st.type === 'highlow') {
      var maxV = 0;
      for (i = from; i <= to; i++) maxV = Math.max(maxV, bars[i].volume || 0);
      for (i = from; i <= to; i++) {
        b = bars[i]; x = st.xOf(i); col = b.close >= b.open ? UP : DN;
        if (x == null) continue;
        var yH = st.yOf(b.high), yL = st.yOf(b.low), yO = st.yOf(b.open), yC = st.yOf(b.close);
        if (yH == null || yL == null) continue;
        ctx.fillStyle = col; ctx.strokeStyle = col;
        if (st.type === 'highlow') { var hw = Math.max(1, sp * 0.6); ctx.fillRect(x - hw / 2, yH, hw, Math.max(1, yL - yH)); continue; }
        var bw = Math.max(1, sp * 0.9 * (maxV > 0 ? Math.sqrt((b.volume || 0) / maxV) : 0.5));
        ctx.beginPath(); ctx.moveTo(x, yH); ctx.lineTo(x, yL); ctx.stroke();
        ctx.fillRect(x - bw / 2, Math.min(yO, yC), bw, Math.max(1, Math.abs(yC - yO)));
      }
    } else if (st.type === 'hlcarea') {
      ctx.beginPath();
      for (i = from; i <= to; i++) { x = st.xOf(i); var y = st.yOf(bars[i].high); if (x != null && y != null) (i === from ? ctx.moveTo(x, y) : ctx.lineTo(x, y)); }
      for (i = to; i >= from; i--) { x = st.xOf(i); var y2 = st.yOf(bars[i].low); if (x != null && y2 != null) ctx.lineTo(x, y2); }
      ctx.closePath(); ctx.fillStyle = 'rgba(230,238,240,0.10)'; ctx.fill();
      ctx.beginPath(); ctx.strokeStyle = '#E6EEF0'; ctx.lineWidth = 2;
      for (i = from; i <= to; i++) { x = st.xOf(i); var yc = st.yOf(bars[i].close); if (x != null && yc != null) (i === from ? ctx.moveTo(x, yc) : ctx.lineTo(x, yc)); }
      ctx.stroke();
    } else if (st.type === 'pnf') {
      var box = st.data.box || 1, size = Math.max(3, Math.min(sp * 0.8, Math.abs((st.yOf(0) || 0) - (st.yOf(box) || 0)) * 0.9 || sp * 0.8));
      ctx.lineWidth = 1.5;
      for (i = from; i <= to; i++) {
        b = bars[i]; x = st.xOf(i);
        if (x == null) continue;
        for (var p = b.low; p <= b.high + 1e-9; p += box) {
          var yp = st.yOf(p);
          if (yp == null) continue;
          ctx.beginPath();
          if (b.pf === 'X') { ctx.strokeStyle = UP; ctx.moveTo(x - size / 2, yp - size / 2); ctx.lineTo(x + size / 2, yp + size / 2); ctx.moveTo(x + size / 2, yp - size / 2); ctx.lineTo(x - size / 2, yp + size / 2); }
          else { ctx.strokeStyle = DN; ctx.arc(x, yp, size / 2, 0, 2 * Math.PI); }
          ctx.stroke();
        }
      }
    } else if (st.type === 'footprint') {
      for (i = from; i <= to; i++) {
        b = bars[i]; x = st.xOf(i); var rows = st.data.fp && st.data.fp[i];
        if (x == null) continue;
        var yh = st.yOf(b.high), yl = st.yOf(b.low);
        ctx.strokeStyle = b.close >= b.open ? UP : DN; ctx.lineWidth = 1;
        if (yh != null && yl != null) { ctx.beginPath(); ctx.moveTo(x - sp * 0.45, yh); ctx.lineTo(x - sp * 0.45, yl); ctx.stroke(); }
        if (!rows) continue;
        var maxQ = 1;
        rows.forEach(function (r) { maxQ = Math.max(maxQ, r.buy, r.sell); });
        rows.forEach(function (r) {
          var yr = st.yOf(r.p);
          if (yr == null) return;
          if (sp >= 46) {
            ctx.fillStyle = r.buy > r.sell * 1.5 ? UP : r.sell > r.buy * 1.5 ? DN : '#64748b';
            ctx.textAlign = 'center'; ctx.fillText(shortNum(r.sell) + ' × ' + shortNum(r.buy), x, yr);
          } else {
            var len = sp * 0.42;
            ctx.fillStyle = 'rgba(255,107,94,0.6)'; ctx.fillRect(x - len * r.sell / maxQ, yr - 1.5, len * r.sell / maxQ, 3);
            ctx.fillStyle = 'rgba(56,211,159,0.6)'; ctx.fillRect(x, yr - 1.5, len * r.buy / maxQ, 3);
          }
        });
      }
    } else if (st.type === 'tpo' || st.type === 'svp') {
      (st.data.profiles || []).forEach(function (P) {
        var i0 = st.indexOf(P.start), i1 = st.indexOf(P.end);
        if (i0 == null || i1 == null || i1 < from || i0 > to) return;
        var x0 = st.xOf(i0), x1 = st.xOf(i1);
        if (x0 == null || x1 == null) return;
        var width = Math.max(20, (x1 - x0) * (st.type === 'svp' ? 0.45 : 1)), maxV = 0;
        P.rows.forEach(function (r) { maxV = Math.max(maxV, r.v); });
        var rowPx = Math.max(1, Math.abs((st.yOf(P.row) || 0) - (st.yOf(0) || 0)) || 2);
        P.rows.forEach(function (r) {
          var yr = st.yOf(r.p), inVa = r.p >= P.val && r.p <= P.vah;
          if (yr == null) return;
          if (st.type === 'svp') {
            ctx.fillStyle = r.p === P.poc ? 'rgba(242,169,59,0.85)' : inVa ? 'rgba(242,169,59,0.30)' : 'rgba(100,116,139,0.28)';
            ctx.fillRect(x0, yr - Math.max(1, rowPx * 0.45), width * r.v / (maxV || 1), Math.max(1, rowPx * 0.9));
          } else {
            ctx.fillStyle = r.p === P.poc ? '#F2A93B' : inVa ? '#E6EEF0' : '#64748b'; ctx.textAlign = 'left';
            var letters = r.letters || '', lw = Math.max(4, Math.min(8, width / Math.max(1, letters.length)));
            for (var k = 0; k < letters.length; k++) ctx.fillText(letters[k], x0 + k * lw, yr);
          }
        });
        var yPoc = st.yOf(P.poc);
        if (yPoc != null) { ctx.strokeStyle = '#F2A93B'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x0, yPoc); ctx.lineTo(x1, yPoc); ctx.stroke(); }
      });
    }
    ctx.restore();
  }
  function primitive(getState) {
    var request = null;
    var view = { zOrder: function () { return 'normal'; }, renderer: function () {
      return { draw: function (target) {
        target.useMediaCoordinateSpace(function (scope) {
          try { render(scope.context, getState(), scope.mediaSize.width, scope.mediaSize.height); } catch (e) { /* never stop the chart painting */ }
        });
      } };
    } };
    return { attached: function (p) { request = p.requestUpdate; }, detached: function () { request = null; },
      updateAllViews: function () {}, paneViews: function () { return [view]; }, update: function () { if (request) request(); } };
  }
  /* Shaded zones between two lines (gaps break the zone; colours may change bar by bar) and boxes, drawn under the candles. */
  function renderFills(ctx, st) {
    var from = Math.max(0, st.from), to = Math.min(st.bars.length - 1, st.to);
    (st.fills || []).forEach(function (f) {
      var seg = [], col = null;
      function flush() {
        if (seg.length > 1) {
          ctx.fillStyle = col; ctx.beginPath();
          seg.forEach(function (p, k) { if (k) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); });
          for (var k = seg.length - 1; k >= 0; k--) ctx.lineTo(seg[k][0], seg[k][2]);
          ctx.closePath(); ctx.fill();
        }
        seg = [];
      }
      for (var i = from; i <= to; i++) {
        var a = f.top[i], b2 = f.bot[i], x = st.xOf(i), c2 = f.colors ? f.colors[i] : f.color;
        var ya = a == null || isNaN(a) ? null : st.yOf(a), yb = b2 == null || isNaN(b2) ? null : st.yOf(b2);
        if (x == null || ya == null || yb == null || !c2) { flush(); continue; }
        if (col && c2 !== col) { var lastPt = seg[seg.length - 1]; flush(); if (lastPt) seg.push(lastPt); }
        col = c2; seg.push([x, ya, yb]);
      }
      flush();
    });
    (st.boxes || []).forEach(function (bx) {
      var x0 = st.xOf(bx.i0), x1 = st.xOf(bx.i1), y0 = st.yOf(bx.top), y1 = st.yOf(bx.bot);
      if (x0 == null || x1 == null || y0 == null || y1 == null) return;
      ctx.fillStyle = bx.color; ctx.fillRect(x0, Math.min(y0, y1), Math.max(1, x1 - x0), Math.abs(y1 - y0));
    });
  }
  function fillPrimitive(getState) {
    var request = null;
    var view = { zOrder: function () { return 'bottom'; }, renderer: function () {
      return { draw: function (target) { target.useMediaCoordinateSpace(function (scope) { try { renderFills(scope.context, getState()); } catch (e) { /* never stop the chart painting */ } }); } };
    } };
    return { attached: function (p) { request = p.requestUpdate; }, detached: function () { request = null; },
      updateAllViews: function () {}, paneViews: function () { return [view]; }, update: function () { if (request) request(); } };
  }
  return { renderFills: renderFills, fillPrimitive: fillPrimitive, TYPES: TYPES, TRANSFORM: TRANSFORM, DRAWN: DRAWN, niceStep: niceStep, autoBox: autoBox, transform: transform,
    renko: renko, lineBreak: lineBreak, kagi: kagi, pointFigure: pointFigure, rangeBars: rangeBars,
    sessionProfiles: sessionProfiles, tpo: tpo, footprint: footprint, render: render, primitive: primitive };
});
