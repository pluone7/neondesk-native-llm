/* ChartDesk indicator settings, TradingView's Style and Visibility tabs: what a script draws (rows), the user's
   overrides on top (plot, hline, fill), the general switches, and on which intervals the indicator shows. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.INDSTYLE = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var TYPES = [['line', 'Line'], ['linebr', 'Line with breaks'], ['stepline', 'Step line'], ['histogram', 'Histogram'], ['columns', 'Columns'],
    ['circles', 'Circles'], ['cross', 'Cross'], ['area', 'Area'], ['areabr', 'Area with breaks']];
  var LINE_STYLES = ['solid', 'dashed', 'dotted'];
  function isType(t) { for (var i = 0; i < TYPES.length; i++) if (TYPES[i][0] === t) return true; return false; }
  function isColor(c) { return typeof c === 'string' && (/^#([0-9a-f]{6}|[0-9a-f]{8})$/i.test(c) || /^rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*(,\s*[\d.]+\s*)?\)$/i.test(c)); }
  function first(list) { for (var i = 0; i < (list || []).length; i++) if (list[i]) return list[i]; return null; }
  function rows(out) {
    return {
      plots: (out.plots || []).map(function (p) { return { id: p.id, title: p.title, color: first(p.colors) || '#2962FF', width: p.linewidth || 1, type: p.style || 'line' }; }),
      hlines: (out.hlines || []).map(function (h) { return { id: h.id, title: h.title, price: h.price, color: h.color, style: h.style || 'solid', width: h.width || 1 }; }),
      fills: (out.fills || []).map(function (f) { return { id: f.id, title: f.title, color: first(f.colors) || '#2196F333' }; })
    };
  }
  function pick(src, keep) { var o = {}; Object.keys(keep).forEach(function (k) { var v = keep[k](src[k]); if (v !== undefined) o[k] = v; }); return o; }
  var SHOW = function (v) { return typeof v === 'boolean' ? v : undefined; }, COL = function (v) { return isColor(v) ? v : undefined; };
  var WIDTH = function (v) { var n = Math.round(+v); return isFinite(n) && v !== null && v !== '' ? Math.max(1, Math.min(4, n)) : undefined; };
  function cleanMap(raw, keep) { var o = {}; if (raw && typeof raw === 'object') Object.keys(raw).forEach(function (k) { if (raw[k] && typeof raw[k] === 'object') { var v = pick(raw[k], keep); if (Object.keys(v).length) o[k] = v; } }); return o; }
  function clean(raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    var prec = raw.precision === 'default' || raw.precision == null ? 'default' : Math.round(+raw.precision);
    return {
      plots: cleanMap(raw.plots, { show: SHOW, color: COL, width: WIDTH, type: function (v) { return isType(v) ? v : undefined; }, scale: function (v) { return v === 'own' || v === 'right' ? v : undefined; } }),
      hlines: cleanMap(raw.hlines, { show: SHOW, color: COL, width: WIDTH, style: function (v) { return LINE_STYLES.indexOf(v) >= 0 ? v : undefined; },
        price: function (v) { var n = +v; return v !== null && v !== '' && isFinite(n) ? n : undefined; } }),
      fills: cleanMap(raw.fills, { show: SHOW, color: COL }),
      precision: prec === 'default' || !(prec >= 0 && prec <= 8) ? 'default' : prec,
      priceLine: raw.priceLine === true, labels: raw.labels !== false, statusValues: raw.statusValues !== false, inputsInStatus: raw.inputsInStatus !== false,
      tables: raw.tables !== false
    };
  }
  /* defScale: 'own' when the script's plot starts on its own price scale (shared by the script's other 'own' plots). */
  function plot(p, st, defScale) {
    var o = (st.plots || {})[p.id] || {};
    return { show: o.show !== false, colors: o.color ? p.colors.map(function () { return o.color; }) : p.colors, width: o.width || p.linewidth || 1, type: o.type || p.style || 'line', scale: o.scale || defScale || 'right' };
  }
  function hline(h, st) {
    var o = (st.hlines || {})[h.id] || {};
    return { show: o.show !== false, price: o.price != null ? o.price : h.price, color: o.color || h.color, style: o.style || h.style || 'solid', width: o.width || h.width || 1, title: h.title };
  }
  function fill(f, st) {
    var o = (st.fills || {})[f.id] || {};
    return { show: o.show !== false, colors: o.color ? f.colors.map(function () { return o.color; }) : f.colors };
  }
  var VIS = { ticks: true, seconds: true, secFrom: 1, secTo: 59, minutes: true, minFrom: 1, minTo: 59, hours: true, hourFrom: 1, hourTo: 24, days: true, dayFrom: 1, dayTo: 366,
    weeks: true, wkFrom: 1, wkTo: 52, months: true, moFrom: 1, moTo: 12 };
  function cleanVis(raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    var o = {}, num = function (v, d, lo, hi) { var n = Math.round(+v); return v == null || !isFinite(n) ? d : Math.max(lo, Math.min(hi, n)); };
    ['ticks', 'seconds', 'minutes', 'hours', 'days', 'weeks', 'months'].forEach(function (k) { o[k] = raw[k] !== false; });
    [['sec', 59], ['min', 59], ['hour', 24], ['day', 366], ['wk', 52], ['mo', 12]].forEach(function (x) {
      o[x[0] + 'From'] = num(raw[x[0] + 'From'], 1, 1, x[1]); o[x[0] + 'To'] = num(raw[x[0] + 'To'], x[1], o[x[0] + 'From'], x[1]);
    });
    return o;
  }
  /* tfMin: the chart's interval in minutes (a fraction for seconds); ticks: the chart counts ticks per candle. */
  function visibleOn(v, tfMin, ticks) {
    if (ticks) return v.ticks;
    var within = function (on, x, from, to) { x = Math.round(x * 1000) / 1000; return on && x >= from && x <= to; };
    if (tfMin < 1) return within(v.seconds, tfMin * 60, v.secFrom, v.secTo);
    if (tfMin < 60) return within(v.minutes, tfMin, v.minFrom, v.minTo);
    if (tfMin < 1440) return within(v.hours, tfMin / 60, v.hourFrom, v.hourTo);
    if (tfMin < 10080) return within(v.days, tfMin / 1440, v.dayFrom, v.dayTo);
    if (tfMin < 43200) return within(v.weeks, tfMin / 10080, v.wkFrom, v.wkTo);
    return within(v.months, tfMin / 43200, v.moFrom, v.moTo);
  }

  return { TYPES: TYPES, LINE_STYLES: LINE_STYLES, VIS: VIS, rows: rows, clean: clean, plot: plot, hline: hline, fill: fill, cleanVis: cleanVis, visibleOn: visibleOn, isColor: isColor };
}));
