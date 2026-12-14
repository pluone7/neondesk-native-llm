/* ChartDesk chart settings (TradingView's settings dialog): the schema, cleaning, and the Lightweight Charts options they
   produce. The defaults reproduce the chart as it looked before the settings existed. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CHARTCFG = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var PALETTE = ['#26A69A', '#EF5350', '#2962FF', '#F2A93B', '#9C27B0', '#00BCD4', '#FFEB3B', '#FF9800',
    '#4CAF50', '#E91E63', '#795548', '#607D8B', '#FFFFFF', '#B2B5BE', '#2A2E39', '#131722'];
  /* [key, label, type, default, choices or min, max] */
  var SCHEMA = [
    ['Symbol', [
      ['upBody', 'Up candle body', 'color', '#26A69A'], ['downBody', 'Down candle body', 'color', '#EF5350'],
      ['upBorder', 'Up candle border', 'color', '#26A69A'], ['downBorder', 'Down candle border', 'color', '#EF5350'],
      ['upWick', 'Up candle wick', 'color', '#26A69A'], ['downWick', 'Down candle wick', 'color', '#EF5350'],
      ['prevClose', 'Colour bars by the previous close', 'bool', false],
      ['precision', 'Price precision', 'select', 'auto', ['auto', '0', '1', '2', '3', '4']],
      ['bodyOn', 'Body', 'bool', true], ['bordersOn', 'Borders', 'bool', true], ['wickOn', 'Wick', 'bool', true],
      ['timezone', 'Timezone', 'select', 'Exchange (IST)', ['Exchange (IST)', 'UTC', 'Phone time']]
    ]],
    ['Status line', [
      ['legend', 'Show the status line', 'bool', true], ['lgOhlc', 'Open, high, low, close', 'bool', true],
      ['lgChange', 'Change', 'bool', true], ['lgVolume', 'Volume', 'bool', true], ['lgInd', 'Indicator names and values', 'bool', true],
      ['lgArgs', 'Indicator arguments', 'bool', true], ['lgSymbol', 'Symbol title', 'bool', false],
      ['lgTitle', 'Title shows', 'select', 'Ticker', ['Ticker', 'Description', 'Ticker and description']], ['lgBg', 'Background', 'bool', false]
    ]],
    ['Scales', [
      ['scaleMode', 'Scale', 'select', 'Regular', ['Regular', 'Log', 'Percent', 'Indexed to 100']], ['invert', 'Invert the scale', 'bool', false],
      ['lockRatio', 'Lock price to bar ratio', 'bool', false], ['ratio', 'Price to bar ratio', 'num', 1, 0.0001, 1e9],
      ['priceOnly', 'Scale price chart only', 'bool', false], ['plusBtn', 'Plus button on the price scale', 'bool', true],
      ['side', 'Scale on the', 'select', 'Right', ['Right', 'Left']],
      ['lastLabel', 'Last price label', 'bool', true], ['lastLine', 'Last price line', 'bool', true],
      ['prevLine', 'Previous close line', 'bool', false], ['hlLines', 'Today’s high and low lines', 'bool', false],
      ['baLines', 'Bid and offer lines', 'bool', false], ['countdown', 'Countdown to the bar’s close', 'bool', false],
      ['clock', 'Time format', 'select', '24-hour', ['24-hour', '12-hour']], ['weekday', 'Day of the week on time labels', 'bool', false],
      ['symLabel', 'Symbol name label', 'bool', false], ['indLabels', 'Indicator value labels', 'bool', true],
      ['dateFmt', 'Date format', 'select', 'DD MMM YY', ['DD MMM YY', 'MMM DD, YY', 'YYYY-MM-DD', 'DD-MM-YYYY']]
    ]],
    ['Canvas', [
      ['bgType', 'Background', 'select', 'Solid', ['Solid', 'Gradient']], ['bg', 'Background colour', 'color', '#131722'],
      ['bg2', 'Gradient bottom colour', 'color', '#131722'],
      ['vGrid', 'Vertical grid lines', 'bool', true], ['hGrid', 'Horizontal grid lines', 'bool', true], ['gridColor', 'Grid colour', 'color', '#2A2E39'],
      ['crossMode', 'Crosshair', 'select', 'Normal', ['Normal', 'Magnet']], ['crossColor', 'Crosshair colour', 'color', '#758696'],
      ['crossStyle', 'Crosshair line', 'select', 'Dashed', ['Solid', 'Dotted', 'Dashed']], ['crossWidth', 'Crosshair width', 'int', 1, 1, 4], ['paneButtons', 'Pane buttons', 'select', 'Always visible', ['Always visible', 'Hidden']],
      ['sepColor', 'Pane separators', 'color', '#FFFFFF'], ['scaleText', 'Scale text', 'color', '#787B86'], ['scaleLines', 'Scale lines', 'color', '#2A2E39'],
      ['watermark', 'Symbol watermark', 'bool', false], ['textSize', 'Text size', 'int', 11, 8, 16],
      ['topMargin', 'Top margin (%)', 'int', 20, 0, 40], ['bottomMargin', 'Bottom margin (%)', 'int', 10, 0, 40], ['rightBars', 'Right margin (bars)', 'int', 4, 0, 50]
    ]],
    ['Trading', [
      ['posLines', 'Position and order lines', 'bool', true], ['fills', 'Markers at your fills', 'bool', false],
      ['bsButtons', 'B and S buttons', 'bool', true]
    ]],
    ['Alerts', [
      ['alertLines', 'Alert lines on the chart', 'bool', true], ['alertColor', 'Alert line colour', 'color', '#F2A93B']
    ]],
    ['Events', [
      ['sessions', 'Session breaks', 'bool', false]
    ]]
  ];
  var STYLE = { Solid: 0, Dotted: 1, Dashed: 3 };
  var MODE = { Regular: 0, Auto: 0, Log: 1, Percent: 2, 'Indexed to 100': 3 };
  function fields() { return [].concat.apply([], SCHEMA.map(function (g) { return g[1]; })); }
  function defaults() { var o = {}; fields().forEach(function (f) { o[f[0]] = f[3]; }); return o; }
  function isColor(v) { return typeof v === 'string' && (/^#[0-9a-f]{6}$/i.test(v) || /^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(,\s*(0|1|0?\.\d+)\s*)?\)$/i.test(v)); }
  function clean(raw) {
    var o = defaults();
    raw = raw && typeof raw === 'object' ? raw : {};
    fields().forEach(function (f) {
      var k = f[0], v = raw[k];
      if (v === undefined || v === null) return;
      if (f[2] === 'bool') o[k] = v === true || v === 'true' || v === 'yes' || v === 1;
      else if (f[2] === 'int') { var n = Math.round(+v); if (isFinite(n)) o[k] = Math.max(f[4], Math.min(f[5], n)); }
      else if (f[2] === 'num') { var x = parseFloat(v); if (isFinite(x)) o[k] = Math.max(f[4], Math.min(f[5], x)); }
      else if (f[2] === 'select') { if (f[4].indexOf(String(v)) >= 0) o[k] = String(v); }
      else if (f[2] === 'color') { if (isColor(v)) o[k] = v; }
    });
    if (String(o.sepColor).toUpperCase() === '#2A2E39') o.sepColor = '#FFFFFF';
    if (raw.scaleMode === 'Auto') o.scaleMode = 'Regular';   // earlier versions called the regular scale Auto   // the old grey separator, saved by earlier versions, is now white
    return o;
  }
  function rgba(hex, a) {
    var h = String(hex).replace('#', ''), n = parseInt(h.length === 3 ? h.split('').map(function (x) { return x + x; }).join('') : h, 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }
  function chartOptions(c) {
    var line = { color: c.crossColor, labelBackgroundColor: c.crossColor, style: STYLE[c.crossStyle], width: c.crossWidth };
    return {
      layout: { background: c.bgType === 'Gradient' ? { type: 'gradient', topColor: c.bg, bottomColor: c.bg2 } : { type: 'solid', color: c.bg }, fontSize: c.textSize, textColor: c.scaleText, panes: { separatorColor: c.sepColor } },
      grid: { vertLines: { visible: c.vGrid, color: c.gridColor }, horzLines: { visible: c.hGrid, color: c.gridColor } },
      crosshair: { mode: c.crossMode === 'Magnet' ? 1 : 0, vertLine: Object.assign({}, line), horzLine: Object.assign({}, line) },
      timeScale: { rightOffset: c.rightBars, borderColor: c.scaleLines },
      rightPriceScale: { visible: c.side !== 'Left', borderColor: c.scaleLines }, leftPriceScale: { visible: c.side === 'Left', borderColor: c.scaleLines }
    };
  }
  /* Price to bar ratio (TradingView's "Lock price to bar ratio"): the price that one bar's width spans on screen. */
  function barRatio(range, paneH, barSpacing) {
    if (!range || !(paneH > 0) || !(barSpacing > 0)) return null;
    return +((Math.abs(range.to - range.from) / paneH) * barSpacing).toPrecision(6);
  }
  /* The price range a pane shows with the ratio locked, centred on a price. */
  function ratioRange(ratio, paneH, barSpacing, center) {
    var h = ratio * paneH / barSpacing;
    return { from: +(center - h / 2).toFixed(8), to: +(center + h / 2).toFixed(8) };
  }
  function priceScaleOptions(c) { return { mode: MODE[c.scaleMode] || 0, invertScale: !!c.invert, scaleMargins: { top: c.topMargin / 100, bottom: c.bottomMargin / 100 } }; }
  function candleOptions(c) {
    var clear = 'rgba(0,0,0,0)', o = { upColor: c.bodyOn ? c.upBody : clear, downColor: c.bodyOn ? c.downBody : clear, borderVisible: c.bordersOn, borderUpColor: c.upBorder, borderDownColor: c.downBorder,
      wickVisible: c.wickOn, wickUpColor: c.upWick, wickDownColor: c.downWick, lastValueVisible: c.lastLabel, priceLineVisible: c.lastLine, priceScaleId: c.side === 'Left' ? 'left' : 'right' };
    if (c.precision !== 'auto') { var p = +c.precision; o.priceFormat = { type: 'price', precision: p, minMove: +Math.pow(10, -p).toFixed(p) }; }
    return o;
  }
  var DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  /* Chart times are IST written as UTC epoch seconds, so they are read in UTC. */
  /* Chart times hold exchange (IST) time; the timezone setting shows them as UTC or as the phone's own time instead.
     phoneOff: minutes behind UTC, as Date.getTimezoneOffset() gives it (for tests). */
  function shiftTz(sec, c, phoneOff) {
    if (c.timezone === 'UTC') return sec - 19800;
    if (c.timezone === 'Phone time') return sec - 19800 - (phoneOff == null ? new Date().getTimezoneOffset() : phoneOff) * 60;
    return sec;
  }
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  /* The crosshair's time label: the date in the chosen format, then the time. */
  function formatStamp(sec, c, phoneOff) {
    var d = new Date(shiftTz(sec, c, phoneOff) * 1000), dd = ('0' + d.getUTCDate()).slice(-2), mm = ('0' + (d.getUTCMonth() + 1)).slice(-2), yy = String(d.getUTCFullYear());
    var date = c.dateFmt === 'MMM DD, YY' ? MON[d.getUTCMonth()] + ' ' + dd + ', ' + yy.slice(2) : c.dateFmt === 'YYYY-MM-DD' ? yy + '-' + mm + '-' + dd
      : c.dateFmt === 'DD-MM-YYYY' ? dd + '-' + mm + '-' + yy : dd + ' ' + MON[d.getUTCMonth()] + ' ' + yy.slice(2);
    return date + ' ' + formatTime(sec, Object.assign({}, c, { weekday: false }), phoneOff);
  }
  function formatTime(sec, c, phoneOff) {
    var d = new Date(shiftTz(sec, c, phoneOff) * 1000), h = d.getUTCHours(), m = ('0' + d.getUTCMinutes()).slice(-2);
    var t = c.clock === '12-hour' ? (h % 12 || 12) + ':' + m + (h < 12 ? ' am' : ' pm') : ('0' + h).slice(-2) + ':' + m;
    return (c.weekday ? DAYS[d.getUTCDay()] + ' ' : '') + t;
  }

  /* Canvas colours of each theme (TradingView's dark and light charts). A colour still at the other theme's default
     follows the theme; one the user picked is kept. */
  var THEME = {
    dark: { bg: '#131722', bg2: '#131722', gridColor: '#2A2E39', sepColor: '#FFFFFF', scaleText: '#787B86', scaleLines: '#2A2E39' },
    light: { bg: '#FFFFFF', bg2: '#FFFFFF', gridColor: '#F0F3FA', sepColor: '#9598A1', scaleText: '#131722', scaleLines: '#E0E3EB' }
  };
  function themed(c, theme) {
    var to = THEME[theme] || THEME.dark, from = theme === 'light' ? THEME.dark : THEME.light, o = {}, k;
    for (k in c) o[k] = c[k];
    for (k in to) if (typeof o[k] === 'string' && o[k].toUpperCase() === from[k]) o[k] = to[k];
    return o;
  }
  return { PALETTE: PALETTE, SCHEMA: SCHEMA, THEME: THEME, themed: themed, defaults: defaults, clean: clean, rgba: rgba, chartOptions: chartOptions, priceScaleOptions: priceScaleOptions, barRatio: barRatio, ratioRange: ratioRange,
    candleOptions: candleOptions, formatTime: formatTime, formatStamp: formatStamp };
}));
