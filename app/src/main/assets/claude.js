/* ChartDesk · Ask Claude. Builds the chart context sent with each question, the Messages API request, and reads the reply.
   The app calls the Anthropic API directly with the user's own API key (kept on the phone). Claude only reads and explains:
   nothing here can place, change or cancel an order. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CLAUDE = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  var URL = 'https://api.anthropic.com/v1/messages';
  var MODELS = [['claude-sonnet-5-5', 'Sonnet 5.5 (fast, recommended)'], ['claude-opus-5-5', 'Opus 5.5 (deepest, slower, dearer)'], ['claude-haiku-5-5', 'Haiku 5.5 (quickest, cheapest)']];
  var QUICK = [
    ['chart', 'Analyse this chart: trend, key levels, and what would change the view.'],
    ['mood', 'Read the market mood readings: what agrees, what conflicts, and what it means for an intraday trade now.'],
    ['position', 'Review my open position: risk, where the stop and target make sense, and what to watch.'],
    ['options', 'Should I buy options here or wait? Consider direction, the straddle (premium expanding or decaying) and the time of day.'],
    ['journal', 'Look at the mood journal accuracy: which inputs are working, and how should I use them?']
  ];
  /* Tools Claude can call; the app runs them and sends back the result. All of them only read. */
  var S_SYM = { type: 'string', description: 'Symbol as the user says it or as search_symbols returns it, e.g. NIFTY, BANKNIFTY, NIFTY26DECFUT, RELIANCE, GOLDM, or a full option symbol' };
  var TOOLS = [
    { name: 'get_chart', description: 'What is open in the app now: the chart symbol, timeframe, last price, the account in use (paper, Angel One or Kite) and the time. Call first when unsure what the user means.', input_schema: { type: 'object', properties: {} } },
    { name: 'get_bars', description: 'OHLCV candles for any symbol and timeframe, newest last, times in IST. Without a symbol: the open chart as shown. Use for trend, levels, ranges, VWAP, volatility, previous days.', input_schema: { type: 'object', properties: { symbol: S_SYM, timeframe: { type: 'string', enum: ['1m', '3m', '5m', '15m', '30m', '60m', '1d'] }, count: { type: 'integer', description: 'How many bars, up to 400 (default 150)' } } } },
    { name: 'get_quotes', description: 'Live quote for up to 20 symbols: last price, change from the previous close, day high/low/open, volume, open interest, bid/offer when streaming.', input_schema: { type: 'object', properties: { symbols: { type: 'array', items: S_SYM } }, required: ['symbols'] } },
    { name: 'search_symbols', description: 'Find contracts by name: returns exchange, trading symbol, kind, expiry, strike and lot size. Use to find futures and option symbols.', input_schema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } },
    { name: 'get_option_chain', description: 'Option chain around the money for an underlying: per strike, call and put price and open interest, plus PCR and max pain. Expiry defaults to the nearest.', input_schema: { type: 'object', properties: { underlying: { type: 'string', description: 'NIFTY, BANKNIFTY, FINNIFTY, SENSEX, GOLDM, CRUDEOIL…' }, expiry: { type: 'string', description: 'YYYY-MM-DD, optional' }, strikes: { type: 'integer', description: 'Strikes each side of the money (default 8, up to 15)' } }, required: ['underlying'] } },
    { name: 'get_market_mood', description: 'The app\'s market mood for an underlying: the gate (longs/shorts/both/stand aside), India VIX regime, news score, ATM OI change, the flow vote (futures buildup, VWAP, heavyweight breadth, option band, IV skew, order book) and the ATM straddle. Live only for the open chart\'s underlying.', input_schema: { type: 'object', properties: { underlying: { type: 'string' } } } },
    { name: 'get_account', description: 'The account in use: funds, open positions with average price and P&L, and today\'s orders (paper, Angel One or Kite). Read only.', input_schema: { type: 'object', properties: {} } },
    { name: 'get_trade_journal', description: 'The user\'s closed trades from the app\'s journal (paper and replay): symbol, side, entry, exit, P&L, time. Use to review their trading.', input_schema: { type: 'object', properties: { days: { type: 'integer', description: 'How many days back (default 30)' } } } },
    { name: 'get_mood_accuracy', description: 'How well each mood input predicted the next move: hit rate, edge, correlation and verdict, from the live journal and the last historical backtest run in the app.', input_schema: { type: 'object', properties: { underlying: { type: 'string' }, horizon: { type: 'integer', enum: [15, 30, 60] } } } },
    { name: 'get_option_recording', description: 'The app\'s background option recording for a day: per minute, spot, future, ATM strike, ATM call and put (mid price), straddle, call and put OI summed over ATM ±5 strikes, PCR and the ATM bid-ask spread in percent. Without a day: lists the recorded days. Use to test the option-side mood inputs against what price did next.', input_schema: { type: 'object', properties: { underlying: { type: 'string', enum: ['NIFTY', 'BANKNIFTY', 'SENSEX', 'GOLD'] }, day: { type: 'string', description: 'YYYY-MM-DD' }, from: { type: 'string', description: 'HH:MM IST (optional)' }, to: { type: 'string', description: 'HH:MM IST (optional)' } }, required: ['underlying'] } },
    { name: 'get_news', description: 'Recent market headlines the app collected, newest first, each with its time and the app\'s sentiment score (−1 to +1) for the underlying.', input_schema: { type: 'object', properties: { underlying: { type: 'string' } } } }
  ];
  var SYSTEM = 'You are Claude, built into ChartDesk, an Android charting and trading app for Indian markets (NSE, BSE, MCX) that the user ' +
    'runs on their phone with Angel One and Zerodha Kite accounts. The user trades intraday, mostly Nifty and Bank Nifty options, plus MCX gold. ' +
    'Each question comes with a short <chart_context> block (what is open now). You have tools that read the app: candles for any symbol and timeframe, ' +
    'live quotes, the option chain, the market mood, the account, the trade journal, mood accuracy and news. Fetch what the question needs before answering ' +
    '(several tools at once when they are independent), and do not guess numbers you could look up. Base the answer on that data and say when it is not enough. ' +
    'You cannot place, change or cancel orders: the user does that in the app. Give analysis, levels, scenarios and risks, not instructions to trade, ' +
    'and do not promise outcomes; markets are uncertain and this is not financial advice. ' +
    'The answer is read on a phone: lead with the answer, keep it short (a few short paragraphs or a brief list), use plain words, ' +
    'and give prices with the same precision as the chart.';

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function ist(ms) {
    var d = new Date(ms + 19800000);
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()) + ' ' + pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes());
  }
  function num(x) { return x == null || !isFinite(x) ? '' : String(Math.round(x * 100) / 100); }
  /* c: { symbol, tf, ltp, bars: [{ time (s), open, high, low, close, volume }], mood, position, journal (text), now (ms) } */
  function context(c) {
    var out = ['Symbol: ' + c.symbol + (c.tf ? ' · timeframe ' + c.tf : '') + (c.ltp ? ' · last price ' + num(c.ltp) : ''), 'Now (IST): ' + ist(c.now || Date.now())];
    var b = (c.bars || []).slice(-150);
    if (b.length) {
      out.push('', 'Latest ' + b.length + ' bars:', 'time_ist,open,high,low,close,volume');
      b.forEach(function (x) { out.push(ist(x.time * 1000) + ',' + num(x.open) + ',' + num(x.high) + ',' + num(x.low) + ',' + num(x.close) + ',' + num(x.volume || 0)); });
    }
    if (c.mood) out.push('', 'Market mood (the app\'s readings):', c.mood);
    if (c.position) out.push('', 'Open position on this symbol:', c.position);
    if (c.journal) out.push('', 'Mood journal accuracy (each input checked against the next 15 minutes):', c.journal);
    return out.join('\n');
  }
  function request(model, history, ctx, question, tools) {
    var h = (history || []).slice(-20);
    while (h.length && h[0].role !== 'user') h.shift();
    var b = { model: model, max_tokens: 2000, system: SYSTEM,
      messages: h.concat([{ role: 'user', content: '<chart_context>\n' + ctx + '\n</chart_context>\n\n' + question }]) };
    if (tools) b.tools = tools;
    return b;
  }
  /* The tool results for one round, as the next user turn. Each result is cut at 40,000 characters. */
  function toolResults(list) {
    return { role: 'user', content: list.map(function (r) {
      var t = String(r.text == null ? '' : r.text);
      if (t.length > 40000) t = t.slice(0, 40000) + '\n…(cut)';
      var o = { type: 'tool_result', tool_use_id: r.id, content: t };
      if (r.error) o.is_error = true;
      return o;
    }) };
  }
  function label(name, x) {   // what the app shows while a tool runs
    x = x || {};
    return { get_chart: 'the open chart', get_bars: 'bars: ' + (x.symbol || 'this chart') + (x.timeframe ? ' ' + x.timeframe : ''), get_quotes: 'quotes: ' + (x.symbols || []).join(', '),
      search_symbols: 'search: ' + (x.query || ''), get_option_chain: 'option chain: ' + (x.underlying || '') + (x.expiry ? ' ' + x.expiry : ''), get_market_mood: 'market mood' + (x.underlying ? ': ' + x.underlying : ''),
      get_account: 'your account', get_trade_journal: 'trade journal', get_mood_accuracy: 'mood accuracy', get_option_recording: 'option recording', get_news: 'news' }[name] || name;
  }
  function headers(key) {
    return { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json', 'anthropic-dangerous-direct-browser-access': 'true' };
  }
  function reply(status, text) {
    var j = null;
    try { j = JSON.parse(text); } catch (e) { j = null; }
    if (status === 200 && j && j.content && j.stop_reason === 'tool_use') {
      return { tools: j.content.filter(function (b) { return b.type === 'tool_use'; }).map(function (b) { return { id: b.id, name: b.name, input: b.input || {} }; }),
        turn: { role: 'assistant', content: j.content } };
    }
    if (status === 200 && j && j.content) {
      var t = j.content.filter(function (b) { return b.type === 'text'; }).map(function (b) { return b.text; }).join('');
      if (j.stop_reason === 'max_tokens') t += '\n\n(The answer was cut short. Ask for the rest, or a shorter answer.)';
      return { text: t };
    }
    var m = j && j.error && j.error.message;
    if (status === 401) return { error: 'The Claude API key was not accepted. Check it in Menu → Claude AI.' };
    if (status === 429) return { error: 'Claude: too many requests right now. Wait a minute and ask again.' };
    if (status === 529 || status === 503) return { error: 'Claude is busy right now. Try again in a little while.' };
    return { error: 'Claude: ' + (m || 'request failed') + ' (HTTP ' + status + ')' };
  }
  /* The Claude connector relay (relay/): its addresses from the Worker's base address and the shared secret. */
  function relayUrls(base, secret) {
    var b = String(base || '').trim();
    if (/^http:/i.test(b)) return null;
    var host = b.replace(/^https:\/\//i, '').split('/')[0];
    if (!host || !/^[A-Za-z0-9.-]+$/.test(host)) return null;
    var r = 'https://' + host;
    return { mcp: r + '/mcp/' + secret, poll: r + '/app/' + secret + '/poll', result: r + '/app/' + secret + '/result', snapshot: r + '/app/' + secret + '/snapshot' };
  }
  var ALNUM = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  function newSecret(bytes) { var s = ''; for (var i = 0; i < 32; i++) s += ALNUM[bytes[i] % 62]; return s; }
  return { relayUrls: relayUrls, newSecret: newSecret, URL: URL, MODELS: MODELS, QUICK: QUICK, SYSTEM: SYSTEM, TOOLS: TOOLS, context: context, request: request, headers: headers, reply: reply, toolResults: toolResults, label: label };
}));
