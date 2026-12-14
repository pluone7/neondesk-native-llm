/* ChartDesk built-in indicators: Pine v6 scripts written for ChartDesk from the standard published formulas.
   They run on ChartDesk's own Pine engine, like a user's script, and can be copied into the editor to change. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PINELIB = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var list = [];
  function I(key, name, cat, body) { list.push({ key: key, name: name, cat: cat, code: '//@version=6\n' + body.replace(/^\n/, '') }); }
  function ma(key, name, expr, extra) {
    I(key, name, 'Moving averages', 'indicator("' + name + '", "' + key.toUpperCase() + '", overlay = true)\nlen = input.int(' + (extra || 9) + ', "Length", minval = 1)\nsrc = input.source(close, "Source")\nplot(' + expr + ', "' + key.toUpperCase() + '", color = #2962FF)\n');
  }

  /* ---------- moving averages ---------- */
  ma('sma', 'Simple Moving Average', 'ta.sma(src, len)');
  ma('ema', 'Exponential Moving Average', 'ta.ema(src, len)');
  ma('wma', 'Weighted Moving Average', 'ta.wma(src, len)');
  ma('hma', 'Hull Moving Average', 'ta.hma(src, len)');
  ma('vwma', 'Volume Weighted Moving Average', 'ta.vwma(src, len)', 20);
  ma('smma', 'Smoothed Moving Average', 'ta.rma(src, len)', 7);
  ma('lsma', 'Least Squares Moving Average', 'ta.linreg(src, len, 0)', 25);
  I('alma', 'Arnaud Legoux Moving Average', 'Moving averages', `
indicator("Arnaud Legoux Moving Average", "ALMA", overlay = true)
len = input.int(9, "Window size", minval = 1)
off = input.float(0.85, "Offset")
sig = input.float(6, "Sigma")
plot(ta.alma(close, len, off, sig), "ALMA", color = #2962FF)
`);
  I('dema', 'Double Exponential Moving Average', 'Moving averages', `
indicator("Double Exponential Moving Average", "DEMA", overlay = true)
len = input.int(9, "Length", minval = 1)
src = input.source(close, "Source")
e1 = ta.ema(src, len)
e2 = ta.ema(e1, len)
plot(2 * e1 - e2, "DEMA", color = #43A047)
`);
  I('tema', 'Triple Exponential Moving Average', 'Moving averages', `
indicator("Triple Exponential Moving Average", "TEMA", overlay = true)
len = input.int(9, "Length", minval = 1)
src = input.source(close, "Source")
e1 = ta.ema(src, len)
e2 = ta.ema(e1, len)
e3 = ta.ema(e2, len)
plot(3 * (e1 - e2) + e3, "TEMA", color = #2962FF)
`);
  I('mcginley', 'McGinley Dynamic', 'Moving averages', `
indicator("McGinley Dynamic", overlay = true)
len = input.int(14, "Length", minval = 1)
start = ta.ema(close, len)
var float md = na
md := na(md[1]) ? start : md[1] + (close - md[1]) / (len * math.pow(close / md[1], 4))
plot(md, "McGinley", color = #00BCD4)
`);
  I('macross', 'Moving Average Cross', 'Moving averages', `
indicator("Moving Average Cross", "MA Cross", overlay = true)
fastLen = input.int(9, "Fast length", minval = 1)
slowLen = input.int(21, "Slow length", minval = 1)
fast = ta.sma(close, fastLen)
slow = ta.sma(close, slowLen)
plot(fast, "Fast", color = #43A047)
plot(slow, "Slow", color = #FF5252)
plotshape(ta.crossover(fast, slow), "Cross up", shape.triangleup, location.belowbar, color.green)
plotshape(ta.crossunder(fast, slow), "Cross down", shape.triangledown, location.abovebar, color.red)
`);
  I('ribbon', 'Moving Average Ribbon', 'Moving averages', `
indicator("Moving Average Ribbon", "MA Ribbon", overlay = true)
src = input.source(close, "Source")
plot(ta.ema(src, 20), "MA 20", color = #F6C309)
plot(ta.ema(src, 50), "MA 50", color = #FB9800)
plot(ta.ema(src, 100), "MA 100", color = #FB6500)
plot(ta.ema(src, 200), "MA 200", color = #F60C0C)
`);

  /* ---------- bands and channels ---------- */
  I('bb', 'Bollinger Bands', 'Bands and channels', `
indicator("Bollinger Bands", "BB", overlay = true)
len = input.int(20, "Length", minval = 1)
src = input.source(close, "Source")
mult = input.float(2.0, "StdDev", minval = 0.001)
[basis, upper, lower] = ta.bb(src, len, mult)
plot(basis, "Basis", color = #FF6D00)
p1 = plot(upper, "Upper", color = #2962FF)
p2 = plot(lower, "Lower", color = #2962FF)
fill(p1, p2, color = color.new(#2196F3, 95))
`);
  I('bbpb', 'Bollinger Bands %B', 'Bands and channels', `
indicator("Bollinger Bands %B", "BB %B")
len = input.int(20, "Length", minval = 1)
mult = input.float(2.0, "StdDev")
[basis, upper, lower] = ta.bb(close, len, mult)
plot((close - lower) / (upper - lower), "%B", color = #22AB94)
hline(1, "Upper", color = #787B86, linestyle = hline.style_dashed)
hline(0, "Lower", color = #787B86, linestyle = hline.style_dashed)
`);
  I('bbw', 'Bollinger BandWidth', 'Bands and channels', `
indicator("Bollinger BandWidth", "BBW")
len = input.int(20, "Length", minval = 1)
mult = input.float(2.0, "StdDev")
[basis, upper, lower] = ta.bb(close, len, mult)
plot((upper - lower) / basis, "Bandwidth", color = #2962FF)
`);
  I('kc', 'Keltner Channels', 'Bands and channels', `
indicator("Keltner Channels", "KC", overlay = true)
len = input.int(20, "Length", minval = 1)
mult = input.float(2.0, "Multiplier")
[m, u, l] = ta.kc(close, len, mult)
plot(m, "Basis", color = #2962FF)
p1 = plot(u, "Upper", color = #2962FF)
p2 = plot(l, "Lower", color = #2962FF)
fill(p1, p2, color = color.new(#2196F3, 95))
`);
  I('donchian', 'Donchian Channels', 'Bands and channels', `
indicator("Donchian Channels", "DC", overlay = true)
len = input.int(20, "Length", minval = 1)
hi = ta.highest(len)
lo = ta.lowest(len)
plot(math.avg(hi, lo), "Basis", color = #FF6D00)
p1 = plot(hi, "Upper", color = #2962FF)
p2 = plot(lo, "Lower", color = #2962FF)
fill(p1, p2, color = color.new(#2196F3, 95))
`);
  I('envelope', 'Envelope', 'Bands and channels', `
indicator("Envelope", "Env", overlay = true)
len = input.int(20, "Length", minval = 1)
pct = input.float(10, "Percent")
basis = ta.sma(close, len)
plot(basis, "Basis", color = #FF6D00)
p1 = plot(basis * (1 + pct / 100), "Upper", color = #2962FF)
p2 = plot(basis * (1 - pct / 100), "Lower", color = #2962FF)
fill(p1, p2, color = color.new(#2196F3, 95))
`);
  I('pricechannel', 'Price Channel', 'Bands and channels', `
indicator("Price Channel", "PC", overlay = true)
len = input.int(20, "Length", minval = 1)
plot(ta.highest(high, len), "Highprice", color = #F50057)
plot(ta.lowest(low, len), "Lowprice", color = #F50057)
`);

  /* ---------- oscillators ---------- */
  I('rsi', 'Relative Strength Index', 'Oscillators', `
indicator("Relative Strength Index", "RSI", format = format.price, precision = 2)
len = input.int(14, "RSI Length", minval = 1)
src = input.source(close, "Source")
plot(ta.rsi(src, len), "RSI", color = #7E57C2)
hline(70, "Upper Band", color = #787B86, linestyle = hline.style_dashed)
hline(50, "Middle Band", color = color.new(#787B86, 50))
hline(30, "Lower Band", color = #787B86, linestyle = hline.style_dashed)
`);
  I('stoch', 'Stochastic', 'Oscillators', `
indicator("Stochastic", "Stoch")
periodK = input.int(14, "%K Length", minval = 1)
smoothK = input.int(1, "%K Smoothing", minval = 1)
periodD = input.int(3, "%D Smoothing", minval = 1)
k = ta.sma(ta.stoch(close, high, low, periodK), smoothK)
plot(k, "%K", color = #2962FF)
plot(ta.sma(k, periodD), "%D", color = #FF6D00)
hline(80, "Upper Band", color = #787B86, linestyle = hline.style_dashed)
hline(20, "Lower Band", color = #787B86, linestyle = hline.style_dashed)
`);
  I('stochrsi', 'Stochastic RSI', 'Oscillators', `
indicator("Stochastic RSI", "Stoch RSI")
smoothK = input.int(3, "K", minval = 1)
smoothD = input.int(3, "D", minval = 1)
lenRsi = input.int(14, "RSI Length", minval = 1)
lenStoch = input.int(14, "Stochastic Length", minval = 1)
r = ta.rsi(close, lenRsi)
k = ta.sma(ta.stoch(r, r, r, lenStoch), smoothK)
plot(k, "K", color = #2962FF)
plot(ta.sma(k, smoothD), "D", color = #FF6D00)
hline(80, "Upper Band", color = #787B86, linestyle = hline.style_dashed)
hline(20, "Lower Band", color = #787B86, linestyle = hline.style_dashed)
`);
  I('macd', 'MACD', 'Oscillators', `
indicator("Moving Average Convergence Divergence", "MACD")
fastLen = input.int(12, "Fast Length")
slowLen = input.int(26, "Slow Length")
sigLen = input.int(9, "Signal Smoothing", minval = 1)
src = input.source(close, "Source")
[m, s, h] = ta.macd(src, fastLen, slowLen, sigLen)
plot(h, "Histogram", style = plot.style_columns, color = h >= 0 ? (h > nz(h[1]) ? #26A69A : #B2DFDB) : (h < nz(h[1]) ? #FF5252 : #FFCDD2))
plot(m, "MACD", color = #2962FF)
plot(s, "Signal", color = #FF6D00)
hline(0, "Zero Line", color = color.new(#787B86, 50))
`);
  I('ppo', 'Price Oscillator', 'Oscillators', `
indicator("Price Oscillator", "PPO")
fastLen = input.int(12, "Short Length")
slowLen = input.int(26, "Long Length")
sigLen = input.int(9, "Signal Length")
slow = ta.ema(close, slowLen)
po = (ta.ema(close, fastLen) - slow) / slow * 100
plot(po, "PPO", color = #2962FF)
plot(ta.ema(po, sigLen), "Signal", color = #FF6D00)
hline(0, "Zero", color = #787B86)
`);
  I('cci', 'Commodity Channel Index', 'Oscillators', `
indicator("Commodity Channel Index", "CCI")
len = input.int(20, "Length", minval = 1)
src = input.source(hlc3, "Source")
plot(ta.cci(src, len), "CCI", color = #2962FF)
hline(100, "Upper Band", color = #787B86, linestyle = hline.style_dashed)
hline(0, "Middle Band", color = color.new(#787B86, 50))
hline(-100, "Lower Band", color = #787B86, linestyle = hline.style_dashed)
`);
  I('wpr', 'Williams %R', 'Oscillators', `
indicator("Williams Percent Range", "%R")
len = input.int(14, "Length", minval = 1)
plot(ta.wpr(len), "%R", color = #7E57C2)
hline(-20, "Upper Band", color = #787B86, linestyle = hline.style_dashed)
hline(-80, "Lower Band", color = #787B86, linestyle = hline.style_dashed)
`);
  I('mfi', 'Money Flow Index', 'Oscillators', `
indicator("Money Flow Index", "MFI")
len = input.int(14, "Length", minval = 1)
plot(ta.mfi(hlc3, len), "MF", color = #7E57C2)
hline(80, "Overbought", color = #787B86, linestyle = hline.style_dashed)
hline(20, "Oversold", color = #787B86, linestyle = hline.style_dashed)
`);
  I('mom', 'Momentum', 'Oscillators', `
indicator("Momentum", "Mom")
len = input.int(10, "Length", minval = 1)
src = input.source(close, "Source")
plot(ta.mom(src, len), "Momentum", color = #2962FF)
`);
  I('roc', 'Rate Of Change', 'Oscillators', `
indicator("Rate Of Change", "ROC")
len = input.int(9, "Length", minval = 1)
src = input.source(close, "Source")
plot(ta.roc(src, len), "ROC", color = #2962FF)
hline(0, "Zero Line", color = #787B86)
`);
  I('ao', 'Awesome Oscillator', 'Oscillators', `
indicator("Awesome Oscillator", "AO")
ao = ta.sma(hl2, 5) - ta.sma(hl2, 34)
plot(ao, "AO", style = plot.style_columns, color = ao >= nz(ao[1]) ? #009688 : #F44336)
`);
  I('uo', 'Ultimate Oscillator', 'Oscillators', `
indicator("Ultimate Oscillator", "UO")
fastLen = input.int(7, "Fast Length", minval = 1)
midLen = input.int(14, "Middle Length", minval = 1)
slowLen = input.int(28, "Slow Length", minval = 1)
bp = close - math.min(low, nz(close[1], close))
tr = math.max(high, nz(close[1], close)) - math.min(low, nz(close[1], close))
avgOf(n) => math.sum(bp, n) / math.sum(tr, n)
plot(100 * (4 * avgOf(fastLen) + 2 * avgOf(midLen) + avgOf(slowLen)) / 7, "UO", color = #F44336)
`);
  I('trix', 'TRIX', 'Oscillators', `
indicator("TRIX")
len = input.int(18, "Length", minval = 1)
t = ta.ema(ta.ema(ta.ema(math.log(close), len), len), len)
plot(10000 * ta.change(t), "TRIX", color = #F44336)
hline(0, "Zero", color = #787B86, linestyle = hline.style_dashed)
`);
  I('dpo', 'Detrended Price Oscillator', 'Oscillators', `
indicator("Detrended Price Oscillator", "DPO")
len = input.int(21, "Period", minval = 1)
back = math.floor(len / 2) + 1
plot(close - ta.sma(close, len)[back], "DPO", color = #43A047)
hline(0, "Zero Line", color = #787B86)
`);
  I('cmo', 'Chande Momentum Oscillator', 'Oscillators', `
indicator("Chande Momentum Oscillator", "ChandeMO")
len = input.int(9, "Length", minval = 1)
m = ta.change(close)
up = math.sum(m >= 0 ? m : 0.0, len)
dn = math.sum(m >= 0 ? 0.0 : -m, len)
plot(100 * (up - dn) / (up + dn), "ChandeMO", color = #2962FF)
hline(0, "Zero Line", color = #787B86)
`);
  I('coppock', 'Coppock Curve', 'Oscillators', `
indicator("Coppock Curve")
wmaLen = input.int(10, "WMA Length")
longLen = input.int(14, "Long RoC Length")
shortLen = input.int(11, "Short RoC Length")
plot(ta.wma(ta.roc(close, longLen) + ta.roc(close, shortLen), wmaLen), "Coppock Curve", color = #2962FF)
hline(0, "Zero", color = #787B86)
`);
  I('kst', 'Know Sure Thing', 'Oscillators', `
indicator("Know Sure Thing", "KST")
smaRoc(rocLen, smaLen) => ta.sma(ta.roc(close, rocLen), smaLen)
kst = smaRoc(10, 10) + 2 * smaRoc(15, 10) + 3 * smaRoc(20, 10) + 4 * smaRoc(30, 15)
plot(kst, "KST", color = #089981)
plot(ta.sma(kst, 9), "Signal", color = #F23645)
hline(0, "Zero", color = #787B86)
`);
  I('tsi', 'True Strength Index', 'Oscillators', `
indicator("True Strength Index", "TSI")
longLen = input.int(25, "Long Length")
shortLen = input.int(13, "Short Length")
sigLen = input.int(13, "Signal Length")
pc = ta.change(close)
tsi = 100 * ta.ema(ta.ema(pc, longLen), shortLen) / ta.ema(ta.ema(math.abs(pc), longLen), shortLen)
plot(tsi, "True Strength Index", color = #2962FF)
plot(ta.ema(tsi, sigLen), "Signal", color = #E91E63)
hline(0, "Zero", color = #787B86)
`);
  I('smiergodic', 'SMI Ergodic Indicator', 'Oscillators', `
indicator("SMI Ergodic Indicator", "SMII")
longLen = input.int(20, "Long Length")
shortLen = input.int(5, "Short Length")
sigLen = input.int(5, "Signal Line Length")
pc = ta.change(close)
erg = 100 * ta.ema(ta.ema(pc, longLen), shortLen) / ta.ema(ta.ema(math.abs(pc), longLen), shortLen)
plot(erg, "SMI", color = #2962FF)
plot(ta.ema(erg, sigLen), "Signal", color = #FF6D00)
`);
  I('fisher', 'Fisher Transform', 'Oscillators', `
indicator("Fisher Transform", "Fisher")
len = input.int(9, "Length", minval = 1)
hi = ta.highest(hl2, len)
lo = ta.lowest(hl2, len)
clip(v) => v > 0.99 ? 0.999 : v < -0.99 ? -0.999 : v
var float val = 0.0
val := clip(0.66 * ((hl2 - lo) / math.max(hi - lo, 0.000001) - 0.5) + 0.67 * nz(val[1]))
var float fish = 0.0
fish := 0.5 * math.log((1 + val) / (1 - val)) + 0.5 * nz(fish[1])
plot(fish, "Fisher", color = #2962FF)
plot(fish[1], "Trigger", color = #FF6D00)
hline(1.5, color = #E91E63)
hline(0, color = #787B86)
hline(-1.5, color = #E91E63)
`);
  I('aroon', 'Aroon', 'Oscillators', `
indicator("Aroon")
len = input.int(14, "Length", minval = 1)
plot(100 * (ta.highestbars(high, len + 1) + len) / len, "Aroon Up", color = #FB8C00)
plot(100 * (ta.lowestbars(low, len + 1) + len) / len, "Aroon Down", color = #2962FF)
`);
  I('bop', 'Balance of Power', 'Oscillators', `
indicator("Balance of Power", "BOP")
plot(high == low ? 0.0 : (close - open) / (high - low), "BOP", color = #FF5252)
`);
  I('rvgi', 'Relative Vigor Index', 'Oscillators', `
indicator("Relative Vigor Index", "RVGI")
len = input.int(10, "Length", minval = 1)
rvi = math.sum(ta.swma(close - open), len) / math.sum(ta.swma(high - low), len)
plot(rvi, "RVGI", color = #008000)
plot(ta.swma(rvi), "Signal", color = #FF0000)
`);
  I('connorsrsi', 'Connors RSI', 'Oscillators', `
indicator("Connors RSI", "CRSI")
lenRsi = input.int(3, "RSI Length", minval = 1)
lenUpDown = input.int(2, "UpDown Length", minval = 1)
lenRoc = input.int(100, "ROC Length", minval = 1)
var float streak = 0.0
streak := close > nz(close[1], close) ? (streak[1] >= 0 ? streak[1] + 1 : 1) : close < nz(close[1], close) ? (streak[1] <= 0 ? streak[1] - 1 : -1) : 0
crsi = math.avg(ta.rsi(close, lenRsi), ta.rsi(streak, lenUpDown), ta.percentrank(ta.roc(close, 1), lenRoc))
plot(crsi, "CRSI", color = #2962FF)
hline(70, color = #787B86)
hline(30, color = #787B86)
`);
  I('bbpower', 'Bull Bear Power', 'Oscillators', `
indicator("Bull Bear Power", "BBPower")
len = input.int(13, "Length", minval = 1)
bbp = high + low - 2 * ta.ema(close, len)
plot(bbp, "BBPower", style = plot.style_columns, color = bbp >= 0 ? #26A69A : #FF5252)
`);
  I('elderray', 'Elder Ray', 'Oscillators', `
indicator("Elder Ray")
len = input.int(13, "Length", minval = 1)
e = ta.ema(close, len)
plot(high - e, "Bull Power", style = plot.style_columns, color = #26A69A)
plot(low - e, "Bear Power", style = plot.style_columns, color = #FF5252)
`);

  /* ---------- trend ---------- */
  I('dmi', 'Directional Movement Index', 'Trend', `
indicator("Directional Movement Index", "DMI")
lenDi = input.int(14, "DI Length", minval = 1)
lenAdx = input.int(14, "ADX Smoothing", minval = 1)
[plus, minus, adx] = ta.dmi(lenDi, lenAdx)
plot(adx, "ADX", color = #F50057)
plot(plus, "+DI", color = #2962FF)
plot(minus, "-DI", color = #FF6D00)
`);
  I('adx', 'Average Directional Index', 'Trend', `
indicator("Average Directional Index", "ADX")
lenAdx = input.int(14, "ADX Smoothing", minval = 1)
lenDi = input.int(14, "DI Length", minval = 1)
[plus, minus, adx] = ta.dmi(lenDi, lenAdx)
plot(adx, "ADX", color = #F50057)
`);
  I('supertrend', 'Supertrend', 'Trend', `
indicator("Supertrend", overlay = true)
factor = input.float(3.0, "Factor", step = 0.01)
atrLen = input.int(10, "ATR Length", minval = 1)
[st, dir] = ta.supertrend(factor, atrLen)
plot(dir < 0 ? st : na, "Up Trend", color = #26A69A, style = plot.style_linebr)
plot(dir < 0 ? na : st, "Down Trend", color = #EF5350, style = plot.style_linebr)
`);
  I('sar', 'Parabolic SAR', 'Trend', `
indicator("Parabolic SAR", "SAR", overlay = true)
start = input.float(0.02, "Start")
inc = input.float(0.02, "Increment")
mx = input.float(0.2, "Max Value")
plot(ta.sar(start, inc, mx), "ParabolicSAR", style = plot.style_cross, color = #2962FF)
`);
  I('ichimoku', 'Ichimoku Cloud', 'Trend', `
indicator("Ichimoku Cloud", "Ichimoku", overlay = true)
convLen = input.int(9, "Conversion Line Length", minval = 1)
baseLen = input.int(26, "Base Line Length", minval = 1)
spanLen = input.int(52, "Leading Span B Length", minval = 1)
disp = input.int(26, "Lagging Span", minval = 1)
mid(n) => math.avg(ta.lowest(n), ta.highest(n))
conv = mid(convLen)
base = mid(baseLen)
spanA = math.avg(conv, base)
spanB = mid(spanLen)
plot(conv, "Conversion Line", color = #2962FF)
plot(base, "Base Line", color = #B71C1C)
plot(close, "Lagging Span", color = #43A047, offset = -disp + 1)
p1 = plot(spanA, "Leading Span A", color = #A5D6A7, offset = disp - 1)
p2 = plot(spanB, "Leading Span B", color = #EF9A9A, offset = disp - 1)
fill(p1, p2, color = spanA > spanB ? color.new(#43A047, 90) : color.new(#F44336, 90))
`);
  I('vortex', 'Vortex Indicator', 'Trend', `
indicator("Vortex Indicator", "VI")
len = input.int(14, "Length", minval = 2)
vmp = math.sum(math.abs(high - low[1]), len)
vmm = math.sum(math.abs(low - high[1]), len)
str = math.sum(ta.atr(1), len)
plot(vmp / str, "VI +", color = #2962FF)
plot(vmm / str, "VI -", color = #E91E63)
`);
  I('chop', 'Choppiness Index', 'Trend', `
indicator("Choppiness Index", "CHOP")
len = input.int(14, "Length", minval = 1)
plot(100 * math.log10(math.sum(ta.atr(1), len) / (ta.highest(len) - ta.lowest(len))) / math.log10(len), "CHOP", color = #2962FF)
hline(61.8, "Upper Band", color = #787B86, linestyle = hline.style_dashed)
hline(38.2, "Lower Band", color = #787B86, linestyle = hline.style_dashed)
`);
  I('alligator', 'Williams Alligator', 'Trend', `
indicator("Williams Alligator", "Alligator", overlay = true)
plot(ta.rma(hl2, 13), "Jaw", color = #2962FF, offset = 8)
plot(ta.rma(hl2, 8), "Teeth", color = #E91E63, offset = 5)
plot(ta.rma(hl2, 5), "Lips", color = #66BB6A, offset = 3)
`);
  I('lrc', 'Linear Regression Curve', 'Trend', `
indicator("Linear Regression Curve", "LRC", overlay = true)
len = input.int(100, "Length", minval = 2)
plot(ta.linreg(close, len, 0), "LRC", color = #2962FF)
`);

  /* ---------- volume ---------- */
  I('vol', 'Volume', 'Volume', `
indicator("Volume", "Vol", format = format.volume)
len = input.int(20, "MA Length", minval = 1)
plot(volume, "Volume", style = plot.style_columns, color = close >= open ? color.new(#26A69A, 50) : color.new(#EF5350, 50))
plot(ta.sma(volume, len), "Volume MA", color = #2196F3)
`);
  I('oi', 'Open Interest + Moving Average', 'Volume', `
indicator("Open Interest", "OI")
mode = input.string("Percent change", "Values", options = ["Percent change", "Absolute"])
pctFrom = input.string("Session start", "Percent from", options = ["Session start", "First bar on chart"])
maType = input.string("SMA", "MA Type", options = ["SMA", "EMA", "WMA", "RMA"])
len = input.int(20, "MA Length", minval = 1)
style = input.string("Line", "OI Style", options = ["Line", "Columns"])
showOi = input.bool(true, "Show OI")
showMa = input.bool(true, "Show OI MA")
oiCol = input.color(#F5B041, "OI Line Colour")
upCol = input.color(color.new(#26A69A, 40), "Columns: OI Up")
dnCol = input.color(color.new(#EF5350, 40), "Columns: OI Down")
maCol = input.color(#2196F3, "MA Colour")
showCe = input.bool(true, "Show Call OI")
showPe = input.bool(true, "Show Put OI")
ceCol = input.color(#EF5350, "Call OI Colour")
peCol = input.color(#26A69A, "Put OI Colour")
showPcr = input.bool(true, "Show PCR")
pcrCol = input.color(#AB47BC, "PCR Colour")
showSig = input.bool(true, "Buy / Sell signals")
sigGap = input.float(5.0, "Signal: Put − Call OI gap (%)", minval = 0.5, step = 0.5)
skipMin = input.int(30, "Signal: skip first minutes", minval = 0)
usePrice = input.bool(true, "Signal: price and EMA 20 trend must agree")
confirmN = input.int(3, "Signal: bars the setup must hold", minval = 1)
momN = input.int(10, "Signal: gap still widening over bars (0 = off)", minval = 0)
showStats = input.bool(true, "Signal results table")
trendMode = input.string("Off", "Signal: trend filter", options = ["Off", "Previous day", "Daily EMA"])
dEmaLen = input.int(5, "Signal: daily EMA length (days)", minval = 1)
isPct = mode == "Percent change"
ma = maType == "EMA" ? ta.ema(oi, len) : maType == "WMA" ? ta.wma(oi, len) : maType == "RMA" ? ta.rma(oi, len) : ta.sma(oi, len)
pcrV = calloi > 0 ? putoi / calloi : na
// percent change from the first value of the session (or of the chart)
newDay = na(time[1]) or dayofmonth != dayofmonth[1]
var float bOi = na
var float bCe = na
var float bPe = na
var float bPcr = na
if newDay and pctFrom == "Session start"
    bOi := na
    bCe := na
    bPe := na
    bPcr := na
if na(bOi) and not na(oi)
    bOi := oi
if na(bCe) and not na(calloi)
    bCe := calloi
if na(bPe) and not na(putoi)
    bPe := putoi
if na(bPcr) and not na(pcrV)
    bPcr := pcrV
pct(x, base) => na(x) or na(base) or base == 0 ? na : (x / base - 1) * 100
oiV = isPct ? pct(oi, bOi) : oi
maV = isPct ? pct(ma, bOi) : ma
ceV = isPct ? pct(calloi, bCe) : calloi
peV = isPct ? pct(putoi, bPe) : putoi
pcrP = isPct ? pct(pcrV, bPcr) : pcrV
// ---- signals: who is writing faster, from each session's start (whatever "Percent from" shows) ----
// Put OI % ahead of Call OI % with PCR rising: put writers (support) are adding faster than call writers: Buy.
// Call OI % ahead with PCR falling: call writers (resistance) are adding faster: Sell. One signal per swing.
var float sCe = na
var float sPe = na
var float sPcr = na
var float sesStart = na
var int dir = 0
if newDay
    sCe := na
    sPe := na
    sPcr := na
    sesStart := time
    dir := 0
if na(sCe) and not na(calloi)
    sCe := calloi
if na(sPe) and not na(putoi)
    sPe := putoi
if na(sPcr) and not na(pcrV)
    sPcr := pcrV
gap = pct(putoi, sPe) - pct(calloi, sCe)
pcrS = pct(pcrV, sPcr)
ready = (time - sesStart) / 60000 >= skipMin
ema = ta.ema(close, 20)
widenUp = momN == 0 or (not na(gap[momN]) and gap > gap[momN])
widenDn = momN == 0 or (not na(gap[momN]) and gap < gap[momN])
// trend filter: only Buys when the previous day rose (or price is above the EMA of daily closes), only Sells when it fell
var float dOpen = na
var float pdOpen = na
var float pdClose = na
var float dEma = na
if newDay
    if not na(dOpen)
        pdOpen := dOpen
        pdClose := close[1]
        dEma := na(dEma) ? close[1] : dEma + (close[1] - dEma) * 2 / (dEmaLen + 1)
    dOpen := open
trendUp = trendMode == "Off" or (trendMode == "Previous day" ? (not na(pdClose) and pdClose > pdOpen) : (not na(dEma) and close > dEma))
trendDn = trendMode == "Off" or (trendMode == "Previous day" ? (not na(pdClose) and pdClose < pdOpen) : (not na(dEma) and close < dEma))
bullSet = trendUp and not na(gap) and gap >= sigGap and pcrS > 0 and widenUp and (not usePrice or (close > ema and ema >= ema[3]))
bearSet = trendDn and not na(gap) and gap <= -sigGap and pcrS < 0 and widenDn and (not usePrice or (close < ema and ema <= ema[3]))
var int bullN = 0
var int bearN = 0
bullN := bullSet ? bullN + 1 : 0
bearN := bearSet ? bearN + 1 : 0
buy = showSig and ready and bullN >= confirmN and dir != 1
sell = showSig and ready and bearN >= confirmN and dir != -1
if buy
    dir := 1
if sell
    dir := -1
plotshape(buy, "Buy", shape.labelup, location.belowbar, color.new(#26A69A, 0), text = "B", textcolor = color.white, force_overlay = true)
plotshape(sell, "Sell", shape.labeldown, location.abovebar, color.new(#EF5350, 0), text = "S", textcolor = color.white, force_overlay = true)
alertcondition(buy, "OI Buy", "Put OI building faster than Call OI, PCR rising")
alertcondition(sell, "OI Sell", "Call OI building faster than Put OI, PCR falling")
// ---- results: each signal held until the opposite signal or the day's close, in points ----
var int pos = 0
var float entry = na
var int nTr = 0
var int nWin = 0
var float pts = 0.0
if newDay and pos != 0
    r = pos * (close[1] - entry)
    nTr += 1
    nWin += r > 0 ? 1 : 0
    pts += r
    pos := 0
if (buy and pos == -1) or (sell and pos == 1)
    r = pos * (close - entry)
    nTr += 1
    nWin += r > 0 ? 1 : 0
    pts += r
    pos := 0
if buy
    pos := 1
    entry := close
if sell
    pos := -1
    entry := close
var table st = showSig and showStats ? table.new(position.top_left, 2, 6, bgcolor = color.new(#1E222D, 10), border_color = color.new(color.gray, 60), border_width = 1) : na
if showSig and showStats and barstate.islast
    tc = color.new(#D1D4DC, 0)
    table.cell(st, 0, 0, "OI signals", text_color = tc)
    table.cell(st, 1, 0, "to opposite / close", text_color = color.gray)
    table.cell(st, 0, 1, "Trades", text_color = tc)
    table.cell(st, 1, 1, str.tostring(nTr), text_color = tc)
    table.cell(st, 0, 2, "Win %", text_color = tc)
    table.cell(st, 1, 2, nTr > 0 ? str.tostring(math.round(nWin / nTr * 100)) : "–", text_color = tc)
    table.cell(st, 0, 3, "Points", text_color = tc)
    table.cell(st, 1, 3, (pts >= 0 ? "+" : "") + str.tostring(math.round(pts, 1)), text_color = pts >= 0 ? #26A69A : #EF5350)
    table.cell(st, 0, 4, "Avg / trade", text_color = tc)
    table.cell(st, 1, 4, nTr > 0 ? str.tostring(math.round(pts / nTr, 1)) : "–", text_color = tc)
    table.cell(st, 0, 5, "Open", text_color = tc)
    table.cell(st, 1, 5, pos == 0 ? "none" : (pos == 1 ? "long " : "short ") + str.tostring(math.round(pos * (close - entry), 1)), text_color = tc)
up = oi >= nz(oi[1], oi)
plot(showOi ? oiV : na, "Open Interest", style = style == "Columns" ? plot.style_columns : plot.style_line, color = style == "Columns" ? (up ? upCol : dnCol) : oiCol, linewidth = 2)
plot(showMa ? maV : na, "OI MA", color = maCol, linewidth = 2)
plot(showCe ? ceV : na, "Call OI", color = ceCol, linewidth = 2)
plot(showPe ? peV : na, "Put OI", color = peCol, linewidth = 2)
plot(showPcr ? pcrP : na, "PCR", color = pcrCol, linewidth = 2)
plot(isPct ? 0 : na, "Zero", color = color.new(color.gray, 50), linewidth = 1)
`);
  I('obv', 'On Balance Volume', 'Volume', `
indicator("On Balance Volume", "OBV", format = format.volume)
plot(ta.cum(math.sign(nz(ta.change(close))) * volume), "OnBalanceVolume", color = #2962FF)
`);
  I('vwap', 'VWAP', 'Volume', `
indicator("Volume Weighted Average Price", "VWAP", overlay = true)
src = input.source(hlc3, "Source")
mult = input.float(1.0, "Bands Multiplier")
[v, u, l] = ta.vwap(src, timeframe.change("D"), mult)
plot(v, "VWAP", color = #2962FF)
p1 = plot(u, "Upper Band", color = #4CAF50)
p2 = plot(l, "Lower Band", color = #4CAF50)
fill(p1, p2, color = color.new(#4CAF50, 95))
`);
  I('ad', 'Accumulation/Distribution', 'Volume', `
indicator("Accumulation/Distribution", "Accum/Dist", format = format.volume)
mfm = high == low ? 0.0 : ((close - low) - (high - close)) / (high - low)
plot(ta.cum(mfm * volume), "Accumulation/Distribution", color = #999915)
`);
  I('cmf', 'Chaikin Money Flow', 'Volume', `
indicator("Chaikin Money Flow", "CMF")
len = input.int(20, "Length", minval = 1)
mfm = high == low ? 0.0 : ((close - low) - (high - close)) / (high - low)
plot(math.sum(mfm * volume, len) / math.sum(volume, len), "MF", color = #43A047)
hline(0, "Zero", color = #787B86)
`);
  I('chaikinosc', 'Chaikin Oscillator', 'Volume', `
indicator("Chaikin Oscillator", "Chaikin Osc", format = format.volume)
shortLen = input.int(3, "Fast Length", minval = 1)
longLen = input.int(10, "Slow Length", minval = 1)
mfm = high == low ? 0.0 : ((close - low) - (high - close)) / (high - low)
ad = ta.cum(mfm * volume)
plot(ta.ema(ad, shortLen) - ta.ema(ad, longLen), "Chaikin Oscillator", color = #EC407A)
hline(0, "Zero", color = #787B86)
`);
  I('eom', 'Ease of Movement', 'Volume', `
indicator("Ease of Movement", "EOM", format = format.volume)
len = input.int(14, "Length", minval = 1)
div = input.int(10000, "Divisor", minval = 1)
plot(ta.sma(div * nz(ta.change(hl2)) * (high - low) / math.max(volume, 1), len), "EOM", color = #43A047)
`);
  I('efi', 'Elder Force Index', 'Volume', `
indicator("Elder Force Index", "EFI", format = format.volume)
len = input.int(13, "Length", minval = 1)
plot(ta.ema(nz(ta.change(close)) * volume, len), "Elder Force Index", color = #F44336)
hline(0, color = #787B86)
`);
  I('pvt', 'Price Volume Trend', 'Volume', `
indicator("Price Volume Trend", "PVT", format = format.volume)
plot(ta.cum(nz(ta.change(close) / close[1]) * volume), "PVT", color = #2962FF)
`);
  I('volosc', 'Volume Oscillator', 'Volume', `
indicator("Volume Oscillator", format = format.percent)
shortLen = input.int(5, "Short Length", minval = 1)
longLen = input.int(10, "Long Length", minval = 1)
s = ta.ema(volume, shortLen)
l = ta.ema(volume, longLen)
plot(100 * (s - l) / l, "Volume Osc", color = #2962FF)
hline(0, color = #787B86)
`);
  I('netvol', 'Net Volume', 'Volume', `
indicator("Net Volume", format = format.volume)
ch = nz(ta.change(close))
plot(ch > 0 ? volume : ch < 0 ? -volume : 0.0, "Net Volume", style = plot.style_columns, color = ch >= 0 ? #26A69A : #EF5350)
`);
  I('vwma_band', 'VWMA Bands', 'Volume', `
indicator("VWMA Bands", overlay = true)
len = input.int(20, "Length", minval = 1)
mult = input.float(2.0, "StdDev")
basis = ta.vwma(close, len)
dev = mult * ta.stdev(close, len)
plot(basis, "VWMA", color = #FF6D00)
p1 = plot(basis + dev, "Upper", color = #2962FF)
p2 = plot(basis - dev, "Lower", color = #2962FF)
fill(p1, p2, color = color.new(#2196F3, 95))
`);

  /* ---------- volatility ---------- */
  I('atr', 'Average True Range', 'Volatility', `
indicator("Average True Range", "ATR")
len = input.int(14, "Length", minval = 1)
plot(ta.atr(len), "ATR", color = #B71C1C)
`);
  I('hv', 'Historical Volatility', 'Volatility', `
indicator("Historical Volatility", "HV")
len = input.int(10, "Length", minval = 1)
per = timeframe.isintraday ? 375 / timeframe.multiplier : 1
plot(100 * ta.stdev(math.log(close / close[1]), len) * math.sqrt(252 * per), "HV", color = #2962FF)
`);
  I('stdev', 'Standard Deviation', 'Volatility', `
indicator("Standard Deviation", "StdDev")
len = input.int(20, "Length", minval = 1)
src = input.source(close, "Source")
plot(ta.stdev(src, len), "StdDev", color = #2962FF)
`);
  I('massindex', 'Mass Index', 'Volatility', `
indicator("Mass Index")
len = input.int(10, "Length", minval = 1)
span = high - low
e = ta.ema(span, 9)
plot(math.sum(e / ta.ema(e, 9), len), "Mass Index", color = #2962FF)
`);
  I('rvi', 'Relative Volatility Index', 'Volatility', `
indicator("Relative Volatility Index", "RVI")
len = input.int(10, "StdDev Length", minval = 1)
smooth = input.int(14, "Smoothing Length", minval = 1)
sd = ta.stdev(close, len)
ch = nz(ta.change(close))
up = ta.ema(ch <= 0 ? 0.0 : sd, smooth)
dn = ta.ema(ch > 0 ? 0.0 : sd, smooth)
plot(up / (up + dn) * 100, "RVI", color = #7E57C2)
hline(80, color = #787B86)
hline(20, color = #787B86)
`);
  I('adr', 'Average Day Range', 'Volatility', `
indicator("Average Day Range", "ADR")
len = input.int(14, "Length", minval = 1)
plot(request.security(syminfo.tickerid, "D", ta.sma(high - low, len)), "ADR", color = #2962FF)
`);
  I('bbtrend', 'Bollinger Bands Trend', 'Volatility', `
indicator("Bollinger Bands Trend", "BBTrend")
shortLen = input.int(20, "Short BB Length")
longLen = input.int(50, "Long BB Length")
mult = input.float(2.0, "StdDev")
[sm, su, sl] = ta.bb(close, shortLen, mult)
[lm, lu, ll] = ta.bb(close, longLen, mult)
t = (math.abs(sl - ll) - math.abs(su - lu)) / sm * 100
plot(t, "BBTrend", style = plot.style_columns, color = t > 0 ? #089981 : #F23645)
`);

  /* ---------- other ---------- */
  I('pivots', 'Pivot Points Standard', 'Other', `
indicator("Pivot Points Standard", "Pivots", overlay = true)
[ph, pl, pc] = request.security(syminfo.tickerid, "D", [high[1], low[1], close[1]], lookahead = barmerge.lookahead_on)
pp = (ph + pl + pc) / 3
plot(pp, "P", color = #FF6D00, style = plot.style_linebr)
plot(2 * pp - pl, "R1", color = #F23645, style = plot.style_linebr)
plot(2 * pp - ph, "S1", color = #089981, style = plot.style_linebr)
plot(pp + (ph - pl), "R2", color = #F23645, style = plot.style_linebr)
plot(pp - (ph - pl), "S2", color = #089981, style = plot.style_linebr)
plot(ph + 2 * (pp - pl), "R3", color = #F23645, style = plot.style_linebr)
plot(pl - 2 * (ph - pp), "S3", color = #089981, style = plot.style_linebr)
`);
  I('zigzag', 'Zig Zag', 'Other', `
indicator("Zig Zag", overlay = true, max_lines_count = 500)
depth = input.int(5, "Depth", minval = 1)
var float lastP = na
var int lastI = na
var int lastDir = 0
ph = ta.pivothigh(high, depth, depth)
pl = ta.pivotlow(low, depth, depth)
if not na(ph) and lastDir != 1
    if not na(lastP)
        line.new(lastI, lastP, bar_index - depth, ph, color = #2962FF, width = 2)
    lastP := ph
    lastI := bar_index - depth
    lastDir := 1
if not na(pl) and lastDir != -1
    if not na(lastP)
        line.new(lastI, lastP, bar_index - depth, pl, color = #2962FF, width = 2)
    lastP := pl
    lastI := bar_index - depth
    lastDir := -1
plot(lastP, "Last pivot", color = color.new(#2962FF, 100), display = display.none)
`);
  I('fractals', 'Williams Fractals', 'Other', `
indicator("Williams Fractals", "Fractals", overlay = true)
n = input.int(2, "Periods", minval = 2)
plotshape(not na(ta.pivothigh(high, n, n)), "Up Fractal", shape.triangledown, location.abovebar, #F23645, offset = -n)
plotshape(not na(ta.pivotlow(low, n, n)), "Down Fractal", shape.triangleup, location.belowbar, #089981, offset = -n)
`);
  I('median', 'Median Price', 'Other', `
indicator("Median Price", overlay = true)
plot(hl2, "Median", color = #FF6D00)
`);
  I('typical', 'Typical Price', 'Other', `
indicator("Typical Price", overlay = true)
plot(hlc3, "Typical", color = #FF6D00)
`);
  I('dayhl', 'Day High Low', 'Other', `
indicator("Day High Low", overlay = true)
newDay = timeframe.change("D")
var float dh = na
var float dl = na
dh := newDay ? high : math.max(dh, high)
dl := newDay ? low : math.min(dl, low)
plot(dh, "Day High", color = #089981, style = plot.style_linebr)
plot(dl, "Day Low", color = #F23645, style = plot.style_linebr)
`);

  /* Your Option Strategy Combined Chart, unchanged (Pine v5): pick the call and put contracts in its inputs. */
  list.push({ key: 'optstrat', name: 'Option Strategy Combined Chart', cat: 'Options', code: "//@version=5\nindicator(\"Option Strategy Combined Chart (Candle & Line)\", shorttitle=\"OptStrategies\", overlay=false, precision=2)\n\n// ==========================================\n// 1. CHART DISPLAY & PRIMARY STRATEGY SETTINGS\n// ==========================================\ngrp_disp = \"1. Display & Candle Settings\"\nchartFormat = input.string(\"Candles\", \"Primary Display Format\", options=[\"Candles\", \"Line\"], group=grp_disp)\nprimaryStrat = input.string(\"Straddle\", \"Primary Candle Strategy\", \n     options=[\"Straddle\", \"Strangle\", \"Iron Condor\", \"Iron Butterfly\", \"Vertical Spread\", \"Ratio Spread (1:2)\", \"Custom 4-Leg\"], \n     group=grp_disp, tooltip=\"Select which strategy renders as full OHLC Candles (or primary line).\")\ninvertSign = input.bool(false, \"Invert Strategy Price (Short View)\", group=grp_disp, tooltip=\"If enabled, multiplies net premium by -1 for credit sellers.\")\nshowVWAP = input.bool(true, \"Show Combined VWAP on Primary Strategy\", group=grp_disp)\nshowTable = input.bool(true, \"Show Live Strategy Summary Table\", group=grp_disp)\n\n// ==========================================\n// 2. STRATEGY ON/OFF OVERLAY TOGGLES\n// ==========================================\ngrp_tog = \"2. Toggle Strategies ON / OFF (Line Overlays)\"\ntog_straddle  = input.bool(true,  \"Show Straddle (ATM CE + ATM PE)\", group=grp_tog)\ntog_strangle  = input.bool(false, \"Show Strangle (OTM1 CE + OTM1 PE)\", group=grp_tog)\ntog_icondor   = input.bool(false, \"Show Iron Condor\", group=grp_tog)\ntog_ibutter   = input.bool(false, \"Show Iron Butterfly\", group=grp_tog)\ntog_vspread   = input.bool(false, \"Show Vertical Spread (ATM CE - OTM1 CE)\", group=grp_tog)\ntog_ratio     = input.bool(false, \"Show Ratio Spread (2x OTM1 CE - 1x ATM CE)\", group=grp_tog)\ntog_custom    = input.bool(false, \"Show Custom 4-Leg Strategy\", group=grp_tog)\n\n// ==========================================\n// 3. OPTION STRIKE SYMBOL INPUTS\n// ==========================================\ngrp_sym = \"3. Option Strike Symbols (For Preset Strategies)\"\nsym_atm_ce  = input.symbol(\"\", \"ATM Call (CE)\", group=grp_sym)\nsym_atm_pe  = input.symbol(\"\", \"ATM Put (PE)\", group=grp_sym)\nsym_otm1_ce = input.symbol(\"\", \"OTM 1 Call (CE)\", group=grp_sym)\nsym_otm1_pe = input.symbol(\"\", \"OTM 1 Put (PE)\", group=grp_sym)\nsym_otm2_ce = input.symbol(\"\", \"OTM 2 Call (Far OTM Hedge CE)\", group=grp_sym)\nsym_otm2_pe = input.symbol(\"\", \"OTM 2 Put (Far OTM Hedge PE)\", group=grp_sym)\n\n// ==========================================\n// 4. CUSTOM 4-LEG BUILDER (WITH PER-LEG TOGGLES)\n// ==========================================\ngrp_cust = \"4. Custom 4-Leg Builder (Individual Leg Toggles)\"\nl1_on = input.bool(true, \"Leg 1 ON\", group=grp_cust, inline=\"L1\")\nl1_dir = input.string(\"Buy (+)\", \"\", options=[\"Buy (+)\", \"Sell (-)\"], group=grp_cust, inline=\"L1\")\nl1_qty = input.float(1.0, \"Qty\", minval=0.1, step=1.0, group=grp_cust, inline=\"L1\")\nl1_sym = input.symbol(\"\", \"Symbol\", group=grp_cust, inline=\"L1\")\n\nl2_on = input.bool(true, \"Leg 2 ON\", group=grp_cust, inline=\"L2\")\nl2_dir = input.string(\"Buy (+)\", \"\", options=[\"Buy (+)\", \"Sell (-)\"], group=grp_cust, inline=\"L2\")\nl2_qty = input.float(1.0, \"Qty\", minval=0.1, step=1.0, group=grp_cust, inline=\"L2\")\nl2_sym = input.symbol(\"\", \"Symbol\", group=grp_cust, inline=\"L2\")\n\nl3_on = input.bool(false, \"Leg 3 ON\", group=grp_cust, inline=\"L3\")\nl3_dir = input.string(\"Sell (-)\", \"\", options=[\"Buy (+)\", \"Sell (-)\"], group=grp_cust, inline=\"L3\")\nl3_qty = input.float(1.0, \"Qty\", minval=0.1, step=1.0, group=grp_cust, inline=\"L3\")\nl3_sym = input.symbol(\"\", \"Symbol\", group=grp_cust, inline=\"L3\")\n\nl4_on = input.bool(false, \"Leg 4 ON\", group=grp_cust, inline=\"L4\")\nl4_dir = input.string(\"Sell (-)\", \"\", options=[\"Buy (+)\", \"Sell (-)\"], group=grp_cust, inline=\"L4\")\nl4_qty = input.float(1.0, \"Qty\", minval=0.1, step=1.0, group=grp_cust, inline=\"L4\")\nl4_sym = input.symbol(\"\", \"Symbol\", group=grp_cust, inline=\"L4\")\n\n// ==========================================\n// 5. FETCH OHLC DATA FOR ALL LEGS\n// ==========================================\nf_getOHLC(_sym) =>\n    [o, h, l, c, v] = request.security(_sym, timeframe.period, [open, high, low, close, volume], ignore_invalid_symbol=true)\n    [nz(o), nz(h), nz(l), nz(c), nz(v)]\n\n[atm_ce_o, atm_ce_h, atm_ce_l, atm_ce_c, atm_ce_v]   = f_getOHLC(sym_atm_ce)\n[atm_pe_o, atm_pe_h, atm_pe_l, atm_pe_c, atm_pe_v]   = f_getOHLC(sym_atm_pe)\n[otm1_ce_o, otm1_ce_h, otm1_ce_l, otm1_ce_c, _]      = f_getOHLC(sym_otm1_ce)\n[otm1_pe_o, otm1_pe_h, otm1_pe_l, otm1_pe_c, _]      = f_getOHLC(sym_otm1_pe)\n[otm2_ce_o, otm2_ce_h, otm2_ce_l, otm2_ce_c, _]      = f_getOHLC(sym_otm2_ce)\n[otm2_pe_o, otm2_pe_h, otm2_pe_l, otm2_pe_c, _]      = f_getOHLC(sym_otm2_pe)\n\n// Custom Legs Fetch\n[c1_o, c1_h, c1_l, c1_c, _] = f_getOHLC(l1_sym)\n[c2_o, c2_h, c2_l, c2_c, _] = f_getOHLC(l2_sym)\n[c3_o, c3_h, c3_l, c3_c, _] = f_getOHLC(l3_sym)\n[c4_o, c4_h, c4_l, c4_c, _] = f_getOHLC(l4_sym)\n\nmult = invertSign ? -1.0 : 1.0\n\n// ==========================================\n// 6. CALCULATE STRATEGY OHLC SERIES\n// ==========================================\n// 1. Straddle: ATM CE + ATM PE\nstrad_o = (atm_ce_o + atm_pe_o) * mult\nstrad_h = (atm_ce_h + atm_pe_h) * mult\nstrad_l = (atm_ce_l + atm_pe_l) * mult\nstrad_c = (atm_ce_c + atm_pe_c) * mult\n\n// 2. Strangle: OTM1 CE + OTM1 PE\nstrang_o = (otm1_ce_o + otm1_pe_o) * mult\nstrang_h = (otm1_ce_h + otm1_pe_h) * mult\nstrang_l = (otm1_ce_l + otm1_pe_l) * mult\nstrang_c = (otm1_ce_c + otm1_pe_c) * mult\n\n// 3. Iron Condor: (OTM1 CE + OTM1 PE) - (OTM2 CE + OTM2 PE)\nic_o = ((otm1_ce_o + otm1_pe_o) - (otm2_ce_o + otm2_pe_o)) * mult\nic_h = ((otm1_ce_h + otm1_pe_h) - (otm2_ce_l + otm2_pe_l)) * mult\nic_l = ((otm1_ce_l + otm1_pe_l) - (otm2_ce_h + otm2_pe_h)) * mult\nic_c = ((otm1_ce_c + otm1_pe_c) - (otm2_ce_c + otm2_pe_c)) * mult\n\n// 4. Iron Butterfly: (ATM CE + ATM PE) - (OTM1 CE + OTM1 PE)\nib_o = ((atm_ce_o + atm_pe_o) - (otm1_ce_o + otm1_pe_o)) * mult\nib_h = ((atm_ce_h + atm_pe_h) - (otm1_ce_l + otm1_pe_l)) * mult\nib_l = ((atm_ce_l + atm_pe_l) - (otm1_ce_h + otm1_pe_h)) * mult\nib_c = ((atm_ce_c + atm_pe_c) - (otm1_ce_c + otm1_pe_c)) * mult\n\n// 5. Vertical Spread: ATM CE - OTM1 CE\nvs_o = (atm_ce_o - otm1_ce_o) * mult\nvs_h = (atm_ce_h - otm1_ce_l) * mult\nvs_l = (atm_ce_l - otm1_ce_h) * mult\nvs_c = (atm_ce_c - otm1_ce_c) * mult\n\n// 6. Ratio Spread (1:2): (2 * OTM1 CE) - ATM CE\nrs_o = ((2.0 * otm1_ce_o) - atm_ce_o) * mult\nrs_h = ((2.0 * otm1_ce_h) - atm_ce_l) * mult\nrs_l = ((2.0 * otm1_ce_l) - atm_ce_h) * mult\nrs_c = ((2.0 * otm1_ce_c) - atm_ce_c) * mult\n\n// 7. Custom 4-Leg Strategy\nw1 = l1_on ? (l1_dir == \"Buy (+)\" ? l1_qty : -l1_qty) : 0.0\nw2 = l2_on ? (l2_dir == \"Buy (+)\" ? l2_qty : -l2_qty) : 0.0\nw3 = l3_on ? (l3_dir == \"Buy (+)\" ? l3_qty : -l3_qty) : 0.0\nw4 = l4_on ? (l4_dir == \"Buy (+)\" ? l4_qty : -l4_qty) : 0.0\n\ncust_o = (w1 * c1_o + w2 * c2_o + w3 * c3_o + w4 * c4_o) * mult\ncust_h = (w1 * c1_h + w2 * c2_h + w3 * c3_h + w4 * c4_h) * mult\ncust_l = (w1 * c1_l + w2 * c2_l + w3 * c3_l + w4 * c4_l) * mult\ncust_c = (w1 * c1_c + w2 * c2_c + w3 * c3_c + w4 * c4_c) * mult\n\n// ==========================================\n// 7. SELECT PRIMARY STRATEGY FOR CANDLES / MAIN LINE\n// ==========================================\nfloat p_o = na\nfloat p_h = na\nfloat p_l = na\nfloat p_c = na\n\nif primaryStrat == \"Straddle\"\n    p_o := strad_o, p_h := strad_h, p_l := strad_l, p_c := strad_c\nelse if primaryStrat == \"Strangle\"\n    p_o := strang_o, p_h := strang_h, p_l := strang_l, p_c := strang_c\nelse if primaryStrat == \"Iron Condor\"\n    p_o := ic_o, p_h := ic_h, p_l := ic_l, p_c := ic_c\nelse if primaryStrat == \"Iron Butterfly\"\n    p_o := ib_o, p_h := ib_h, p_l := ib_l, p_c := ib_c\nelse if primaryStrat == \"Vertical Spread\"\n    p_o := vs_o, p_h := vs_h, p_l := vs_l, p_c := vs_c\nelse if primaryStrat == \"Ratio Spread (1:2)\"\n    p_o := rs_o, p_h := rs_h, p_l := rs_l, p_c := rs_c\nelse\n    p_o := cust_o, p_h := cust_h, p_l := cust_l, p_c := cust_c\n\n// Normalize High/Low to prevent inverted multi-leg wicks\nnorm_h = math.max(p_h, math.max(p_o, p_c))\nnorm_l = math.min(p_l, math.min(p_o, p_c))\n\n// ==========================================\n// 8. PLOT CANDLES & LINE OVERLAYS\n// ==========================================\nisCandle = chartFormat == \"Candles\"\ncandleCol = p_c >= p_o ? color.new(#26a69a, 0) : color.new(#ef5350, 0)\n\nplotcandle(isCandle ? p_o : na, isCandle ? norm_h : na, isCandle ? norm_l : na, isCandle ? p_c : na, \n     title=\"Primary Strategy Candles\", color=candleCol, wickcolor=candleCol, bordercolor=candleCol)\n\n// Individual Toggled Strategy Lines\nplot(tog_straddle ? strad_c : na, title=\"Straddle Line\", color=color.new(#2962ff, 0), linewidth=2)\nplot(tog_strangle ? strang_c : na, title=\"Strangle Line\", color=color.new(#ff9800, 0), linewidth=2)\nplot(tog_icondor  ? ic_c : na,     title=\"Iron Condor Line\", color=color.new(#ab47bc, 0), linewidth=2)\nplot(tog_ibutter  ? ib_c : na,     title=\"Iron Butterfly Line\", color=color.new(#00bcd4, 0), linewidth=2)\nplot(tog_vspread  ? vs_c : na,     title=\"Vertical Spread Line\", color=color.new(#4caf50, 0), linewidth=2)\nplot(tog_ratio    ? rs_c : na,     title=\"Ratio Spread Line\", color=color.new(#e91e63, 0), linewidth=2)\nplot(tog_custom   ? cust_c : na,   title=\"Custom 4-Leg Line\", color=color.new(#fbc02d, 0), linewidth=2)\n\n// Combined Intraday VWAP on Primary Strategy\ncombVol = math.max(1.0, atm_ce_v + atm_pe_v)\nvar float cumPV = 0.0\nvar float cumV  = 0.0\nif ta.change(time(\"D\"))\n    cumPV := p_c * combVol\n    cumV  := combVol\nelse\n    cumPV += p_c * combVol\n    cumV  += combVol\ncombVWAP = cumPV / cumV\n\nplot(showVWAP ? combVWAP : na, title=\"Primary Strategy VWAP\", color=color.new(color.yellow, 15), style=plot.style_circles, linewidth=2)\n\n// ==========================================\n// 9. SUMMARY TABLE DASHBOARD\n// ==========================================\nvar table dash = table.new(position.top_right, 3, 8, bgcolor=color.new(#1e222d, 10), border_color=color.gray, border_width=1)\n\nf_row(_r, _name, _on, _val, _col) =>\n    table.cell(dash, 0, _r, _name, text_color=color.white, text_size=size.small, text_halign=text.align_left)\n    table.cell(dash, 1, _r, _on ? \"ON\" : \"OFF\", text_color=_on ? color.lime : color.gray, text_size=size.small)\n    table.cell(dash, 2, _r, str.tostring(_val, \"#.##\"), text_color=_col, text_size=size.small, text_halign=text.align_right)\n\nif barstate.islast and showTable\n    table.cell(dash, 0, 0, \"Strategy (\" + chartFormat + \")\", bgcolor=color.new(#2962ff, 30), text_color=color.white, text_size=size.small)\n    table.cell(dash, 1, 0, \"Status\", bgcolor=color.new(#2962ff, 30), text_color=color.white, text_size=size.small)\n    table.cell(dash, 2, 0, \"Net Price\", bgcolor=color.new(#2962ff, 30), text_color=color.white, text_size=size.small)\n    \n    f_row(1, \"Straddle\",         tog_straddle or primaryStrat == \"Straddle\",           strad_c,  #2962ff)\n    f_row(2, \"Strangle\",         tog_strangle or primaryStrat == \"Strangle\",           strang_c, #ff9800)\n    f_row(3, \"Iron Condor\",      tog_icondor  or primaryStrat == \"Iron Condor\",        ic_c,     #ab47bc)\n    f_row(4, \"Iron Butterfly\",   tog_ibutter  or primaryStrat == \"Iron Butterfly\",     ib_c,     #00bcd4)\n    f_row(5, \"Vertical Spread\",  tog_vspread  or primaryStrat == \"Vertical Spread\",    vs_c,     #4caf50)\n    f_row(6, \"Ratio Spread 1:2\", tog_ratio    or primaryStrat == \"Ratio Spread (1:2)\", rs_c,     #e91e63)\n    f_row(7, \"Custom 4-Leg\",     tog_custom   or primaryStrat == \"Custom 4-Leg\",       cust_c,   #fbc02d)\n" });

  list.push({ key: 'optswing', name: 'OptSwingPro Session Lines & Signals', cat: 'Options', code: "//@version=5\nindicator(\"OptSwingPro - Session Lines & Signals\", shorttitle=\"OptSwingPro Session\", overlay=false, max_labels_count=500, max_lines_count=500)\n\n// ==========================================\n// 1. INPUTS\n// ==========================================\ngrp_sess = \"Session & New Line Settings\"\nsessMode = input.string(\"Intraday Sessions (NSE / MCX)\", \"New Session Line Trigger\", \n     options=[\"Daily Session\", \"Intraday Sessions (NSE / MCX)\", \"Custom Timeframe Anchor\"], group=grp_sess)\ncustomTf = input.timeframe(\"180\", \"Custom Timeframe (if selected above)\", group=grp_sess)\nincludeSwingReset = input.bool(false, \"Also Start New Line on Swing High/Low Breakout\", group=grp_sess)\nswingLen          = input.int(24, \"Swing Breakout Lookback\", minval=5, group=grp_sess)\nbreakSessionLines = input.bool(true, \"Plot Separate Line Per Session (Hide Vertical Jumps)\", group=grp_sess)\nshowSessVLine     = input.bool(true, \"Show Session Start Vertical Divider\", group=grp_sess)\n\ngrp_strat = \"Option Pricing Settings\"\nstrikeStepInput = input.float(0.0, \"Strike Interval (0 = Auto: 50 Nifty / 100 MCX)\", group=grp_strat)\nvolMult         = input.float(2.2, \"Synthetic Time-Value Multiplier (ATR)\", minval=0.5, step=0.1, group=grp_strat)\n\ngrp_sig = \"Buy / Sell Signal Settings\"\nshowSignals     = input.bool(true, \"Show BUY / SELL Breakout Labels\", group=grp_sig)\nshowEarlyCross  = input.bool(true, \"Show Early Bias Dots (Green x Red Spread)\", group=grp_sig)\nshowExitMarkers = input.bool(true, \"Show Momentum Exhaustion (Exit) Markers\", group=grp_sig)\nshowHighlight   = input.bool(true, \"Buy/Sell Signal Bar Highlight\", group=grp_sig)\n\ngrp_vis = \"Style & Visibility\"\nshowCandles     = input.bool(true, \"Primary Strategy Candles\", group=grp_vis)\nshowStraddle    = input.bool(true, \"Straddle (Blue)\", group=grp_vis)\nshowStrangle    = input.bool(true, \"Strangle (Orange)\", group=grp_vis)\nshowIronCondor  = input.bool(true, \"Iron Condor (Purple)\", group=grp_vis)\nshowIronFly     = input.bool(true, \"Iron Butterfly (Cyan)\", group=grp_vis)\nshowBullCall    = input.bool(true, \"Bull Call Spread (Green)\", group=grp_vis)\nshowBearPut     = input.bool(true, \"Bear Put Spread (Red)\", group=grp_vis)\nshowCallRatio   = input.bool(true, \"Call Ratio 1:2 (Pink)\", group=grp_vis)\nshowPutRatio    = input.bool(true, \"Put Ratio 1:2 (Gold)\", group=grp_vis)\n\n// ==========================================\n// 2. SESSION DETECTION & NEW LINE BREAKS\n// ==========================================\nfloat dK = strikeStepInput > 0 ? strikeStepInput : (close > 50000 ? 100.0 : close > 10000 ? 50.0 : close > 1000 ? 10.0 : 1.0)\nbool isMCX = close > 50000\n\n// Detect New Day or Custom Timeframe\nbool newDay      = ta.change(time(\"D\")) != 0\nbool newCustomTf = ta.change(time(customTf)) != 0\n\n// Detect Intraday Sub-Sessions matching screenshots (NSE: 09:15, 10:30, 13:00 | MCX: 09:00, 15:00, 18:30, 21:00)\nint hr = hour(time, syminfo.timezone)\nint mn = minute(time, syminfo.timezone)\nbool mcxSubSess = isMCX and ((hr == 9 and mn == 0) or (hr == 15 and mn == 0) or (hr == 18 and mn == 30) or (hr == 21 and mn == 0))\nbool nseSubSess = not isMCX and ((hr == 9 and mn == 15) or (hr == 10 and mn == 30) or (hr == 13 and mn == 0))\nbool intradaySess = newDay or (mcxSubSess and not mcxSubSess[1]) or (nseSubSess and not nseSubSess[1])\n\n// Optional Swing Breakout Reset\nfloat highestHi = ta.highest(high, swingLen)[1]\nfloat lowestLo  = ta.lowest(low, swingLen)[1]\nvar int swingDir = 0\nbool swingReset = false\nif includeSwingReset\n    if close > highestHi and swingDir <= 0\n        swingDir := 1\n        swingReset := true\n    else if close < lowestLo and swingDir >= 0\n        swingDir := -1\n        swingReset := true\n\n// Final New Session Trigger\nbool isNewSession = barstate.isfirst or swingReset or \n     (sessMode == \"Daily Session\" ? newDay : \n      sessMode == \"Intraday Sessions (NSE / MCX)\" ? intradaySess : newCustomTf)\n\n// Lock in New Session Anchor Strike (K0)\nvar float K0 = math.round(close / dK) * dK\nvar int activeTrade = 0\n\nif isNewSession\n    K0 := math.round(open / dK) * dK\n    activeTrade := 0 // Reset trade state for the new session\n\n// ==========================================\n// 3. SYNTHETIC OPTION PRICING ENGINE\n// ==========================================\nnorm_pdf(float x) =>\n    math.exp(-0.5 * x * x) / math.sqrt(2.0 * math.pi)\n\nnorm_cdf(float x) =>\n    float k = 1.0 / (1.0 + 0.2316419 * math.abs(x))\n    float poly = k * (0.319381530 + k * (-0.356563782 + k * (1.781477937 + k * (-1.821255978 + 1.330274429 * k))))\n    float approx = 1.0 - norm_pdf(x) * poly\n    x >= 0 ? approx : 1.0 - approx\n\ncall_price(float S, float K, float V) =>\n    float sigma = math.max(V, dK * 0.5)\n    float d = (S - K) / sigma\n    (S - K) * norm_cdf(d) + sigma * norm_pdf(d)\n\nput_price(float S, float K, float V) =>\n    float sigma = math.max(V, dK * 0.5)\n    float d = (K - S) / sigma\n    (K - S) * norm_cdf(d) + sigma * norm_pdf(d)\n\nfloat atrVal = ta.atr(14)\nfloat V = math.max(dK * 2.2, atrVal * volMult)\n\ncalc_strangle(float price) =>\n    call_price(price, K0 + dK, V) + put_price(price, K0 - dK, V)\n\nfloat C0 = call_price(close, K0, V)\nfloat P0 = put_price(close, K0, V)\nfloat C1 = call_price(close, K0 + dK, V)\nfloat P1 = put_price(close, K0 - dK, V)\nfloat C3 = call_price(close, K0 + 3.0 * dK, V)\nfloat P3 = put_price(close, K0 - 3.0 * dK, V)\n\n// ==========================================\n// 4. THE 8 OPTION STRATEGY FORMULAS\n// ==========================================\nfloat straddle      = C0 + P0\nfloat strangle      = C1 + P1\nfloat bullCall      = C0 - C1\nfloat bearPut       = P0 - P1\nfloat ironButterfly = bullCall + bearPut\nfloat ironCondor    = (C1 + P1) - (C3 + P3)\nfloat callRatio     = 2.0 * C1 - C0\nfloat putRatio      = 2.0 * P1 - P0\n\n// Strategy Candles (Re-anchored cleanly at each new session)\nfloat c_open  = isNewSession ? calc_strangle(open) : nz(strangle[1], strangle)\nfloat c_close = strangle\nfloat c_high  = math.max(calc_strangle(high), calc_strangle(low), c_open, c_close)\nfloat c_low   = math.min(calc_strangle(high), calc_strangle(low), c_open, c_close)\nbool  isTeal  = c_close >= c_open\ncolor c_color = isTeal ? #26a69a : #ef5350\n\n// ==========================================\n// 5. SESSION-ISOLATED BUY / SELL / EXIT SIGNALS\n// ==========================================\n// Ignore crossovers on the exact session reset bar to prevent false jump signals\nbool validSessionBar = not isNewSession\n\nbool earlyBullFlip = validSessionBar and ta.crossover(bullCall, bearPut)\nbool earlyBearFlip = validSessionBar and ta.crossover(bearPut, bullCall)\n\nbool rawBuy  = validSessionBar and (bullCall > bearPut) and (callRatio > putRatio) and ta.crossover(callRatio, ironCondor) and isTeal\nbool rawSell = validSessionBar and (bearPut > bullCall) and (putRatio > callRatio) and ta.crossover(putRatio, ironCondor) and isTeal\n\nbool buyTrigger  = rawBuy  and activeTrade != 1\nbool sellTrigger = rawSell and activeTrade != -1\n\nif buyTrigger\n    activeTrade := 1\nif sellTrigger\n    activeTrade := -1\n\nbool bullExhaust = validSessionBar and activeTrade == 1  and not isTeal and ta.crossunder(callRatio, ta.sma(callRatio, 5)) and callRatio > ironCondor\nbool bearExhaust = validSessionBar and activeTrade == -1 and not isTeal and ta.crossunder(putRatio, ta.sma(putRatio, 5))  and putRatio > ironCondor\n\nif bullExhaust or bearExhaust\n    activeTrade := 0\n\n// ==========================================\n// 6. PLOT NEW LINE FOR EACH SESSION\n// ==========================================\n// Setting color to `na` on isNewSession breaks the line between sessions while keeping y-axis labels active\nbool hideJump = breakSessionLines and isNewSession\n\nplotcandle(showCandles ? c_open : na, showCandles ? c_high : na, showCandles ? c_low : na, showCandles ? c_close : na,\n     title=\"Primary Strategy Candles\", color=c_color, wickcolor=c_color, bordercolor=c_color)\n\nplot(showStraddle   ? straddle      : na, \"Straddle (Blue)\",          color=hideJump ? na : #2962ff, linewidth=2)\nplot(showStrangle   ? strangle      : na, \"Strangle (Orange)\",        color=hideJump ? na : #ff9800, linewidth=2)\nplot(showIronCondor ? ironCondor    : na, \"Iron Condor (Purple)\",     color=hideJump ? na : #ab47bc, linewidth=2)\nplot(showIronFly    ? ironButterfly : na, \"Iron Butterfly (Cyan)\",    color=hideJump ? na : #00bcd4, linewidth=2)\nplot(showBullCall   ? bullCall      : na, \"Bull Call Spread (Green)\", color=hideJump ? na : #4caf50, linewidth=2)\nplot(showBearPut    ? bearPut       : na, \"Bear Put Spread (Red)\",    color=hideJump ? na : #f44336, linewidth=2)\nplot(showCallRatio  ? callRatio     : na, \"Call Ratio 1:2 (Pink)\",    color=hideJump ? na : #e91e63, linewidth=2)\nplot(showPutRatio   ? putRatio      : na, \"Put Ratio 1:2 (Gold)\",     color=hideJump ? na : #ffca28, linewidth=2)\n\n// Draw a dedicated Horizontal Gatekeeper Line (`line.new`) for Each Session\nvar line sessGateLine = na\nif isNewSession and showIronCondor\n    sessGateLine := line.new(bar_index, ironCondor, bar_index + 1, ironCondor, color=color.new(#ab47bc, 40), style=line.style_dashed, width=1)\nelse if not na(sessGateLine)\n    line.set_x2(sessGateLine, bar_index)\n\n// Signals & Session Dividers\nplotshape(showEarlyCross and earlyBullFlip ? bullCall : na, title=\"Early Bull Bias\", style=shape.circle, location=location.absolute, color=#4caf50, size=size.tiny)\nplotshape(showEarlyCross and earlyBearFlip ? bearPut  : na, title=\"Early Bear Bias\", style=shape.circle, location=location.absolute, color=#f44336, size=size.tiny)\nplotshape(showExitMarkers and (bullExhaust or bearExhaust) ? straddle * 1.03 : na, title=\"Book Profit / Exit\", style=shape.xcross, location=location.absolute, color=#ff9800, size=size.small, text=\"EXIT\", textcolor=#ff9800)\n\nif showSignals and buyTrigger\n    label.new(bar_index, callRatio, \"BUY CE\\nK0: \" + str.tostring(K0), style=label.style_label_up, color=#26a69a, textcolor=color.white, size=size.small)\n\nif showSignals and sellTrigger\n    label.new(bar_index, putRatio, \"SELL / BUY PE\\nK0: \" + str.tostring(K0), style=label.style_label_down, color=#ef5350, textcolor=color.white, size=size.small)\n\nbgcolor(showSessVLine and isNewSession ? color.new(color.white, 90) : na, title=\"New Session Divider\")\nbgcolor(showHighlight and buyTrigger   ? color.new(#26a69a, 82)     : na, title=\"Buy Signal Bar Highlight\")\nbgcolor(showHighlight and sellTrigger  ? color.new(#ef5350, 82)     : na, title=\"Sell Signal Bar Highlight\")\n" });

  /* Approx Order Flow: the candle's volume split into buy and sell by where its close sits in the bar's range. It is an
     estimate, not a footprint: there is no volume by price, so no rows, POC, value area or stacked imbalances. */
  I('rtorderflow', 'Real-Time Order Flow (Hybrid): POC, value area, stacked imbalances, HUD & alerts', 'Volume', ["//@version=6", "indicator(", "     title           = \"Real-Time Order Flow (No-Seconds Hybrid) [v6]\",", "     shorttitle      = \"RT Order Flow [Hybrid]\",", "     overlay         = false,", "     max_lines_count = 500,", "     max_boxes_count = 500", " )", "", "// =============================================================================", "// 1. INPUTS", "// =============================================================================", "const string GRP_FP     = \"Order Flow Engine\"", "const string GRP_LAYERS = \"Display Layers\"", "const string GRP_ALERTS = \"Alert Triggers (Confirmed Bar Close Only)\"", "", "int   ticksPerRow     = input.int(20,   \"Ticks Per Price Row\", minval = 1, group = GRP_FP, tooltip = \"Row height in syminfo.mintick units. Aim for 15-40 rows per typical candle.\")", "int   vaPercent       = input.int(70,   \"Value Area (%)\", minval = 1, maxval = 100, group = GRP_FP)", "float imbalancePct    = input.float(300.0, \"Diagonal Imbalance Ratio (%)\", minval = 100.0, step = 25.0, group = GRP_FP, tooltip = \"300 = 3:1 buy volume vs. lower row sell volume (or sell vs. upper row buy).\")", "int   minStackCount   = input.int(3,    \"Min Stacked Imbalances\", minval = 1, maxval = 10, group = GRP_FP)", "float minDeltaPct     = input.float(25.0, \"Normalized Delta % Threshold\", minval = 0.0, maxval = 100.0, step = 1.0, group = GRP_FP)", "int   deltaEmaLen     = input.int(5,    \"Normalized Delta % EMA\", minval = 1, group = GRP_FP)", "bool  useHist1mLtf    = input.bool(true, \"Use 1-Minute Intrabar Fallback on Historical Bars (2m+ Charts)\", group = GRP_FP)", "bool  strictConfirmed = input.bool(true, \"Strict Non-Repainting (Lock Plots & Signals to Close)\", group = GRP_FP, tooltip = \"Hides unconfirmed bar plots and signals until barstate.isconfirmed. Live tick values remain visible in the HUD.\")", "", "// Individual layer toggles", "bool showDeltaHist    = input.bool(true,  \"Normalized Delta % Histogram (Pane)\", group = GRP_LAYERS)", "bool showDeltaEma     = input.bool(true,  \"Normalized Delta % EMA (Pane)\", group = GRP_LAYERS)", "bool showSessionCvd   = input.bool(true,  \"Session Normalized CVD % (Pane)\", group = GRP_LAYERS)", "bool showPocLine      = input.bool(true,  \"Bar POC Step Line (Main Chart)\", group = GRP_LAYERS)", "bool showVaBands      = input.bool(false, \"Bar VAH / VAL Bands (Main Chart)\", group = GRP_LAYERS)", "bool showNakedPoc     = input.bool(true,  \"Untested / Naked POC Lines (Main Chart)\", group = GRP_LAYERS)", "bool onlyHighConvNpoc = input.bool(true,  \"Filter Naked POCs to High-Conviction Bars\", group = GRP_LAYERS)", "int  maxNakedPocs     = input.int(8,      \"Max Active Naked POCs\", minval = 1, maxval = 50, group = GRP_LAYERS)", "bool showImbZones     = input.bool(true,  \"Stacked Imbalance Zones (Main Chart)\", group = GRP_LAYERS)", "int  maxImbZones      = input.int(16,     \"Max Active Imbalance Zones\", minval = 1, maxval = 50, group = GRP_LAYERS)", "bool showSignals      = input.bool(true,  \"Confirmed Signal Markers (Main Chart)\", group = GRP_LAYERS)", "bool showHud          = input.bool(true,  \"Order Flow HUD Table (Main Chart)\", group = GRP_LAYERS)", "", "// Dynamic alert() toggles", "bool enableBuyStackAlert  = input.bool(true,  \"Bullish Stacked Imbalance\", group = GRP_ALERTS)", "bool enableSellStackAlert = input.bool(true,  \"Bearish Stacked Imbalance\", group = GRP_ALERTS)", "bool enableAbsorbAlert    = input.bool(true,  \"Delta-Price Absorption / Divergence\", group = GRP_ALERTS)", "bool enablePocShiftAlert  = input.bool(false, \"High-Conviction POC Migration\", group = GRP_ALERTS)", "", "// Palette", "const color C_BULL    = #26A69A", "const color C_BEAR    = #EF5350", "const color C_NEUTRAL = #787B86", "const color C_GOLD    = #F5B041", "const color C_BLUE    = #2962FF", "const color C_ORANGE  = #FF6D00", "", "// =============================================================================", "// 2. HELPERS, DATA STRUCTURES & FOOTPRINT PROFILE ANALYZER", "// =============================================================================", "fmtSignedPct(float v) =>", "    if na(v)", "        \"N/A\"", "    else", "        float r = math.round(v, 1)", "        (r > 0.0 ? \"+\" : \"\") + str.tostring(r == 0.0 ? 0.0 : r, \"0.0\") + \"%\"", "", "type ProfileResult", "    bool  valid", "    float totalVol", "    float buyVol", "    float sellVol", "    float delta", "    float pocMid", "    float vahPrice", "    float valPrice", "    int   totalBuyImb", "    int   totalSellImb", "    int   maxBuyStack", "    int   maxSellStack", "    float buyStackLow", "    float buyStackHigh", "    float sellStackLow", "    float sellStackHigh", "", "addVol(map<int, float> m, int rowIdx, float vol) =>", "    if vol > 0.0", "        map.put(m, rowIdx, nz(map.get(m, rowIdx), 0.0) + vol)", "", "analyzeProfile(", "     map<int, float> bMap,", "     map<int, float> sMap,", "     float rowSize,", "     int vaPct,", "     float imbPct,", "     int minStack", " ) =>", "    map<int, float> totMap = map.new<int, float>()", "    float sumBuy  = 0.0", "    float sumSell = 0.0", "", "    for k in map.keys(bMap)", "        float v = nz(map.get(bMap, k), 0.0)", "        if v > 0.0", "            sumBuy += v", "            map.put(totMap, k, nz(map.get(totMap, k), 0.0) + v)", "", "    for k in map.keys(sMap)", "        float v = nz(map.get(sMap, k), 0.0)", "        if v > 0.0", "            sumSell += v", "            map.put(totMap, k, nz(map.get(totMap, k), 0.0) + v)", "", "    float sumTot = sumBuy + sumSell", "    array<int> keys = map.keys(totMap)", "    int n = array.size(keys)", "", "    if n == 0 or sumTot <= 0.0", "        ProfileResult.new(false, na, na, na, na, na, na, na, 0, 0, 0, 0, na, na, na, na)", "    else", "        array.sort(keys, order.ascending)", "", "        // 1. Point of Control", "        int   pocArrIdx = 0", "        float maxRowVol = -1.0", "        for i = 0 to n - 1", "            int   r  = array.get(keys, i)", "            float rv = nz(map.get(totMap, r), 0.0)", "            if rv > maxRowVol", "                maxRowVol := rv", "                pocArrIdx := i", "", "        int   pocRowKey = array.get(keys, pocArrIdx)", "        float pocMid    = (pocRowKey + 0.5) * rowSize", "", "        // 2. Value Area", "        float targetVaVol = sumTot * (vaPct / 100.0)", "        float accVaVol    = maxRowVol", "        int   upIdx       = pocArrIdx", "        int   dnIdx       = pocArrIdx", "", "        while accVaVol < targetVaVol and (upIdx < n - 1 or dnIdx > 0)", "            float upVol = upIdx < n - 1 ? nz(map.get(totMap, array.get(keys, upIdx + 1)), 0.0) : -1.0", "            float dnVol = dnIdx > 0     ? nz(map.get(totMap, array.get(keys, dnIdx - 1)), 0.0) : -1.0", "            if upVol >= dnVol", "                upIdx    += 1", "                accVaVol += upVol", "            else", "                dnIdx    -= 1", "                accVaVol += dnVol", "", "        float vahPrice = (array.get(keys, upIdx) + 1.0) * rowSize", "        float valPrice = array.get(keys, dnIdx) * rowSize", "", "        // 3. Diagonal Imbalance & Consecutive Stacked Imbalance Scanner", "        float avgRowVol     = sumTot / n", "        float minZeroRowVol = math.max(1.0, avgRowVol * 0.5)", "", "        int   totalBuyImb   = 0", "        int   totalSellImb  = 0", "        int   maxBuyStack   = 0", "        int   maxSellStack  = 0", "        float buyStackLow   = na", "        float buyStackHigh  = na", "        float sellStackLow  = na", "        float sellStackHigh = na", "", "        int   curBuyRun     = 0", "        int   curSellRun    = 0", "        int   prevBuyRow    = -999999999", "        int   prevSellRow   = -999999999", "        float curBuyLow     = na", "        float curBuyHigh    = na", "        float curSellLow    = na", "        float curSellHigh   = na", "", "        for i = 0 to n - 1", "            int   r      = array.get(keys, i)", "            float bVol   = nz(map.get(bMap, r), 0.0)", "            float sVol   = nz(map.get(sMap, r), 0.0)", "            float sBelow = nz(map.get(sMap, r - 1), 0.0)", "            float bAbove = nz(map.get(bMap, r + 1), 0.0)", "", "            bool isBuyImb  = bVol > 0.0 and (sBelow <= 0.0 ? bVol >= minZeroRowVol : (bVol / sBelow) * 100.0 >= imbPct)", "            bool isSellImb = sVol > 0.0 and (bAbove <= 0.0 ? sVol >= minZeroRowVol : (sVol / bAbove) * 100.0 >= imbPct)", "", "            if isBuyImb", "                totalBuyImb += 1", "                if curBuyRun == 0 or r != prevBuyRow + 1", "                    curBuyRun := 1", "                    curBuyLow := r * rowSize", "                else", "                    curBuyRun += 1", "                curBuyHigh := (r + 1.0) * rowSize", "                prevBuyRow := r", "                if curBuyRun >= minStack and curBuyRun >= maxBuyStack", "                    maxBuyStack  := curBuyRun", "                    buyStackLow  := curBuyLow", "                    buyStackHigh := curBuyHigh", "            else", "                curBuyRun := 0", "", "            if isSellImb", "                totalSellImb += 1", "                if curSellRun == 0 or r != prevSellRow + 1", "                    curSellRun := 1", "                    curSellLow := r * rowSize", "                else", "                    curSellRun += 1", "                curSellHigh := (r + 1.0) * rowSize", "                prevSellRow := r", "                if curSellRun >= minStack and curSellRun >= maxSellStack", "                    maxSellStack  := curSellRun", "                    sellStackLow  := curSellLow", "                    sellStackHigh := curSellHigh", "            else", "                curSellRun := 0", "", "        ProfileResult.new(", "             true,", "             sumTot,", "             sumBuy,", "             sumSell,", "             sumBuy - sumSell,", "             pocMid,", "             vahPrice,", "             valPrice,", "             totalBuyImb,", "             totalSellImb,", "             maxBuyStack,", "             maxSellStack,", "             buyStackLow,", "             buyStackHigh,", "             sellStackLow,", "             sellStackHigh", "         )", "", "// =============================================================================", "// 3. LIVE REAL-TIME TICK ACCUMULATOR (varip \u2014 ZERO SECONDS PLAN REQUIRED)", "// =============================================================================", "float rowSize = math.max(syminfo.mintick, ticksPerRow * syminfo.mintick)", "", "var bool symbolHasVol = false", "if not na(volume) and volume > 0.0", "    symbolHasVol := true", "", "varip bool  rtWarmedUp    = false", "varip bool  isFullLiveBar = false", "varip int   lastTickBar   = -1", "varip int   liveTickCount = 0", "varip float prevTickPrice = na", "varip float prevTickVol   = 0.0", "varip int   lastTickDir   = 1", "varip map<int, float> rtBuyMap  = map.new<int, float>()", "varip map<int, float> rtSellMap = map.new<int, float>()", "", "if barstate.isrealtime", "    float curVol = nz(volume, 0.0)", "    if not rtWarmedUp", "        rtWarmedUp    := true", "        isFullLiveBar := false", "        lastTickBar   := bar_index", "        liveTickCount := 0", "        prevTickPrice := close", "        prevTickVol   := curVol", "        lastTickDir   := close >= open ? 1 : -1", "        map.clear(rtBuyMap)", "        map.clear(rtSellMap)", "    else if bar_index != lastTickBar", "        isFullLiveBar := true", "        lastTickBar   := bar_index", "        liveTickCount := 0", "        map.clear(rtBuyMap)", "        map.clear(rtSellMap)", "", "        int tickDir = close > open ? 1", "             : close < open ? -1", "             : not na(prevTickPrice) and close > prevTickPrice ? 1", "             : not na(prevTickPrice) and close < prevTickPrice ? -1", "             : lastTickDir", "        lastTickDir := tickDir", "", "        float firstVol = symbolHasVol ? curVol : 1.0", "        if firstVol > 0.0", "            int rowIdx = int(math.floor(close / rowSize))", "            if tickDir >= 0", "                addVol(rtBuyMap, rowIdx, firstVol)", "            else", "                addVol(rtSellMap, rowIdx, firstVol)", "            liveTickCount := 1", "", "        prevTickPrice := close", "        prevTickVol   := curVol", "    else", "        float dVol = symbolHasVol", "             ? math.max(0.0, curVol - prevTickVol)", "             : (not na(prevTickPrice) and close != prevTickPrice ? 1.0 : 0.0)", "", "        int tickDir = not na(prevTickPrice) and close > prevTickPrice ? 1", "             : not na(prevTickPrice) and close < prevTickPrice ? -1", "             : lastTickDir", "        lastTickDir := tickDir", "", "        if dVol > 0.0", "            int rowIdx = int(math.floor(close / rowSize))", "            if tickDir >= 0", "                addVol(rtBuyMap, rowIdx, dVol)", "            else", "                addVol(rtSellMap, rowIdx, dVol)", "            liveTickCount += 1", "", "        prevTickPrice := close", "        prevTickVol   := curVol", "", "// =============================================================================", "// 4. HISTORICAL 1-MINUTE LTF FALLBACK (WORKS ON ALL PLANS FOR 2m+ CHARTS)", "// =============================================================================", "[ltfO, ltfH, ltfL, ltfC, ltfV] = request.security_lower_tf(", "     syminfo.tickerid,", "     \"1\",", "     [open, high, low, close, volume],", "     ignore_invalid_timeframe = true", " )", "", "bool canUse1mLtf  = useHist1mLtf and timeframe.in_seconds() > 60 and not na(ltfC) and array.size(ltfC) > 0", "bool useLiveTicks = barstate.isrealtime and liveTickCount > 0", "", "ProfileResult prof = ProfileResult.new(false, na, na, na, na, na, na, na, 0, 0, 0, 0, na, na, na, na)", "string engineMode = \"NONE\"", "", "if useLiveTicks", "    prof       := analyzeProfile(rtBuyMap, rtSellMap, rowSize, vaPercent, imbalancePct, minStackCount)", "    string tag  = symbolHasVol ? \"\" : \" NO-VOL\"", "    engineMode := (isFullLiveBar ? \"LIVE TICKS (\" : \"LIVE PARTIAL (\") + str.tostring(liveTickCount) + \")\" + tag", "else if canUse1mLtf", "    map<int, float> histBuy  = map.new<int, float>()", "    map<int, float> histSell = map.new<int, float>()", "    int ltfLen = array.size(ltfC)", "    for i = 0 to ltfLen - 1", "        float o = array.get(ltfO, i)", "        float h = array.get(ltfH, i)", "        float l = array.get(ltfL, i)", "        float c = array.get(ltfC, i)", "        float rawV = array.get(ltfV, i)", "        float v = symbolHasVol ? nz(rawV, 0.0) : math.max(syminfo.mintick, h - l)", "        if v > 0.0 and not na(c)", "            float rng     = h - l", "            float buyFrac = rng > 0.0 ? (c - l) / rng : (c >= o ? 1.0 : 0.0)", "            float bVol    = v * buyFrac", "            float sVol    = v * (1.0 - buyFrac)", "            int   bRow    = int(math.floor(((h + c) * 0.5) / rowSize))", "            int   sRow    = int(math.floor(((l + c) * 0.5) / rowSize))", "            addVol(histBuy,  bRow, bVol)", "            addVol(histSell, sRow, sVol)", "    prof       := analyzeProfile(histBuy, histSell, rowSize, vaPercent, imbalancePct, minStackCount)", "    engineMode := symbolHasVol ? \"HIST 1m LTF\" : \"HIST 1m (NO VOL)\"", "else", "    float barVol = symbolHasVol ? nz(volume, 0.0) : math.max(syminfo.mintick, high - low)", "    if barVol > 0.0", "        float rng     = high - low", "        float buyFrac = rng > 0.0 ? (close - low) / rng : (close >= open ? 1.0 : 0.0)", "        float bVol    = barVol * buyFrac", "        float sVol    = barVol * (1.0 - buyFrac)", "        float estPoc  = (high + low + 2.0 * close) * 0.25", "        float estVah  = (high + close) * 0.5", "        float estVal  = (low  + close) * 0.5", "        prof       := ProfileResult.new(true, barVol, bVol, sVol, bVol - sVol, estPoc, estVah, estVal, 0, 0, 0, 0, na, na, na, na)", "        engineMode := symbolHasVol ? \"HIST OHLC\" : \"HIST OHLC (NO VOL)\"", "", "// =============================================================================", "// 5. NORMALIZED DELTA, EMA, SESSION CVD & POC DIRECTION", "// =============================================================================", "bool hasData  = prof.valid", "bool isLocked = strictConfirmed ? barstate.isconfirmed : true", "", "float totalVol      = prof.totalVol", "float barDelta      = prof.delta", "float pocMid        = prof.pocMid", "float vahPrice      = prof.vahPrice", "float valPrice      = prof.valPrice", "int   totalBuyImb   = prof.totalBuyImb", "int   totalSellImb  = prof.totalSellImb", "int   maxBuyStack   = prof.maxBuyStack", "int   maxSellStack  = prof.maxSellStack", "float buyStackLow   = prof.buyStackLow", "float buyStackHigh  = prof.buyStackHigh", "float sellStackLow  = prof.sellStackLow", "float sellStackHigh = prof.sellStackHigh", "", "float normDelta = hasData and not na(totalVol) and totalVol > 0.0 ? (barDelta / totalVol) * 100.0 : na", "", "float alpha = 2.0 / (deltaEmaLen + 1.0)", "var float confirmedDeltaEma = na", "float deltaEma = hasData and not na(normDelta)", "     ? (na(confirmedDeltaEma) ? normDelta : confirmedDeltaEma + alpha * (normDelta - confirmedDeltaEma))", "     : confirmedDeltaEma", "", "bool isNewSession = timeframe.change(\"D\")", "var float confirmedSessDelta = 0.0", "var float confirmedSessVol   = 0.0", "float curSessDelta = (isNewSession ? 0.0 : confirmedSessDelta) + (hasData ? nz(barDelta, 0.0) : 0.0)", "float curSessVol   = (isNewSession ? 0.0 : confirmedSessVol)   + (hasData ? nz(totalVol, 0.0) : 0.0)", "float sessNormCvd  = curSessVol > 0.0 ? (curSessDelta / curSessVol) * 100.0 : na", "", "var float prevConfirmedPoc = na", "int pocDir = not na(pocMid) and not na(prevConfirmedPoc)", "     ? (pocMid > prevConfirmedPoc ? 1 : pocMid < prevConfirmedPoc ? -1 : 0)", "     : 0", "", "// =============================================================================", "// 6. CONFIRMED ORDER FLOW SIGNALS (NON-REPAINTING)", "// =============================================================================", "bool rawBullStack  = hasData and not na(normDelta) and maxBuyStack  >= minStackCount and normDelta >=  minDeltaPct and close >= open", "bool rawBearStack  = hasData and not na(normDelta) and maxSellStack >= minStackCount and normDelta <= -minDeltaPct and close <= open", "", "bool rawBullAbsorb = hasData and not na(normDelta) and not na(pocMid) and normDelta <= -minDeltaPct and close > open and pocMid <= hl2", "bool rawBearAbsorb = hasData and not na(normDelta) and not na(pocMid) and normDelta >=  minDeltaPct and close < open and pocMid >= hl2", "", "bool rawPocUp      = hasData and not na(normDelta) and not na(pocMid) and pocDir ==  1 and normDelta >=  minDeltaPct and close > pocMid", "bool rawPocDown    = hasData and not na(normDelta) and not na(pocMid) and pocDir == -1 and normDelta <= -minDeltaPct and close < pocMid", "", "bool bullStackSig  = isLocked and rawBullStack", "bool bearStackSig  = isLocked and rawBearStack", "bool bullAbsorbSig = isLocked and rawBullAbsorb", "bool bearAbsorbSig = isLocked and rawBearAbsorb", "bool pocUpSig      = isLocked and rawPocUp", "bool pocDownSig    = isLocked and rawPocDown", "", "// =============================================================================", "// 7. NAKED POC & STACKED IMBALANCE ZONE LIFECYCLE (CONFIRMED BARS ONLY)", "// =============================================================================", "var array<line> npocLines = array.new<line>()", "var array<box>  imbBoxes  = array.new<box>()", "var array<bool> imbIsBuy  = array.new<bool>()", "", "if barstate.isconfirmed", "    // A. Mitigate revisited Naked POCs", "    if array.size(npocLines) > 0", "        for i = array.size(npocLines) - 1 to 0", "            line  ln  = array.get(npocLines, i)", "            float lvl = ln.get_y1()", "            if low <= lvl and high >= lvl", "                ln.set_extend(extend.none)", "                ln.set_x2(bar_index)", "                ln.set_style(line.style_dotted)", "                ln.set_color(color.new(C_NEUTRAL, 65))", "                array.remove(npocLines, i)", "", "    // B. Register new Naked POC", "    bool isHighConvBar = (not na(normDelta) and math.abs(normDelta) >= minDeltaPct) or maxBuyStack >= minStackCount or maxSellStack >= minStackCount", "    if showNakedPoc and hasData and not na(pocMid) and (not onlyHighConvNpoc or isHighConvBar)", "        color npocCol = not na(normDelta) and normDelta >= 0.0 ? color.new(C_BULL, 25) : color.new(C_BEAR, 25)", "        line newLn = line.new(", "             x1            = bar_index,", "             y1            = pocMid,", "             x2            = bar_index + 1,", "             y2            = pocMid,", "             extend        = extend.right,", "             color         = npocCol,", "             style         = line.style_dashed,", "             width         = 1,", "             force_overlay = true", "         )", "        array.push(npocLines, newLn)", "        while array.size(npocLines) > maxNakedPocs", "            line oldestLn = array.shift(npocLines)", "            oldestLn.delete()", "", "    // C. Mitigate broken Stacked Imbalance Zones", "    if array.size(imbBoxes) > 0", "        for i = array.size(imbBoxes) - 1 to 0", "            box  bx     = array.get(imbBoxes, i)", "            bool isBuy  = array.get(imbIsBuy, i)", "            bool broken = isBuy ? close < bx.get_bottom() : close > bx.get_top()", "            if broken", "                bx.set_extend(extend.none)", "                bx.set_right(bar_index)", "                bx.set_bgcolor(color.new(C_NEUTRAL, 92))", "                bx.set_border_color(color.new(C_NEUTRAL, 75))", "                array.remove(imbBoxes, i)", "                array.remove(imbIsBuy, i)", "", "    // D. Draw newly confirmed Stacked Imbalance Zones", "    if showImbZones and rawBullStack and not na(buyStackHigh) and not na(buyStackLow)", "        box bxBuy = box.new(", "             left          = bar_index,", "             top           = buyStackHigh,", "             right         = bar_index + 1,", "             bottom        = buyStackLow,", "             border_color  = color.new(C_BULL, 35),", "             border_width  = 1,", "             bgcolor       = color.new(C_BULL, 84),", "             extend        = extend.right,", "             force_overlay = true", "         )", "        array.push(imbBoxes, bxBuy)", "        array.push(imbIsBuy, true)", "", "    if showImbZones and rawBearStack and not na(sellStackHigh) and not na(sellStackLow)", "        box bxSell = box.new(", "             left          = bar_index,", "             top           = sellStackHigh,", "             right         = bar_index + 1,", "             bottom        = sellStackLow,", "             border_color  = color.new(C_BEAR, 35),", "             border_width  = 1,", "             bgcolor       = color.new(C_BEAR, 84),", "             extend        = extend.right,", "             force_overlay = true", "         )", "        array.push(imbBoxes, bxSell)", "        array.push(imbIsBuy, false)", "", "    while array.size(imbBoxes) > maxImbZones", "        box oldestBx = array.shift(imbBoxes)", "        array.shift(imbIsBuy)", "        oldestBx.delete()", "", "// =============================================================================", "// 8. PLOTS \u2014 OSCILLATOR PANE (-100% TO +100%)", "// =============================================================================", "hline(0,    \"Zero Line\", color = color.new(C_NEUTRAL, 45), linestyle = hline.style_solid)", "hline(100,  \"+100%\",     color = color.new(C_NEUTRAL, 80), linestyle = hline.style_dotted)", "hline(-100, \"-100%\",     color = color.new(C_NEUTRAL, 80), linestyle = hline.style_dotted)", "", "plot( minDeltaPct, \"+Delta Threshold\", color = color.new(C_BULL, 70), linewidth = 1)", "plot(-minDeltaPct, \"-Delta Threshold\", color = color.new(C_BEAR, 70), linewidth = 1)", "", "color deltaHistColor = na(normDelta) ? na", "     : normDelta >=  minDeltaPct ? C_BULL", "     : normDelta >=  0.0         ? color.new(C_BULL, 55)", "     : normDelta <= -minDeltaPct ? C_BEAR", "     : color.new(C_BEAR, 55)", "", "plot(showDeltaHist  and hasData and isLocked ? normDelta   : na, \"Normalized Delta %\",       color = deltaHistColor, style = plot.style_columns, linewidth = 2)", "plot(showDeltaEma   and hasData and isLocked ? deltaEma    : na, \"Normalized Delta % EMA\",   color = C_GOLD,         linewidth = 2)", "plot(showSessionCvd and hasData and isLocked ? sessNormCvd : na, \"Session Normalized CVD %\", color = C_BLUE,         linewidth = 2)", "", "// =============================================================================", "// 9. PLOTS \u2014 MAIN CHART OVERLAY (force_overlay = true)", "// =============================================================================", "color pocColor = pocDir == 1 ? C_BULL : pocDir == -1 ? C_BEAR : C_GOLD", "", "plot(showPocLine and hasData and isLocked ? pocMid : na, \"Bar POC\", color = pocColor, style = plot.style_stepline, linewidth = 2, force_overlay = true)", "", "pVah = plot(showVaBands and hasData and isLocked ? vahPrice : na, \"Bar VAH\", color = color.new(C_BLUE,   50), style = plot.style_stepline, linewidth = 1, force_overlay = true)", "pVal = plot(showVaBands and hasData and isLocked ? valPrice : na, \"Bar VAL\", color = color.new(C_ORANGE, 50), style = plot.style_stepline, linewidth = 1, force_overlay = true)", "fill(pVah, pVal, color = showVaBands ? color.new(C_BLUE, 92) : na, title = \"Value Area Fill\")", "", "plotshape(showSignals and bullStackSig,  title = \"Bull Stacked Imbalance\", style = shape.triangleup,   location = location.belowbar, color = C_BULL, size = size.tiny, force_overlay = true)", "plotshape(showSignals and bearStackSig,  title = \"Bear Stacked Imbalance\", style = shape.triangledown, location = location.abovebar, color = C_BEAR, size = size.tiny, force_overlay = true)", "plotshape(showSignals and bullAbsorbSig, title = \"Bull Absorption\",        style = shape.diamond,      location = location.belowbar, color = C_GOLD, size = size.tiny, force_overlay = true)", "plotshape(showSignals and bearAbsorbSig, title = \"Bear Absorption\",        style = shape.diamond,      location = location.abovebar, color = C_GOLD, size = size.tiny, force_overlay = true)", "", "// =============================================================================", "// 10. REAL-TIME ORDER FLOW HUD TABLE (MAIN CHART)", "// =============================================================================", "var table hud = showHud ? table.new(", "     position      = position.top_right,", "     columns       = 2,", "     rows          = 8,", "     bgcolor       = color.new(#131722, 12),", "     border_color  = color.new(#363A45, 30),", "     border_width  = 1,", "     frame_color   = color.new(#363A45, 20),", "     frame_width   = 1,", "     force_overlay = true", " ) : na", "", "if showHud and barstate.islast and not na(hud)", "    string barStatusTxt = barstate.isconfirmed ? \"LOCKED\" : \"DEVELOPING\"", "    color  barStatusCol = barstate.isconfirmed ? C_BULL : C_GOLD", "    color  engineCol    = useLiveTicks ? (isFullLiveBar ? C_BULL : C_GOLD) : color.silver", "", "    string regimeTxt = rawBullStack  ? \"BULL STACK (\" + str.tostring(maxBuyStack)  + \")\"", "         : rawBearStack  ? \"BEAR STACK (\" + str.tostring(maxSellStack) + \")\"", "         : rawBullAbsorb ? \"BULL ABSORPTION\"", "         : rawBearAbsorb ? \"BEAR ABSORPTION\"", "         : rawPocUp      ? \"POC MIGRATION UP\"", "         : rawPocDown    ? \"POC MIGRATION DOWN\"", "         : \"NEUTRAL\"", "", "    color regimeCol = (rawBullStack or rawBullAbsorb or rawPocUp) ? C_BULL", "         : (rawBearStack or rawBearAbsorb or rawPocDown) ? C_BEAR", "         : C_NEUTRAL", "", "    string ndTxt  = hasData ? fmtSignedPct(normDelta)   : \"N/A\"", "    string cvdTxt = hasData ? fmtSignedPct(sessNormCvd) : \"N/A\"", "    string pocTxt = hasData and not na(pocMid) ? str.tostring(pocMid, format.mintick) : \"N/A\"", "    string vaTxt  = hasData and not na(vahPrice) and not na(valPrice)", "         ? str.tostring(valPrice, format.mintick) + \" - \" + str.tostring(vahPrice, format.mintick)", "         : \"N/A\"", "    string imbTxt = hasData", "         ? \"B:\" + str.tostring(totalBuyImb) + \" (S\" + str.tostring(maxBuyStack) + \") | S:\" + str.tostring(totalSellImb) + \" (S\" + str.tostring(maxSellStack) + \")\"", "         : \"N/A\"", "", "    color ndCol  = not na(normDelta)   and normDelta   >= 0.0 ? C_BULL : C_BEAR", "    color cvdCol = not na(sessNormCvd) and sessNormCvd >= 0.0 ? C_BULL : C_BEAR", "", "    table.cell(hud, 0, 0, \"ORDER FLOW\",    text_color = color.white,  text_halign = text.align_left,  text_size = size.small, bgcolor = color.new(#1E222D, 0))", "    table.cell(hud, 1, 0, barStatusTxt,    text_color = barStatusCol, text_halign = text.align_right, text_size = size.small, bgcolor = color.new(#1E222D, 0))", "", "    table.cell(hud, 0, 1, \"Engine\",        text_color = color.silver, text_halign = text.align_left,  text_size = size.small)", "    table.cell(hud, 1, 1, engineMode,      text_color = engineCol,    text_halign = text.align_right, text_size = size.small)", "", "    table.cell(hud, 0, 2, \"Norm Delta %\",  text_color = color.silver, text_halign = text.align_left,  text_size = size.small)", "    table.cell(hud, 1, 2, ndTxt,           text_color = ndCol,        text_halign = text.align_right, text_size = size.small)", "", "    table.cell(hud, 0, 3, \"Session CVD %\", text_color = color.silver, text_halign = text.align_left,  text_size = size.small)", "    table.cell(hud, 1, 3, cvdTxt,          text_color = cvdCol,       text_halign = text.align_right, text_size = size.small)", "", "    table.cell(hud, 0, 4, \"Bar POC\",       text_color = color.silver, text_halign = text.align_left,  text_size = size.small)", "    table.cell(hud, 1, 4, pocTxt,          text_color = pocColor,     text_halign = text.align_right, text_size = size.small)", "", "    table.cell(hud, 0, 5, \"Value Area\",    text_color = color.silver, text_halign = text.align_left,  text_size = size.small)", "    table.cell(hud, 1, 5, vaTxt,           text_color = color.white,  text_halign = text.align_right, text_size = size.small)", "", "    table.cell(hud, 0, 6, \"Imbalances\",    text_color = color.silver, text_halign = text.align_left,  text_size = size.small)", "    table.cell(hud, 1, 6, imbTxt,          text_color = color.white,  text_halign = text.align_right, text_size = size.small)", "", "    table.cell(hud, 0, 7, \"State\",         text_color = color.silver, text_halign = text.align_left,  text_size = size.small)", "    table.cell(hud, 1, 7, regimeTxt,       text_color = regimeCol,    text_halign = text.align_right, text_size = size.small)", "", "// =============================================================================", "// 11. NON-REPAINTING ALERTS & CONFIRMED STATE COMMIT", "// =============================================================================", "if barstate.isconfirmed", "    if enableBuyStackAlert and rawBullStack", "        alert(", "             str.format(\"{0} ({1}) [{2}] | BULL STACK ({3} rows) | Norm Delta: {4} | POC: {5} | Close: {6}\",", "                 syminfo.ticker, timeframe.period, engineMode, maxBuyStack,", "                 fmtSignedPct(normDelta), str.tostring(pocMid, format.mintick), str.tostring(close, format.mintick)),", "             alert.freq_once_per_bar_close", "         )", "    if enableSellStackAlert and rawBearStack", "        alert(", "             str.format(\"{0} ({1}) [{2}] | BEAR STACK ({3} rows) | Norm Delta: {4} | POC: {5} | Close: {6}\",", "                 syminfo.ticker, timeframe.period, engineMode, maxSellStack,", "                 fmtSignedPct(normDelta), str.tostring(pocMid, format.mintick), str.tostring(close, format.mintick)),", "             alert.freq_once_per_bar_close", "         )", "    if enableAbsorbAlert and rawBullAbsorb", "        alert(", "             str.format(\"{0} ({1}) [{2}] | BULL ABSORPTION | Norm Delta: {3} | POC: {4} | Close: {5}\",", "                 syminfo.ticker, timeframe.period, engineMode,", "                 fmtSignedPct(normDelta), str.tostring(pocMid, format.mintick), str.tostring(close, format.mintick)),", "             alert.freq_once_per_bar_close", "         )", "    if enableAbsorbAlert and rawBearAbsorb", "        alert(", "             str.format(\"{0} ({1}) [{2}] | BEAR ABSORPTION | Norm Delta: {3} | POC: {4} | Close: {5}\",", "                 syminfo.ticker, timeframe.period, engineMode,", "                 fmtSignedPct(normDelta), str.tostring(pocMid, format.mintick), str.tostring(close, format.mintick)),", "             alert.freq_once_per_bar_close", "         )", "    if enablePocShiftAlert and rawPocUp", "        alert(", "             str.format(\"{0} ({1}) [{2}] | POC MIGRATION UP | POC: {3} | Norm Delta: {4}\",", "                 syminfo.ticker, timeframe.period, engineMode,", "                 str.tostring(pocMid, format.mintick), fmtSignedPct(normDelta)),", "             alert.freq_once_per_bar_close", "         )", "    if enablePocShiftAlert and rawPocDown", "        alert(", "             str.format(\"{0} ({1}) [{2}] | POC MIGRATION DOWN | POC: {3} | Norm Delta: {4}\",", "                 syminfo.ticker, timeframe.period, engineMode,", "                 str.tostring(pocMid, format.mintick), fmtSignedPct(normDelta)),", "             alert.freq_once_per_bar_close", "         )", "", "    confirmedSessDelta := curSessDelta", "    confirmedSessVol   := curSessVol", "    if hasData and not na(normDelta)", "        confirmedDeltaEma := deltaEma", "    if hasData and not na(pocMid)", "        prevConfirmedPoc := pocMid", "", "alertcondition(bullStackSig,  title = \"Bullish Stacked Imbalance\", message = \"{{ticker}} ({{interval}}): Confirmed Bullish Stacked Imbalance at {{close}}\")", "alertcondition(bearStackSig,  title = \"Bearish Stacked Imbalance\", message = \"{{ticker}} ({{interval}}): Confirmed Bearish Stacked Imbalance at {{close}}\")", "alertcondition(bullAbsorbSig, title = \"Bullish Absorption\",        message = \"{{ticker}} ({{interval}}): Confirmed Bullish Delta Absorption at {{close}}\")", "alertcondition(bearAbsorbSig, title = \"Bearish Absorption\",        message = \"{{ticker}} ({{interval}}): Confirmed Bearish Delta Absorption at {{close}}\")"].join('\n'));
  I('orderflow', 'Approx Order Flow (candle delta, HUD & alerts)', 'Volume', [
    'indicator("Approx Order Flow (candle delta)", shorttitle = "Approx OF", overlay = false)',
    'len     = input.int(5, "Delta EMA length", minval = 1)',
    'minPct  = input.float(25.0, "High-conviction delta %", minval = 0.0, maxval = 100.0)',
    'showAbs = input.bool(true, "Absorption markers")',
    '',
    'rng     = high - low',
    'buyFrac = rng > 0 ? (close - low) / rng : 0.5',
    'bVol    = volume * buyFrac',
    'sVol    = volume - bVol',
    'bDelta  = bVol - sVol',
    'nDelta  = volume > 0 ? bDelta / volume * 100 : 0.0',
    'dEma    = ta.ema(nDelta, len)',
    '',
    'newDay  = timeframe.change("D")',
    'var float cumD = 0.0',
    'var float cumV = 0.0',
    'if newDay',
    '    cumD := 0.0',
    '    cumV := 0.0',
    'cumD += bDelta',
    'cumV += volume',
    'cvdPct  = cumV > 0 ? cumD / cumV * 100 : 0.0',
    '',
    'bullAbs = showAbs and nDelta <= -minPct and close > open',
    'bearAbs = showAbs and nDelta >= minPct and close < open',
    'var string lastSig = "NONE"',
    'if bullAbs',
    '    lastSig := "BULL ABSORPTION"',
    'if bearAbs',
    '    lastSig := "BEAR ABSORPTION"',
    '',
    'hline(0, "Zero", color = color.new(#787B86, 45))',
    'plot(nDelta, "Norm delta %", color = nDelta >= 0 ? color.new(#26A69A, 40) : color.new(#EF5350, 40), style = plot.style_columns)',
    'plot(dEma, "Delta EMA", color = #F5B041, linewidth = 2)',
    'plot(cvdPct, "Session CVD %", color = #2962FF, linewidth = 2)',
    '',
    'plotshape(bullAbs, "Bull absorption", shape.triangleup, location.bottom, #26A69A, size = size.tiny)',
    'plotshape(bearAbs, "Bear absorption", shape.triangledown, location.top, #EF5350, size = size.tiny)',
    'alertcondition(bullAbs, "Bullish absorption (approx)", "{{ticker}} ({{interval}}): bullish absorption at {{close}}")',
    'alertcondition(bearAbs, "Bearish absorption (approx)", "{{ticker}} ({{interval}}): bearish absorption at {{close}}")',
    '',
    'var table hud = table.new(position.top_right, 2, 4, bgcolor = color.new(#131722, 12))',
    'if barstate.islast',
    '    table.cell(hud, 0, 0, "Approx delta %", text_color = color.silver)',
    '    table.cell(hud, 1, 0, str.tostring(nDelta, "+#.0;-#.0;0.0") + "%", text_color = nDelta >= 0 ? #26A69A : #EF5350)',
    '    table.cell(hud, 0, 1, "Session CVD %", text_color = color.silver)',
    '    table.cell(hud, 1, 1, str.tostring(cvdPct, "+#.0;-#.0;0.0") + "%", text_color = cvdPct >= 0 ? #26A69A : #EF5350)',
    '    table.cell(hud, 0, 2, "Last signal", text_color = color.silver)',
    '    table.cell(hud, 1, 2, lastSig, text_color = color.white)',
    '    table.cell(hud, 0, 3, "Data", text_color = color.silver)',
    '    table.cell(hud, 1, 3, "candles, estimated", text_color = color.white)',
  ].join('\n'));

  list.push({ key: 'mfaema', name: 'Multi-Factor Adaptive Trend EMA (MF-AEMA): ORB adaptive EMA, regime flips', cat: 'Trend', code: "//@version=6\nindicator(\n     title            = \"Multi-Factor Adaptive Trend EMA [MF-AEMA]\",\n     shorttitle       = \"MF-AEMA\",\n     overlay          = true,\n     max_labels_count = 500\n )\n\n// ============================================================================\n// 1. TYPES & HELPER FUNCTIONS\n// ============================================================================\ntype FilterState\n    float level    = na\n    float velocity = 0.0\n    float aema     = na\n\nmethod step(\n     FilterState this,\n     float       val,\n     float       alpha,\n     float       damp,\n     float       velGain,\n     float       deadband,\n     bool        doReset,\n     bool        isActive\n ) =>\n    if not na(val)\n        if doReset\n            this.level    := val\n            this.velocity := 0.0\n            this.aema     := val\n        else if isActive\n            if na(this.level)\n                this.level    := val\n                this.velocity := 0.0\n                this.aema     := val\n            else\n                float prevLvl  = this.level\n                float fcst     = prevLvl + damp * this.velocity\n                this.level    := alpha * val + (1.0 - alpha) * fcst\n                float beta     = math.min(1.0, alpha * velGain)\n                this.velocity := beta * (this.level - prevLvl) + (1.0 - beta) * this.velocity\n                if math.abs(this.level - this.aema) >= deadband\n                    this.aema := this.level\n    this.aema\n\n// Unconditional ER & composite alpha helpers (Pine v6 global-safe)\ncalcER(float s, int len) =>\n    float safeS  = nz(s, close)\n    float netChg = math.abs(safeS - nz(safeS[len], safeS))\n    float diff   = math.abs(safeS - nz(safeS[1], safeS))\n    float pSum   = math.sum(diff, len)\n    pSum > 0.0 ? math.min(1.0, netChg / pSum) : 0.0\n\ncalcAdaptive(\n     float erVal,\n     float fracTrend,\n     float erWt,\n     float vImpact,\n     float vNorm,\n     float vBoost,\n     float aFast,\n     float aSlow,\n     float sensExp\n ) =>\n    float bScore = erWt * erVal + (1.0 - erWt) * fracTrend\n    float dBias  = (bScore - 0.45) * 2.0\n    float vMod   = 1.0 + vImpact * dBias * (vNorm - 0.5)\n    float cScore = math.max(0.0, math.min(1.0, bScore * vMod * vBoost))\n    float aRaw   = aSlow + math.pow(cScore, sensExp) * (aFast - aSlow)\n    float aOut   = math.max(aSlow, math.min(aFast, aRaw))\n    [cScore, aOut]\n\n// ============================================================================\n// 2. INPUTS\n// ============================================================================\nconst string GRP_ORB    = \"ORB & Session Source\"\nconst string GRP_CORE   = \"Core Adaptive Engine\"\nconst string GRP_REGIME = \"Volatility & Volume Modulation\"\nconst string GRP_FILTER = \"Holt Velocity & Anti-Whipsaw Filter\"\nconst string GRP_VIS    = \"Visuals & HUD\"\n\nstring srcMode         = input.string(\"Both (ORB High & Low)\", \"Source Mode\", options = [\"ORB High\", \"ORB Low\", \"Both (ORB High & Low)\", \"External / Custom Source\"], group = GRP_ORB, tooltip = \"Select built-in ORB High, ORB Low, Both (dual ORB lines + clouds), or External / Custom Source.\")\nfloat  extSrc          = input.source(close, \"External / Custom Source\", group = GRP_ORB, tooltip = \"Used when Source Mode is set to External / Custom Source (also accepts another indicator's plot).\")\nstring orbMethod       = input.string(\"Duration (Minutes)\", \"ORB Window Method\", options = [\"Duration (Minutes)\", \"Custom ORB Time\"], group = GRP_ORB)\nint    orbMinutes      = input.int(15, \"ORB Duration (Minutes)\", minval = 1, maxval = 240, group = GRP_ORB, tooltip = \"Used when ORB Window Method = Duration (Minutes). Default 15m (e.g. 09:15-09:30 on NSE).\")\nstring orbTimeWin      = input.session(\"0915-0930\", \"Custom ORB Time Window\", group = GRP_ORB, tooltip = \"Used when ORB Window Method = Custom ORB Time.\")\nstring sessMode        = input.string(\"Exchange Regular Session\", \"Session Type\", options = [\"Exchange Regular Session\", \"Exchange Full Session\", \"Custom Session\"], group = GRP_ORB)\nstring customSession   = input.session(\"0915-1530\", \"Custom Session Window\", group = GRP_ORB, tooltip = \"Used when Session Type = Custom Session.\")\nstring sessTz          = input.string(\"Exchange\", \"Timezone\", options = [\"Exchange\", \"Asia/Kolkata\", \"UTC\", \"America/New_York\", \"America/Chicago\", \"Europe/London\", \"Asia/Tokyo\"], group = GRP_ORB)\nbool   useSessionStart = input.bool(false, \"Hard Reset at Session Open\", group = GRP_ORB, tooltip = \"OFF = smooth step transition across sessions (like a continuous EMA on ORB). ON = hard reset with visual break at each session open.\")\nbool   hideOutsideSess = input.bool(false, \"Hide Outside Custom Session\", group = GRP_ORB)\n\nint    fastLen         = input.int(6,    \"Fast EMA Limit\",          minval = 2,  maxval = 50,  group = GRP_CORE)\nint    slowLen         = input.int(80,   \"Slow EMA Limit\",          minval = 10, maxval = 300, group = GRP_CORE)\nint    erLen           = input.int(14,   \"Efficiency Ratio Length\", minval = 4,  maxval = 100, group = GRP_CORE)\nint    fractalLenRaw   = input.int(20,   \"Fractal Window (Even)\",   minval = 6,  maxval = 100, step = 2, group = GRP_CORE)\nfloat  erWeight        = input.float(0.50, \"ER vs. Fractal Weight\", minval = 0.0, maxval = 1.0, step = 0.05, group = GRP_CORE)\nfloat  sensitivityExp  = input.float(2.0,  \"Non-Linear Curve Exponent\", minval = 1.0, maxval = 4.0, step = 0.1, group = GRP_CORE)\n\nint    volFastLen      = input.int(7,    \"Fast ATR Length\",         minval = 2,  maxval = 50,  group = GRP_REGIME)\nint    volSlowLen      = input.int(42,   \"Baseline ATR Length\",     minval = 10, maxval = 200, group = GRP_REGIME)\nfloat  volImpact       = input.float(0.60, \"Volatility Regime Impact\", minval = 0.0, maxval = 1.5, step = 0.05, group = GRP_REGIME)\nbool   useVolume       = input.bool(true, \"Enable Relative Volume Boost\", group = GRP_REGIME)\n\nfloat  trendDamp       = input.float(0.30, \"Holt Velocity Damping (\u03c6)\", minval = 0.0, maxval = 0.90, step = 0.05, group = GRP_FILTER)\nfloat  velocityGain    = input.float(0.35, \"Velocity Beta Multiplier\",  minval = 0.05, maxval = 1.0, step = 0.05, group = GRP_FILTER)\nfloat  deadbandMult    = input.float(0.15, \"Noise Deadband (ATR Mult)\", minval = 0.0, maxval = 1.0,  step = 0.05, group = GRP_FILTER)\nfloat  flipMult        = input.float(0.50, \"Trend Flip Buffer (ATR Mult)\", minval = 0.0, maxval = 3.0, step = 0.1, group = GRP_FILTER)\nfloat  bandMult        = input.float(1.50, \"Volatility Cloud (ATR Mult)\",  minval = 0.5, maxval = 5.0, step = 0.1, group = GRP_FILTER)\nfloat  chopThreshold   = input.float(0.28, \"Chop Regime Score Threshold\",  minval = 0.05, maxval = 0.60, step = 0.02, group = GRP_FILTER)\n\nbool   showBands       = input.bool(true,  \"Show Volatility Cloud(s)\",  group = GRP_VIS)\nbool   showOrbLevels   = input.bool(false, \"Show Raw ORB Reference Lines\", group = GRP_VIS)\nbool   showSignals     = input.bool(true,  \"Show Regime Flip Signals\",  group = GRP_VIS)\nbool   showSessStart   = input.bool(false, \"Mark Session Reset Bars\",   group = GRP_VIS)\nbool   colorBars       = input.bool(false, \"Color Chart Bars\",          group = GRP_VIS)\nbool   showHud         = input.bool(true,  \"Show Telemetry Table\",      group = GRP_VIS)\ncolor  colBull         = input.color(#00E676, \"Bullish Color\",          group = GRP_VIS)\ncolor  colBear         = input.color(#FF5252, \"Bearish Color\",          group = GRP_VIS)\ncolor  colOrbHi        = input.color(#FF9800, \"ORB High / Neutral Color\", group = GRP_VIS)\ncolor  colOrbLo        = input.color(#FFD600, \"ORB Low Color\",          group = GRP_VIS)\n\n// Validate structural lengths\nint fullLen  = fractalLenRaw % 2 == 0 ? fractalLenRaw : fractalLenRaw + 1\nint halfLen  = math.max(2, int(fullLen / 2))\nint safeFast = math.min(fastLen, slowLen - 1)\nint safeSlow = math.max(slowLen, safeFast + 1)\n\nbool isOrbHigh = srcMode == \"ORB High\"\nbool isOrbLow  = srcMode == \"ORB Low\"\nbool isOrbBoth = srcMode == \"Both (ORB High & Low)\"\nbool isOrbMode = isOrbHigh or isOrbLow or isOrbBoth\n\n// ============================================================================\n// 3. SESSION & OPENING RANGE (ORB) ENGINE\n// ============================================================================\nstring tz = sessTz == \"Exchange\" ? syminfo.timezone : sessTz\n\narray<string> colonParts = str.split(customSession, \":\")\nstring        sessBody   = array.size(colonParts) > 0 ? str.trim(array.get(colonParts, 0)) : \"0915-1530\"\narray<string> dashParts  = str.split(sessBody, \"-\")\nstring        startStr   = array.size(dashParts) > 0 ? str.trim(array.get(dashParts, 0)) : \"0915\"\nint           startHr    = str.length(startStr) >= 4 ? int(nz(str.tonumber(str.substring(startStr, 0, 2)), 9)) : 9\nint           startMn    = str.length(startStr) >= 4 ? int(nz(str.tonumber(str.substring(startStr, 2, 4)), 15)) : 15\nint           startTotMn = startHr * 60 + startMn\nint           barTotMn   = hour(time, tz) * 60 + minute(time, tz)\nint           anchorTs   = barTotMn >= startTotMn ? time : time - (barTotMn + 120) * 60000\nint           sessKey    = year(anchorTs, tz) * 10000 + month(anchorTs, tz) * 100 + dayofmonth(anchorTs, tz)\n\nbool inCustomSess     = not na(time(timeframe.period, customSession, tz))\nbool prevInCustomSess = inCustomSess[1]\nint  prevSessKey      = nz(sessKey[1], -1)\nbool isNewCustomSess  = inCustomSess and (not prevInCustomSess or sessKey != prevSessKey)\n\nbool isNewSession = timeframe.isintraday and (\n     sessMode == \"Custom Session\" ? isNewCustomSess :\n     sessMode == \"Exchange Regular Session\" ? session.isfirstbar_regular :\n     session.isfirstbar\n )\n\n// Custom ORB time window detection (e.g. 0915-0930)\nbool inCustomOrb     = not na(time(timeframe.period, orbTimeWin, tz))\nbool prevInCustomOrb = inCustomOrb[1]\nbool isNewCustomOrb  = timeframe.isintraday and inCustomOrb and (not prevInCustomOrb or isNewSession)\n\nbool useCustomOrbWin = orbMethod == \"Custom ORB Time\"\nbool isOrbReset      = useCustomOrbWin ? isNewCustomOrb : isNewSession\n\nbool isSessionStart  = useSessionStart and timeframe.isintraday and isOrbReset\nbool inActiveSess    = not timeframe.isintraday or sessMode != \"Custom Session\" or not hideOutsideSess or inCustomSess\n\n// Opening Range High / Low tracking\nvar int   orbStartTs = na\nvar float orbHigh    = na\nvar float orbLow     = na\n\nint  orbMs       = orbMinutes * 60000\nbool inOrbWindow = false\n\nif not timeframe.isintraday\n    orbHigh := high\n    orbLow  := low\nelse if isOrbReset\n    orbStartTs  := time\n    orbHigh     := high\n    orbLow      := low\n    inOrbWindow := true\nelse if useCustomOrbWin ? inCustomOrb : (not na(orbStartTs) and (time - orbStartTs) < orbMs)\n    orbHigh     := na(orbHigh) ? high : math.max(orbHigh, high)\n    orbLow      := na(orbLow)  ? low  : math.min(orbLow, low)\n    inOrbWindow := true\nelse if na(orbHigh)\n    orbHigh := high\n    orbLow  := low\n\n// Resolve primary and secondary filter sources\nfloat primarySrc   = isOrbHigh or isOrbBoth ? orbHigh : isOrbLow ? orbLow : extSrc\nfloat secondarySrc = orbLow\n\n// ============================================================================\n// 4. MULTI-FACTOR ADAPTIVE METRICS\n// ============================================================================\n// Factor 1: Kaufman Efficiency Ratio directly on the source(s)\n// (Replicates exact step-snap + flat-lock behavior on ORB High / ORB Low)\nfloat erMain = calcER(primarySrc, erLen)\nfloat erLow  = calcER(secondarySrc, erLen)\n\n// Factor 2: Ehlers Fractal Dimension Index\nfloat hi1 = ta.highest(high, halfLen)\nfloat lo1 = ta.lowest(low, halfLen)\nfloat hi2 = nz(hi1[halfLen], hi1)\nfloat lo2 = nz(lo1[halfLen], lo1)\nfloat hi3 = ta.highest(high, fullLen)\nfloat lo3 = ta.lowest(low, fullLen)\n\nfloat n1 = (hi1 - lo1) / halfLen\nfloat n2 = (hi2 - lo2) / halfLen\nfloat n3 = (hi3 - lo3) / fullLen\n\nfloat fdiRaw       = (n1 > 0.0 and n2 > 0.0 and n3 > 0.0) ? (math.log(n1 + n2) - math.log(n3)) / math.log(2.0) : 1.5\nfloat fdi          = math.max(1.0, math.min(2.0, nz(fdiRaw, 1.5)))\nfloat fractalTrend = 2.0 - fdi\n\n// Factor 3 & 4: Volatility Regime & Relative Volume Modulation\nfloat atrFast  = nz(ta.atr(volFastLen), 0.0)\nfloat atrSlow  = nz(ta.atr(volSlowLen), 0.0)\nfloat volRatio = atrSlow > 0.0 ? atrFast / atrSlow : 1.0\nfloat volNorm  = 1.0 / (1.0 + math.exp(-2.0 * (volRatio - 1.0)))\n\nbool  hasVolData = not na(volume) and volume > 0.0\nfloat volSma     = nz(ta.sma(nz(volume, 0.0), erLen), 0.0)\nfloat rvol       = (useVolume and hasVolData and volSma > 0.0) ? volume / volSma : 1.0\nfloat rvolClamp  = math.max(-3.0, math.min(3.0, rvol - 1.0))\nfloat exp2x      = math.exp(2.0 * rvolClamp)\nfloat tanhVal    = (exp2x - 1.0) / (exp2x + 1.0)\nfloat volBoost   = (useVolume and hasVolData) ? (1.0 + 0.25 * tanhVal) : 1.0\n\n// Composite Score & Dynamic Smoothing Alpha\nfloat alphaFast = 2.0 / (safeFast + 1.0)\nfloat alphaSlow = 2.0 / (safeSlow + 1.0)\n\n[compMain, alphaMain] = calcAdaptive(erMain, fractalTrend, erWeight, volImpact, volNorm, volBoost, alphaFast, alphaSlow, sensitivityExp)\n[compLow,  alphaLow]  = calcAdaptive(erLow,  fractalTrend, erWeight, volImpact, volNorm, volBoost, alphaFast, alphaSlow, sensitivityExp)\n\nfloat effPeriod = (2.0 / alphaMain) - 1.0\n\n// ============================================================================\n// 5. HOLT DAMPED DOUBLE-EXPONENTIAL FILTER(S)\n// ============================================================================\nvar FilterState mainState = FilterState.new()\nvar FilterState lowState  = FilterState.new()\n\nfloat deadband = atrSlow * deadbandMult\nfloat aemaMain = mainState.step(primarySrc,   alphaMain, trendDamp, velocityGain, deadband, isSessionStart, inActiveSess)\nfloat aemaLow  = lowState.step(secondarySrc,  alphaLow,  trendDamp, velocityGain, deadband, isSessionStart, inActiveSess)\n\n// ============================================================================\n// 6. VOLATILITY CLOUDS & TREND STATE MACHINE\n// ============================================================================\nfloat bandDist    = atrSlow * bandMult\nfloat upperMain   = aemaMain + bandDist\nfloat lowerMain   = aemaMain - bandDist\nfloat upperLow    = aemaLow  + bandDist\nfloat lowerLow    = aemaLow  - bandDist\nfloat flipBuf     = atrSlow * flipMult\n\nfloat prevMain    = nz(aemaMain[1], aemaMain)\nfloat prevLow     = nz(aemaLow[1], aemaLow)\nbool  isChopMain  = compMain < chopThreshold\nbool  isChopLow   = compLow  < chopThreshold\nbool  prevChop    = isChopMain[1]\n\nfloat upperRef    = aemaMain\nfloat lowerRef    = isOrbBoth ? aemaLow : aemaMain\nbool  bullSlopeOk = isOrbMode ? (aemaMain >= prevMain) : (aemaMain > prevMain)\nbool  bearSlopeOk = isOrbBoth ? (aemaLow  <= prevLow)  : isOrbMode ? (aemaMain <= prevMain) : (aemaMain < prevMain)\n\nvar int trendDir = 0\nif isSessionStart\n    trendDir := 0\nelse if inActiveSess and not na(upperRef) and not na(lowerRef)\n    if close > upperRef + flipBuf and bullSlopeOk\n        trendDir := 1\n    else if close < lowerRef - flipBuf and bearSlopeOk\n        trendDir := -1\n\nint  prevTrend = nz(trendDir[1], 0)\nint  warmup    = math.max(fullLen, volSlowLen)\nbool canSignal = bar_index > warmup and inActiveSess and not isSessionStart\nbool bullFlip  = canSignal and trendDir == 1  and prevTrend != 1\nbool bearFlip  = canSignal and trendDir == -1 and prevTrend != -1\nbool chopStart = canSignal and isChopMain and not prevChop\n\n// ============================================================================\n// 7. VISUALIZATION & PLOTTING\n// ============================================================================\ncolor neutralMain  = isOrbLow ? colOrbLo : colOrbHi\ncolor baseColMain  = trendDir == 1 ? colBull : trendDir == -1 ? colBear : neutralMain\ncolor mainLineCol  = isChopMain ? color.from_gradient(compMain, 0.0, chopThreshold, neutralMain, baseColMain) : baseColMain\n\ncolor baseColLow   = trendDir == 1 ? colBull : trendDir == -1 ? colBear : colOrbLo\ncolor lowLineCol   = isChopLow  ? color.from_gradient(compLow,  0.0, chopThreshold, colOrbLo,    baseColLow)  : baseColLow\n\n// Clean line breaks only when Hard Session Reset is enabled\ncolor segMainCol   = isSessionStart ? color(na) : mainLineCol\ncolor segMainBCol  = isSessionStart ? color(na) : color.new(mainLineCol, 65)\ncolor segMainFill  = (showBands and inActiveSess and not isSessionStart) ? color.new(mainLineCol, 88) : color(na)\n\ncolor segLowCol    = isSessionStart ? color(na) : lowLineCol\ncolor segLowBCol   = isSessionStart ? color(na) : color.new(lowLineCol, 65)\ncolor segLowFill   = (showBands and isOrbBoth and inActiveSess and not isSessionStart) ? color.new(lowLineCol, 88) : color(na)\n\n// Primary line (ORB High / ORB Low / External Source) + its Volatility Cloud\npMain      = plot(inActiveSess ? aemaMain : na,                 \"MF-AEMA (Primary / ORB High)\", color = segMainCol,  linewidth = 3, style = plot.style_linebr)\npUpperMain = plot(showBands and inActiveSess ? upperMain : na,  \"Primary Upper Cloud\",          color = segMainBCol, linewidth = 1, style = plot.style_linebr)\npLowerMain = plot(showBands and inActiveSess ? lowerMain : na,  \"Primary Lower Cloud\",          color = segMainBCol, linewidth = 1, style = plot.style_linebr)\nfill(pUpperMain, pLowerMain, color = segMainFill, title = \"Primary Volatility Cloud\")\n\n// Secondary line (ORB Low in Both mode) + its own Volatility Cloud\npLow      = plot(isOrbBoth and inActiveSess ? aemaLow  : na,              \"MF-AEMA (ORB Low)\",   color = segLowCol,  linewidth = 3, style = plot.style_linebr)\npUpperLow = plot(showBands and isOrbBoth and inActiveSess ? upperLow : na, \"ORB Low Upper Cloud\", color = segLowBCol, linewidth = 1, style = plot.style_linebr)\npLowerLow = plot(showBands and isOrbBoth and inActiveSess ? lowerLow : na, \"ORB Low Lower Cloud\", color = segLowBCol, linewidth = 1, style = plot.style_linebr)\nfill(pUpperLow, pLowerLow, color = segLowFill, title = \"ORB Low Volatility Cloud\")\n\n// Optional raw ORB High / Low reference lines\ncolor rawHiCol = isOrbReset ? color(na) : color.new(colOrbHi, 50)\ncolor rawLoCol = isOrbReset ? color(na) : color.new(colOrbLo, 50)\nplot(showOrbLevels and inActiveSess ? orbHigh : na, \"Raw ORB High\", color = rawHiCol, linewidth = 1, style = plot.style_steplinebr)\nplot(showOrbLevels and inActiveSess ? orbLow  : na, \"Raw ORB Low\",  color = rawLoCol, linewidth = 1, style = plot.style_steplinebr)\n\nbgcolor(showSessStart and isSessionStart ? color.new(color.gray, 86) : na, title = \"Session Reset Highlight\")\n\nplotshape(\n     series    = showSignals and bullFlip,\n     title     = \"Bullish Regime Shift\",\n     style     = shape.triangleup,\n     location  = location.belowbar,\n     color     = colBull,\n     size      = size.small,\n     text      = \"BULL\",\n     textcolor = colBull\n )\n\nplotshape(\n     series    = showSignals and bearFlip,\n     title     = \"Bearish Regime Shift\",\n     style     = shape.triangledown,\n     location  = location.abovebar,\n     color     = colBear,\n     size      = size.small,\n     text      = \"BEAR\",\n     textcolor = colBear\n )\n\nbarcolor(colorBars and inActiveSess ? mainLineCol : na)\n\n// ============================================================================\n// 8. REAL-TIME TELEMETRY HUD\n// ============================================================================\nvar table hud = table.new(\n     position     = position.top_right,\n     columns      = 2,\n     rows         = 7,\n     bgcolor      = color.new(#131722, 15),\n     border_color = color.new(#363A45, 45),\n     border_width = 1\n )\n\nif showHud and barstate.islast\n    string regimeTxt = not inActiveSess ? \"OUT OF SESS\" : isChopMain ? \"CHOP / FLAT\" : trendDir == 1 ? \"BULL TREND\" : trendDir == -1 ? \"BEAR TREND\" : \"NEUTRAL\"\n    color  regimeCol = not inActiveSess ? color.gray : isChopMain ? neutralMain : baseColMain\n    string orbTag    = useCustomOrbWin ? \" (\" + orbTimeWin + \")\" : \" (\" + str.tostring(orbMinutes) + \"m\" + (inOrbWindow ? \" LIVE\" : \"\") + \")\"\n    string srcTxt    = isOrbBoth ? \"ORB BOTH\" + orbTag : isOrbHigh ? \"ORB HIGH\" + orbTag : isOrbLow ? \"ORB LOW\" + orbTag : \"EXTERNAL\"\n\n    table.cell(hud, 0, 0, \"MF-AEMA v6\",   text_color = color.white,  text_halign = text.align_left,  text_size = size.small, bgcolor = color.new(#1E222D, 0))\n    table.cell(hud, 1, 0, regimeTxt,      text_color = regimeCol,    text_halign = text.align_right, text_size = size.small, bgcolor = color.new(#1E222D, 0))\n\n    table.cell(hud, 0, 1, \"Source\",       text_color = color.silver, text_halign = text.align_left,  text_size = size.small)\n    table.cell(hud, 1, 1, srcTxt,         text_color = color.white,  text_halign = text.align_right, text_size = size.small)\n\n    table.cell(hud, 0, 2, \"Eff. Period\",  text_color = color.silver, text_halign = text.align_left,  text_size = size.small)\n    table.cell(hud, 1, 2, str.tostring(effPeriod, \"#.1\") + \" bars\",  text_color = color.white,       text_halign = text.align_right, text_size = size.small)\n\n    table.cell(hud, 0, 3, \"Efficiency\",   text_color = color.silver, text_halign = text.align_left,  text_size = size.small)\n    table.cell(hud, 1, 3, str.tostring(erMain * 100.0, \"#.1\") + \"%\", text_color = color.white,       text_halign = text.align_right, text_size = size.small)\n\n    table.cell(hud, 0, 4, \"Fractal Dim\",  text_color = color.silver, text_halign = text.align_left,  text_size = size.small)\n    table.cell(hud, 1, 4, str.tostring(fdi, \"#.2\"),                  text_color = color.white,       text_halign = text.align_right, text_size = size.small)\n\n    table.cell(hud, 0, 5, \"Vol Ratio\",    text_color = color.silver, text_halign = text.align_left,  text_size = size.small)\n    table.cell(hud, 1, 5, str.tostring(volRatio, \"#.2\") + \"x\",       text_color = color.white,       text_halign = text.align_right, text_size = size.small)\n\n    table.cell(hud, 0, 6, \"Alpha (\u03b1)\",    text_color = color.silver, text_halign = text.align_left,  text_size = size.small)\n    table.cell(hud, 1, 6, str.tostring(alphaMain, \"#.3\"),            text_color = color.white,       text_halign = text.align_right, text_size = size.small)\n\n// ============================================================================\n// 9. ALERTS\n// ============================================================================\nalertcondition(bullFlip,   title = \"MF-AEMA Bullish Flip\", message = \"MF-AEMA flipped BULLISH on {{ticker}} ({{interval}})\")\nalertcondition(bearFlip,   title = \"MF-AEMA Bearish Flip\", message = \"MF-AEMA flipped BEARISH on {{ticker}} ({{interval}})\")\nalertcondition(chopStart,  title = \"MF-AEMA Chop Entered\", message = \"MF-AEMA entered CHOP regime on {{ticker}} ({{interval}})\")\nalertcondition(isOrbReset, title = \"MF-AEMA New ORB\",      message = \"MF-AEMA started a new ORB session on {{ticker}} ({{interval}})\")\n" });
  list.push({ key: 'moodgate', name: 'Market Mood Gate: news veto, OI filter, India VIX size', cat: 'Sentiment', code: "//@version=6\nindicator(\"Market Mood Gate\", shorttitle = \"Mood Gate\", overlay = false)\n// Four layers, each with one job: news vetoes, OI structure filters, India VIX sizes. Your own price-action entries stay the trigger.\n// Gate: +1 longs only, -1 shorts only, 0 both ways, na (gap, orange background) stand aside.\nnewsTh   = input.float(0.2, \"News score threshold\", minval = 0.05, maxval = 0.9, step = 0.05)\nuseNews  = input.bool(true, \"Use news\")\nuseOi    = input.bool(true, \"Use call/put OI\")\noiBars   = input.int(15, \"OI change over (bars)\", minval = 2, maxval = 200)\noiDiff   = input.float(2.0, \"Put minus call OI change (points)\", minval = 0.1, step = 0.1)\nvixHigh  = input.float(18.0, \"India VIX elevated above\")\nspikePct = input.float(5.0, \"India VIX spike (% on the day)\")\nshowMood = input.bool(true, \"Show the news score\")\n\nvar float vixOpen = na\nif session.isfirstbar or na(vixOpen)\n    vixOpen := vix\nfloat vixChg = not na(vix) and not na(vixOpen) and vixOpen > 0 ? (vix / vixOpen - 1) * 100 : 0.0\nbool  spike  = vixChg >= spikePct\nbool  hot    = (not na(vix) and vix > vixHigh) or spike\n\nint newsState = useNews and not na(newsmood) ? (newsmood >= newsTh ? 1 : newsmood <= -newsTh ? -1 : 0) : 0\nfloat ceChg = not na(calloi) and not na(calloi[oiBars]) and calloi[oiBars] > 0 ? (calloi / calloi[oiBars] - 1) * 100 : na\nfloat peChg = not na(putoi) and not na(putoi[oiBars]) and putoi[oiBars] > 0 ? (putoi / putoi[oiBars] - 1) * 100 : na\nint oiState = useOi and not na(ceChg) and not na(peChg) ? (peChg - ceChg >= oiDiff ? 1 : peChg - ceChg <= -oiDiff ? -1 : 0) : 0\n\nbool shock   = newsState == -1 and spike\nbool longOk  = newsState >= 0 and oiState >= 0 and not shock\nbool shortOk = newsState <= 0 and oiState <= 0 and not shock\nfloat gate = longOk and shortOk ? 0 : longOk ? 1 : shortOk ? -1 : na\n\nplot(gate, \"Gate (+1 longs only, -1 shorts only, 0 both)\", color = color.new(#F2A93B, 0), linewidth = 2, style = plot.style_stepline)\nplot(showMood ? newsmood : na, \"News score\", color = color.new(#29B6F6, 0), linewidth = 1)\nplot(hot ? 0.5 : 1.0, \"Size (1 normal, 0.5 high VIX)\", color = color.new(color.gray, 40), linewidth = 1, style = plot.style_stepline)\nhline(0, \"Zero\", color = color.new(color.gray, 60))\nbgcolor(longOk and not shortOk ? color.new(color.green, 88) : shortOk and not longOk ? color.new(color.red, 88) : not longOk and not shortOk ? color.new(color.orange, 82) : na, title = \"Gate\")\nalertcondition(not longOk and not shortOk and (longOk[1] or shortOk[1]), title = \"Mood: stand aside\", message = \"Market mood: stand aside on {{ticker}}\")\n" });
  list.push({ key: 'moodflow', name: 'Market Mood Flow (no news): futures, VWAP, breadth, basis on Angel One data', cat: 'Sentiment', code: "//@version=6\n// Market Mood Flow (no news), for ChartDesk and Angel One data. The mood logic of ChartDesk's historical replay without the headline score:\n// a weighted vote of the future's price/OI buildup, the future against its VWAP, index heavyweights against their VWAPs, the futures basis\n// and (Bank Nifty / Sensex) the Nifty future against its VWAP, with India VIX widening the dead-bands.\n// Put it on the NEAR-MONTH FUTURE chart (its open interest is the chart's own `oi`), 1 to 15 minutes. Flow +1 = Longs only, -1 = Shorts only, 0 = Both ways.\nindicator(\"Market Mood Flow (no news)\", shorttitle = \"Mood Flow\", overlay = false, max_bars_back = 500)\n\n// ---------------------------------------------------------------- inputs\ngIdx   = \"Market\"\nidx    = input.string(\"BANKNIFTY\", \"Index\", options = [\"NIFTY\", \"BANKNIFTY\", \"SENSEX\", \"OTHER (no breadth)\"], group = gIdx)\nspotSym = input.symbol(\"NSE:BANKNIFTY\", \"Spot index (for the basis)\", group = gIdx)\nnfSym  = input.symbol(\"NSE:NIFTY1!\", \"Nifty future (Bank Nifty / Sensex only)\", group = gIdx)\n\ngW = \"Weights (ChartDesk defaults)\"\nwFut   = input.float(1.0,  \"Futures buildup (price + OI, 15 min)\", step = 0.25, group = gW)\nwVwap  = input.float(1.5,  \"Future vs its VWAP\", step = 0.25, group = gW)\nwBr    = input.float(1.5,  \"Heavyweight breadth\", step = 0.25, group = gW)\nwBasis = input.float(0.75, \"Futures basis change (15 min)\", step = 0.25, group = gW)\nwNv    = input.float(1.5,  \"Nifty future vs its VWAP (set 0 on Nifty)\", step = 0.25, group = gW)\n\ngR = \"Rules\"\nwinMin    = input.int(15, \"Look-back for buildup and basis (minutes)\", minval = 1, group = gR)\nexitBars  = input.int(5, \"Bars of neutral before an active side lets go\", minval = 1, group = gR)\ncutoffMin = input.int(780, \"No new side after this minute of the day (780 = 13:00; 0 = off)\", minval = 0, group = gR)\nshowTint  = input.bool(true, \"Tint the price chart by the gate\", group = gR)\nshowFlip  = input.bool(true, \"Mark gate changes on the price chart\", group = gR)\n\n// ---------------------------------------------------------------- helpers\nnewDay = timeframe.change(\"D\")\nbarsToday = nz(ta.barssince(newDay), 0) + 1\nn = math.max(1, math.round(winMin * 60 / timeframe.in_seconds()))\nhaveBase = barsToday > n   // the base bar must be on the same day\n\nclamp(float x, float lo, float hi) => math.max(lo, math.min(hi, x))\n\n// ---------------------------------------------------------------- data\nfpx = close\nfvwap = ta.vwap(hlc3)\nfoi = oi\nspot = request.security(spotSym, timeframe.period, close, ignore_invalid_symbol = true)\n[npx, nvwap] = request.security(nfSym, timeframe.period, [close, ta.vwap(hlc3)], ignore_invalid_symbol = true)\nvar float vixOpen = na\nif newDay or na(vixOpen)\n    vixOpen := vix\nvixPrev = vixOpen\n\nvixScale = vix > 0 ? clamp(vix / 15, 0.7, 1.6) : 1.0\nvixChg = vixPrev > 0 and vix > 0 ? (vix / vixPrev - 1) * 100 : 0.0\nvixLvl = vix > 0 ? (vix < 12 ? \"Low\" : vix <= 18 ? \"Normal\" : \"Elevated\") : \"n/a\"\nhot = vix > 0 and (vixLvl == \"Elevated\" or vixChg >= 5)\n\n// ---- heavyweights: close and the day's VWAP of each, with rough index weights (only the direction of each one matters)\nt1  = idx == \"NIFTY\" ? \"NSE:HDFCBANK\"  : idx == \"BANKNIFTY\" ? \"NSE:HDFCBANK\"  : \"NSE:HDFCBANK\"\nt2  = idx == \"NIFTY\" ? \"NSE:ICICIBANK\" : idx == \"BANKNIFTY\" ? \"NSE:ICICIBANK\" : \"NSE:ICICIBANK\"\nt3  = idx == \"NIFTY\" ? \"NSE:RELIANCE\"  : idx == \"BANKNIFTY\" ? \"NSE:SBIN\"      : \"NSE:RELIANCE\"\nt4  = idx == \"NIFTY\" ? \"NSE:INFY\"      : idx == \"BANKNIFTY\" ? \"NSE:KOTAKBANK\" : \"NSE:INFY\"\nt5  = idx == \"NIFTY\" ? \"NSE:BHARTIARTL\": idx == \"BANKNIFTY\" ? \"NSE:AXISBANK\"  : \"NSE:BHARTIARTL\"\nt6  = idx == \"NIFTY\" ? \"NSE:LT\"        : idx == \"BANKNIFTY\" ? \"NSE:BANKBARODA\": \"NSE:LT\"\nt7  = idx == \"NIFTY\" ? \"NSE:ITC\"       : idx == \"BANKNIFTY\" ? \"NSE:FEDERALBNK\": \"NSE:ITC\"\nt8  = idx == \"NIFTY\" ? \"NSE:TCS\"       : idx == \"BANKNIFTY\" ? \"NSE:IDFCFIRSTB\": \"NSE:TCS\"\nt9  = idx == \"NIFTY\" ? \"NSE:SBIN\"      : idx == \"BANKNIFTY\" ? \"NSE:AUBANK\"    : \"NSE:SBIN\"\nt10 = idx == \"NIFTY\" ? \"NSE:AXISBANK\"  : idx == \"BANKNIFTY\" ? \"NSE:INDUSINDBK\": \"NSE:AXISBANK\"\nw1  = idx == \"NIFTY\" ? 13.0 : idx == \"BANKNIFTY\" ? 28.0 : 15.0\nw2  = idx == \"NIFTY\" ? 9.0  : idx == \"BANKNIFTY\" ? 25.0 : 10.0\nw3  = idx == \"NIFTY\" ? 8.5  : idx == \"BANKNIFTY\" ? 9.0  : 10.0\nw4  = idx == \"NIFTY\" ? 5.0  : idx == \"BANKNIFTY\" ? 8.0  : 6.0\nw5  = idx == \"NIFTY\" ? 4.5  : idx == \"BANKNIFTY\" ? 8.0  : 5.0\nw6  = idx == \"NIFTY\" ? 4.0  : idx == \"BANKNIFTY\" ? 3.0  : 5.0\nw7  = idx == \"NIFTY\" ? 3.5  : idx == \"BANKNIFTY\" ? 3.0  : 4.0\nw8  = idx == \"NIFTY\" ? 3.0  : idx == \"BANKNIFTY\" ? 3.0  : 4.0\nw9  = idx == \"NIFTY\" ? 3.0  : idx == \"BANKNIFTY\" ? 3.0  : 3.5\nw10 = idx == \"NIFTY\" ? 3.0  : idx == \"BANKNIFTY\" ? 3.0  : 3.5\n\nstk(string s) => request.security(s, timeframe.period, [close, ta.vwap(hlc3)], ignore_invalid_symbol = true)\n[c1, v1] = stk(t1)\n[c2, v2] = stk(t2)\n[c3, v3] = stk(t3)\n[c4, v4] = stk(t4)\n[c5, v5] = stk(t5)\n[c6, v6] = stk(t6)\n[c7, v7] = stk(t7)\n[c8, v8] = stk(t8)\n[c9, v9] = stk(t9)\n[c10, v10] = stk(t10)\n\n// ---------------------------------------------------------------- the inputs, each as a side (+1 / 0 / -1, na when unknown)\n// 1) futures buildup: price and OI over the look-back (0.5 / -0.5 = short covering / long unwinding)\nfloat sFut = na\nif haveBase and fpx > 0 and fpx[n] > 0 and foi > 0 and foi[n] > 0\n    pxChg = (fpx / fpx[n] - 1) * 100\n    oiChg = (foi / foi[n] - 1) * 100\n    sFut := 0.0\n    if math.abs(pxChg) >= 0.08 * vixScale and math.abs(oiChg) >= 0.2\n        sFut := pxChg > 0 and oiChg > 0 ? 1.0 : pxChg < 0 and oiChg > 0 ? -1.0 : pxChg > 0 ? 0.5 : -0.5\n\n// 2) the future against its own VWAP\nfloat sVwap = na\nif fpx > 0 and fvwap > 0\n    dev = (fpx / fvwap - 1) * 100\n    thr = 0.05 * vixScale\n    sVwap := dev >= thr ? 1.0 : dev <= -thr ? -1.0 : 0.0\n\n// 3) futures basis (future minus spot) change over the look-back, as a share of spot\nfloat sBasis = na\nbasis = fpx - spot\nif haveBase and fpx > 0 and fpx[n] > 0 and spot > 0 and spot[n] > 0\n    chgPct = (basis - (fpx[n] - spot[n])) / spot * 100\n    sBasis := chgPct >= 0.02 ? 1.0 : chgPct <= -0.02 ? -1.0 : 0.0\n\n// 4) Nifty future against its VWAP (the leader for Bank Nifty and Sensex)\nfloat sNv = na\nif idx != \"NIFTY\" and npx > 0 and nvwap > 0\n    ndev = (npx / nvwap - 1) * 100\n    nthr = 0.05 * vixScale\n    sNv := ndev >= nthr ? 1.0 : ndev <= -nthr ? -1.0 : 0.0\n\n// 5) breadth: the share of index weight trading above its own VWAP (needs 60% of the weight priced)\nbrAll = 0.0\nbrHave = 0.0\nbrUp = 0.0\nif idx != \"OTHER (no breadth)\"\n    brAll := w1 + w2 + w3 + w4 + w5 + w6 + w7 + w8 + w9 + w10\n    brHave += (c1 > 0 and v1 > 0) ? w1 : 0\n    brHave += (c2 > 0 and v2 > 0) ? w2 : 0\n    brHave += (c3 > 0 and v3 > 0) ? w3 : 0\n    brHave += (c4 > 0 and v4 > 0) ? w4 : 0\n    brHave += (c5 > 0 and v5 > 0) ? w5 : 0\n    brHave += (c6 > 0 and v6 > 0) ? w6 : 0\n    brHave += (c7 > 0 and v7 > 0) ? w7 : 0\n    brHave += (c8 > 0 and v8 > 0) ? w8 : 0\n    brHave += (c9 > 0 and v9 > 0) ? w9 : 0\n    brHave += (c10 > 0 and v10 > 0) ? w10 : 0\n    brUp += (c1 > 0 and v1 > 0 and c1 > v1) ? w1 : 0\n    brUp += (c2 > 0 and v2 > 0 and c2 > v2) ? w2 : 0\n    brUp += (c3 > 0 and v3 > 0 and c3 > v3) ? w3 : 0\n    brUp += (c4 > 0 and v4 > 0 and c4 > v4) ? w4 : 0\n    brUp += (c5 > 0 and v5 > 0 and c5 > v5) ? w5 : 0\n    brUp += (c6 > 0 and v6 > 0 and c6 > v6) ? w6 : 0\n    brUp += (c7 > 0 and v7 > 0 and c7 > v7) ? w7 : 0\n    brUp += (c8 > 0 and v8 > 0 and c8 > v8) ? w8 : 0\n    brUp += (c9 > 0 and v9 > 0 and c9 > v9) ? w9 : 0\n    brUp += (c10 > 0 and v10 > 0 and c10 > v10) ? w10 : 0\nfloat sBr = na\nif brAll > 0 and brHave / brAll >= 0.6\n    share = brUp / brHave\n    sBr := share >= 0.65 ? 1.0 : share <= 0.35 ? -1.0 : 0.0\n\n// ---------------------------------------------------------------- the flow vote (needs 2.5 of weight; hysteresis; asymmetric exit)\nfloat sw = 0.0\nfloat ss = 0.0\nint nIn = 0\nint agreeUp = 0\nint agreeDn = 0\nif not na(sFut) and wFut > 0\n    sw += wFut\n    ss += wFut * sFut\n    nIn += 1\n    agreeUp += sFut > 0 ? 1 : 0\n    agreeDn += sFut < 0 ? 1 : 0\nif not na(sVwap) and wVwap > 0\n    sw += wVwap\n    ss += wVwap * sVwap\n    nIn += 1\n    agreeUp += sVwap > 0 ? 1 : 0\n    agreeDn += sVwap < 0 ? 1 : 0\nif not na(sBr) and wBr > 0\n    sw += wBr\n    ss += wBr * sBr\n    nIn += 1\n    agreeUp += sBr > 0 ? 1 : 0\n    agreeDn += sBr < 0 ? 1 : 0\nif not na(sBasis) and wBasis > 0\n    sw += wBasis\n    ss += wBasis * sBasis\n    nIn += 1\n    agreeUp += sBasis > 0 ? 1 : 0\n    agreeDn += sBasis < 0 ? 1 : 0\nif not na(sNv) and wNv > 0\n    sw += wNv\n    ss += wNv * sNv\n    nIn += 1\n    agreeUp += sNv > 0 ? 1 : 0\n    agreeDn += sNv < 0 ? 1 : 0\n\nvar int held = 0       // the gate's side after the exit debounce (the previous bar's, for the hysteresis)\nvar int zeroRun = 0\nif newDay\n    held := 0\n    zeroRun := 0\n\nfloat score = na\nint raw = 0\nbool known = sw >= 2.5\nif known\n    score := ss / sw\n    agree = score > 0 ? agreeUp : score < 0 ? agreeDn : 0\n    if held == 1\n        raw := score >= 0.25 and agree >= 1 ? 1 : score <= -0.60 and agree >= 2 ? -1 : 0\n    else if held == -1\n        raw := score <= -0.25 and agree >= 1 ? -1 : score >= 0.60 and agree >= 2 ? 1 : 0\n    else if agree >= 2\n        raw := score >= 0.60 ? 1 : score <= -0.60 ? -1 : 0\n    minOfDay = hour * 60 + minute\n    if held == 0 and raw != 0 and cutoffMin > 0 and minOfDay >= cutoffMin\n        raw := 0\n    if raw != 0 or held == 0\n        held := raw\n        zeroRun := 0\n    else\n        zeroRun += 1\n        if zeroRun >= exitBars\n            held := 0\n            zeroRun := 0\n\nint gate = known ? held : na   // 1 Longs only, -1 Shorts only, 0 Both ways\ngateTxt = na(gate) ? \"waiting for data\" : gate == 1 ? \"Longs only (no shorts)\" : gate == -1 ? \"Shorts only (no longs)\" : \"Both ways\"\n\n// ---------------------------------------------------------------- drawing\ncolUp = color.new(#26A69A, 0)\ncolDn = color.new(#EF5350, 0)\ncolBo = color.new(#4C8DFF, 0)\ngCol = gate == 1 ? colUp : gate == -1 ? colDn : colBo\n\nplot(score, \"Mood flow score\", gCol, 2, plot.style_columns)\nhline(0, \"Zero\", color.new(color.gray, 40), hline.style_dashed)\nhline(0.6, \"Enter up\", color.new(color.gray, 70), hline.style_dotted)\nhline(-0.6, \"Enter down\", color.new(color.gray, 70), hline.style_dotted)\nbgcolor(showTint and gate == 1 ? color.new(#26A69A, 88) : showTint and gate == -1 ? color.new(#EF5350, 88) : na, title = \"Gate tint\", force_overlay = true)\n\nflip = not na(gate) and not na(gate[1]) and gate != gate[1]\nplotshape(showFlip and flip and gate == 1, \"Longs only\", shape.triangleup, location.belowbar, colUp, size = size.tiny, text = \"Longs\", force_overlay = true)\nplotshape(showFlip and flip and gate == -1, \"Shorts only\", shape.triangledown, location.abovebar, colDn, size = size.tiny, text = \"Shorts\", force_overlay = true)\nplotshape(showFlip and flip and gate == 0, \"Both ways\", shape.circle, location.abovebar, colBo, size = size.tiny, text = \"Both\", force_overlay = true)\n\nalertcondition(flip and gate == 1, \"Mood: Longs only\", \"Mood gate turned to Longs only (no shorts)\")\nalertcondition(flip and gate == -1, \"Mood: Shorts only\", \"Mood gate turned to Shorts only (no longs)\")\nalertcondition(flip and gate == 0, \"Mood: Both ways\", \"Mood gate back to Both ways\")\n\n// ---------------------------------------------------------------- a small readout\nvar table t = table.new(position.top_right, 2, 9, force_overlay = true, border_width = 1)\nsd(float s) => na(s) ? \"\u00b7\" : s > 0 ? \"\u25b2\" : s < 0 ? \"\u25bc\" : \"\u2013\"\nif barstate.islast\n    table.cell(t, 0, 0, \"Mood gate\", text_color = color.white, bgcolor = color.new(color.gray, 20), text_size = size.small)\n    table.cell(t, 1, 0, gateTxt, text_color = color.white, bgcolor = na(gate) ? color.new(color.gray, 40) : color.new(gCol, 30), text_size = size.small)\n    table.cell(t, 0, 1, \"Futures buildup\", text_color = color.white, text_size = size.tiny)\n    table.cell(t, 1, 1, sd(sFut), text_color = color.white, text_size = size.tiny)\n    table.cell(t, 0, 2, \"Future vs VWAP\", text_color = color.white, text_size = size.tiny)\n    table.cell(t, 1, 2, sd(sVwap), text_color = color.white, text_size = size.tiny)\n    table.cell(t, 0, 3, \"Breadth\", text_color = color.white, text_size = size.tiny)\n    table.cell(t, 1, 3, sd(sBr), text_color = color.white, text_size = size.tiny)\n    table.cell(t, 0, 4, \"Basis (15 min)\", text_color = color.white, text_size = size.tiny)\n    table.cell(t, 1, 4, sd(sBasis), text_color = color.white, text_size = size.tiny)\n    table.cell(t, 0, 5, \"Nifty fut vs VWAP\", text_color = color.white, text_size = size.tiny)\n    table.cell(t, 1, 5, sd(sNv), text_color = color.white, text_size = size.tiny)\n    table.cell(t, 0, 6, \"Score\", text_color = color.white, text_size = size.tiny)\n    table.cell(t, 1, 6, na(score) ? \"\u00b7\" : str.tostring(score, \"+0.00;-0.00;0.00\"), text_color = color.white, text_size = size.tiny)\n    table.cell(t, 0, 7, \"India VIX\", text_color = color.white, text_size = size.tiny)\n    table.cell(t, 1, 7, vix > 0 ? str.tostring(vix, \"0.0\") + \" \" + vixLvl + (hot ? \" (half size)\" : \"\") : \"n/a\", text_color = color.white, text_size = size.tiny)\n" });
  list.push({ key: 'mfaemastrat', name: 'MF-AEMA Strategy: trade the regime flips intraday', cat: 'Strategies', code: "//@version=6\nstrategy(\n     title            = \"MF-AEMA Strategy\",\n     shorttitle       = \"MF-AEMA Strat\",\n     overlay          = true,\n     max_labels_count = 500,\n     initial_capital  = 100000,\n     default_qty_type = strategy.fixed,\n     default_qty_value = 1\n )\n\n// ============================================================================\n// 1. TYPES & HELPER FUNCTIONS\n// ============================================================================\ntype FilterState\n    float level    = na\n    float velocity = 0.0\n    float aema     = na\n\nmethod step(\n     FilterState this,\n     float       val,\n     float       alpha,\n     float       damp,\n     float       velGain,\n     float       deadband,\n     bool        doReset,\n     bool        isActive\n ) =>\n    if not na(val)\n        if doReset\n            this.level    := val\n            this.velocity := 0.0\n            this.aema     := val\n        else if isActive\n            if na(this.level)\n                this.level    := val\n                this.velocity := 0.0\n                this.aema     := val\n            else\n                float prevLvl  = this.level\n                float fcst     = prevLvl + damp * this.velocity\n                this.level    := alpha * val + (1.0 - alpha) * fcst\n                float beta     = math.min(1.0, alpha * velGain)\n                this.velocity := beta * (this.level - prevLvl) + (1.0 - beta) * this.velocity\n                if math.abs(this.level - this.aema) >= deadband\n                    this.aema := this.level\n    this.aema\n\n// Unconditional ER & composite alpha helpers (Pine v6 global-safe)\ncalcER(float s, int len) =>\n    float safeS  = nz(s, close)\n    float netChg = math.abs(safeS - nz(safeS[len], safeS))\n    float diff   = math.abs(safeS - nz(safeS[1], safeS))\n    float pSum   = math.sum(diff, len)\n    pSum > 0.0 ? math.min(1.0, netChg / pSum) : 0.0\n\ncalcAdaptive(\n     float erVal,\n     float fracTrend,\n     float erWt,\n     float vImpact,\n     float vNorm,\n     float vBoost,\n     float aFast,\n     float aSlow,\n     float sensExp\n ) =>\n    float bScore = erWt * erVal + (1.0 - erWt) * fracTrend\n    float dBias  = (bScore - 0.45) * 2.0\n    float vMod   = 1.0 + vImpact * dBias * (vNorm - 0.5)\n    float cScore = math.max(0.0, math.min(1.0, bScore * vMod * vBoost))\n    float aRaw   = aSlow + math.pow(cScore, sensExp) * (aFast - aSlow)\n    float aOut   = math.max(aSlow, math.min(aFast, aRaw))\n    [cScore, aOut]\n\n// ============================================================================\n// 2. INPUTS\n// ============================================================================\nconst string GRP_ORB    = \"ORB & Session Source\"\nconst string GRP_CORE   = \"Core Adaptive Engine\"\nconst string GRP_REGIME = \"Volatility & Volume Modulation\"\nconst string GRP_FILTER = \"Holt Velocity & Anti-Whipsaw Filter\"\nconst string GRP_VIS    = \"Visuals & HUD\"\n\nstring srcMode         = input.string(\"Both (ORB High & Low)\", \"Source Mode\", options = [\"ORB High\", \"ORB Low\", \"Both (ORB High & Low)\", \"External / Custom Source\"], group = GRP_ORB, tooltip = \"Select built-in ORB High, ORB Low, Both (dual ORB lines + clouds), or External / Custom Source.\")\nfloat  extSrc          = input.source(close, \"External / Custom Source\", group = GRP_ORB, tooltip = \"Used when Source Mode is set to External / Custom Source (also accepts another indicator's plot).\")\nstring orbMethod       = input.string(\"Duration (Minutes)\", \"ORB Window Method\", options = [\"Duration (Minutes)\", \"Custom ORB Time\"], group = GRP_ORB)\nint    orbMinutes      = input.int(15, \"ORB Duration (Minutes)\", minval = 1, maxval = 240, group = GRP_ORB, tooltip = \"Used when ORB Window Method = Duration (Minutes). Default 15m (e.g. 09:15-09:30 on NSE).\")\nstring orbTimeWin      = input.session(\"0915-0930\", \"Custom ORB Time Window\", group = GRP_ORB, tooltip = \"Used when ORB Window Method = Custom ORB Time.\")\nstring sessMode        = input.string(\"Exchange Regular Session\", \"Session Type\", options = [\"Exchange Regular Session\", \"Exchange Full Session\", \"Custom Session\"], group = GRP_ORB)\nstring customSession   = input.session(\"0915-1530\", \"Custom Session Window\", group = GRP_ORB, tooltip = \"Used when Session Type = Custom Session.\")\nstring sessTz          = input.string(\"Exchange\", \"Timezone\", options = [\"Exchange\", \"Asia/Kolkata\", \"UTC\", \"America/New_York\", \"America/Chicago\", \"Europe/London\", \"Asia/Tokyo\"], group = GRP_ORB)\nbool   useSessionStart = input.bool(false, \"Hard Reset at Session Open\", group = GRP_ORB, tooltip = \"OFF = smooth step transition across sessions (like a continuous EMA on ORB). ON = hard reset with visual break at each session open.\")\nbool   hideOutsideSess = input.bool(false, \"Hide Outside Custom Session\", group = GRP_ORB)\n\nint    fastLen         = input.int(6,    \"Fast EMA Limit\",          minval = 2,  maxval = 50,  group = GRP_CORE)\nint    slowLen         = input.int(80,   \"Slow EMA Limit\",          minval = 10, maxval = 300, group = GRP_CORE)\nint    erLen           = input.int(14,   \"Efficiency Ratio Length\", minval = 4,  maxval = 100, group = GRP_CORE)\nint    fractalLenRaw   = input.int(20,   \"Fractal Window (Even)\",   minval = 6,  maxval = 100, step = 2, group = GRP_CORE)\nfloat  erWeight        = input.float(0.50, \"ER vs. Fractal Weight\", minval = 0.0, maxval = 1.0, step = 0.05, group = GRP_CORE)\nfloat  sensitivityExp  = input.float(2.0,  \"Non-Linear Curve Exponent\", minval = 1.0, maxval = 4.0, step = 0.1, group = GRP_CORE)\n\nint    volFastLen      = input.int(7,    \"Fast ATR Length\",         minval = 2,  maxval = 50,  group = GRP_REGIME)\nint    volSlowLen      = input.int(42,   \"Baseline ATR Length\",     minval = 10, maxval = 200, group = GRP_REGIME)\nfloat  volImpact       = input.float(0.60, \"Volatility Regime Impact\", minval = 0.0, maxval = 1.5, step = 0.05, group = GRP_REGIME)\nbool   useVolume       = input.bool(true, \"Enable Relative Volume Boost\", group = GRP_REGIME)\n\nfloat  trendDamp       = input.float(0.30, \"Holt Velocity Damping (\u03c6)\", minval = 0.0, maxval = 0.90, step = 0.05, group = GRP_FILTER)\nfloat  velocityGain    = input.float(0.35, \"Velocity Beta Multiplier\",  minval = 0.05, maxval = 1.0, step = 0.05, group = GRP_FILTER)\nfloat  deadbandMult    = input.float(0.15, \"Noise Deadband (ATR Mult)\", minval = 0.0, maxval = 1.0,  step = 0.05, group = GRP_FILTER)\nfloat  flipMult        = input.float(0.50, \"Trend Flip Buffer (ATR Mult)\", minval = 0.0, maxval = 3.0, step = 0.1, group = GRP_FILTER)\nfloat  bandMult        = input.float(1.50, \"Volatility Cloud (ATR Mult)\",  minval = 0.5, maxval = 5.0, step = 0.1, group = GRP_FILTER)\nfloat  chopThreshold   = input.float(0.28, \"Chop Regime Score Threshold\",  minval = 0.05, maxval = 0.60, step = 0.02, group = GRP_FILTER)\n\nbool   showBands       = input.bool(true,  \"Show Volatility Cloud(s)\",  group = GRP_VIS)\nbool   showOrbLevels   = input.bool(false, \"Show Raw ORB Reference Lines\", group = GRP_VIS)\nbool   showSignals     = input.bool(true,  \"Show Regime Flip Signals\",  group = GRP_VIS)\nbool   showSessStart   = input.bool(false, \"Mark Session Reset Bars\",   group = GRP_VIS)\nbool   colorBars       = input.bool(false, \"Color Chart Bars\",          group = GRP_VIS)\nbool   showHud         = input.bool(true,  \"Show Telemetry Table\",      group = GRP_VIS)\ncolor  colBull         = input.color(#00E676, \"Bullish Color\",          group = GRP_VIS)\ncolor  colBear         = input.color(#FF5252, \"Bearish Color\",          group = GRP_VIS)\ncolor  colOrbHi        = input.color(#FF9800, \"ORB High / Neutral Color\", group = GRP_VIS)\ncolor  colOrbLo        = input.color(#FFD600, \"ORB Low Color\",          group = GRP_VIS)\n\n// Validate structural lengths\nint fullLen  = fractalLenRaw % 2 == 0 ? fractalLenRaw : fractalLenRaw + 1\nint halfLen  = math.max(2, int(fullLen / 2))\nint safeFast = math.min(fastLen, slowLen - 1)\nint safeSlow = math.max(slowLen, safeFast + 1)\n\nbool isOrbHigh = srcMode == \"ORB High\"\nbool isOrbLow  = srcMode == \"ORB Low\"\nbool isOrbBoth = srcMode == \"Both (ORB High & Low)\"\nbool isOrbMode = isOrbHigh or isOrbLow or isOrbBoth\n\n// ============================================================================\n// 3. SESSION & OPENING RANGE (ORB) ENGINE\n// ============================================================================\nstring tz = sessTz == \"Exchange\" ? syminfo.timezone : sessTz\n\narray<string> colonParts = str.split(customSession, \":\")\nstring        sessBody   = array.size(colonParts) > 0 ? str.trim(array.get(colonParts, 0)) : \"0915-1530\"\narray<string> dashParts  = str.split(sessBody, \"-\")\nstring        startStr   = array.size(dashParts) > 0 ? str.trim(array.get(dashParts, 0)) : \"0915\"\nint           startHr    = str.length(startStr) >= 4 ? int(nz(str.tonumber(str.substring(startStr, 0, 2)), 9)) : 9\nint           startMn    = str.length(startStr) >= 4 ? int(nz(str.tonumber(str.substring(startStr, 2, 4)), 15)) : 15\nint           startTotMn = startHr * 60 + startMn\nint           barTotMn   = hour(time, tz) * 60 + minute(time, tz)\nint           anchorTs   = barTotMn >= startTotMn ? time : time - (barTotMn + 120) * 60000\nint           sessKey    = year(anchorTs, tz) * 10000 + month(anchorTs, tz) * 100 + dayofmonth(anchorTs, tz)\n\nbool inCustomSess     = not na(time(timeframe.period, customSession, tz))\nbool prevInCustomSess = inCustomSess[1]\nint  prevSessKey      = nz(sessKey[1], -1)\nbool isNewCustomSess  = inCustomSess and (not prevInCustomSess or sessKey != prevSessKey)\n\nbool isNewSession = timeframe.isintraday and (\n     sessMode == \"Custom Session\" ? isNewCustomSess :\n     sessMode == \"Exchange Regular Session\" ? session.isfirstbar_regular :\n     session.isfirstbar\n )\n\n// Custom ORB time window detection (e.g. 0915-0930)\nbool inCustomOrb     = not na(time(timeframe.period, orbTimeWin, tz))\nbool prevInCustomOrb = inCustomOrb[1]\nbool isNewCustomOrb  = timeframe.isintraday and inCustomOrb and (not prevInCustomOrb or isNewSession)\n\nbool useCustomOrbWin = orbMethod == \"Custom ORB Time\"\nbool isOrbReset      = useCustomOrbWin ? isNewCustomOrb : isNewSession\n\nbool isSessionStart  = useSessionStart and timeframe.isintraday and isOrbReset\nbool inActiveSess    = not timeframe.isintraday or sessMode != \"Custom Session\" or not hideOutsideSess or inCustomSess\n\n// Opening Range High / Low tracking\nvar int   orbStartTs = na\nvar float orbHigh    = na\nvar float orbLow     = na\n\nint  orbMs       = orbMinutes * 60000\nbool inOrbWindow = false\n\nif not timeframe.isintraday\n    orbHigh := high\n    orbLow  := low\nelse if isOrbReset\n    orbStartTs  := time\n    orbHigh     := high\n    orbLow      := low\n    inOrbWindow := true\nelse if useCustomOrbWin ? inCustomOrb : (not na(orbStartTs) and (time - orbStartTs) < orbMs)\n    orbHigh     := na(orbHigh) ? high : math.max(orbHigh, high)\n    orbLow      := na(orbLow)  ? low  : math.min(orbLow, low)\n    inOrbWindow := true\nelse if na(orbHigh)\n    orbHigh := high\n    orbLow  := low\n\n// Resolve primary and secondary filter sources\nfloat primarySrc   = isOrbHigh or isOrbBoth ? orbHigh : isOrbLow ? orbLow : extSrc\nfloat secondarySrc = orbLow\n\n// ============================================================================\n// 4. MULTI-FACTOR ADAPTIVE METRICS\n// ============================================================================\n// Factor 1: Kaufman Efficiency Ratio directly on the source(s)\n// (Replicates exact step-snap + flat-lock behavior on ORB High / ORB Low)\nfloat erMain = calcER(primarySrc, erLen)\nfloat erLow  = calcER(secondarySrc, erLen)\n\n// Factor 2: Ehlers Fractal Dimension Index\nfloat hi1 = ta.highest(high, halfLen)\nfloat lo1 = ta.lowest(low, halfLen)\nfloat hi2 = nz(hi1[halfLen], hi1)\nfloat lo2 = nz(lo1[halfLen], lo1)\nfloat hi3 = ta.highest(high, fullLen)\nfloat lo3 = ta.lowest(low, fullLen)\n\nfloat n1 = (hi1 - lo1) / halfLen\nfloat n2 = (hi2 - lo2) / halfLen\nfloat n3 = (hi3 - lo3) / fullLen\n\nfloat fdiRaw       = (n1 > 0.0 and n2 > 0.0 and n3 > 0.0) ? (math.log(n1 + n2) - math.log(n3)) / math.log(2.0) : 1.5\nfloat fdi          = math.max(1.0, math.min(2.0, nz(fdiRaw, 1.5)))\nfloat fractalTrend = 2.0 - fdi\n\n// Factor 3 & 4: Volatility Regime & Relative Volume Modulation\nfloat atrFast  = nz(ta.atr(volFastLen), 0.0)\nfloat atrSlow  = nz(ta.atr(volSlowLen), 0.0)\nfloat volRatio = atrSlow > 0.0 ? atrFast / atrSlow : 1.0\nfloat volNorm  = 1.0 / (1.0 + math.exp(-2.0 * (volRatio - 1.0)))\n\nbool  hasVolData = not na(volume) and volume > 0.0\nfloat volSma     = nz(ta.sma(nz(volume, 0.0), erLen), 0.0)\nfloat rvol       = (useVolume and hasVolData and volSma > 0.0) ? volume / volSma : 1.0\nfloat rvolClamp  = math.max(-3.0, math.min(3.0, rvol - 1.0))\nfloat exp2x      = math.exp(2.0 * rvolClamp)\nfloat tanhVal    = (exp2x - 1.0) / (exp2x + 1.0)\nfloat volBoost   = (useVolume and hasVolData) ? (1.0 + 0.25 * tanhVal) : 1.0\n\n// Composite Score & Dynamic Smoothing Alpha\nfloat alphaFast = 2.0 / (safeFast + 1.0)\nfloat alphaSlow = 2.0 / (safeSlow + 1.0)\n\n[compMain, alphaMain] = calcAdaptive(erMain, fractalTrend, erWeight, volImpact, volNorm, volBoost, alphaFast, alphaSlow, sensitivityExp)\n[compLow,  alphaLow]  = calcAdaptive(erLow,  fractalTrend, erWeight, volImpact, volNorm, volBoost, alphaFast, alphaSlow, sensitivityExp)\n\nfloat effPeriod = (2.0 / alphaMain) - 1.0\n\n// ============================================================================\n// 5. HOLT DAMPED DOUBLE-EXPONENTIAL FILTER(S)\n// ============================================================================\nvar FilterState mainState = FilterState.new()\nvar FilterState lowState  = FilterState.new()\n\nfloat deadband = atrSlow * deadbandMult\nfloat aemaMain = mainState.step(primarySrc,   alphaMain, trendDamp, velocityGain, deadband, isSessionStart, inActiveSess)\nfloat aemaLow  = lowState.step(secondarySrc,  alphaLow,  trendDamp, velocityGain, deadband, isSessionStart, inActiveSess)\n\n// ============================================================================\n// 6. VOLATILITY CLOUDS & TREND STATE MACHINE\n// ============================================================================\nfloat bandDist    = atrSlow * bandMult\nfloat upperMain   = aemaMain + bandDist\nfloat lowerMain   = aemaMain - bandDist\nfloat upperLow    = aemaLow  + bandDist\nfloat lowerLow    = aemaLow  - bandDist\nfloat flipBuf     = atrSlow * flipMult\n\nfloat prevMain    = nz(aemaMain[1], aemaMain)\nfloat prevLow     = nz(aemaLow[1], aemaLow)\nbool  isChopMain  = compMain < chopThreshold\nbool  isChopLow   = compLow  < chopThreshold\nbool  prevChop    = isChopMain[1]\n\nfloat upperRef    = aemaMain\nfloat lowerRef    = isOrbBoth ? aemaLow : aemaMain\nbool  bullSlopeOk = isOrbMode ? (aemaMain >= prevMain) : (aemaMain > prevMain)\nbool  bearSlopeOk = isOrbBoth ? (aemaLow  <= prevLow)  : isOrbMode ? (aemaMain <= prevMain) : (aemaMain < prevMain)\n\nvar int trendDir = 0\nif isSessionStart\n    trendDir := 0\nelse if inActiveSess and not na(upperRef) and not na(lowerRef)\n    if close > upperRef + flipBuf and bullSlopeOk\n        trendDir := 1\n    else if close < lowerRef - flipBuf and bearSlopeOk\n        trendDir := -1\n\nint  prevTrend = nz(trendDir[1], 0)\nint  warmup    = math.max(fullLen, volSlowLen)\nbool canSignal = bar_index > warmup and inActiveSess and not isSessionStart\nbool bullFlip  = canSignal and trendDir == 1  and prevTrend != 1\nbool bearFlip  = canSignal and trendDir == -1 and prevTrend != -1\nbool chopStart = canSignal and isChopMain and not prevChop\n\n// ============================================================================\n// 7. VISUALIZATION & PLOTTING\n// ============================================================================\ncolor neutralMain  = isOrbLow ? colOrbLo : colOrbHi\ncolor baseColMain  = trendDir == 1 ? colBull : trendDir == -1 ? colBear : neutralMain\ncolor mainLineCol  = isChopMain ? color.from_gradient(compMain, 0.0, chopThreshold, neutralMain, baseColMain) : baseColMain\n\ncolor baseColLow   = trendDir == 1 ? colBull : trendDir == -1 ? colBear : colOrbLo\ncolor lowLineCol   = isChopLow  ? color.from_gradient(compLow,  0.0, chopThreshold, colOrbLo,    baseColLow)  : baseColLow\n\n// Clean line breaks only when Hard Session Reset is enabled\ncolor segMainCol   = isSessionStart ? color(na) : mainLineCol\ncolor segMainBCol  = isSessionStart ? color(na) : color.new(mainLineCol, 65)\ncolor segMainFill  = (showBands and inActiveSess and not isSessionStart) ? color.new(mainLineCol, 88) : color(na)\n\ncolor segLowCol    = isSessionStart ? color(na) : lowLineCol\ncolor segLowBCol   = isSessionStart ? color(na) : color.new(lowLineCol, 65)\ncolor segLowFill   = (showBands and isOrbBoth and inActiveSess and not isSessionStart) ? color.new(lowLineCol, 88) : color(na)\n\n// Primary line (ORB High / ORB Low / External Source) + its Volatility Cloud\npMain      = plot(inActiveSess ? aemaMain : na,                 \"MF-AEMA (Primary / ORB High)\", color = segMainCol,  linewidth = 3, style = plot.style_linebr)\npUpperMain = plot(showBands and inActiveSess ? upperMain : na,  \"Primary Upper Cloud\",          color = segMainBCol, linewidth = 1, style = plot.style_linebr)\npLowerMain = plot(showBands and inActiveSess ? lowerMain : na,  \"Primary Lower Cloud\",          color = segMainBCol, linewidth = 1, style = plot.style_linebr)\nfill(pUpperMain, pLowerMain, color = segMainFill, title = \"Primary Volatility Cloud\")\n\n// Secondary line (ORB Low in Both mode) + its own Volatility Cloud\npLow      = plot(isOrbBoth and inActiveSess ? aemaLow  : na,              \"MF-AEMA (ORB Low)\",   color = segLowCol,  linewidth = 3, style = plot.style_linebr)\npUpperLow = plot(showBands and isOrbBoth and inActiveSess ? upperLow : na, \"ORB Low Upper Cloud\", color = segLowBCol, linewidth = 1, style = plot.style_linebr)\npLowerLow = plot(showBands and isOrbBoth and inActiveSess ? lowerLow : na, \"ORB Low Lower Cloud\", color = segLowBCol, linewidth = 1, style = plot.style_linebr)\nfill(pUpperLow, pLowerLow, color = segLowFill, title = \"ORB Low Volatility Cloud\")\n\n// Optional raw ORB High / Low reference lines\ncolor rawHiCol = isOrbReset ? color(na) : color.new(colOrbHi, 50)\ncolor rawLoCol = isOrbReset ? color(na) : color.new(colOrbLo, 50)\nplot(showOrbLevels and inActiveSess ? orbHigh : na, \"Raw ORB High\", color = rawHiCol, linewidth = 1, style = plot.style_steplinebr)\nplot(showOrbLevels and inActiveSess ? orbLow  : na, \"Raw ORB Low\",  color = rawLoCol, linewidth = 1, style = plot.style_steplinebr)\n\nbgcolor(showSessStart and isSessionStart ? color.new(color.gray, 86) : na, title = \"Session Reset Highlight\")\n\nplotshape(\n     series    = showSignals and bullFlip,\n     title     = \"Bullish Regime Shift\",\n     style     = shape.triangleup,\n     location  = location.belowbar,\n     color     = colBull,\n     size      = size.small,\n     text      = \"BULL\",\n     textcolor = colBull\n )\n\nplotshape(\n     series    = showSignals and bearFlip,\n     title     = \"Bearish Regime Shift\",\n     style     = shape.triangledown,\n     location  = location.abovebar,\n     color     = colBear,\n     size      = size.small,\n     text      = \"BEAR\",\n     textcolor = colBear\n )\n\nbarcolor(colorBars and inActiveSess ? mainLineCol : na)\n\n// ============================================================================\n// 8. REAL-TIME TELEMETRY HUD\n// ============================================================================\nvar table hud = table.new(\n     position     = position.top_right,\n     columns      = 2,\n     rows         = 7,\n     bgcolor      = color.new(#131722, 15),\n     border_color = color.new(#363A45, 45),\n     border_width = 1\n )\n\nif showHud and barstate.islast\n    string regimeTxt = not inActiveSess ? \"OUT OF SESS\" : isChopMain ? \"CHOP / FLAT\" : trendDir == 1 ? \"BULL TREND\" : trendDir == -1 ? \"BEAR TREND\" : \"NEUTRAL\"\n    color  regimeCol = not inActiveSess ? color.gray : isChopMain ? neutralMain : baseColMain\n    string orbTag    = useCustomOrbWin ? \" (\" + orbTimeWin + \")\" : \" (\" + str.tostring(orbMinutes) + \"m\" + (inOrbWindow ? \" LIVE\" : \"\") + \")\"\n    string srcTxt    = isOrbBoth ? \"ORB BOTH\" + orbTag : isOrbHigh ? \"ORB HIGH\" + orbTag : isOrbLow ? \"ORB LOW\" + orbTag : \"EXTERNAL\"\n\n    table.cell(hud, 0, 0, \"MF-AEMA v6\",   text_color = color.white,  text_halign = text.align_left,  text_size = size.small, bgcolor = color.new(#1E222D, 0))\n    table.cell(hud, 1, 0, regimeTxt,      text_color = regimeCol,    text_halign = text.align_right, text_size = size.small, bgcolor = color.new(#1E222D, 0))\n\n    table.cell(hud, 0, 1, \"Source\",       text_color = color.silver, text_halign = text.align_left,  text_size = size.small)\n    table.cell(hud, 1, 1, srcTxt,         text_color = color.white,  text_halign = text.align_right, text_size = size.small)\n\n    table.cell(hud, 0, 2, \"Eff. Period\",  text_color = color.silver, text_halign = text.align_left,  text_size = size.small)\n    table.cell(hud, 1, 2, str.tostring(effPeriod, \"#.1\") + \" bars\",  text_color = color.white,       text_halign = text.align_right, text_size = size.small)\n\n    table.cell(hud, 0, 3, \"Efficiency\",   text_color = color.silver, text_halign = text.align_left,  text_size = size.small)\n    table.cell(hud, 1, 3, str.tostring(erMain * 100.0, \"#.1\") + \"%\", text_color = color.white,       text_halign = text.align_right, text_size = size.small)\n\n    table.cell(hud, 0, 4, \"Fractal Dim\",  text_color = color.silver, text_halign = text.align_left,  text_size = size.small)\n    table.cell(hud, 1, 4, str.tostring(fdi, \"#.2\"),                  text_color = color.white,       text_halign = text.align_right, text_size = size.small)\n\n    table.cell(hud, 0, 5, \"Vol Ratio\",    text_color = color.silver, text_halign = text.align_left,  text_size = size.small)\n    table.cell(hud, 1, 5, str.tostring(volRatio, \"#.2\") + \"x\",       text_color = color.white,       text_halign = text.align_right, text_size = size.small)\n\n    table.cell(hud, 0, 6, \"Alpha (\u03b1)\",    text_color = color.silver, text_halign = text.align_left,  text_size = size.small)\n    table.cell(hud, 1, 6, str.tostring(alphaMain, \"#.3\"),            text_color = color.white,       text_halign = text.align_right, text_size = size.small)\n\n// ============================================================================\n// 9. ALERTS\n// ============================================================================\nalertcondition(bullFlip,   title = \"MF-AEMA Bullish Flip\", message = \"MF-AEMA flipped BULLISH on {{ticker}} ({{interval}})\")\nalertcondition(bearFlip,   title = \"MF-AEMA Bearish Flip\", message = \"MF-AEMA flipped BEARISH on {{ticker}} ({{interval}})\")\nalertcondition(chopStart,  title = \"MF-AEMA Chop Entered\", message = \"MF-AEMA entered CHOP regime on {{ticker}} ({{interval}})\")\nalertcondition(isOrbReset, title = \"MF-AEMA New ORB\",      message = \"MF-AEMA started a new ORB session on {{ticker}} ({{interval}})\")\n\n// ============================================================================\n// 10. STRATEGY (ChartDesk): trade the regime flips intraday\n// ============================================================================\nconst string GRP_ST = \"Strategy\"\nbool dailyEntry = input.bool(true, \"Enter each session in the current trend once the ORB is done\", group = GRP_ST)\nint  sqHour     = input.int(15, \"Square-off hour (IST)\", minval = 0, maxval = 23, group = GRP_ST)\nint  sqMinute   = input.int(25, \"Square-off minute\", minval = 0, maxval = 59, group = GRP_ST)\nint  nowMn      = hour(time, \"Asia/Kolkata\") * 60 + minute(time, \"Asia/Kolkata\")\nbool isSquare   = timeframe.isintraday and nowMn >= sqHour * 60 + sqMinute\nbool orbDone    = timeframe.isintraday and not inOrbWindow and nz(inOrbWindow[1], false)\nbool goLong     = bullFlip or (dailyEntry and orbDone and trendDir == 1)\nbool goShort    = bearFlip or (dailyEntry and orbDone and trendDir == -1)\nif not isSquare\n    if goLong and strategy.position_size <= 0\n        strategy.entry(\"Long\", strategy.long)\n    if goShort and strategy.position_size >= 0\n        strategy.entry(\"Short\", strategy.short)\nif isSquare and strategy.position_size != 0\n    strategy.close_all(\"Square-off\")\n" });
  /* Built-in plots that start on their own price scale: total call and put OI are far larger than one future's OI. */
  /* In Absolute, call and put OI share one scale and PCR (near 1) another; in Percent change everything shares one. */
  var OWN_SCALE = { oi: { 'Call OI': 'own', 'Put OI': 'own', PCR: 'own2' } };
  function plotScale(key, title, inputs) {
    if (key === 'oi' && (inputs || {})[0] !== 'Absolute') return undefined;
    return OWN_SCALE[key] && OWN_SCALE[key][title] || undefined;
  }
  return { list: list, plotScale: plotScale, find: function (k) { for (var i = 0; i < list.length; i++) if (list[i].key === k) return list[i]; return null; } };
}));
