/* NeonDesk Local LLM Hybrid (localllm.js): zero-cost, offline AI co-pilot.
   Connects to any on-device / LAN Local LLM daemon (Ollama on Termux 127.0.0.1:11434 or OpenAI-compatible
   llama-server / PocketPal / MLC / LM Studio on 127.0.0.1:8080), with a built-in 0ms deterministic offline
   reasoning fallback so all 4 roles work reliably with zero internet & zero cost:
     1. Pre-Trade Risk Veto (APPROVE / REDUCE_50 / VETO — never overrides deterministic HARD_BLOCK)
     2. Option-Structure Selector (picks strictly from ARENA's verified candidates)
     3. News Classifier (structured category, impact, polarity, shock-veto tags)
     4. Post-Mortem Coach (behavioral leak audit & coaching scorecard on closed journal trades) */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LOCALLLM = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var STORE_KEY = 'cd_localllm_v1';
  var DEFAULTS = {
    mode: 'auto',                  // 'auto' (In-App Native -> Local daemon -> Offline) | 'native' | 'ollama' | 'openai' | 'offline'
    baseUrl: 'http://127.0.0.1:11434',
    model: 'qwen2.5:1.5b',
    timeoutMs: 20000,              // 20s default for mobile CPU inference
    vetoOn: true
  };
  var RECOMMENDED_GGUF = [
    { id: 'qwen2.5-0.5b', label: 'Qwen 2.5 0.5B Q4_K_M (~400 MB · Ultra Fast)', file: 'qwen2.5-0.5b-instruct-q4_k_m.gguf',
      url: 'https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_k_m.gguf' },
    { id: 'qwen2.5-1.5b', label: 'Qwen 2.5 1.5B Q4_K_M (~1.0 GB · Recommended)', file: 'qwen2.5-1.5b-instruct-q4_k_m.gguf',
      url: 'https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf' }
  ];
  var NATIVE_WAIT = {}, NATIVE_SEQ = 0;

  function hasNative() {
    try { return typeof window !== 'undefined' && !!(window.NeonLLM && window.NeonLLM.isNative && window.NeonLLM.isNative()); }
    catch (e) { return false; }
  }
  function nativeStatus() {
    if (!hasNative()) return { available: false, ready: false, loading: false, busy: false, modelName: '', error: '' };
    try {
      var st = JSON.parse(window.NeonLLM.status() || '{}');
      st.available = true;
      return st;
    } catch (e) { return { available: true, ready: false, error: e.message }; }
  }
  function nativeModels() {
    if (!hasNative()) return [];
    try { return JSON.parse(window.NeonLLM.listModels() || '[]'); } catch (e) { return []; }
  }
  if (typeof window !== 'undefined') {
    window.onNeonLlmDone = function (reqId, ok, textOrErr, elapsedMs) {
      var w = NATIVE_WAIT[reqId];
      if (!w) return;
      delete NATIVE_WAIT[reqId];
      clearTimeout(w.tm);
      if (ok) w.resolve({ text: String(textOrErr || ''), ms: +elapsedMs || 0 });
      else w.reject(new Error(String(textOrErr || 'native inference error')));
    };
  }
  function callNativeLlm(sysPrompt, userStr, timeoutMs) {
    return new Promise(function (resolve, reject) {
      if (!hasNative()) return reject(new Error('in-app native LLM not installed'));
      var st = nativeStatus();
      if (!st.ready) return reject(new Error(st.loading ? 'model still loading into RAM' : 'no .gguf model loaded in-app'));
      var id = 'n' + (++NATIVE_SEQ);
      var ms = Math.max(timeoutMs || 20000, 15000);
      var tm = setTimeout(function () {
        if (NATIVE_WAIT[id]) { delete NATIVE_WAIT[id]; reject(new Error('native timeout (' + Math.round(ms / 1000) + 's)')); }
      }, ms);
      NATIVE_WAIT[id] = { resolve: resolve, reject: reject, tm: tm };
      try { window.NeonLLM.completeAsync(id, sysPrompt, userStr, 140); }
      catch (e) { clearTimeout(tm); delete NATIVE_WAIT[id]; reject(e); }
    }).then(function (r) {
      var st = nativeStatus(), j = extractJson(r.text);
      if (!j) return { ok: false, err: 'invalid JSON from in-app ' + (st.modelName || 'gguf') };
      return { ok: true, data: j, engine: 'in-app:' + (st.modelName || 'gguf'), ms: r.ms };
    });
  }

  function loadCfg() {
    try {
      var raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORE_KEY) : null;
      var c = Object.assign({}, DEFAULTS, raw ? JSON.parse(raw) : {});
      // Auto-upgrade old v18.0 3500ms timeout that aborted mobile CPU inference before first token
      if (c.timeoutMs === 3500) c.timeoutMs = DEFAULTS.timeoutMs;
      return c;
    } catch (e) { return Object.assign({}, DEFAULTS); }
  }
  function saveCfg(patch) {
    var c = Object.assign({}, loadCfg(), patch || {});
    c.baseUrl = String(c.baseUrl || DEFAULTS.baseUrl).trim().replace(/\/+$/, '');
    c.timeoutMs = Math.max(2000, Math.min(60000, +c.timeoutMs || DEFAULTS.timeoutMs));
    try { if (typeof localStorage !== 'undefined') localStorage.setItem(STORE_KEY, JSON.stringify(c)); } catch (e) { /* quota */ }
    return c;
  }

  function stripThink(s) {
    return String(s || '').replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/```json|```/gi, '').trim();
  }
  function extractJson(text) {
    if (!text) return null;
    var s = stripThink(text);
    var m = s.match(/\{[\s\S]*\}/);
    if (!m) return null;
    try { return JSON.parse(m[0]); } catch (e) {
      // Repair common small-LLM trailing comma before }
      try { return JSON.parse(m[0].replace(/,\s*\}/g, '}').replace(/,\s*\]/g, ']')); } catch (e2) { return null; }
    }
  }
  function normKey(s) { return String(s || '').toUpperCase().replace(/[^A-Z0-9]+/g, ''); }

  function fetchJson(url, opts, timeoutMs) {
    return new Promise(function (resolve, reject) {
      if (typeof fetch !== 'function') return reject(new Error('fetch unavailable'));
      var ctl = typeof AbortController === 'function' ? new AbortController() : null;
      var ms = timeoutMs || 15000;
      var tm = setTimeout(function () { if (ctl) ctl.abort(); reject(new Error('timeout (' + Math.round(ms / 1000) + 's)')); }, ms);
      var o = Object.assign({}, opts || {});
      if (ctl) o.signal = ctl.signal;
      fetch(url, o).then(function (r) {
        clearTimeout(tm);
        if (!r.ok) {
          var hint = r.status === 403 ? ' (CORS: start Termux with OLLAMA_ORIGINS="*")' : r.status === 404 ? ' (model not found)' : '';
          return reject(new Error('HTTP ' + r.status + hint));
        }
        return r.json();
      }).then(resolve, function (e) { clearTimeout(tm); reject(e); });
    });
  }

  /* Ping local Ollama or llama.cpp/OpenAI server and list installed models. */
  function ping(cfg) {
    cfg = Object.assign({}, loadCfg(), cfg || {});
    if (cfg.mode === 'offline') return Promise.resolve({ ok: true, engine: 'offline', models: ['Built-in Offline Quant Reasoner'], msg: 'Offline Engine active (0ms, zero cost)' });
    if (cfg.mode === 'native' || (cfg.mode === 'auto' && hasNative())) {
      var ns = nativeStatus();
      if (ns.ready) return Promise.resolve({ ok: true, engine: 'native', models: [ns.modelName], ms: 0, msg: 'In-App Native llama.cpp READY · ' + ns.modelName + ' (' + (ns.modelSizeMb || '?') + ' MB, zero Termux)' });
      if (cfg.mode === 'native') return Promise.resolve({ ok: false, engine: 'offline', models: nativeModels().map(function (m) { return m.name; }), msg: ns.available ? (ns.loading ? 'Loading .gguf into RAM…' : 'In-App llama.cpp ready — pick or download a .gguf model below') : 'In-App Native engine requires NeonDesk Native LLM APK' });
    }
    var base = cfg.baseUrl, t0 = Date.now(), pingTo = Math.min(cfg.timeoutMs, 5000);
    var tryOllama = function () {
      return fetchJson(base + '/api/tags', { method: 'GET' }, pingTo).then(function (d) {
        var ms = (d && d.models || []).map(function (x) { return x.name || x.model; }).filter(Boolean);
        return { ok: true, engine: 'ollama', models: ms, ms: Date.now() - t0, msg: 'Ollama online (' + (Date.now() - t0) + 'ms) · ' + (ms.length ? ms.length + ' model(s)' : 'no models pulled') };
      });
    };
    var tryOpenAi = function () {
      return fetchJson(base + '/v1/models', { method: 'GET' }, pingTo).then(function (d) {
        var ms = (d && d.data || []).map(function (x) { return x.id; }).filter(Boolean);
        return { ok: true, engine: 'openai', models: ms, ms: Date.now() - t0, msg: 'Local OpenAI server online (' + (Date.now() - t0) + 'ms) · ' + (ms.length ? ms.length + ' model(s)' : 'ready') };
      });
    };
    if (cfg.mode === 'ollama') return tryOllama().catch(function (e) { return { ok: false, engine: 'offline', models: [], msg: 'Ollama unreachable (' + e.message + ') — using Built-in Offline Engine' }; });
    if (cfg.mode === 'openai') return tryOpenAi().catch(function (e) { return { ok: false, engine: 'offline', models: [], msg: 'Local server unreachable (' + e.message + ') — using Built-in Offline Engine' }; });
    return tryOllama().catch(tryOpenAi).catch(function (e) {
      return { ok: false, engine: 'offline', models: [], msg: 'No local LLM daemon on ' + base + ' (' + (e && e.message || 'unreachable') + ') — Built-in Offline Engine ready (0ms)' };
    });
  }

  /* Call Local LLM server expecting strict JSON reply; returns { ok, data, engine, ms, err } so callers always know why fallback occurred. */
  function askLocalJson(sysPrompt, userObj, cfg) {
    cfg = Object.assign({}, loadCfg(), cfg || {});
    if (cfg.mode === 'offline') return Promise.resolve({ ok: false, err: 'offline mode selected' });
    var base = cfg.baseUrl, userStr = typeof userObj === 'string' ? userObj : JSON.stringify(userObj), t0 = Date.now();
    var callOllama = function () {
      return fetchJson(base + '/api/chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: cfg.model,
          stream: false,
          think: false,       // Critical for Qwen3 / Qwen3.5: disables hidden thinking tokens so JSON lands directly in content
          keep_alive: '6h',   // Keeps model hot in RAM across the session
          format: 'json',
          options: { temperature: 0.1, num_predict: 140, num_ctx: 1024 },
          messages: [{ role: 'system', content: sysPrompt }, { role: 'user', content: userStr }]
        })
      }, cfg.timeoutMs).then(function (d) {
        var txt = (d && d.message && (d.message.content || d.message.thinking)) || (d && d.response) || '';
        var j = extractJson(txt);
        if (!j) return { ok: false, err: 'invalid JSON from ' + cfg.model };
        return { ok: true, data: j, engine: 'ollama:' + cfg.model, ms: Date.now() - t0 };
      });
    };
    var callOpenAi = function () {
      return fetchJson(base + '/v1/chat/completions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: cfg.model, temperature: 0.1, max_tokens: 140,
          messages: [{ role: 'system', content: sysPrompt }, { role: 'user', content: userStr }]
        })
      }, cfg.timeoutMs).then(function (d) {
        var msg = d && d.choices && d.choices[0] && d.choices[0].message;
        var txt = (msg && (msg.content || msg.reasoning_content)) || '';
        var j = extractJson(txt);
        if (!j) return { ok: false, err: 'invalid JSON from ' + cfg.model };
        return { ok: true, data: j, engine: 'local-llm:' + cfg.model, ms: Date.now() - t0 };
      });
    };
    if (cfg.mode === 'native') return callNativeLlm(sysPrompt, userStr, cfg.timeoutMs).catch(function (e) { return { ok: false, err: e.message }; });
    if (cfg.mode === 'ollama') return callOllama().catch(function (e) { return { ok: false, err: e.message }; });
    if (cfg.mode === 'openai') return callOpenAi().catch(function (e) { return { ok: false, err: e.message }; });
    if (hasNative() && nativeStatus().ready) {
      return callNativeLlm(sysPrompt, userStr, cfg.timeoutMs).catch(function (e) { return { ok: false, err: e.message }; });
    }
    return callOllama().catch(function (e1) {
      return callOpenAi().catch(function () { return { ok: false, err: e1.message }; });
    });
  }

  /* Quick warm-up + end-to-end POST /api/chat test from Setup tab. */
  function warmup(cfg) {
    cfg = Object.assign({}, loadCfg(), cfg || {});
    var warmCfg = Object.assign({}, cfg, { timeoutMs: Math.max(cfg.timeoutMs, 30000) });
    return askLocalJson('Reply strictly in JSON: {"ok":true}', 'ping', warmCfg);
  }

  /* ---------------- ROLE 1: PRE-TRADE RISK VETO ---------------- */
  function offlineVeto(gateRes, req, fallbackNote) {
    var qp = (gateRes && gateRes.quantPacket) || {}, checks = [], score = 0;
    if (gateRes && gateRes.hardBlock) {
      return { decision: 'VETO', confidence: 100, reason: 'Deterministic hard block: ' + (qp.violations || []).join('; '), checklist: qp.violations || [], source: 'hard-risk-gate' };
    }
    var reqOpt = req && req.inst && req.inst.kind === 'OPTION', isBuy = !req || req.side === 'BUY';
    if (qp.edgePts60 < qp.dragPts) { score += 2; checks.push('Negative net expectancy: edge (' + qp.edgePts60 + ' pts) < drag (' + qp.dragPts + ' pts)'); }
    if (qp.regime === 'CHOP_BUSY') { score += 2; checks.push('Busy/extended regime (historical flow hit rate ~50%)'); }
    if (reqOpt && isBuy && qp.ivRvRatio && qp.ivRvRatio >= 1.25) { score += 1; checks.push('Rich IV/RV (' + qp.ivRvRatio + 'x): long option faces IV crush & theta drag'); }
    if (qp.chaseSigma >= 1.5) { score += 1; checks.push('Entry stretched ' + qp.chaseSigma + 'σ from VWAP'); }
    if (qp.consecLosses >= 2) { score += 1; checks.push('Recent loss streak (' + qp.consecLosses + '): discipline risk'); }
    (qp.warnings || []).forEach(function (w) { if (checks.indexOf(w) < 0) checks.push(w); if (/counter-mood/i.test(w)) score += 2; });
    var dec = score >= 3 ? 'VETO' : score >= 1 ? 'REDUCE_50' : 'APPROVE';
    var rsn = dec === 'VETO' ? ('Vetoed: ' + checks.slice(0, 2).join('; ')) :
              dec === 'REDUCE_50' ? ('Cut size 50%: ' + checks[0]) :
              ('Approved: P(win) ' + Math.round((qp.pWin || 0.5) * 100) + '%, edge ' + qp.edgePts60 + ' > drag ' + qp.dragPts + ' pts in ' + qp.regime);
    return { decision: dec, confidence: dec === 'APPROVE' ? 76 : dec === 'REDUCE_50' ? 82 : 90, reason: rsn, checklist: checks, source: 'offline-engine', note: fallbackNote || '' };
  }

  function preTradeVeto(gateRes, req, cfg) {
    if (gateRes && gateRes.hardBlock) return Promise.resolve(offlineVeto(gateRes, req));
    var qp = gateRes.quantPacket || {};
    var compact = {
      u: qp.underlying, regime: qp.regime, pWin: qp.pWin, edge: qp.edgePts60, drag: qp.dragPts,
      ivRv: qp.ivRvRatio, chase: qp.chaseSigma, spread: qp.spreadPct, losses: qp.consecLosses,
      warn: (qp.warnings || []).slice(0, 2),
      ord: req ? (req.side + ' ' + (req.inst && req.inst.kind || '')) : 'check'
    };
    var sys = 'Trading risk veto officer. Reply ONLY JSON: {"decision":"APPROVE"|"REDUCE_50"|"VETO","confidence":80,"reason":"under 15 words","checklist":["1 short risk"]}.';
    return askLocalJson(sys, compact, cfg).then(function (res) {
      if (res && res.ok && res.data) {
        var rawDec = String(res.data.decision || res.data.verdict || res.data.action || '').toUpperCase().trim();
        var dec = /VETO|REJECT|BLOCK/.test(rawDec) ? 'VETO' : /REDUCE|HALF|50/.test(rawDec) ? 'REDUCE_50' : /APPROVE|ALLOW|OK/.test(rawDec) ? 'APPROVE' : null;
        if (dec) {
          return { decision: dec, confidence: +res.data.confidence || 78, reason: String(res.data.reason || res.data.rationale || ''), checklist: Array.isArray(res.data.checklist) ? res.data.checklist : [], source: res.engine, ms: res.ms };
        }
        return offlineVeto(gateRes, req, 'LLM reply missing decision field');
      }
      return offlineVeto(gateRes, req, res && res.err ? 'Fallback: ' + res.err : '');
    });
  }

  /* ---------------- ROLE 2: OPTION-STRUCTURE SELECTOR ---------------- */
  function offlineSelectStructure(gateRes, fallbackNote) {
    var arena = gateRes && gateRes.arena, best = arena && arena.best, qp = (gateRes && gateRes.quantPacket) || {};
    var src = gateRes && gateRes.hardBlock ? 'hard-risk-gate' : 'offline-engine';
    if (!best) return { id: 'STAND_ASIDE', name: 'Stand Aside (Cash)', legs: 'No new risk', rationale: 'Waiting for live quant snapshot.', source: src, note: fallbackNote || '' };
    var alt = arena.ranked && arena.ranked[1];
    return {
      id: best.id, name: best.name, legs: best.legs, score: best.score,
      rationale: best.why + '. Deterministic EV ' + best.evPts + ' pts vs drag ' + best.dragPts + ' pts (IV/RV ' + (qp.ivRvRatio || '—') + 'x, regime ' + qp.regime + ').',
      runnerUp: alt ? alt.name + ' (score ' + alt.score + ')' : '',
      source: src,
      note: fallbackNote || (gateRes && gateRes.hardBlock ? 'Hard risk block active — Local LLM bypassed' : '')
    };
  }

  function matchCandidate(ranked, rawId) {
    if (!rawId || !ranked || !ranked.length) return null;
    var s = String(rawId).trim(), nk = normKey(s);
    // 1. Exact ID or normalized ID match
    for (var i = 0; i < ranked.length; i++) {
      if (ranked[i].id === s || normKey(ranked[i].id) === nk || normKey(ranked[i].name) === nk) return ranked[i];
    }
    // 2. Partial substring match (e.g. "DEBIT" -> DEBIT_VERTICAL, "CASH" -> STAND_ASIDE)
    for (var j = 0; j < ranked.length; j++) {
      var idN = normKey(ranked[j].id), nmN = normKey(ranked[j].name);
      if (nk.length >= 4 && (idN.indexOf(nk) >= 0 || nk.indexOf(idN) >= 0 || nmN.indexOf(nk) >= 0)) return ranked[j];
    }
    // 3. Numeric index ("1".."6")
    var idx = parseInt(s, 10);
    if (isFinite(idx) && idx >= 1 && idx <= ranked.length) return ranked[idx - 1];
    return null;
  }

  function selectStructure(gateRes, cfg) {
    if (!gateRes || gateRes.hardBlock) return Promise.resolve(offlineSelectStructure(gateRes));
    var qp = gateRes.quantPacket || {}, ranked = (gateRes.arena && gateRes.arena.ranked) || [];
    // Ultra-compact payload (~75 tokens) so mobile Qwen responds in 2-5 seconds
    var compact = {
      u: qp.underlying, regime: qp.regime, dir: qp.dir, pWin: qp.pWin, ivRv: qp.ivRvRatio,
      edge: qp.edgePts60, drag: qp.dragPts,
      options: ranked.slice(0, 4).map(function (c) { return { id: c.id, ev: c.evPts, score: c.score }; })
    };
    var sys = 'Pick 1 best id from options. Reply ONLY JSON: {"id":"EXACT_ID","rationale":"under 20 words"}.';
    return askLocalJson(sys, compact, cfg).then(function (res) {
      if (res && res.ok && res.data) {
        var pick = res.data.id || res.data.structure || res.data.structure_id || res.data.best_id || res.data.choice || res.data.pick || res.data.name;
        var found = matchCandidate(ranked, pick);
        if (found) {
          return { id: found.id, name: found.name, legs: found.legs, score: found.score, rationale: String(res.data.rationale || res.data.reason || found.why), runnerUp: ranked[1] ? ranked[1].name : '', source: res.engine, ms: res.ms };
        }
        return offlineSelectStructure(gateRes, 'LLM returned unknown id: ' + String(pick || 'empty'));
      }
      return offlineSelectStructure(gateRes, res && res.err ? 'Fallback: ' + res.err : '');
    });
  }

  /* ---------------- ROLE 3: NEWS CLASSIFIER ---------------- */
  var NEWS_RULES = [
    { cat: 'MACRO_RATE', rx: /\b(rbi|mpc|repo rate|fed|fomc|powell|rate hike|rate cut|central bank|policy rate|liquidity|crr|yields?)\b/i, imp: 'HIGH' },
    { cat: 'MACRO_INFLATION', rx: /\b(cpi|inflation|wpi|gdp|jobs|payroll|nfp|pmi|budget|fiscal|deficit|tariff|customs)\b/i, imp: 'HIGH' },
    { cat: 'GEO_SHOCK', rx: /\b(war|missile|strike|sanction|attack|crisis|emergency|crash|halt|circuit|cyber|quantum|hack|default|bank run)\b/i, imp: 'SHOCK' },
    { cat: 'FLOW_FII', rx: /\b(fii|fpi|dii|outflow|inflow|block deal|bulk deal|selloff|short covering|rally|rupee|inr|crude|brent)\b/i, imp: 'MED' },
    { cat: 'REGULATORY', rx: /\b(sebi|tax|stt|margin|lot size|expiry|ban|penalty|probe|ban on|circular)\b/i, imp: 'MED' },
    { cat: 'EARNINGS', rx: /\b(q[1-4]|profit|net income|revenue|ebitda|guidance|results|dividend|buyback|hdfc|icici|reliance|tcs|infy|sbi)\b/i, imp: 'MED' }
  ];
  var BULL_RX = /\b(cut|cuts|dovish|rally|surge|beats?|strong|boom|inflow|upgrade|growth|easing|stimulus|recovery|cooling inflation|record high|bullish)\b/i;
  var BEAR_RX = /\b(hike|hikes|hawkish|tightening|crash|plunge|slump|miss|weak|outflow|downgrade|recession|war|sanction|spike|hotter|selloff|liquidation|default|bearish|ban)\b/i;

  function offlineClassifyNews(items, fallbackNote) {
    var list = (items || []).slice(0, 12).map(function (it) {
      var txt = (it.title || '') + ' ' + (it.summary || '');
      var cat = 'NOISE', imp = 'LOW';
      for (var i = 0; i < NEWS_RULES.length; i++) {
        if (NEWS_RULES[i].rx.test(txt)) { cat = NEWS_RULES[i].cat; imp = NEWS_RULES[i].imp; break; }
      }
      var bHit = BULL_RX.test(txt) ? 1 : 0, sHit = BEAR_RX.test(txt) ? 1 : 0;
      var pol = bHit && !sHit ? 'BULLISH' : sHit && !bHit ? 'BEARISH' : 'NEUTRAL';
      var veto = (imp === 'SHOCK' || (imp === 'HIGH' && sHit)) && ((Date.now() - (it.time || 0)) < 7200000);
      return { title: it.title || '', source: it.source || '', time: it.time || 0, category: cat, impact: imp, polarity: pol, vetoSuggested: veto };
    });
    var shockCount = list.filter(function (x) { return x.vetoSuggested; }).length;
    var bull = list.filter(function (x) { return x.polarity === 'BULLISH' && x.category !== 'NOISE'; }).length;
    var bear = list.filter(function (x) { return x.polarity === 'BEARISH' && x.category !== 'NOISE'; }).length;
    return {
      items: list,
      summary: shockCount ? (shockCount + ' high-impact shock headline(s) — stay cautious') : (bull > bear ? 'Macro headlines lean constructive (' + bull + ' bull / ' + bear + ' bear)' : bear > bull ? 'Macro headlines lean defensive (' + bear + ' bear / ' + bull + ' bull)' : 'Headlines mixed / routine noise'),
      vetoSuggested: shockCount > 0,
      source: 'offline-engine',
      note: fallbackNote || ''
    };
  }

  function classifyNews(items, underlying, cfg) {
    var base = offlineClassifyNews(items);
    if (!items || !items.length) return Promise.resolve(base);
    var sys = 'Classify Indian market headlines for ' + (underlying || 'NIFTY') + '. Reply ONLY JSON: ' +
      '{"summary":"under 18 words","vetoSuggested":false,"tags":[{"i":0,"category":"MACRO_RATE|GEO_SHOCK|FLOW_FII|EARNINGS|NOISE","impact":"SHOCK|HIGH|MED|LOW","polarity":"BULLISH|BEARISH|NEUTRAL"}]}.';
    var compact = items.slice(0, 6).map(function (it, idx) { return { i: idx, t: (it.title || '').slice(0, 95) }; });
    return askLocalJson(sys, compact, cfg).then(function (res) {
      if (res && res.ok && res.data) {
        if (Array.isArray(res.data.tags)) {
          res.data.tags.forEach(function (tg) {
            var row = base.items[tg.i];
            if (!row) return;
            if (tg.category) row.category = String(tg.category);
            if (tg.impact) row.impact = String(tg.impact);
            if (tg.polarity) row.polarity = String(tg.polarity);
            row.vetoSuggested = row.impact === 'SHOCK';
          });
        }
        if (res.data.summary) base.summary = String(res.data.summary);
        if (typeof res.data.vetoSuggested === 'boolean') base.vetoSuggested = res.data.vetoSuggested;
        base.source = res.engine; base.ms = res.ms; base.note = '';
        return base;
      }
      base.note = res && res.err ? 'Fallback: ' + res.err : '';
      return base;
    });
  }

  /* ---------------- ROLE 4: POST-MORTEM COACH ---------------- */
  function offlinePostMortem(trades, fallbackNote) {
    var closed = (trades || []).filter(function (t) { return t && t.pnl != null; });
    if (!closed.length) {
      return { grade: '—', headline: 'No closed trades in journal yet.', metrics: { n: 0, wr: 0, pf: 0, net: 0 }, leaks: ['Take paper or live trades so the coach can audit execution patterns.'], drills: ['Use Mood 2.0 Agree-only filter on NIFTY first.'], source: 'offline-engine', note: '' };
    }
    var n = closed.length, wins = 0, gp = 0, gl = 0, net = 0, maxStreak = 0, curStreak = 0, byHr = {}, quickLoss = 0, bigLoss = 0;
    closed.forEach(function (t) {
      net += t.pnl;
      if (t.pnl > 0) { wins++; gp += t.pnl; curStreak = 0; }
      else { gl -= t.pnl; curStreak++; if (curStreak > maxStreak) maxStreak = curStreak; }
      var hr = t.time ? new Date(t.time + 19800000).getUTCHours() : null;
      if (hr != null) byHr[hr] = (byHr[hr] || 0) + t.pnl;
      if (t.durMin != null && t.durMin <= 3 && t.pnl < 0) quickLoss++;
    });
    var avgW = wins ? gp / wins : 0, avgL = (n - wins) ? gl / (n - wins) : 0;
    closed.forEach(function (t) { if (avgW > 0 && t.pnl < -2 * avgW) bigLoss++; });
    var wr = wins / n * 100, pf = gl > 0 ? gp / gl : (gp > 0 ? 9.9 : 0), payoff = avgL > 0 ? avgW / avgL : 0;
    var worstHr = null, worstHrVal = 0;
    Object.keys(byHr).forEach(function (h) { if (byHr[h] < worstHrVal) { worstHrVal = byHr[h]; worstHr = h; } });
    var leaks = [], drills = [];
    if (payoff > 0 && payoff < 0.9) { leaks.push('Asymmetric risk: avg loss (₹' + Math.round(avgL) + ') exceeds avg win (₹' + Math.round(avgW) + ')'); drills.push('Enforce minimum 1:1.3 target-to-stop or use Debit Spreads to cap risk.'); }
    if (bigLoss > 0) { leaks.push(bigLoss + ' outlier loss(es) exceeded 2× your average win'); drills.push('Keep Hard Risk Gate enabled and never widen stops.'); }
    if (maxStreak >= 3) { leaks.push('Loss-streak tilt risk: hit ' + maxStreak + ' consecutive losses'); drills.push('Respect the 15-minute cooldown after 3 straight losses.'); }
    if (quickLoss >= Math.max(2, Math.floor(n * 0.25))) { leaks.push(quickLoss + ' rapid ≤3m stop-outs (entry chasing / whipsaw)'); drills.push('Skip entries >1.5σ from VWAP and avoid Both ways chop.'); }
    if (worstHr != null && worstHrVal < 0) { leaks.push('Weakest hour: ' + worstHr + ':00 IST (₹' + Math.round(worstHrVal) + ')'); drills.push('Cut size or sit flat during the ' + worstHr + ':00 IST window.'); }
    if (!leaks.length) { leaks.push('Execution discipline is clean across ' + n + ' closed trades.'); drills.push('Keep logging trades and periodically run BRAINML walk-forward training.'); }
    var grade = pf >= 1.8 && wr >= 50 ? 'A' : pf >= 1.35 ? 'B' : pf >= 1.0 ? 'C' : pf >= 0.7 ? 'D' : 'F';
    return {
      grade: grade,
      headline: n + ' trades · ' + wr.toFixed(0) + '% WR · PF ' + pf.toFixed(2) + ' · Net ₹' + Math.round(net),
      metrics: { n: n, wr: +wr.toFixed(1), pf: +pf.toFixed(2), net: Math.round(net), payoff: +payoff.toFixed(2), maxStreak: maxStreak },
      leaks: leaks.slice(0, 4),
      drills: drills.slice(0, 3),
      source: 'offline-engine',
      note: fallbackNote || ''
    };
  }

  function postMortem(trades, cfg) {
    var base = offlinePostMortem(trades);
    if (!base.metrics.n) return Promise.resolve(base);
    var sys = 'Trading post-mortem coach. Use ONLY given stats. Reply ONLY JSON: {"headline":"under 16 words","leaks":["short leak"],"drills":["short rule"]}.';
    return askLocalJson(sys, { metrics: base.metrics, leaks: base.leaks.slice(0, 3) }, cfg).then(function (res) {
      if (res && res.ok && res.data) {
        if (res.data.headline) base.headline = String(res.data.headline);
        if (Array.isArray(res.data.leaks) && res.data.leaks.length) base.leaks = res.data.leaks.slice(0, 4).map(String);
        if (Array.isArray(res.data.drills) && res.data.drills.length) base.drills = res.data.drills.slice(0, 3).map(String);
        base.source = res.engine; base.ms = res.ms; base.note = '';
        return base;
      }
      base.note = res && res.err ? 'Fallback: ' + res.err : '';
      return base;
    });
  }

  return { DEFAULTS: DEFAULTS, RECOMMENDED_GGUF: RECOMMENDED_GGUF, hasNative: hasNative, nativeStatus: nativeStatus, nativeModels: nativeModels, loadCfg: loadCfg, saveCfg: saveCfg, ping: ping, warmup: warmup, preTradeVeto: preTradeVeto, selectStructure: selectStructure, classifyNews: classifyNews, postMortem: postMortem };
}));
