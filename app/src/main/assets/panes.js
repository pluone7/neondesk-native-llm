/* ChartDesk pane layout: which pane each chart item sits in, saved once for every chart (like a TradingView layout).
   layout = { panes: [[itemId, ...], ...], collapsed: { itemId: true }, max: itemId | null }
   Items: 'price' (candles and price overlays), 'vol', 'pct' (Apex % pane), 'flow' (order flow), 's<id>' (menu studies).
   A pane is named by its first item for the collapsed and maximized flags. Every operation returns a new layout. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PANES = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  function copy(l) { return { panes: l.panes.map(function (p) { return p.slice(); }), collapsed: Object.assign({}, l.collapsed), max: l.max }; }
  function tidy(l) {   // drops empty panes and flags that no longer name an item
    l.panes = l.panes.filter(function (p) { return p.length; });
    var all = {};
    l.panes.forEach(function (p) { p.forEach(function (id) { all[id] = 1; }); });
    Object.keys(l.collapsed).forEach(function (k) { if (!all[k] || l.collapsed[k] !== true) delete l.collapsed[k]; });
    if (l.max && !all[l.max]) l.max = null;
    return l;
  }
  function index(l, id) { for (var i = 0; i < l.panes.length; i++) if (l.panes[i].indexOf(id) >= 0) return i; return -1; }
  function clean(raw) {
    var l = { panes: [], collapsed: {}, max: null }, seen = {};
    ((raw && Array.isArray(raw.panes)) ? raw.panes : []).forEach(function (p) {
      if (!Array.isArray(p)) return;
      var items = p.filter(function (id) { if (typeof id !== 'string' || !id || seen[id]) return false; seen[id] = 1; return true; });
      if (items.length) l.panes.push(items);
    });
    if (!seen.price) l.panes.unshift(['price']);
    if (raw && raw.collapsed && typeof raw.collapsed === 'object') Object.keys(raw.collapsed).forEach(function (k) { if (raw.collapsed[k] === true) l.collapsed[k] = true; });
    if (raw && typeof raw.max === 'string') l.max = raw.max;
    return tidy(l);
  }
  /* Keeps the layout in step with the items on the chart: gone items leave, new ones go onto price (onPrice) or into
     a new pane at the bottom; the price item is always kept. */
  function sync(layout, active, onPrice) {
    var l = copy(layout), want = {};
    active.forEach(function (id) { want[id] = 1; });
    want.price = 1;
    l.panes = l.panes.map(function (p) { return p.filter(function (id) { return want[id]; }); });
    tidy(l);
    active.forEach(function (id) {
      if (index(l, id) >= 0) return;
      if ((onPrice || []).indexOf(id) >= 0) l.panes[index(l, 'price')].push(id);
      else l.panes.push([id]);
    });
    return tidy(l);
  }
  function swap(layout, id, dir) {
    var l = copy(layout), i = index(l, id), j = i + dir;
    if (i < 0 || j < 0 || j >= l.panes.length) return l;
    var t = l.panes[i]; l.panes[i] = l.panes[j]; l.panes[j] = t;
    return l;
  }
  function moveUp(l, id) { return swap(l, id, -1); }
  function moveDown(l, id) { return swap(l, id, 1); }
  function take(l, id) { var i = index(l, id); if (i >= 0) l.panes[i] = l.panes[i].filter(function (x) { return x !== id; }); return i; }
  function toNewPane(layout, id) {
    var l = copy(layout), i = index(l, id);
    if (i < 0 || l.panes[i].length < 2 || id === 'price') return l;
    take(l, id);
    l.panes.splice(i + 1, 0, [id]);
    return tidy(l);
  }
  function toPane(layout, id, dir) {
    var l = copy(layout), i = index(l, id), j = i + dir;
    if (i < 0 || id === 'price' || j < 0 || j >= l.panes.length) return l;
    l.panes[j].push(id);
    l.panes[i] = l.panes[i].filter(function (x) { return x !== id; });
    return tidy(l);
  }
  function toPrice(layout, id) {
    var l = copy(layout);
    if (id === 'price' || index(l, id) < 0) return l;
    take(l, id);
    l.panes[index(l, 'price')].push(id);
    return tidy(l);
  }
  function mergeAll(layout) {
    var l = copy(layout), p = index(l, 'price'), rest = [];
    l.panes.forEach(function (pane, i) { if (i !== p) rest = rest.concat(pane); });
    l.panes = [l.panes[p]].concat(rest.length ? [rest] : []);
    return tidy(l);
  }
  function remove(layout, paneIdx) {
    var l = copy(layout), pane = l.panes[paneIdx];
    if (!pane || pane.indexOf('price') >= 0) return { layout: l, removed: [] };
    l.panes.splice(paneIdx, 1);
    return { layout: tidy(l), removed: pane.slice() };
  }
  function toggleCollapse(layout, paneIdx) {
    var l = copy(layout), pane = l.panes[paneIdx];
    if (!pane) return l;
    var key = pane[0];
    if (l.collapsed[key]) delete l.collapsed[key]; else l.collapsed[key] = true;
    return l;
  }
  function toggleMax(layout, paneIdx) {
    var l = copy(layout), pane = l.panes[paneIdx];
    if (!pane) return l;
    l.max = l.max === pane[0] ? null : pane[0];
    return l;
  }
  function isCollapsed(l, paneIdx) { var p = l.panes[paneIdx]; return !!(p && p.some(function (id) { return l.collapsed[id]; })); }
  function isMax(l, paneIdx) { var p = l.panes[paneIdx]; return !!(p && l.max && p.indexOf(l.max) >= 0); }

  return { clean: clean, sync: sync, index: index, moveUp: moveUp, moveDown: moveDown, toNewPane: toNewPane, toPane: toPane, toPrice: toPrice,
    mergeAll: mergeAll, remove: remove, toggleCollapse: toggleCollapse, toggleMax: toggleMax, isCollapsed: isCollapsed, isMax: isMax };
}));
