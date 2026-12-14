/* ChartDesk drawing tools: points are {t: epoch seconds, p: price}, so drawings survive interval changes. Each tool turns its
   points into simple shapes (lines, polygons, rectangles, circles, ellipses, arcs, curves, text); one painter draws them and
   one hit-test selects them. Pure geometry; primitive() paints them on the chart as a Lightweight Charts series primitive. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DRAW = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var TOL = 12, HANDLE = 22, FIB = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
  /* [key, name, group, points]: TradingView's drawing tools, in its groups. */
  var TOOLS = [
    ['trend', 'Trend line', 'Lines', 2], ['ray', 'Ray', 'Lines', 2], ['extended', 'Extended line', 'Lines', 2], ['infoline', 'Info line', 'Lines', 2],
    ['trendangle', 'Trend angle', 'Lines', 2], ['hline', 'Horizontal line', 'Lines', 1], ['hray', 'Horizontal ray', 'Lines', 1], ['vline', 'Vertical line', 'Lines', 1],
    ['crossline', 'Cross line', 'Lines', 1],
    ['parallel', 'Parallel channel', 'Channels', 3], ['regression', 'Regression trend', 'Channels', 2], ['flattop', 'Flat top/bottom', 'Channels', 3],
    ['pitchfork', 'Pitchfork', 'Pitchforks', 3], ['schiff', 'Schiff pitchfork', 'Pitchforks', 3], ['modschiff', 'Modified Schiff pitchfork', 'Pitchforks', 3],
    ['insidefork', 'Inside pitchfork', 'Pitchforks', 3],
    ['fib', 'Fib retracement', 'Fibonacci', 2], ['fibext', 'Trend-based fib extension', 'Fibonacci', 3], ['fibchannel', 'Fib channel', 'Fibonacci', 3],
    ['fibtime', 'Fib time zone', 'Fibonacci', 2], ['fibfan', 'Fib speed resistance fan', 'Fibonacci', 2], ['fibcircles', 'Fib circles', 'Fibonacci', 2],
    ['fibarcs', 'Fib speed resistance arcs', 'Fibonacci', 2],
    ['gannbox', 'Gann box', 'Gann', 2], ['gannfan', 'Gann fan', 'Gann', 2],
    ['xabcd', 'XABCD pattern', 'Patterns', 5], ['abcd', 'ABCD pattern', 'Patterns', 4], ['headshoulders', 'Head and shoulders', 'Patterns', 7],
    ['trianglepat', 'Triangle pattern', 'Patterns', 4], ['threedrives', 'Three drives pattern', 'Patterns', 7], ['elliott', 'Elliott impulse wave (12345)', 'Patterns', 6],
    ['elliottabc', 'Elliott correction wave (ABC)', 'Patterns', 4],
    ['longpos', 'Long position', 'Projection', 3], ['shortpos', 'Short position', 'Projection', 3], ['daterange', 'Date range', 'Projection', 2],
    ['pricerange', 'Price range', 'Projection', 2], ['datepricerange', 'Date and price range', 'Projection', 2], ['avwap', 'Anchored VWAP', 'Projection', 1],
    ['volprofile', 'Fixed range volume profile', 'Projection', 2],
    ['rect', 'Rectangle', 'Shapes', 2], ['circle', 'Circle', 'Shapes', 2], ['ellipse', 'Ellipse', 'Shapes', 2], ['triangle', 'Triangle', 'Shapes', 3],
    ['arrow', 'Arrow', 'Shapes', 2], ['arc', 'Arc', 'Shapes', 3], ['curve', 'Curve', 'Shapes', 3],
    ['text', 'Text', 'Annotation', 1], ['note', 'Note', 'Annotation', 1], ['pricelabel', 'Price label', 'Annotation', 1], ['callout', 'Callout', 'Annotation', 2],
    ['arrowup', 'Arrow mark up', 'Annotation', 1], ['arrowdown', 'Arrow mark down', 'Annotation', 1], ['flag', 'Flag mark', 'Annotation', 1]
  ];
  var GROUPS = ['Lines', 'Channels', 'Pitchforks', 'Fibonacci', 'Gann', 'Patterns', 'Projection', 'Shapes', 'Annotation'];
  var COLORS = ['#F2A93B', '#E6EEF0', '#38D39F', '#FF6B5E', '#7DB8FF', '#C792EA'];
  function points(tool) { for (var i = 0; i < TOOLS.length; i++) if (TOOLS[i][0] === tool) return TOOLS[i][3]; return 2; }
  function tool(key) { for (var i = 0; i < TOOLS.length; i++) if (TOOLS[i][0] === key) return TOOLS[i]; return null; }
  /* A drawing: { type, pts: [{t, p}…], color, width, style, fill, text, extend, locked, hidden }. Drawings saved before
     held points a and b; those become pts, and a and b keep mirroring the first two points. */
  /* Which pane a screen height falls in: panes are stacked with a 1px gap, so the gap is no pane (-1). */
  function paneAt(heights, y) {
    var top = 0;
    for (var i = 0; i < heights.length; i++) {
      if (y >= top && y < top + heights[i]) return i;
      top += heights[i] + 1;
    }
    return -1;
  }
  function normalize(d) {
    var o = {}, k;
    for (k in d) o[k] = d[k];
    if (!Array.isArray(o.pts)) o.pts = [o.a, o.b].filter(Boolean);
    o.pts = o.pts.filter(function (p) { return p && isFinite(p.t) && isFinite(p.p); });
    o.a = o.pts[0];
    if (o.pts[1]) o.b = o.pts[1]; else delete o.b;
    return o;
  }
  function envOf(a3, a4, a5) { return typeof a3 === 'function' ? { xy: a3, w: a4 || 0, h: a5 || 0, fmt: function (v) { return String(+(+v).toFixed(2)); }, bars: [], tfSec: 60 } : a3; }

  /* ---------- geometry helpers ---------- */
  function L(a, b, o) { var s = { k: 'line', a: a, b: b }; for (var k in o || {}) s[k] = o[k]; return s; }
  function T(x, y, s, o) { var t = { k: 'text', x: x, y: y, s: s, align: 'left', base: 'bottom' }; for (var k in o || {}) t[k] = o[k]; return t; }
  function mid(a, b) { return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; }
  function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
  function yAt(A, B, x) { return A.y + (B.y - A.y) * (x - A.x) / ((B.x - A.x) || 1); }
  function ext2(A, B, mode, w, h) {
    var P1 = mode === 'left' || mode === 'both' ? extend(B, A, w, h) : A, P2 = mode === 'right' || mode === 'both' ? extend(A, B, w, h) : B;
    return [P1, P2];
  }
  function deg(A, B) { return Math.round(Math.atan2(A.y - B.y, B.x - A.x) * 180 / Math.PI); }
  function pct(ch, base) { return (base ? ch / base * 100 : 0).toFixed(2) + '%'; }
  function span(sec) {
    sec = Math.abs(Math.round(sec));
    if (sec < 60) return sec + 's';
    var d = Math.floor(sec / 86400), h = Math.floor(sec % 86400 / 3600), m = Math.floor(sec % 3600 / 60);
    return (d ? d + 'd ' : '') + (h ? h + 'h ' : '') + (m && !d ? m + 'm' : '').trim() || '0m';
  }
  function ratio(a, b) { return b ? String(+Math.abs(a / b).toFixed(3)) : '—'; }
  function labels(X, names) { return names.map(function (n, i) { return n ? T(X[i].x, X[i].y - 6, n, { align: 'center', base: 'bottom', bold: true }) : null; }).filter(Boolean); }
  function poly(X, o) { var s = { k: 'poly', pts: X, closed: false }; for (var k in o || {}) s[k] = o[k]; return s; }
  function circum(A, B, C) {   // the circle through three points, or null when they are on a line
    var d = 2 * (A.x * (B.y - C.y) + B.x * (C.y - A.y) + C.x * (A.y - B.y));
    if (Math.abs(d) < 1e-9) return null;
    var a2 = A.x * A.x + A.y * A.y, b2 = B.x * B.x + B.y * B.y, c2 = C.x * C.x + C.y * C.y;
    var c = { x: (a2 * (B.y - C.y) + b2 * (C.y - A.y) + c2 * (A.y - B.y)) / d, y: (a2 * (C.x - B.x) + b2 * (A.x - C.x) + c2 * (B.x - A.x)) / d };
    return { c: c, r: dist(c, A) };
  }

  /* ---------- each tool's shapes, in screen pixels: X are its points on screen, d.pts the same points as time and price ---------- */
  var SH = {};
  SH.trend = function (d, X, e) { var s = ext2(X[0], X[1], d.extend, e.w, e.h); return [L(s[0], s[1])]; };
  SH.ray = function (d, X, e) { return [L(X[0], extend(X[0], X[1], e.w, e.h))]; };
  SH.extended = function (d, X, e) { return [L(extend(X[1], X[0], e.w, e.h), extend(X[0], X[1], e.w, e.h))]; };
  SH.infoline = function (d, X, e) {
    var a = d.pts[0], b = d.pts[1], ch = b.p - a.p, bars = Math.round((b.t - a.t) / (e.tfSec || 60));
    return [L(X[0], X[1]), T(X[1].x + 6, X[1].y, e.fmt(ch) + ' (' + pct(ch, a.p) + '), ' + bars + ' bars, ' + span(b.t - a.t) + ', ' + deg(X[0], X[1]) + '°', { bg: true, base: 'middle' })];
  };
  SH.trendangle = function (d, X) { return [L(X[0], X[1]), L(X[0], { x: X[0].x + 48, y: X[0].y }, { dash: true }), T(X[0].x + 52, X[0].y, deg(X[0], X[1]) + '°', { base: 'middle' })]; };
  SH.hline = function (d, X, e) { return [L({ x: 0, y: X[0].y }, { x: e.w, y: X[0].y }), T(Math.max(4, e.w - 70), X[0].y - 4, e.fmt(d.pts[0].p))]; };
  SH.hray = function (d, X, e) { return [L(X[0], { x: e.w, y: X[0].y }), T(Math.max(X[0].x + 4, e.w - 70), X[0].y - 4, e.fmt(d.pts[0].p))]; };
  SH.vline = function (d, X, e) { return [L({ x: X[0].x, y: 0 }, { x: X[0].x, y: e.h })]; };
  SH.crossline = function (d, X, e) { return SH.hline(d, X, e).concat(SH.vline(d, X, e)); };
  SH.parallel = function (d, X) {
    var dy = X[2].y - yAt(X[0], X[1], X[2].x), A2 = { x: X[0].x, y: X[0].y + dy }, B2 = { x: X[1].x, y: X[1].y + dy };
    return [L(X[0], X[1]), L(A2, B2), L({ x: X[0].x, y: X[0].y + dy / 2 }, { x: X[1].x, y: X[1].y + dy / 2 }, { dash: true }), poly([X[0], X[1], B2, A2], { closed: true, fill: true, stroke: false })];
  };
  SH.regression = function (d, X, e) {
    var t0 = Math.min(d.pts[0].t, d.pts[1].t), t1 = Math.max(d.pts[0].t, d.pts[1].t), bs = (e.bars || []).filter(function (b) { return b.time >= t0 && b.time <= t1; }), n = bs.length;
    if (n < 2) return [L(X[0], X[1], { dash: true })];
    var sx = 0, sy = 0, sxy = 0, sxx = 0, i;
    for (i = 0; i < n; i++) { sx += i; sy += bs[i].close; sxy += i * bs[i].close; sxx += i * i; }
    var slope = (n * sxy - sx * sy) / ((n * sxx - sx * sx) || 1), icp = (sy - slope * sx) / n, ss = 0;
    for (i = 0; i < n; i++) ss += Math.pow(bs[i].close - (icp + slope * i), 2);
    var dev = 2 * Math.sqrt(ss / n), p0 = icp, p1 = icp + slope * (n - 1), q = function (t, p) { return e.xy({ t: t, p: p }); };
    var A = q(bs[0].time, p0), B = q(bs[n - 1].time, p1), Au = q(bs[0].time, p0 + dev), Bu = q(bs[n - 1].time, p1 + dev), Al = q(bs[0].time, p0 - dev), Bl = q(bs[n - 1].time, p1 - dev);
    if (!A || !B || !Au || !Bu || !Al || !Bl) return [L(X[0], X[1], { dash: true })];
    return [L(A, B), L(Au, Bu), L(Al, Bl), poly([Au, Bu, Bl, Al], { closed: true, fill: true, stroke: false })];
  };
  SH.flattop = function (d, X) { var A2 = { x: X[0].x, y: X[2].y }, B2 = { x: X[1].x, y: X[2].y }; return [L(X[0], X[1]), L(A2, B2), poly([X[0], X[1], B2, A2], { closed: true, fill: true, stroke: false })]; };
  function fork(S, X, tines, e) {
    var M = mid(X[1], X[2]), dir = { x: M.x - S.x, y: M.y - S.y }, out = [L(S, extend(S, M, e.w, e.h))];
    tines.forEach(function (P) { out.push(L(P, extend(P, { x: P.x + dir.x, y: P.y + dir.y }, e.w, e.h))); });
    out.push(L(X[1], X[2], { dash: true }));
    return out;
  }
  SH.pitchfork = function (d, X, e) { return fork(X[0], X, [X[1], X[2]], e); };
  SH.schiff = function (d, X, e) { return fork(mid(X[0], X[1]), X, [X[1], X[2]], e); };
  SH.modschiff = function (d, X, e) { return fork({ x: X[0].x, y: (X[0].y + X[1].y) / 2 }, X, [X[1], X[2]], e); };
  SH.insidefork = function (d, X, e) { return fork(X[0], X, [mid(X[0], X[1]), mid(X[0], X[2])], e); };
  function levelLines(d, e, prices, fromX, names) {
    var out = [];
    prices.forEach(function (p, i) { var y = e.xy({ t: d.pts[0].t, p: p }); if (y) { out.push(L({ x: fromX, y: y.y }, { x: e.w, y: y.y })); out.push(T(fromX + 4, y.y - 3, names[i] + ' (' + e.fmt(p) + ')')); } });
    return out;
  }
  SH.fib = function (d, X, e) {
    var a = d.pts[0], b = d.pts[1];
    return levelLines(d, e, FIB.map(function (r) { return b.p - (b.p - a.p) * r; }), Math.min(X[0].x, X[1].x), FIB).concat([L(X[0], X[1], { dash: true })]);
  };
  var EXT = [0, 0.382, 0.618, 1, 1.618, 2.618];
  SH.fibext = function (d, X, e) {
    var a = d.pts[0], b = d.pts[1], c = d.pts[2];
    return levelLines(d, e, EXT.map(function (r) { return c.p + (b.p - a.p) * r; }), X[2].x, EXT).concat([poly([X[0], X[1], X[2]], { dash: true })]);
  };
  SH.fibchannel = function (d, X) {
    var dy = X[2].y - yAt(X[0], X[1], X[2].x);
    return FIB.map(function (r) { return L({ x: X[0].x, y: X[0].y + dy * r }, { x: X[1].x, y: X[1].y + dy * r }, { label: String(r) }); })
      .concat(FIB.map(function (r) { return T(X[1].x + 4, X[1].y + dy * r, String(r), { base: 'middle' }); }));
  };
  var FIBN = [0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144];
  SH.fibtime = function (d, X, e) {
    var out = [];
    FIBN.forEach(function (n) { var q = e.xy({ t: d.pts[0].t + (d.pts[1].t - d.pts[0].t) * n, p: d.pts[0].p }); if (q) { out.push(L({ x: q.x, y: 0 }, { x: q.x, y: e.h })); out.push(T(q.x + 3, e.h - 4, String(n))); } });
    return out;
  };
  SH.fibfan = function (d, X, e) {
    var out = [];
    [1, 0.618, 0.5, 0.382].forEach(function (r) {
      var q = e.xy({ t: d.pts[1].t, p: d.pts[0].p + (d.pts[1].p - d.pts[0].p) * r });
      if (q) { var E = extend(X[0], q, e.w, e.h); out.push(L(X[0], E)); out.push(T(q.x + 4, q.y, String(r), { base: 'middle' })); }
    });
    return out;
  };
  SH.fibcircles = function (d, X) { var r = dist(X[0], X[1]); return [0.382, 0.5, 0.618, 1, 1.618].map(function (k) { return { k: 'circle', c: X[0], r: r * k }; }).concat([L(X[0], X[1], { dash: true })]); };
  SH.fibarcs = function (d, X) {
    var r = dist(X[0], X[1]), down = X[0].y < X[1].y;
    return [0.382, 0.5, 0.618, 1].map(function (k) { return { k: 'arc', c: X[1], r: r * k, a0: down ? Math.PI : 0, a1: down ? 2 * Math.PI : Math.PI }; }).concat([L(X[0], X[1], { dash: true })]);
  };
  SH.gannbox = function (d, X) {
    var x0 = Math.min(X[0].x, X[1].x), x1 = Math.max(X[0].x, X[1].x), y0 = Math.min(X[0].y, X[1].y), y1 = Math.max(X[0].y, X[1].y), out = [{ k: 'rect', x: x0, y: y0, w: x1 - x0, h: y1 - y0, fill: true }];
    [0.25, 0.382, 0.5, 0.618, 0.75].forEach(function (k) {
      out.push(L({ x: x0 + (x1 - x0) * k, y: y0 }, { x: x0 + (x1 - x0) * k, y: y1 }, { dash: true }));
      out.push(L({ x: x0, y: y0 + (y1 - y0) * k }, { x: x1, y: y0 + (y1 - y0) * k }, { dash: true }));
    });
    return out.concat([L(X[0], X[1]), L({ x: X[0].x, y: X[1].y }, { x: X[1].x, y: X[0].y })]);
  };
  SH.gannfan = function (d, X, e) {
    var dx = X[1].x - X[0].x, dy = X[1].y - X[0].y, out = [];
    [[1, 8], [1, 4], [1, 3], [1, 2], [1, 1], [2, 1], [3, 1], [4, 1], [8, 1]].forEach(function (r) {
      var q = { x: X[0].x + dx * r[0] / Math.max(r[0], r[1]), y: X[0].y + dy * r[1] / Math.max(r[0], r[1]) };
      out.push(L(X[0], extend(X[0], q, e.w, e.h))); out.push(T(q.x + 4, q.y, r[0] + '/' + r[1], { base: 'middle' }));
    });
    return out;
  };
  SH.xabcd = function (d, X) {
    var p = d.pts.map(function (q) { return q.p; });
    return [poly([X[0], X[1], X[2]], { closed: true, fill: true, stroke: false }), poly([X[2], X[3], X[4]], { closed: true, fill: true, stroke: false }), poly(X),
      L(X[0], X[2], { dash: true }), L(X[2], X[4], { dash: true })].concat(labels(X, ['X', 'A', 'B', 'C', 'D'])).concat([
      T(mid(X[0], X[2]).x, mid(X[0], X[2]).y, ratio(p[2] - p[1], p[1] - p[0]), { align: 'center' }),
      T(mid(X[1], X[3]).x, mid(X[1], X[3]).y, ratio(p[3] - p[2], p[2] - p[1]), { align: 'center' }),
      T(mid(X[2], X[4]).x, mid(X[2], X[4]).y, ratio(p[4] - p[3], p[3] - p[2]), { align: 'center' }),
      T(mid(X[0], X[4]).x, mid(X[0], X[4]).y, ratio(p[4] - p[1], p[1] - p[0]), { align: 'center' })]);
  };
  SH.abcd = function (d, X) {
    var p = d.pts.map(function (q) { return q.p; });
    return [poly(X), L(X[0], X[2], { dash: true }), L(X[1], X[3], { dash: true })].concat(labels(X, ['A', 'B', 'C', 'D'])).concat([
      T(mid(X[0], X[2]).x, mid(X[0], X[2]).y, ratio(p[2] - p[1], p[1] - p[0]), { align: 'center' }), T(mid(X[1], X[3]).x, mid(X[1], X[3]).y, ratio(p[3] - p[2], p[2] - p[1]), { align: 'center' })]);
  };
  SH.headshoulders = function (d, X, e) { return [poly(X), L(extend(X[4], X[2], e.w, e.h), extend(X[2], X[4], e.w, e.h), { dash: true })].concat(labels(X, ['', 'Left shoulder', '', 'Head', '', 'Right shoulder', ''])); };
  SH.trianglepat = function (d, X, e) { return [poly(X), L(X[0], extend(X[0], X[2], e.w, e.h), { dash: true }), L(X[1], extend(X[1], X[3], e.w, e.h), { dash: true })].concat(labels(X, ['A', 'B', 'C', 'D'])); };
  SH.threedrives = function (d, X) { return [poly(X)].concat(labels(X, ['', 'Drive 1', '', 'Drive 2', '', 'Drive 3', ''])); };
  SH.elliott = function (d, X) { return [poly(X)].concat(labels(X, ['(0)', '(1)', '(2)', '(3)', '(4)', '(5)'])); };
  SH.elliottabc = function (d, X) { return [poly(X)].concat(labels(X, ['(0)', '(A)', '(B)', '(C)'])); };
  function position(d, X, e, long) {
    var en = d.pts[0].p, tg = d.pts[1].p, sl = d.pts[2].p, x0 = X[0].x, x1 = Math.max(X[1].x, X[0].x + 60), yE = X[0].y, yT = X[1].y, yS = X[2].y;
    var rr = Math.abs(en - sl) ? Math.abs(tg - en) / Math.abs(en - sl) : 0;
    return [{ k: 'rect', x: x0, y: Math.min(yE, yT), w: x1 - x0, h: Math.abs(yT - yE), fill: true, color: '#38D39F' },
      { k: 'rect', x: x0, y: Math.min(yE, yS), w: x1 - x0, h: Math.abs(yS - yE), fill: true, color: '#FF6B5E' },
      L({ x: x0, y: yE }, { x: x1, y: yE }),
      T(x0 + 4, yT + (yT < yE ? -4 : 14), 'Target ' + e.fmt(tg) + ' (' + pct(tg - en, en) + ')'),
      T(x0 + 4, yS + (yS < yE ? -4 : 14), 'Stop ' + e.fmt(sl) + ' (' + pct(sl - en, en) + ')'),
      T(x0 + 4, yE - 4, (long ? 'Long' : 'Short') + ' at ' + e.fmt(en) + ', Risk/reward ' + String(+rr.toFixed(2)), { bg: true })];
  }
  SH.longpos = function (d, X, e) { return position(d, X, e, true); };
  SH.shortpos = function (d, X, e) { return position(d, X, e, false); };
  SH.daterange = function (d, X, e) {
    var dt = d.pts[1].t - d.pts[0].t, bars = Math.round(Math.abs(dt) / (e.tfSec || 60));
    return [L({ x: X[0].x, y: X[0].y }, { x: X[1].x, y: X[0].y }), L({ x: X[0].x, y: X[0].y - 12 }, { x: X[0].x, y: X[0].y + 12 }), L({ x: X[1].x, y: X[0].y - 12 }, { x: X[1].x, y: X[0].y + 12 }),
      T(mid(X[0], X[1]).x, X[0].y - 6, bars + ' bars, ' + span(dt), { align: 'center', bg: true })];
  };
  SH.pricerange = function (d, X, e) {
    var ch = d.pts[1].p - d.pts[0].p;
    return [L({ x: X[0].x, y: X[0].y }, { x: X[0].x, y: X[1].y }), L({ x: X[0].x - 12, y: X[0].y }, { x: X[0].x + 12, y: X[0].y }), L({ x: X[0].x - 12, y: X[1].y }, { x: X[0].x + 12, y: X[1].y }),
      T(X[0].x + 8, X[1].y, e.fmt(ch) + ' (' + pct(ch, d.pts[0].p) + ')', { bg: true, base: 'middle' })];
  };
  SH.datepricerange = function (d, X, e) {
    var ch = d.pts[1].p - d.pts[0].p, dt = d.pts[1].t - d.pts[0].t, x0 = Math.min(X[0].x, X[1].x), y0 = Math.min(X[0].y, X[1].y);
    return [{ k: 'rect', x: x0, y: y0, w: Math.abs(X[1].x - X[0].x), h: Math.abs(X[1].y - X[0].y), fill: true },
      T(mid(X[0], X[1]).x, y0 - 4, e.fmt(ch) + ' (' + pct(ch, d.pts[0].p) + '), ' + Math.round(Math.abs(dt) / (e.tfSec || 60)) + ' bars, ' + span(dt), { align: 'center', bg: true })];
  };
  SH.avwap = function (d, X, e) {
    var pv = 0, v = 0, pts = [];
    (e.bars || []).forEach(function (b) {
      if (b.time < d.pts[0].t) return;
      var vol = b.volume || 1;
      pv += (b.high + b.low + b.close) / 3 * vol; v += vol;
      var q = e.xy({ t: b.time, p: pv / v }); if (q) pts.push(q);
    });
    return pts.length ? [poly(pts), T(X[0].x, X[0].y + 14, 'VWAP', { align: 'center', base: 'top' })] : [{ k: 'circle', c: X[0], r: 4, fill: true }];
  };
  SH.volprofile = function (d, X, e) {
    var t0 = Math.min(d.pts[0].t, d.pts[1].t), t1 = Math.max(d.pts[0].t, d.pts[1].t), bs = (e.bars || []).filter(function (b) { return b.time >= t0 && b.time <= t1; });
    var x0 = Math.min(X[0].x, X[1].x), x1 = Math.max(X[0].x, X[1].x), out = [L({ x: x0, y: 0 }, { x: x0, y: e.h }, { dash: true }), L({ x: x1, y: 0 }, { x: x1, y: e.h }, { dash: true })];
    if (!bs.length) return out;
    var lo = Math.min.apply(null, bs.map(function (b) { return b.low; })), hi = Math.max.apply(null, bs.map(function (b) { return b.high; })), rows = 24, step = (hi - lo) / rows || 1, vol = [], k;
    for (k = 0; k < rows; k++) vol.push(0);
    bs.forEach(function (b) { vol[Math.min(rows - 1, Math.max(0, Math.floor((b.close - lo) / step)))] += b.volume || 0; });
    var mx = Math.max.apply(null, vol) || 1, poc = vol.indexOf(mx);
    for (k = 0; k < rows; k++) {
      var top = e.xy({ t: t0, p: lo + step * (k + 1) }), bot = e.xy({ t: t0, p: lo + step * k });
      if (top && bot && vol[k]) out.push({ k: 'rect', x: x0, y: top.y, w: (x1 - x0) * 0.6 * vol[k] / mx, h: Math.max(1, bot.y - top.y - 1), fill: true, fillAlpha: k === poc ? 0.55 : 0.3, stroke: false });
    }
    var pq = e.xy({ t: t0, p: lo + step * (poc + 0.5) });
    if (pq) out.push(L({ x: x0, y: pq.y }, { x: x1, y: pq.y }, { color: '#FF6B5E' }));
    return out;
  };
  SH.rect = function (d, X) { return [{ k: 'rect', x: Math.min(X[0].x, X[1].x), y: Math.min(X[0].y, X[1].y), w: Math.abs(X[1].x - X[0].x), h: Math.abs(X[1].y - X[0].y), fill: d.fill !== false }]; };
  SH.circle = function (d, X) { return [{ k: 'circle', c: X[0], r: dist(X[0], X[1]), fill: d.fill !== false }]; };
  SH.ellipse = function (d, X) { return [{ k: 'ellipse', c: mid(X[0], X[1]), rx: Math.abs(X[1].x - X[0].x) / 2, ry: Math.abs(X[1].y - X[0].y) / 2, fill: d.fill !== false }]; };
  SH.triangle = function (d, X) { return [poly(X, { closed: true, fill: d.fill !== false })]; };
  SH.arrow = function (d, X) {
    var ang = Math.atan2(X[1].y - X[0].y, X[1].x - X[0].x), hd = 12, a1 = ang + Math.PI * 0.85, a2 = ang - Math.PI * 0.85;
    return [L(X[0], X[1]), L(X[1], { x: X[1].x + hd * Math.cos(a1), y: X[1].y + hd * Math.sin(a1) }), L(X[1], { x: X[1].x + hd * Math.cos(a2), y: X[1].y + hd * Math.sin(a2) })];
  };
  SH.arc = function (d, X) {
    var cc = circum(X[0], X[1], X[2]);
    if (!cc) return [L(X[0], X[2])];
    var a0 = Math.atan2(X[0].y - cc.c.y, X[0].x - cc.c.x), am = Math.atan2(X[1].y - cc.c.y, X[1].x - cc.c.x), a1 = Math.atan2(X[2].y - cc.c.y, X[2].x - cc.c.x);
    var norm = function (a) { while (a < 0) a += 2 * Math.PI; return a % (2 * Math.PI); };
    var ccw = norm(am - a0) > norm(a1 - a0);   // the way from start to end that passes the middle point
    return [{ k: 'arc', c: cc.c, r: cc.r, a0: a0, a1: a1, ccw: ccw }];
  };
  SH.curve = function (d, X) { return [{ k: 'curve', a: X[0], ctrl: X[1], b: X[2] }]; };
  SH.text = function (d, X) { return [T(X[0].x, X[0].y, d.text || 'Text', { base: 'middle', size: 13 })]; };
  SH.note = function (d, X) { return [T(X[0].x, X[0].y, d.text || 'Note', { base: 'middle', bg: true })]; };
  SH.pricelabel = function (d, X, e) { return [T(X[0].x + 6, X[0].y, d.text || e.fmt(d.pts[0].p), { base: 'middle', bg: true }), { k: 'circle', c: X[0], r: 3, fill: true }]; };
  SH.callout = function (d, X) { return [L(X[0], X[1]), T(X[1].x, X[1].y, d.text || 'Callout', { base: 'middle', bg: true })]; };
  SH.arrowup = function (d, X) { return [T(X[0].x, X[0].y, '▲', { align: 'center', base: 'top', size: 16 })].concat(d.text ? [T(X[0].x, X[0].y + 20, d.text, { align: 'center', base: 'top' })] : []); };
  SH.arrowdown = function (d, X) { return [T(X[0].x, X[0].y, '▼', { align: 'center', base: 'bottom', size: 16 })].concat(d.text ? [T(X[0].x, X[0].y - 20, d.text, { align: 'center', base: 'bottom' })] : []); };
  SH.flag = function (d, X) { return [T(X[0].x, X[0].y, '⚑', { align: 'left', base: 'bottom', size: 18 })].concat(d.text ? [T(X[0].x + 16, X[0].y - 4, d.text)] : []); };

  /* The shapes of a drawing on screen. A drawing still being placed shows its points so far. */
  function shapes(d, env) {
    d = normalize(d);
    var X = [];
    for (var i = 0; i < d.pts.length; i++) { var q = env.xy(d.pts[i]); if (!q) return []; X.push(q); }
    if (!X.length) return [];
    if (X.length < points(d.type)) return X.length > 1 ? [poly(X, { dash: true })] : [{ k: 'circle', c: X[0], r: 3, fill: true }];
    var f = SH[d.type];
    try { return f ? f(d, X, env) : []; } catch (e) { return []; }
  }
  function sample(s) {   // a curved shape as points, for hit-testing
    var out = [], i, n = 32;
    if (s.k === 'ellipse') for (i = 0; i <= n; i++) out.push({ x: s.c.x + s.rx * Math.cos(2 * Math.PI * i / n), y: s.c.y + s.ry * Math.sin(2 * Math.PI * i / n) });
    if (s.k === 'arc') { var a0 = s.a0, a1 = s.a1; if (s.ccw) { while (a1 > a0) a1 -= 2 * Math.PI; } else { while (a1 < a0) a1 += 2 * Math.PI; } for (i = 0; i <= n; i++) { var a = a0 + (a1 - a0) * i / n; out.push({ x: s.c.x + s.r * Math.cos(a), y: s.c.y + s.r * Math.sin(a) }); } }
    if (s.k === 'curve') for (i = 0; i <= n; i++) { var u = i / n, v = 1 - u; out.push({ x: v * v * s.a.x + 2 * v * u * s.ctrl.x + u * u * s.b.x, y: v * v * s.a.y + 2 * v * u * s.ctrl.y + u * u * s.b.y }); }
    return out;
  }
  function inPoly(p, pts) {
    var c = false;
    for (var i = 0, j = pts.length - 1; i < pts.length; j = i++) if ((pts[i].y > p.y) !== (pts[j].y > p.y) && p.x < (pts[j].x - pts[i].x) * (p.y - pts[i].y) / ((pts[j].y - pts[i].y) || 1e-9) + pts[i].x) c = !c;
    return c;
  }
  function nearPath(p, pts, closed) {
    for (var i = 1; i < pts.length; i++) if (distSeg(p, pts[i - 1], pts[i]) < TOL) return true;
    return closed && pts.length > 2 && distSeg(p, pts[pts.length - 1], pts[0]) < TOL;
  }
  function hitShape(s, p) {
    switch (s.k) {
      case 'line': return distSeg(p, s.a, s.b) < TOL;
      case 'poly': return (s.stroke !== false && nearPath(p, s.pts, s.closed)) || (s.closed && s.fill && inPoly(p, s.pts));
      case 'rect': var R = [{ x: s.x, y: s.y }, { x: s.x + s.w, y: s.y }, { x: s.x + s.w, y: s.y + s.h }, { x: s.x, y: s.y + s.h }];
        return (s.fill && p.x >= s.x && p.x <= s.x + s.w && p.y >= s.y && p.y <= s.y + s.h) || (s.stroke !== false && nearPath(p, R, true));
      case 'circle': var dc = dist(p, s.c); return Math.abs(dc - s.r) < TOL || (s.fill && dc < s.r);
      case 'ellipse': case 'arc': case 'curve': return nearPath(p, sample(s), false) || (s.k === 'ellipse' && s.fill && Math.pow((p.x - s.c.x) / (s.rx || 1), 2) + Math.pow((p.y - s.c.y) / (s.ry || 1), 2) <= 1);
      case 'text': var tw = String(s.s).length * 7 + 8, x0 = s.align === 'center' ? s.x - tw / 2 : s.align === 'right' ? s.x - tw : s.x;
        var y0 = s.base === 'top' ? s.y : s.base === 'middle' ? s.y - 9 : s.y - 18;
        return p.x >= x0 - 4 && p.x <= x0 + tw + 4 && p.y >= y0 - 4 && p.y <= y0 + 22;
    }
    return false;
  }
  /* hit(d, point, env) or, as before, hit(d, point, xy, width, height) */
  function hit(d, p, a3, a4, a5) {
    if (d.hidden) return false;
    var sh = shapes(d, envOf(a3, a4, a5));
    for (var i = 0; i < sh.length; i++) if (hitShape(sh[i], p)) return true;
    return false;
  }
  function hitHandle(d, p, a3) {
    var env = envOf(a3), pts = normalize(d).pts;
    for (var i = 0; i < pts.length; i++) { var q = env.xy(pts[i]); if (q && dist(q, p) < HANDLE) return 'p' + i; }
    return null;
  }
  function fibLevels(a, b) { return FIB.map(function (r) { return { r: r, p: b.p - (b.p - a.p) * r }; }); }

  function paint(ctx, s, d, sel, pending) {
    var col = s.color || d.color || COLORS[0];
    ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = (d.width || 1.5) + (sel ? 1 : 0);
    ctx.setLineDash(pending || s.dash ? [6, 4] : d.style === 'dashed' ? [6, 4] : d.style === 'dotted' ? [2, 3] : []);
    var fillIt = function () { if (!s.fill) return; ctx.save(); ctx.globalAlpha = s.fillAlpha || (d.fillOpacity != null ? d.fillOpacity : 0.15); ctx.fill(); ctx.restore(); };
    ctx.beginPath();
    switch (s.k) {
      case 'line': ctx.moveTo(s.a.x, s.a.y); ctx.lineTo(s.b.x, s.b.y); ctx.stroke(); break;
      case 'poly': s.pts.forEach(function (q, i) { if (i) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y); }); if (s.closed) ctx.closePath(); fillIt(); if (s.stroke !== false) ctx.stroke(); break;
      case 'rect': if (s.fill) { ctx.save(); ctx.globalAlpha = s.fillAlpha || (d.fillOpacity != null ? d.fillOpacity : 0.15); ctx.fillRect(s.x, s.y, s.w, s.h); ctx.restore(); } if (s.stroke !== false) ctx.strokeRect(s.x, s.y, s.w, s.h); break;
      case 'circle': ctx.arc(s.c.x, s.c.y, Math.max(0, s.r), 0, 2 * Math.PI); fillIt(); ctx.stroke(); break;
      case 'ellipse': ctx.ellipse(s.c.x, s.c.y, Math.max(0, s.rx), Math.max(0, s.ry), 0, 0, 2 * Math.PI); fillIt(); ctx.stroke(); break;
      case 'arc': ctx.arc(s.c.x, s.c.y, Math.max(0, s.r), s.a0, s.a1, !!s.ccw); ctx.stroke(); break;
      case 'curve': ctx.moveTo(s.a.x, s.a.y); ctx.quadraticCurveTo(s.ctrl.x, s.ctrl.y, s.b.x, s.b.y); ctx.stroke(); break;
      case 'text':
        ctx.font = (s.bold ? 'bold ' : '') + (s.size || 11) + 'px system-ui, sans-serif'; ctx.textAlign = s.align || 'left'; ctx.textBaseline = s.base || 'bottom';
        if (s.bg) {
          var tw = ctx.measureText(String(s.s)).width, bx = s.align === 'center' ? s.x - tw / 2 - 4 : s.align === 'right' ? s.x - tw - 4 : s.x - 4, hh = (s.size || 11) + 6;
          var by = s.base === 'top' ? s.y - 3 : s.base === 'middle' ? s.y - hh / 2 : s.y - hh + 3;
          ctx.save(); ctx.globalAlpha = 0.9; ctx.fillRect(bx, by, tw + 8, hh); ctx.restore(); ctx.fillStyle = '#0F1719';
        }
        ctx.fillText(String(s.s), s.x, s.y); break;
    }
  }
  /* time <-> bar position: whole numbers are bars, fractions are inside a bar, and positions past the ends extrapolate */
  function timeToLogical(times, tf, t) {
    var n = times.length;
    if (!n) return null;
    if (t < times[0]) return (t - times[0]) / tf;
    var lo = 0, hi = n - 1;
    while (lo < hi) { var mid = (lo + hi + 1) >> 1; if (times[mid] <= t) lo = mid; else hi = mid - 1; }
    var frac = (t - times[lo]) / tf;
    return lo + (lo < n - 1 ? Math.min(frac, 1) : frac);
  }
  function logicalToTime(times, tf, l) {
    var n = times.length;
    if (!n || l == null) return null;
    if (l < 0) return Math.round(times[0] + l * tf);
    var i = Math.floor(l);
    if (i >= n - 1) return Math.round(times[n - 1] + (l - (n - 1)) * tf);
    return Math.round(times[i] + (l - i) * tf);
  }
  function distSeg(p, a, b) {
    var dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy;
    var u = len2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
    return Math.hypot(p.x - (a.x + u * dx), p.y - (a.y + u * dy));
  }
  function extend(A, B, w, h) {   // where the ray from A through B leaves the pane
    var dx = B.x - A.x, dy = B.y - A.y;
    if (!dx && !dy) return B;
    if (!dx) return { x: A.x, y: dy > 0 ? h : 0 };
    var k = ((dx > 0 ? w : 0) - A.x) / dx;
    return { x: A.x + k * dx, y: A.y + k * dy };
  }
  var GLYPH = { circle: '●', square: '■', diamond: '◆', triangleup: '▲', triangledown: '▼', arrowup: '↑', arrowdown: '↓', cross: '+', xcross: '✕', flag: '⚑' };
  function paintScript(ctx, st, w, h) {
    /* Drawings made by Pine scripts: lines, boxes and labels with their own look; taps never select them. */
    (st.script || []).forEach(function (d) {
      if (d.type === 'ppoly') {   // linefill and polyline: a path through the points, filled and closed when asked
        var P = d.pts.map(function (q) { return st.xy(q); });
        if (P.length < 2 || P.some(function (q) { return !q; })) return;
        ctx.setLineDash(d.dash === 'dashed' ? [6, 4] : d.dash === 'dotted' ? [2, 3] : []);
        ctx.beginPath(); P.forEach(function (q, i) { if (i) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y); });
        if (d.closed || d.fill) ctx.closePath();
        if (d.fill) { ctx.fillStyle = d.fill; ctx.fill(); }
        if (d.color) { ctx.strokeStyle = d.color; ctx.lineWidth = d.width || 1; ctx.stroke(); }
        return;
      }
      var A = st.xy(d.a), B = d.b ? st.xy(d.b) : null;
      if (!A || (d.b && !B)) return;
      ctx.setLineDash(d.dash === 'dashed' ? [6, 4] : d.dash === 'dotted' ? [2, 3] : []);
      if (d.type === 'pline') {
        var P = d.extend === 'left' || d.extend === 'both' ? extend(B, A, w, h) : A, Q = d.extend === 'right' || d.extend === 'both' ? extend(A, B, w, h) : B;
        ctx.strokeStyle = d.color; ctx.lineWidth = d.width || 1;
        ctx.beginPath(); ctx.moveTo(P.x, P.y); ctx.lineTo(Q.x, Q.y); ctx.stroke();
      } else if (d.type === 'pbox') {
        var x0 = d.extend === 'left' || d.extend === 'both' ? 0 : Math.min(A.x, B.x), x1 = d.extend === 'right' || d.extend === 'both' ? w : Math.max(A.x, B.x);
        var y0 = Math.min(A.y, B.y), y1 = Math.max(A.y, B.y);
        if (d.bg) { ctx.fillStyle = d.bg; ctx.fillRect(x0, y0, x1 - x0, y1 - y0); }
        if (d.color && d.width) { ctx.strokeStyle = d.color; ctx.lineWidth = d.width; ctx.strokeRect(x0, y0, x1 - x0, y1 - y0); }
        if (d.text) { ctx.fillStyle = d.textColor || '#FFFFFF'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(d.text, (x0 + x1) / 2, (y0 + y1) / 2); }
      } else if (d.type === 'plabel') {
        var g = GLYPH[d.style], lines = String(d.text || '').split('\n'), tw = 6;
        lines.forEach(function (s) { tw = Math.max(tw, ctx.measureText(s).width); });
        var bw = tw + 10, bh = lines.length * 13 + 6, plain = !!g || d.style === 'none' || d.style === 'text_outline';
        var bx = d.style === 'label_left' ? A.x + 6 : d.style === 'label_right' ? A.x - bw - 6 : A.x - bw / 2;
        var by = d.style === 'label_up' || g ? A.y + 6 : d.style === 'label_down' || !d.style ? A.y - bh - 6 : A.y - bh / 2;
        ctx.textAlign = 'center'; ctx.textBaseline = 'top';
        if (g) { ctx.fillStyle = d.color || '#2962FF'; ctx.fillText(g, A.x, A.y - 7); }
        else if (!plain && d.color) { ctx.fillStyle = d.color; ctx.fillRect(bx, by, bw, bh); }
        if (d.text) { ctx.fillStyle = d.textColor || '#FFFFFF'; lines.forEach(function (s, i) { ctx.fillText(s, bx + bw / 2, by + 3 + i * 13); }); }
      }
    });
  }
  function render(ctx, st, w, h) {
    var env = { xy: st.xy, w: w, h: h, fmt: st.fmt || String, bars: st.bars || [], tfSec: st.tfSec || 60 };
    ctx.save();
    ctx.font = '11px system-ui, sans-serif';
    st.list.concat(st.pending ? [st.pending] : []).forEach(function (d0) {
      if (d0.hidden) return;
      var d = normalize(d0), sel = d.id != null && d.id === st.sel, pend = d0 === st.pending;
      shapes(d, env).forEach(function (s) { paint(ctx, s, d, sel, pend); });
      if (sel || pend) d.pts.forEach(function (pt) {
        var P = st.xy(pt);
        if (!P) return;
        ctx.beginPath(); ctx.setLineDash([]); ctx.fillStyle = '#ffffff'; ctx.strokeStyle = d.color || COLORS[0]; ctx.lineWidth = 1.5;
        ctx.arc(P.x, P.y, 6, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
      });
    });
    paintScript(ctx, st, w, h);
    ctx.setLineDash([]);
    ctx.restore();
  }
  function primitive(getState) {
    var request = null;
    var view = {
      zOrder: function () { return 'top'; },
      renderer: function () {
        return { draw: function (target) {
          target.useMediaCoordinateSpace(function (scope) {
            try { render(scope.context, getState(), scope.mediaSize.width, scope.mediaSize.height); } catch (e) { /* a bad drawing must never stop the chart painting */ }
          });
        } };
      }
    };
    return { attached: function (p) { request = p.requestUpdate; }, detached: function () { request = null; },
      updateAllViews: function () {}, paneViews: function () { return [view]; }, update: function () { if (request) request(); } };
  }

  return { TOOLS: TOOLS, GROUPS: GROUPS, COLORS: COLORS, FIB: FIB, points: points, tool: tool, normalize: normalize, paneAt: paneAt, shapes: shapes, timeToLogical: timeToLogical,
    logicalToTime: logicalToTime, distSeg: distSeg, extend: extend, fibLevels: fibLevels, hit: hit, hitHandle: hitHandle, render: render, primitive: primitive };
});
