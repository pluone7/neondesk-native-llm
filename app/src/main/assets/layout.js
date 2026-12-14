/* ChartDesk multi-chart layouts: which layouts exist, what each extra chart shows under the sync settings, and swapping
   a chart with the main one. layout = { kind, sync: { symbol, interval, crosshair, time }, cells: [{ inst, tf }] }.
   cells[0] is chart 2 (Apex signals and its bot); the rest are light charts. A null inst or tf means "as the main chart". */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LAYOUT = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var KINDS = [
    { key: '1', name: 'One chart', extra: 0 }, { key: '2', name: 'Two, stacked', extra: 1 }, { key: '2h', name: 'Two, side by side', extra: 1 },
    { key: '3', name: 'Three: one on top, two below', extra: 2 }, { key: '4', name: 'Four (2 × 2)', extra: 3 }, { key: '6', name: 'Six (2 × 3)', extra: 5 }
  ];
  var TFS = [1, 3, 5, 10, 15, 30, 60];
  function extra(kind) { for (var i = 0; i < KINDS.length; i++) if (KINDS[i].key === kind) return KINDS[i].extra; return 0; }
  function cleanCell(c) {
    c = c && typeof c === 'object' ? c : {};
    var inst = c.inst && typeof c.inst === 'object' && c.inst.token ? c.inst : null;
    return { inst: inst, tf: TFS.indexOf(c.tf) >= 0 ? c.tf : null };
  }
  function clean(raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    var s = raw.sync && typeof raw.sync === 'object' ? raw.sync : {};
    return {
      kind: extra(raw.kind) || raw.kind === '1' ? String(raw.kind) : '1',
      sync: { symbol: s.symbol === true, interval: s.interval === true, crosshair: s.crosshair !== false, time: s.time === true },
      cells: Array.isArray(raw.cells) ? raw.cells.map(cleanCell) : []
    };
  }
  function keyOf(i) { return i ? i.exch + ':' + i.token : ''; }
  /* What extra chart i shows: its own symbol and interval, or the main chart's where synced or unset. */
  function view(lay, i, mainInst, mainTf) {
    var c = lay.cells[i] || { inst: null, tf: null };
    return { inst: lay.sync.symbol || !c.inst ? mainInst : c.inst, tf: lay.sync.interval || !c.tf ? mainTf : c.tf };
  }
  /* Extra chart i becomes the main chart; the main chart takes its place. Returns a new layout. */
  function swap(lay, i, mainInst, mainTf) {
    var out = clean(JSON.parse(JSON.stringify(lay))), v = view(lay, i, mainInst, mainTf);
    while (out.cells.length <= i) out.cells.push({ inst: null, tf: null });
    out.cells[i] = { inst: mainInst, tf: TFS.indexOf(mainTf) >= 0 ? mainTf : null };
    return { layout: out, main: v };
  }
  /* Gives every extra chart of the layout a symbol: empty ones take the next default not already on screen. */
  function fill(lay, mainInst, defaults) {
    var out = clean(JSON.parse(JSON.stringify(lay))), n = extra(out.kind), used = {};
    while (out.cells.length < n) out.cells.push({ inst: null, tf: null });
    used[keyOf(mainInst)] = 1;
    out.cells.forEach(function (c) { if (c.inst) used[keyOf(c.inst)] = 1; });
    out.cells.forEach(function (c, i) {
      if (c.inst || i >= n) return;
      var d = (defaults || []).filter(function (x) { return x && !used[keyOf(x)]; })[0];
      if (d) { c.inst = d; used[keyOf(d)] = 1; }
    });
    return out;
  }

  /* Saved layouts: a named copy of the chart setup (indicators, panes, chart settings, chart type, multi-chart layout,
     the Apex settings) and the chart shown with its interval. Login, watchlist, alerts and trades are never part of one. */
  var SAVE_KEYS = ['cd_studies', 'cd_pinechart', 'cd_ind', 'cd_panes', 'cd_panepins', 'cd_chartcfg', 'cd_ctype', 'cd_layout', 'cd_vst', 'cd_chart2'];
  function snapshot(get, chart) {
    var keys = {};
    SAVE_KEYS.forEach(function (k) { var v = get(k); if (v != null) keys[k] = v; });
    return { keys: keys, chart: chart && chart.inst ? { inst: chart.inst, tf: chart.tf || null } : null };
  }
  function restore(snap, store) {
    var keys = (snap && snap.keys) || {};
    SAVE_KEYS.forEach(function (k) { if (Object.prototype.hasOwnProperty.call(keys, k)) store.setItem(k, keys[k]); else store.removeItem(k); });
  }
  function savedAdd(list, name, snap, now) {
    var n = String(name || '').trim().slice(0, 40);
    if (!n) return list;
    var rest = (list || []).filter(function (x) { return x.name.toLowerCase() !== n.toLowerCase(); });
    return [{ name: n, saved: now, snap: snap }].concat(rest).slice(0, 20);
  }
  return { SAVE_KEYS: SAVE_KEYS, snapshot: snapshot, restore: restore, savedAdd: savedAdd, KINDS: KINDS, TFS: TFS, extra: extra, clean: clean, view: view, swap: swap, fill: fill };
}));
