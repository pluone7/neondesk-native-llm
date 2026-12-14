/* ChartDesk Pine Script v6 runtime: runs a parsed script once per bar, oldest to newest, with Pine's rules.
   na is NaN for numbers (null for other kinds). Every declaration owns a slot that keeps its history; each user-function
   call site and each built-in call site keeps its own state (a context keyed by the call path). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./pine.js'), require('./pineta.js'), require('./pinex.js'));
  else root.PINERT = factory(root.PINE, root.PINETA, root.PINEX);
}(typeof self !== 'undefined' ? self : this, function (PINE, PINETA, PINEX) {
  'use strict';
  var NA = NaN, MAX_LOOP = 500000, MAX_MS = 4000;
  function isNa(v) { return v === null || v === undefined || (typeof v === 'number' && v !== v); }
  function truthy(v) { return v === true || (typeof v === 'number' && v === v && v !== 0); }
  function str(v) { return isNa(v) ? 'NaN' : v && v.__enum ? v.title : String(v); }
  function perr(node, msg) { var e = new Error(msg); e.pine = { line: node ? node.line : 1, col: node ? node.col : 1, message: msg }; return e; }
  function histAt(h, i) { var v = i < 0 ? undefined : h[i]; return v === undefined ? NA : v; }
  var BRK = { signal: 'break' }, CONT = { signal: 'continue' };
  var DKINDS = ['line', 'label', 'box', 'table', 'linefill', 'polyline'];

  /* ---------- nothing in Pine v6 is refused by name any more; later() stays for callers that name a gap ---------- */
  var LATER = [];
  var FEATURES = {};
  function later(what) { return what + ' comes in a later release of ChartDesk Pine'; }

  function walk(n, fn) {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) { for (var i = 0; i < n.length; i++) walk(n[i], fn); return; }
    if (n.t) fn(n);
    for (var k in n) if (k !== 'line' && k !== 'col' && n[k] && typeof n[k] === 'object') walk(n[k], fn);
  }
  /* An enum's members are fixed objects, so == and switch compare them by identity; str.tostring gives the title. */
  function enumOf(s, name) {
    var e = { name: name, members: {}, list: [] };
    s.fields.forEach(function (f) { var m = { __enum: name, name: f.name, title: f.title == null ? f.name : f.title }; e.members[f.name] = m; e.list.push(m); });
    return e;
  }
  /* A library imported "as h": its functions, types and enums become h.f, h.Type and h.Enum (private ones get a name no
     script can write), its methods stay methods. Its own calls are renamed to match, so it keeps calling its helpers. */
  function linkLibrary(imp, opts, prog, nextId, depth) {
    var src = opts && opts.libraries ? opts.libraries(imp.name, imp.user, imp.version) : null;
    if (!src) throw perr(imp, 'The library "' + imp.user + '/' + imp.name + '/' + imp.version + '" is not in ChartDesk. Add its source as a new Pine script (it starts with library("' + imp.name + '")), then import it');
    if (depth > 5) throw perr(imp, 'Libraries import each other too deeply');
    var r = PINE.parse(src);
    if (!r.ok) throw perr(imp, 'The library "' + imp.name + '" has an error on line ' + r.errors[0].line + ': ' + r.errors[0].message);
    var lib = r.ast, al = imp.alias, ren = {};
    walk(lib, function (n) { n.id = nextId(); });
    lib.body.forEach(function (s) {
      if (s.t === 'Func' && !s.method) ren[s.name] = s.exported ? al + '.' + s.name : al + '\u0000' + s.name;
      if (s.t === 'TypeDef' || s.t === 'EnumDef') ren[s.name] = s.exported ? al + '.' + s.name : al + '\u0000' + s.name;
    });
    var sub = { funcs: {}, types: {}, enums: {}, methods: {} };
    lib.body.forEach(function (s) { if (s.t === 'Import') linkInto(s, opts, sub, nextId, depth + 1); });
    function rename(path) { var i = path.indexOf('.'), head = i < 0 ? path : path.slice(0, i); return ren[head] ? ren[head] + (i < 0 ? '' : path.slice(i)) : path; }
    walk(lib, function (n) {
      if (n.t === 'Name') n.path = rename(n.path);
      if (n.t === 'Func' && n.method && n.recvType) n.recvType = rename(n.recvType);
    });
    lib.body.forEach(function (s) {
      if (s.t === 'Func') { if (s.method) (prog.methods[s.name] = prog.methods[s.name] || []).push(s); else { s.name = ren[s.name]; prog.funcs[s.name] = s; } }
      if (s.t === 'TypeDef') { s.name = ren[s.name]; prog.types[s.name] = s; }
      if (s.t === 'EnumDef') { s.name = ren[s.name]; prog.enums[s.name] = enumOf(s, s.name); }
    });
    ['funcs', 'types', 'enums'].forEach(function (k) { Object.assign(prog[k], sub[k]); });
    Object.keys(sub.methods).forEach(function (k) { prog.methods[k] = (prog.methods[k] || []).concat(sub.methods[k]); });
  }
  function linkInto(imp, opts, prog, nextId, depth) { linkLibrary(imp, opts, prog, nextId, depth); }
  function compile(src, opts) {
    var r = typeof src === 'string' ? PINE.parse(src) : src;
    if (!r || !r.ok) return { ok: false, errors: (r && r.errors) || [{ line: 1, col: 1, message: 'There is nothing to run' }] };
    var ast = r.ast, id = 0, errors = [], nextId = function () { return ++id; };
    walk(ast, function (n) { n.id = nextId(); });
    var prog = { ok: true, ast: ast, funcs: {}, types: {}, methods: {}, enums: {}, version: r.version };
    ast.body.forEach(function (s) {
      if (s.t === 'Func') { prog.funcs[s.name] = s; if (s.method) (prog.methods[s.name] = prog.methods[s.name] || []).push(s); }
      if (s.t === 'TypeDef') prog.types[s.name] = s;
      if (s.t === 'EnumDef') prog.enums[s.name] = enumOf(s, s.name);
    });
    try { ast.body.forEach(function (s) { if (s.t === 'Import') linkLibrary(s, opts, prog, nextId, 0); }); }
    catch (e) { if (e && e.pine) errors.push(e.pine); else throw e; }
    errors.sort(function (a, b) { return a.line - b.line || a.col - b.col; });
    return errors.length ? { ok: false, errors: [errors[0]] } : prog;
  }

  /* ---------- the engine ---------- */
  function Ctx(key) { this.key = key; this.slots = {}; this.state = {}; this.hist = {}; }
  function Env(parent) { this.parent = parent; this.names = {}; }
  Env.prototype.find = function (n) { for (var e = this; e; e = e.parent) if (Object.prototype.hasOwnProperty.call(e.names, n)) return e.names[n]; return null; };

  function Engine(prog, bars, opts) {
    this.prog = prog; this.bars = bars; this.opts = opts || {};
    this.ctxs = {}; this.root = this.ctx('');
    this.out = { decl: { title: 'Script', shorttitle: '', overlay: false, precision: null }, plots: [], shapes: [], hlines: [], fills: [], bg: [], barcolor: [], inputs: [], alerts: [], candles: [] };
    this.byKey = {}; this.bi = 0; this.loops = 0; this.t0 = Date.now(); this.depth = 0; this.genv = null; this.barsVer = 0; this.isTick = false; this.closing = false;
  }
  var E = Engine.prototype;
  E.ctx = function (key) { return this.ctxs[key] || (this.ctxs[key] = new Ctx(key)); };
  E.state = function (node, ctx) { return ctx.state[node.id] || (ctx.state[node.id] = {}); };
  E.slot = function (ctx, node, name, keep) {
    var key = node.skn === name ? node.sk : (node.skn = name, node.sk = node.id + ':' + name);   // the key, built once per node
    return ctx.slots[key] || (ctx.slots[key] = { v: NA, hist: [], keep: keep, init: false, bar: -1, ip: false });
  };
  E.runBar = function (bi) {
    this.bi = bi; this.loops = 0;
    if (this.strat) stratProcess(this, bi);   // orders from earlier bars fill before the script sees this bar
    this.genv = new Env(null);
    this.execList(this.prog.ast.body, this.genv, this.root);
    this.record(bi);
    if (this.strat) stratAfter(this, bi);
  };
  E.record = function (bi) {
    for (var k in this.ctxs) {
      var slots = this.ctxs[k].slots;
      for (var s in slots) { var sl = slots[s]; sl.hist[bi] = (sl.keep || sl.bar === bi) ? sl.v : NA; }
    }
  };
  E.guard = function (n) {
    if (++this.loops > MAX_LOOP) throw perr(n, 'This loop runs too long (over 500,000 steps on one bar)');
    if ((this.loops & 4095) === 0 && Date.now() - this.t0 > MAX_MS) throw perr(n, 'The script takes too long to run');
  };
  E.execList = function (list, env, ctx) { var last = NA; for (var i = 0; i < list.length; i++) last = this.exec(list[i], env, ctx); return last; };
  E.exec = function (s, env, ctx) {
    switch (s.t) {
      case 'Func': case 'TypeDef': case 'EnumDef': case 'Import': return NA;
      case 'Seq': return this.execList(s.items, env, ctx);
      case 'Decl': return this.decl(s, env, ctx);
      case 'Assign': return this.assign(s, env, ctx);
      case 'Break': throw BRK;
      case 'Continue': throw CONT;
      default: return this.eval(s, env, ctx);
    }
  };
  E.decl = function (s, env, ctx) {
    var self = this;
    if (s.names) {
      var sls = s.names.map(function (nm) { var sl = self.slot(ctx, s, nm, false); env.names[nm] = sl; return sl; });
      var tv = this.eval(s.expr, env, ctx);
      if (!Array.isArray(tv)) throw perr(s, 'The right side does not return a tuple');
      sls.forEach(function (sl, i) { sl.v = tv[i] === undefined ? NA : tv[i]; sl.bar = self.bi; });
      return tv;
    }
    var keep = s.kind !== 'let', sl = this.slot(ctx, s, s.name, keep);
    sl.ip = s.kind === 'varip';
    env.names[s.name] = sl;   // bound first, so the declaration can read its own history (a = nz(a[1]) + 1)
    if (!keep || !sl.init) { sl.v = this.eval(s.expr, env, ctx); sl.init = true; }
    sl.bar = this.bi;
    return sl.v;
  };
  E.assign = function (s, env, ctx) {
    var sl = env.find(s.name);
    if (!sl) throw perr(s, 'Undeclared identifier "' + s.name + '"');
    if (s.fields && s.fields.length) {   // obj.field := …: objects are shared, as in Pine, so every holder sees the change
      var obj = sl.v;
      for (var fi = 0; fi < s.fields.length - 1; fi++) obj = obj && typeof obj === 'object' ? obj[s.fields[fi]] : null;
      if (!obj || typeof obj !== 'object' || isNa(obj)) throw perr(s, 'Cannot set a field of na (' + s.name + '.' + s.fields.join('.') + ')');
      var fk = s.fields[s.fields.length - 1], hold = { v: obj[fk] };
      this.assign({ op: s.op, name: '$f', expr: s.expr, line: s.line, col: s.col }, { find: function (nm) { return nm === '$f' ? hold : env.find(nm); } }, ctx);   // only the placeholder is the field; every other name is the real scope's
      obj[fk] = hold.v;
      return hold.v;
    }
    var v = this.eval(s.expr, env, ctx), o = sl.v;
    switch (s.op) {
      case ':=': sl.v = v; break;
      case '+=': sl.v = typeof o === 'string' || typeof v === 'string' ? str(o) + str(v) : o + v; break;
      case '-=': sl.v = o - v; break;
      case '*=': sl.v = o * v; break;
      case '/=': sl.v = v === 0 ? NA : o / v; break;
      case '%=': sl.v = v === 0 ? NA : o % v; break;
    }
    return sl.v;
  };
  E.eval = function (n, env, ctx) {
    switch (n.t) {
      case 'Num': case 'Str': case 'Bool': case 'Color': return n.v;
      case 'Na': return NA;
      case 'Name': return this.name(n, env, ctx, 0);
      case 'Index': return this.index(n, env, ctx);
      case 'Un': var a = this.eval(n.a, env, ctx); return n.op === 'not' ? !truthy(a) : n.op === '-' ? -a : +a;
      case 'Bin': return this.bin(n, env, ctx);
      case 'Tern': return truthy(this.eval(n.cond, env, ctx)) ? this.eval(n.a, env, ctx) : this.eval(n.b, env, ctx);
      case 'Call': return this.call(n, env, ctx);
      case 'Tuple': var self = this; return n.items.map(function (x) { return self.eval(x, env, ctx); });
      case 'If': return this.ifs(n, env, ctx);
      case 'Switch': return this.sw(n, env, ctx);
      case 'For': return this.forLoop(n, env, ctx);
      case 'ForIn': return this.forIn(n, env, ctx);
      case 'While': return this.whileLoop(n, env, ctx);
      case 'Decl': case 'Assign': return this.exec(n, env, ctx);
      case 'Member': return fieldsOf(this.eval(n.expr, env, ctx), [n.name]);
    }
    throw perr(n, 'ChartDesk Pine cannot run this');
  };
  E.bin = function (n, env, ctx) {
    if (n.op === 'and') return truthy(this.eval(n.a, env, ctx)) && truthy(this.eval(n.b, env, ctx));
    if (n.op === 'or') return truthy(this.eval(n.a, env, ctx)) || truthy(this.eval(n.b, env, ctx));
    var a = this.eval(n.a, env, ctx), b = this.eval(n.b, env, ctx);
    switch (n.op) {
      case '+': return typeof a === 'string' || typeof b === 'string' ? str(a) + str(b) : a + b;
      case '-': return a - b;
      case '*': return a * b;
      case '/': return b === 0 || isNa(a) || isNa(b) ? NA : a / b;
      case '%': return b === 0 || isNa(a) || isNa(b) ? NA : a % b;
      case '==': return isNa(a) || isNa(b) ? false : a === b;
      case '!=': return isNa(a) || isNa(b) ? false : a !== b;
      case '<': return a < b;
      case '>': return a > b;
      case '<=': return a <= b;
      case '>=': return a >= b;
    }
    throw perr(n, 'Unknown operator "' + n.op + '"');
  };
  function fieldsOf(v, fs) { for (var i = 0; i < fs.length; i++) { if (v === null || v === undefined || typeof v !== 'object') return NA; v = v[fs[i]]; } return v === undefined ? NA : v; }
  function baseOf(env, p) { var i = p.indexOf('.'); return i > 0 ? env.find(p.slice(0, i)) : null; }
  E.name = function (n, env, ctx, back) {
    var p = n.path, sl = env.find(p);
    if (sl) return back ? histAt(sl.hist, this.bi - back) : sl.v;
    var bs = baseOf(env, p);
    if (bs) return fieldsOf(back ? histAt(bs.hist, this.bi - back) : bs.v, p.split('.').slice(1));
    var b = this.series(p, back);
    if (b !== undefined) return b;
    if (Object.prototype.hasOwnProperty.call(CONST, p)) return CONST[p];
    if (VARS[p]) return VARS[p].call(this, back);
    var ed = p.lastIndexOf('.'), en = ed > 0 && this.prog.enums && this.prog.enums[p.slice(0, ed)];
    if (en && en.members[p.slice(ed + 1)]) return en.members[p.slice(ed + 1)];
    throw perr(n, 'Undeclared identifier "' + p + '"');
  };
  E.series = function (p, back) {
    if (p === 'bar_index') return this.bi - back;
    var f = SERIES[p];
    if (!f) return undefined;
    var b = this.bars[this.bi - back];
    return b ? f(b) : NA;
  };
  E.index = function (n, env, ctx) {
    var k = this.eval(n.n, env, ctx);
    if (isNa(k) || k < 0) throw perr(n, 'The history index must be 0 or more');
    k = Math.floor(k);
    if (n.expr.t === 'Name' && (env.find(n.expr.path) || baseOf(env, n.expr.path) || SERIES[n.expr.path] || n.expr.path === 'bar_index' || VARS[n.expr.path])) return this.name(n.expr, env, ctx, k);
    var h = ctx.hist[n.id] || (ctx.hist[n.id] = []);
    h[this.bi] = this.eval(n.expr, env, ctx);
    return k === 0 ? h[this.bi] : histAt(h, this.bi - k);
  };
  E.args = function (list, env, ctx) { var out = []; for (var i = 0; i < list.length; i++) out.push(this.eval(list[i], env, ctx)); return out; };
  E.named = function (obj, env, ctx) { var out = {}; for (var k in obj) out[k] = this.eval(obj[k], env, ctx); return out; };
  /* A method call on a value: your own methods first (matched by the receiver's type), then the built-in ones for arrays,
     maps, drawings and chart points, then copy() on your own types. */
  E.callOn = function (recv, meth, n, env, ctx, where) {
    var ms = this.prog.methods && this.prog.methods[meth], kind = recv instanceof Map ? 'map' : Array.isArray(recv) ? 'array' : recv && recv.__matrix ? 'matrix' : recv && recv.__type ? recv.__type : recv && recv.kind;
    if (ms) {
      var pick = ms.filter(function (f) { var t = String(f.recvType || ''); return t === kind || (kind === 'array' && /^array<|\[\]$/.test(t)) || (kind === 'map' && /^map</.test(t)) || (kind === 'matrix' && /^matrix</.test(t)); })[0] || (ms.length === 1 ? ms[0] : null);
      if (pick) return this.callUser(pick, n, env, ctx, [recv]);
    }
    var m = kind && BUILTIN[(kind === 'chart.point' ? 'chart.point' : kind) + '.' + meth];
    if (!m && isNa(recv)) for (var q = 0; q < DKINDS.length && !m; q++) m = BUILTIN[DKINDS[q] + '.' + meth];   // a drawing variable that is still na
    if (m) return m.call(this, [recv].concat(this.args(n.args, env, ctx)), this.named(n.named, env, ctx), n, ctx, env);
    if (meth === 'copy' && recv && recv.__type) return Object.assign({}, recv);
    throw perr(where, '"' + meth + '" is not a method ChartDesk Pine knows for this value');
  };
  E.newObj = function (td, n, env, ctx) {   // Type.new(…): fields by position or by name, the rest from their defaults
    var o = { __type: td.name }, pos = this.args(n.args, env, ctx), nam = this.named(n.named, env, ctx), self = this;
    td.fields.forEach(function (f, i) {
      o[f.name] = i < pos.length ? pos[i] : Object.prototype.hasOwnProperty.call(nam, f.name) ? nam[f.name] : f.def ? self.eval(f.def, self.genv, self.root) : NA;
    });
    return o;
  };
  E.call = function (n, env, ctx) {
    var c = n.callee;
    if (c.t === 'Member') return this.callOn(this.eval(c.expr, env, ctx), c.name, n, env, ctx, c);   // a(…).b(…)
    if (c.t !== 'Name') throw perr(n, 'Only named functions can be called');
    var p = c.path, fn = this.prog.funcs[p];
    if (fn) return this.callUser(fn, n, env, ctx);
    var dot = p.lastIndexOf('.');
    if (dot > 0) {
      var tn = p.slice(0, dot), td = this.prog.types && this.prog.types[tn];
      if (td && p.slice(dot + 1) === 'new') return this.newObj(td, n, env, ctx);
      if (td && p.slice(dot + 1) === 'copy') { var cp = this.eval(n.args[0], env, ctx); return cp && typeof cp === 'object' ? Object.assign({}, cp) : NA; }
      var base = env.find(tn), bb = !base && baseOf(env, tn);   // method syntax on a variable or on a field: arr.push(x), obj.list.push(x)
      if (base || bb) return this.callOn(base ? base.v : fieldsOf(bb.v, tn.split('.').slice(1)), p.slice(dot + 1), n, env, ctx, c);
    }
    var b = BUILTIN[p];
    if (!b) throw perr(c, 'Unknown function "' + p + '"');
    var av = b.raw ? n.args : this.args(n.args, env, ctx), nv = b.raw ? n.named : this.named(n.named, env, ctx);
    try { return b.call(this, av, nv, n, ctx, env); } catch (e) { throw failedCall(c, p, e); }
  };
  /* A built-in that fails on its arguments (a missing one, the wrong kind) becomes a script error at that call. */
  function failedCall(c, p, e) {
    if (!e || e.pine || e === BRK || e === CONT) return e;
    return perr(c, '"' + p + '" could not run with these arguments: check that every required argument is given and of the right kind (' + (e.message || e) + ')');
  }
  E.callUser = function (fn, n, env, ctx, pre) {   // pre: values already worked out, such as a method's receiver
    if (++this.depth > 64) { this.depth = 0; throw perr(n, 'A function cannot call itself'); }
    try {
      var c = this.ctx(ctx.key + '/' + n.id), fenv = new Env(this.genv), self = this;
      var pos = (pre || []).concat(this.args(n.args, env, ctx)), nam = this.named(n.named, env, ctx);
      fn.params.forEach(function (pr, i) {
        var v = i < pos.length ? pos[i] : Object.prototype.hasOwnProperty.call(nam, pr.name) ? nam[pr.name] : pr.def ? self.eval(pr.def, fenv, c) : NA;
        var sl = self.slot(c, fn, 'param:' + pr.name, false);
        sl.v = v; sl.bar = self.bi; fenv.names[pr.name] = sl;
      });
      return fn.body ? this.execList(fn.body, fenv, c) : this.eval(fn.expr, fenv, c);
    } finally { this.depth = Math.max(0, this.depth - 1); }
  };
  E.ifs = function (n, env, ctx) {
    if (truthy(this.eval(n.cond, env, ctx))) return this.execList(n.then, new Env(env), ctx);
    for (var i = 0; i < n.elifs.length; i++) if (truthy(this.eval(n.elifs[i].cond, env, ctx))) return this.execList(n.elifs[i].body, new Env(env), ctx);
    return n.else ? this.execList(n.else, new Env(env), ctx) : NA;
  };
  E.body = function (b, env, ctx) { return Array.isArray(b) ? this.execList(b, new Env(env), ctx) : this.eval(b, env, ctx); };
  E.sw = function (n, env, ctx) {
    var subj = n.subject ? this.eval(n.subject, env, ctx) : undefined;
    for (var i = 0; i < n.cases.length; i++) {
      var cv = this.eval(n.cases[i].cond, env, ctx);
      if (n.subject ? (!isNa(cv) && cv === subj) : truthy(cv)) return this.body(n.cases[i].body, env, ctx);
    }
    return n.def ? this.body(n.def.body, env, ctx) : NA;
  };
  E.loopBody = function (n, env, ctx) {   // 1 = keep going, 0 = break
    try { this.last = this.execList(n.body, new Env(env), ctx); return 1; }
    catch (e) { if (e === BRK) return 0; if (e === CONT) return 1; throw e; }
  };
  E.forLoop = function (n, env, ctx) {
    var from = this.eval(n.from, env, ctx), to = this.eval(n.to, env, ctx), inner = new Env(env), sl = this.slot(ctx, n, n.name, false);
    if (isNa(from) || isNa(to)) return NA;
    var step = n.by ? Math.abs(this.eval(n.by, env, ctx)) : 1, dir = to >= from ? 1 : -1;
    inner.names[n.name] = sl;
    this.last = NA;
    for (var i = from; ; i += dir * step) {
      if (i !== from) { to = this.eval(n.to, env, ctx); if (isNa(to)) break; }   // v6 reads the end value on every pass
      if (dir > 0 ? i > to : i < to) break;
      this.guard(n);
      sl.v = i; sl.bar = this.bi;
      if (!this.loopBody(n, inner, ctx)) break;
    }
    return this.last;
  };
  E.forIn = function (n, env, ctx) {
    var arr = this.eval(n.expr, env, ctx), inner = new Env(env);
    if (arr && arr.__matrix) arr = arr.d.map(function (r) { return r.slice(); });   // a matrix: its rows, each as an array
    var isMap = arr instanceof Map;
    if (isMap) arr = Array.from(arr.entries());
    if (!Array.isArray(arr)) throw perr(n, '"for … in" needs an array, a matrix or a map');
    var s1 = this.slot(ctx, n, n.names[0], false), s2 = n.names[1] ? this.slot(ctx, n, n.names[1], false) : null;
    inner.names[n.names[0]] = s1; if (s2) inner.names[n.names[1]] = s2;
    this.last = NA;
    for (var i = 0; i < arr.length; i++) {
      this.guard(n);
      if (s2 && isMap) { s1.v = arr[i][0]; s2.v = arr[i][1]; s2.bar = this.bi; }   // for [key, value] in map
      else if (s2) { s1.v = i; s2.v = arr[i]; s2.bar = this.bi; } else s1.v = isMap ? arr[i][0] : arr[i];
      s1.bar = this.bi;
      if (!this.loopBody(n, inner, ctx)) break;
    }
    return this.last;
  };
  E.whileLoop = function (n, env, ctx) {
    this.last = NA;
    while (truthy(this.eval(n.cond, env, ctx))) { this.guard(n); if (!this.loopBody(n, env, ctx)) break; }
    return this.last;
  };
  E.finish = function () {
    var n = this.bars.length;
    this.out.plots.forEach(function (p) { for (var i = 0; i < n; i++) { if (p.values[i] === undefined) p.values[i] = NA; if (p.colors[i] === undefined) p.colors[i] = null; } });
    for (var i = 0; i < n; i++) { if (this.out.bg[i] === undefined) this.out.bg[i] = null; if (this.out.barcolor[i] === undefined) this.out.barcolor[i] = null; }
    this.out.candles.forEach(function (c) { ['open', 'high', 'low', 'close'].forEach(function (k) { for (var j = 0; j < n; j++) if (c[k][j] === undefined) c[k][j] = NA; }); });
    var st = this.strat;
    if (st) this.out.strategy = { cfg: st.cfg, trades: st.trades, position: { size: posSize(st), avg: posAvg(st), entries: st.entries }, equity: st.equity,
      stats: { netProfit: st.net, grossProfit: st.grossP, grossLoss: st.grossL, trades: st.trades.length, wins: st.wins, losses: st.losses, winRate: st.trades.length ? 100 * st.wins / st.trades.length : 0,
        profitFactor: st.grossL ? st.grossP / st.grossL : 0, maxDrawdown: st.maxDD, avgTrade: st.trades.length ? st.net / st.trades.length : 0 } };
  };

  /* ---------- live bars: the forming bar runs again on each tick from a snapshot taken before it ---------- */
  function copyVal(v) { return Array.isArray(v) ? v.slice() : v instanceof Map ? new Map(v) : v && v.__matrix ? PINEX.cloneMatrix(v) : v && typeof v === 'object' && v.__type ? Object.assign({}, v) : v; }
  E.snapshot = function () {
    var snap = {};
    for (var k in this.ctxs) { var sl = this.ctxs[k].slots, o = snap[k] = {}; for (var s in sl) o[s] = { v: copyVal(sl[s].v), init: sl[s].init, bar: sl[s].bar }; }
    snap.$strat = this.strat ? JSON.stringify(this.strat) : null;   // orders, position and trades as they stand
    var d = this.out.draw;   // drawings as they stand, so a tick's drawings can be undone
    if (d) snap.$draw = DKINDS.map(function (kd) {
      d[kd] = d[kd].filter(function (x) { return !x.del; });
      return d[kd].map(function (x) { var c = Object.assign({}, x); if (x.cells) c.cells = JSON.parse(JSON.stringify(x.cells)); return c; });
    });
    return snap;
  };
  E.restore = function (snap) {   // varip slots keep what the ticks gave them
    for (var k in this.ctxs) {
      var sl = this.ctxs[k].slots, o = snap[k] || {};
      for (var s in sl) { if (sl[s].ip) continue; var x = o[s]; if (x) { sl[s].v = copyVal(x.v); sl[s].init = x.init; sl[s].bar = x.bar; } else delete sl[s]; }
    }
    this.strat = snap.$strat ? JSON.parse(snap.$strat) : null;
    var d = this.out.draw, sd = snap.$draw || DKINDS.map(function () { return []; });
    this.drawCnt = null;   // the lists change in place: count them again
    if (d) DKINDS.forEach(function (kd, i) {
      d[kd].length = Math.min(d[kd].length, sd[i].length);
      d[kd].forEach(function (obj, j) { Object.assign(obj, sd[i][j]); if (sd[i][j].cells) obj.cells = JSON.parse(JSON.stringify(sd[i][j].cells)); });
    });
  };
  E.dropBar = function (bi) {   // what a bar added as it ran is removed before it runs again
    this.out.shapes.forEach(function (s) { s.points = s.points.filter(function (p) { return p.bi !== bi; }); });
    this.out.alerts.forEach(function (al) { al.bars = al.bars.filter(function (b) { return b !== bi; }); });
    if (this.out.alertCalls) this.out.alertCalls = this.out.alertCalls.filter(function (x) { return x.bi !== bi; });
    if (this.out.logs) this.out.logs = this.out.logs.filter(function (x) { return x.bi !== bi; });
    var c = this.cache;
    if (c) for (var k in c) if (Array.isArray(c[k]) && c[k].length > bi) c[k].length = bi;
  };

  /* ---------- built-ins (extended by later tasks) ---------- */
  var SERIES = {
    open: function (b) { return b.open; }, high: function (b) { return b.high; }, low: function (b) { return b.low; }, close: function (b) { return b.close; },
    volume: function (b) { return b.volume == null ? NA : b.volume; },
    oi: function (b) { return b.oi > 0 ? b.oi : NA; },
    calloi: function (b) { return b.calloi > 0 ? b.calloi : NA; }, putoi: function (b) { return b.putoi > 0 ? b.putoi : NA; },
    vix: function (b) { return b.vix > 0 ? b.vix : NA; },   // ChartDesk: India VIX at the bar
    newsmood: function (b) { return b.newsmood == null || !isFinite(b.newsmood) ? NA : b.newsmood; },   // ChartDesk: the decayed news score, -1..+1   // ChartDesk: total call and put OI of the nearest expiry   // ChartDesk: open interest (futures and options; index charts use their futures)
    hl2: function (b) { return (b.high + b.low) / 2; }, hlc3: function (b) { return (b.high + b.low + b.close) / 3; },
    ohlc4: function (b) { return (b.open + b.high + b.low + b.close) / 4; }, hlcc4: function (b) { return (b.high + b.low + 2 * b.close) / 4; }
  };
  var CONST = {}, VARS = {}, BUILTIN = {};
  function argmap(args, named, names) {
    var o = {};
    for (var i = 0; i < names.length && i < args.length; i++) o[names[i]] = args[i];
    for (var k in named) o[k] = named[k];
    return o;
  }
  BUILTIN.indicator = function (args, named) {
    if (this.bi > 0) return NA;
    var a = argmap(args, named, ['title', 'shorttitle', 'overlay', 'format', 'precision', 'scale', 'max_bars_back', 'timeframe', 'timeframe_gaps']);
    var d = this.out.decl;
    var dm = drawOf(this).max;
    [['lines', 'line'], ['labels', 'label'], ['boxes', 'box']].forEach(function (x) { var v = a['max_' + x[0] + '_count']; if (v != null && !isNa(v)) dm[x[1]] = Math.max(1, Math.min(500, v)); });
    d.title = a.title || 'Script'; d.shorttitle = a.shorttitle || ''; d.overlay = a.overlay === true; d.precision = a.precision == null ? null : a.precision; d.format = a.format || null;
    return NA;
  };
  BUILTIN.library = function (args, named) {
    if (this.bi > 0) return NA;
    var a = argmap(args, named, ['title', 'overlay', 'dynamic_requests']);
    BUILTIN.indicator.call(this, [], { title: a.title, overlay: a.overlay });
    this.out.decl.library = true;
    return NA;
  };
  BUILTIN.max_bars_back = function () { return NA; };   // ChartDesk keeps every bar's history
  BUILTIN.na = function (args) { return isNa(args[0]); };
  /* Type casts: int() truncates toward zero, bool(na) is false; the drawing and colour casts pass the value through. */
  BUILTIN.int = function (args) { var v = args[0]; return isNa(v) ? NA : typeof v === 'boolean' ? (v ? 1 : 0) : v < 0 ? Math.ceil(v) : Math.floor(v); };
  BUILTIN.float = function (args) { var v = args[0]; return isNa(v) ? NA : typeof v === 'boolean' ? (v ? 1 : 0) : +v; };
  BUILTIN.bool = function (args) { return truthy(args[0]); };
  BUILTIN.string = function (args) { return isNa(args[0]) ? null : String(args[0]); };
  ['color', 'line', 'label', 'box', 'table', 'linefill'].forEach(function (k) { BUILTIN[k] = function (args) { return args[0] === undefined ? NA : args[0]; }; });
  BUILTIN.nz = function (args) { return isNa(args[0]) ? (args.length > 1 ? args[1] : 0) : args[0]; };
  BUILTIN.fixnan = function (args, named, node, ctx) {
    var st = this.state(node, ctx);
    if (st.bi !== this.bi) { st.base = st.cur; st.bi = this.bi; }
    st.cur = isNa(args[0]) ? st.base : args[0];
    return st.cur === undefined ? NA : st.cur;
  };
  BUILTIN.plot = function (args, named, node, ctx) {
    var a = argmap(args, named, ['series', 'title', 'color', 'linewidth', 'style', 'trackprice', 'histbase', 'offset', 'join', 'editable', 'show_last', 'display', 'format', 'precision', 'force_overlay', 'linestyle']);
    var key = ctx.key + '/' + node.id, p = this.byKey[key];
    if (!p) {
      p = this.byKey[key] = { id: this.out.plots.length, title: a.title || 'Plot', style: a.style || 'line', linewidth: a.linewidth || 1, offset: a.offset || 0,
        histbase: a.histbase || 0, display: a.display === undefined ? 'all' : a.display, values: [], colors: [], linestyle: a.linestyle || 'solid', forceOverlay: a.force_overlay === true };
      this.out.plots.push(p);
    }
    p.values[this.bi] = typeof a.series === 'boolean' ? (a.series ? 1 : 0) : a.series;
    p.colors[this.bi] = a.color === undefined ? null : a.color;
    return { plot: p.id };
  };

  /* ---------- time, bar state, symbol and timeframe (IST) ---------- */
  var IST = 19800000;
  function barMs(en, back) { var b = en.bars[en.bi - (back || 0)]; return b ? b.time * 1000 : NA; }
  function tfMin(en) { return en.opts.tfMin || 1; }
  function timePart(k, ms) {
    var d = new Date(ms + IST);
    switch (k) {
      case 'year': return d.getUTCFullYear(); case 'month': return d.getUTCMonth() + 1; case 'dayofmonth': return d.getUTCDate();
      case 'dayofweek': return d.getUTCDay() + 1; case 'hour': return d.getUTCHours(); case 'minute': return d.getUTCMinutes(); case 'second': return d.getUTCSeconds();
      case 'weekofyear': var j = Date.UTC(d.getUTCFullYear(), 0, 1); return Math.ceil(((d - j) / 86400000 + new Date(j).getUTCDay() + 1) / 7);
    }
    return NA;
  }
  function dayIdx(ms) { return Math.floor((ms + IST) / 86400000); }
  function tfToMin(tf, en) {
    if (tf == null || tf === '') return tfMin(en);
    var m = /^(\d*)([SDWM]?)$/.exec(String(tf).toUpperCase());
    if (!m) return tfMin(en);
    var n = m[1] ? +m[1] : 1;
    return m[2] === 'S' ? n / 60 : m[2] === 'D' ? n * 1440 : m[2] === 'W' ? n * 10080 : m[2] === 'M' ? n * 43200 : n;
  }
  /* The start of the period of length tf that holds ms; intraday periods line up with the session start (09:15 by default). */
  function periodStart(ms, tf, en) {
    var mins = tfToMin(tf, en), day = dayIdx(ms), dayStart = day * 86400000 - IST;
    if (mins >= 43200) { var d = new Date(ms + IST); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - IST; }
    if (mins >= 10080) { var dow = (new Date(ms + IST).getUTCDay() + 6) % 7; return dayStart - dow * 86400000; }
    if (mins >= 1440) return dayStart - ((day % (mins / 1440)) * 86400000);
    var s0 = en.opts.sessionStart == null ? 555 : en.opts.sessionStart, m = (ms - dayStart) / 60000;
    return dayStart + (s0 + Math.floor((m - s0) / mins) * mins) * 60000;
  }
  function inSession(ms, sess) {
    var d = new Date(ms + IST), m = d.getUTCHours() * 60 + d.getUTCMinutes(), parts = String(sess).split(':'), days = parts[1] || '1234567';
    if (days.indexOf(String(d.getUTCDay() + 1)) < 0) return false;
    return parts[0].split(',').some(function (r) {
      var x = /^(\d\d)(\d\d)-(\d\d)(\d\d)$/.exec(r.trim());
      if (!x) return false;
      var a = +x[1] * 60 + +x[2], b = +x[3] * 60 + +x[4];
      return b > a ? m >= a && m < b : m >= a || m < b;
    });
  }
  VARS.time = function (back) { return barMs(this, back); };
  VARS.time_close = function (back) { var t = barMs(this, back); return isNa(t) ? NA : t + tfMin(this) * 60000; };
  VARS.timenow = function () { return Date.now(); };
  VARS.last_bar_index = function () { return this.bars.length - 1; };
  VARS.last_bar_time = function () { var b = this.bars[this.bars.length - 1]; return b ? b.time * 1000 : NA; };
  ['year', 'month', 'dayofmonth', 'dayofweek', 'hour', 'minute', 'second', 'weekofyear'].forEach(function (k) {
    VARS[k] = function (back) { var t = barMs(this, back); return isNa(t) ? NA : timePart(k, t); };
    BUILTIN[k] = function (args) { return isNa(args[0]) ? NA : timePart(k, args[0]); };
  });
  BUILTIN.time = function (args, named) {
    var a = argmap(args, named, ['timeframe', 'session', 'timezone']), t = barMs(this, 0);
    if (isNa(t) || (a.session && !inSession(t, a.session))) return NA;
    return a.timeframe && tfToMin(a.timeframe, this) !== tfMin(this) ? periodStart(t, a.timeframe, this) : t;
  };
  BUILTIN.time_close = function (args, named) { var t = BUILTIN.time.call(this, args, named); return isNa(t) ? NA : t + tfToMin(argmap(args, named, ['timeframe']).timeframe, this) * 60000; };
  BUILTIN.timestamp = function (args) {
    var n = args.filter(function (x) { return typeof x === 'number'; });
    if (n.length === 1) return n[0];
    return Date.UTC(n[0], (n[1] || 1) - 1, n[2] || 1, n[3] || 0, n[4] || 0, n[5] || 0) - IST;
  };
  function newDay(en, i) { var b = en.bars[i], p = en.bars[i - 1]; return !!b && (!p || dayIdx(b.time * 1000) !== dayIdx(p.time * 1000)); }
  VARS['session.isfirstbar'] = function (back) { return newDay(this, this.bi - (back || 0)); };
  VARS['session.isfirstbar_regular'] = VARS['session.isfirstbar'];
  VARS['session.islastbar'] = function (back) { var i = this.bi - (back || 0); return i + 1 < this.bars.length && newDay(this, i + 1); };
  VARS['session.islastbar_regular'] = VARS['session.islastbar'];
  VARS['session.ismarket'] = function () { return true; };
  VARS['session.ispremarket'] = VARS['session.ispostmarket'] = function () { return false; };
  function realtimeLast(en) { return !!en.opts.realtime && en.bi === en.bars.length - 1; }
  VARS['barstate.isfirst'] = function () { return this.bi === 0; };
  VARS['barstate.islast'] = function () { return this.bi === this.bars.length - 1; };
  VARS['barstate.isrealtime'] = function () { return realtimeLast(this); };
  VARS['barstate.ishistory'] = function () { return !realtimeLast(this); };
  VARS['barstate.isnew'] = function () { return !realtimeLast(this) || !this.isTick; };
  VARS['barstate.isconfirmed'] = function () { return !realtimeLast(this) || !!this.closing; };
  VARS['barstate.islastconfirmedhistory'] = function () { return this.bi === this.bars.length - (this.opts.realtime ? 2 : 1); };
  function tfPeriod(en) { var m = tfMin(en); if (m < 1) return Math.round(m * 60) + 'S'; return m >= 1440 ? (m % 10080 === 0 ? (m / 10080 > 1 ? m / 10080 : '') + 'W' : (m / 1440 > 1 ? m / 1440 : '') + 'D') : String(m); }
  VARS['timeframe.period'] = function () { return tfPeriod(this); };
  VARS['timeframe.main_period'] = VARS['timeframe.period'];
  VARS['timeframe.multiplier'] = function () { var m = tfMin(this); if (m < 1) return Math.round(m * 60); return m >= 1440 ? (m % 10080 === 0 ? m / 10080 : m / 1440) : m; };
  VARS['timeframe.isintraday'] = function () { return tfMin(this) < 1440; };
  VARS['timeframe.isminutes'] = function () { var m = tfMin(this); return m >= 1 && m < 1440; };
  VARS['timeframe.isseconds'] = function () { return tfMin(this) < 1; };
  VARS['timeframe.isdaily'] = function () { var m = tfMin(this); return m >= 1440 && m % 10080 !== 0; };
  VARS['timeframe.isweekly'] = function () { var m = tfMin(this); return m >= 10080; };
  VARS['timeframe.ismonthly'] = VARS['timeframe.isticks'] = function () { return false; };
  VARS['timeframe.isdwm'] = function () { return tfMin(this) >= 1440; };
  BUILTIN['timeframe.in_seconds'] = function (args) { return Math.round(tfToMin(args[0], this) * 60); };
  var SYM = {
    ticker: function (o) { return o.symbol || ''; }, tickerid: function (o) { return (o.exchange || 'NSE') + ':' + (o.symbol || ''); },
    root: function (o) { return o.symbol || ''; }, prefix: function (o) { return o.exchange || 'NSE'; }, description: function (o) { return o.symbol || ''; },
    mintick: function (o) { return o.mintick || 0.05; }, pointvalue: function (o) { return o.pointvalue || 1; }, session: function () { return 'regular'; },
    timezone: function () { return 'Asia/Kolkata'; }, currency: function () { return 'INR'; }, basecurrency: function () { return 'INR'; },
    type: function (o) { return o.symtype || 'index'; }, volumetype: function () { return 'base'; }
  };
  Object.keys(SYM).forEach(function (k) { VARS['syminfo.' + k] = function () { return SYM[k](this.opts); }; });
  BUILTIN['timeframe.change'] = function (args) {
    var b = this.bars[this.bi], p = this.bars[this.bi - 1];
    if (!b) return false;
    return !p || periodStart(b.time * 1000, args[0], this) !== periodStart(p.time * 1000, args[0], this);
  };

  /* ---------- request.security: the same symbol at a higher timeframe, built from the chart's own bars ---------- */
  /* The bars request.security reads: grouped into periods of tf when that is longer than the chart's, else as they are. */
  function groupBars(bars, tf, tfm, chartMin, en) {
    if (tfm <= chartMin) return bars;
    var g = [];
    for (var i = 0; i < bars.length; i++) {
      var b = bars[i], ps = periodStart(b.time * 1000, tf, en) / 1000, cur = g[g.length - 1];
      if (!cur || cur.time !== ps) { cur = { time: ps, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume || 0 }; g.push(cur); }
      else { if (b.high > cur.high) cur.high = b.high; if (b.low < cur.low) cur.low = b.low; cur.close = b.close; cur.volume += b.volume || 0; }
    }
    return g;
  }
  function subEval(sub, expr, j, env) { sub.bi = j; sub.loops = 0; sub.genv = new Env(env); var v = sub.eval(expr, sub.genv, sub.root); sub.record(j); return v; }
  /* Works the expression out on bar k of G; every bar but the last is final, so its value is kept. */
  function htfEval(en, st, expr, G, k, tfm, env) {
    if (!st.sub) { st.sub = new Engine({ ast: { body: [] }, funcs: en.prog.funcs }, G, Object.assign({}, en.opts, { tfMin: tfm, realtime: false })); st.vals = []; st.upTo = -1; }
    var sub = st.sub;
    sub.bars = G; sub.t0 = en.t0;
    for (var j = st.upTo + 1; j <= Math.min(k, G.length - 2); j++) { st.vals[j] = subEval(sub, expr, j, env); st.upTo = j; }
    return k <= st.upTo ? st.vals[k] : subEval(sub, expr, k, env);
  }
  function naOf(expr) { var n = expr && expr.t === 'Tuple' ? expr.items.length : 0; return n ? new Array(n).fill(NA) : NA; }
  /* request.security: the chart's symbol or another one (opts.security(sym) gives its bars, null while they load,
     false when unknown). Each chart bar reads the latest bar at or before its own time, never a later one. */
  BUILTIN['request.security'] = function (args, named, node, ctx, env) {
    var names = ['symbol', 'timeframe', 'expression', 'gaps', 'lookahead', 'ignore_invalid_symbol', 'currency', 'calc_bars_count'], nd = {}, self = this;
    names.forEach(function (k, i) { if (i < args.length) nd[k] = args[i]; });
    for (var k in named) nd[k] = named[k];
    var ev = function (x) { return x ? self.eval(x, env, ctx) : undefined; };
    var sym = ev(nd.symbol), tf = ev(nd.timeframe), expr = nd.expression, src = this.bars;
    if (!expr) throw perr(node, 'request.security needs an expression');
    var mod = sym != null && PINEX ? PINEX.parseTicker(sym) : { symbol: sym };   // ticker.heikinashi / renko / … carry a chart type
    if (sym != null) sym = mod.symbol;
    var mine = sym == null || (String(sym).trim() !== '' && (sym === SYM.tickerid(this.opts) || sym === SYM.ticker(this.opts)));   // an empty symbol is no symbol: no data, never the chart's own
    if (!mine) {
      var got = this.opts.security && String(sym).trim() !== '' ? this.opts.security(String(sym)) : false;
      if (got === false || got === undefined) { if (truthy(ev(nd.ignore_invalid_symbol))) return naOf(expr); throw perr(node, String(sym).trim() === '' ? 'request.security has an empty symbol: choose one in the inputs' : 'ChartDesk cannot find the symbol "' + sym + '"'); }
      if (!got || !got.length) { (this.out.needs = this.out.needs || {})[String(sym)] = 1; return naOf(expr); }   // still loading: na for now
      src = got;
    }
    var cm = tfMin(this), tfm = tfToMin(tf, this);
    if (mod.type) {   // the bars of that chart type, built from the symbol's bars and kept until they change
      var ms = this.state(node, ctx), tkey = JSON.stringify(mod);
      if (ms.tkey !== tkey || ms.tin !== src || ms.tn !== src.length || ms.tver !== this.barsVer) { ms.tkey = tkey; ms.tin = src; ms.tn = src.length; ms.tver = this.barsVer; ms.tout = PINEX.transformBars(mod, src); }
      src = ms.tout; mine = false;
    }
    if (tfm < cm && !mod.type) {   // a lower timeframe: the expression runs on those bars; each chart bar takes the last one inside it
      var low = this.opts.lower ? this.opts.lower(mine ? null : String(sym), tfm) : null;
      if (!low || !low.length) throw perr(node, 'request.security at "' + tf + '" needs ' + (tfm >= 1 ? tfm + '-minute' : 'seconds') + ' data, which this chart does not have');
      var ls = this.state(node, ctx);
      if (ls.low !== low || ls.lowN !== low.length || ls.ver !== this.barsVer) {
        if (ls.low !== low) ls.sub = null;
        ls.low = low; ls.lowN = low.length; ls.ver = this.barsVer; ls.idx = [];
        for (var bi = 0, lj = -1; bi < this.bars.length; bi++) {
          var end = this.bars[bi].time + cm * 60;
          while (lj + 1 < low.length && low[lj + 1].time < end) lj++;
          ls.idx.push(lj);
        }
      }
      var lk = ls.idx[this.bi];
      return lk == null || lk < 0 ? naOf(expr) : htfEval(this, ls, expr, low, lk, tfm, env);
    }
    if (mine && tfm === cm) return this.eval(expr, env, ctx);
    var look = truthy(ev(nd.lookahead)), gaps = truthy(ev(nd.gaps)), st0 = this.state(node, ctx), skey = (mine ? '' : String(sym)) + '|' + tf + '|' + (mod.type ? JSON.stringify(mod) : '');
    var st = (st0.per = st0.per || {})[skey] || (st0.per[skey] = {});   // a call in a loop over symbols keeps each one's bars and values
    if (!st.G || st.ver !== this.barsVer || st.n !== src.length || (!mine && st.src !== src)) {
      if (!mine && st.src !== src) st.sub = null;   // other data: its kept values no longer line up
      st.G = groupBars(src, tf, tfm, cm, this); st.ver = this.barsVer; st.n = src.length; st.src = src; st.idx = [];
      for (var i = 0, j = 0; i < this.bars.length; i++) {
        var t = this.bars[i].time;
        while (j + 1 < st.G.length && st.G[j + 1].time <= t) j++;
        st.idx.push(st.G.length && st.G[0].time <= t ? j : -1);
      }
    }
    var gi = st.idx[this.bi];
    if (gi === undefined || gi < 0) return naOf(expr);
    var b = this.bars[this.bi], end = st.G[gi].time + tfm * 60, live = realtimeLast(this) && !this.closing;
    var done = !live && b.time + cm * 60 >= end;   // that bar has closed by the end of this chart bar
    var kk = look || done || live ? gi : gi - 1;
    if (gaps && !(done && b.time < end)) kk = -1;
    return kk < 0 ? naOf(expr) : htfEval(this, st, expr, st.G, kk, tfm, env);
  };
  BUILTIN['request.security'].raw = true;
  BUILTIN['request.security_lower_tf'] = function (args, named, node, ctx, env) {
    var names = ['symbol', 'timeframe', 'expression', 'ignore_invalid_symbol', 'currency', 'ignore_invalid_timeframe'], nd = {}, self = this;
    names.forEach(function (k, i) { if (i < args.length) nd[k] = args[i]; });
    for (var k in named) nd[k] = named[k];
    var sym = nd.symbol ? this.eval(nd.symbol, env, ctx) : null, tf = nd.timeframe ? this.eval(nd.timeframe, env, ctx) : null;
    var mine = sym == null || sym === '' || sym === SYM.tickerid(this.opts) || sym === SYM.ticker(this.opts), cm = tfMin(this), tfm = tfToMin(tf, this);
    if (tfm > cm) throw perr(node, 'request.security_lower_tf needs a timeframe lower than the chart’s');
    var low = tfm === cm && mine ? this.bars : this.opts.lower ? this.opts.lower(mine ? null : String(sym), tfm) : null;
    var isTup = nd.expression && nd.expression.t === 'Tuple';
    if ((!low || !low.length) && nd.ignore_invalid_timeframe && this.eval(nd.ignore_invalid_timeframe, env, ctx) === true)   // no data: empty arrays, as Pine gives
      return isTup ? nd.expression.items.map(function () { return []; }) : [];
    if (!low || !low.length) throw perr(node, 'request.security_lower_tf at "' + tf + '" needs ' + (tfm >= 1 ? tfm + '-minute' : 'seconds') + ' data, which this chart does not have');
    var st = this.state(node, ctx);
    if (st.low !== low || st.lowN !== low.length || st.ver !== this.barsVer) {
      if (st.low !== low) st.sub = null;
      st.low = low; st.lowN = low.length; st.ver = this.barsVer; st.from = []; st.to = [];
      for (var bi = 0, j = 0; bi < this.bars.length; bi++) {
        var t0 = this.bars[bi].time, end = t0 + cm * 60;
        while (j < low.length && low[j].time < t0) j++;
        var j2 = j;
        while (j2 < low.length && low[j2].time < end) j2++;
        st.from.push(j); st.to.push(j2);
      }
    }
    var out = [];
    for (var q = st.from[this.bi]; q < st.to[this.bi]; q++) out.push(htfEval(this, st, nd.expression, low, q, tfm, env));
    if (isTup) return nd.expression.items.map(function (x, j) { return out.map(function (row) { return row[j]; }); });   // a tuple gives one array per field
    return out;
  };
  BUILTIN['request.security_lower_tf'].raw = true;

  /* ---------- constants ---------- */
  var NAMED = { aqua: '#00BCD4', black: '#363A45', blue: '#2196F3', fuchsia: '#E040FB', gray: '#787B86', green: '#4CAF50', lime: '#00E676', maroon: '#880E4F',
    navy: '#311B92', olive: '#808000', orange: '#FF9800', purple: '#9C27B0', red: '#FF5252', silver: '#B2B5BE', teal: '#00897B', white: '#FFFFFF', yellow: '#FFEB3B' };
  Object.keys(NAMED).forEach(function (k) { CONST['color.' + k] = NAMED[k]; });
  ['xcross', 'cross', 'triangleup', 'triangledown', 'flag', 'circle', 'arrowup', 'arrowdown', 'labelup', 'labeldown', 'square', 'diamond'].forEach(function (k) { CONST['shape.' + k] = k; });
  ['abovebar', 'belowbar', 'top', 'bottom', 'absolute'].forEach(function (k) { CONST['location.' + k] = k; });
  ['auto', 'tiny', 'small', 'normal', 'large', 'huge'].forEach(function (k) { CONST['size.' + k] = k; });
  ['solid', 'dotted', 'dashed'].forEach(function (k) { CONST['hline.style_' + k] = k; });
  var PSTYLE = { line: 'line', linebr: 'linebr', stepline: 'stepline', stepline_diamond: 'stepline', steplinebr: 'stepline', histogram: 'histogram', columns: 'columns', circles: 'circles', cross: 'cross', area: 'area', areabr: 'areabr' };
  Object.keys(PSTYLE).forEach(function (k) { CONST['plot.style_' + k] = PSTYLE[k]; });
  ['all', 'none', 'data_window', 'status_line', 'pane', 'price_scale'].forEach(function (k) { CONST['display.' + k] = k; });
  ['inherit', 'price', 'volume', 'percent', 'mintick'].forEach(function (k) { CONST['format.' + k] = k; });
  ['none', 'left', 'right', 'both'].forEach(function (k) { CONST['extend.' + k] = k; });
  ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'].forEach(function (k, i) { CONST['dayofweek.' + k] = i + 1; });
  Object.assign(CONST, { 'alert.freq_once_per_bar_close': 'once_per_bar_close', 'alert.freq_once_per_bar': 'once_per_bar', 'alert.freq_all': 'all',
    'order.ascending': 'asc', 'order.descending': 'desc', 'barmerge.gaps_on': true, 'barmerge.gaps_off': false, 'barmerge.lookahead_on': true,
    'barmerge.lookahead_off': false, 'currency.INR': 'INR', 'currency.USD': 'USD', 'math.pi': Math.PI, 'math.e': Math.E, 'math.phi': 1.618033988749895,
    'math.rphi': 0.6180339887498948, 'xloc.bar_index': 'bar_index', 'xloc.bar_time': 'bar_time', 'yloc.price': 'price', 'yloc.abovebar': 'abovebar', 'yloc.belowbar': 'belowbar' });

  /* ---------- math ---------- */
  var M1 = { abs: Math.abs, floor: Math.floor, ceil: Math.ceil, sqrt: Math.sqrt, exp: Math.exp, log: Math.log, log10: Math.log10, sign: Math.sign, sin: Math.sin, cos: Math.cos,
    tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan, todegrees: function (x) { return x * 180 / Math.PI; }, toradians: function (x) { return x * Math.PI / 180; } };
  Object.keys(M1).forEach(function (k) { BUILTIN['math.' + k] = function (args) { return isNa(args[0]) ? NA : M1[k](args[0]); }; });
  BUILTIN['math.max'] = function (args) { return args.some(isNa) ? NA : Math.max.apply(null, args); };
  BUILTIN['math.min'] = function (args) { return args.some(isNa) ? NA : Math.min.apply(null, args); };
  BUILTIN['math.avg'] = function (args) { return args.some(isNa) ? NA : args.reduce(function (s, x) { return s + x; }, 0) / args.length; };
  BUILTIN['math.pow'] = function (args) { return isNa(args[0]) || isNa(args[1]) ? NA : Math.pow(args[0], args[1]); };
  function decimalsOf(x) { var s = String(x); return s.indexOf('e-') > 0 ? +s.split('e-')[1] : (s.split('.')[1] || '').length; }
  function roundTo(x, p) { var f = Math.pow(10, p || 0); return Math.sign(x) * Math.round(Math.abs(x) * f) / f; }
  BUILTIN['math.round'] = function (args) { return isNa(args[0]) ? NA : roundTo(args[0], args[1] || 0); };
  BUILTIN['math.round_to_mintick'] = function (args) { if (isNa(args[0])) return NA; var mt = this.opts.mintick || 0.05; return +(Math.round(args[0] / mt) * mt).toFixed(decimalsOf(mt)); };
  BUILTIN['math.random'] = function (args) { var lo = args[0] == null ? 0 : args[0], hi = args[1] == null ? 1 : args[1]; return lo + Math.random() * (hi - lo); };
  BUILTIN['math.sum'] = function (args, named, node, ctx) {
    var st = this.state(node, ctx), len = Math.max(1, Math.round(args[1]));
    st.buf = st.buf || [];
    if (st.at !== this.bi) { st.buf.push(args[0]); st.at = this.bi; } else st.buf[st.buf.length - 1] = args[0];
    if (st.buf.length > len) st.buf.splice(0, st.buf.length - len);
    return st.buf.length < len ? NA : st.buf.reduce(function (s, x) { return s + x; }, 0);
  };

  /* ---------- str ---------- */
  function fmtNum(v, f, en) {
    if (typeof v === 'string') return v;
    if (typeof v === 'boolean') return v ? 'true' : 'false';
    if (v && v.__enum) return v.title;
    if (isNa(v)) return 'NaN';
    if (f === 'percent') return (+v.toFixed(2)) + '%';
    if (f === 'mintick') { var mt = en.opts.mintick || 0.05; return (Math.round(v / mt) * mt).toFixed(decimalsOf(mt)); }
    if (f === 'volume') { var a = Math.abs(v); return a >= 1e9 ? +(v / 1e9).toFixed(3) + 'B' : a >= 1e6 ? +(v / 1e6).toFixed(3) + 'M' : a >= 1e3 ? +(v / 1e3).toFixed(3) + 'K' : String(+v.toFixed(2)); }
    if (typeof f === 'string' && /^[#0,]*\.?[#0]*$/.test(f) && f) {
      var dec = (f.split('.')[1] || ''), req = (dec.match(/0/g) || []).length, s = roundTo(v, dec.length).toFixed(dec.length);
      if (dec.length > req && s.indexOf('.') >= 0) { s = s.replace(/0+$/, ''); var keep = s.split('.')[1] || ''; if (keep.length < req) s += new Array(req - keep.length + 1).join('0'); s = s.replace(/\.$/, ''); }
      return s;
    }
    return String(+v.toFixed(10));
  }
  BUILTIN['str.tostring'] = function (args) { return fmtNum(args[0], args[1], this); };
  /* str.format follows Java's MessageFormat: {0}, {0,number,integer|percent|currency|#.##}, {0,date,pattern}, {0,time,pattern}. */
  BUILTIN['str.format'] = function (args) {
    var self = this, rest = args.slice(1);
    return String(args[0]).replace(/\{(\d+)(?:,\s*(number|date|time)\s*(?:,\s*([^}]*))?)?\}/g, function (m, i, kind, f) {
      var v = rest[+i]; f = f ? f.trim() : undefined;
      if (kind === 'date' || kind === 'time') return isNa(v) ? 'NaN' : PINEX.formatTime(v, f && !/^(short|medium|long|full)$/.test(f) ? f : kind === 'date' ? 'MMM d, yyyy' : 'HH:mm:ss');
      if (kind === 'number' && typeof v === 'number' && !isNa(v)) {
        if (f === 'integer') return String(Math.round(v));
        if (f === 'percent') return Math.round(v * 100) + '%';
        if (f === 'currency') return '₹' + v.toFixed(2);
      }
      return fmtNum(v, f, self);
    });
  };
  var S1 = { length: function (s) { return String(s).length; }, upper: function (s) { return String(s).toUpperCase(); }, lower: function (s) { return String(s).toLowerCase(); },
    trim: function (s) { return String(s).trim(); }, tonumber: function (s) { var n = parseFloat(s); return isFinite(n) ? n : NA; } };
  Object.keys(S1).forEach(function (k) { BUILTIN['str.' + k] = function (args) { return S1[k](args[0]); }; });
  BUILTIN['str.contains'] = function (a) { return String(a[0]).indexOf(a[1]) >= 0; };
  BUILTIN['str.startswith'] = function (a) { return String(a[0]).indexOf(a[1]) === 0; };
  BUILTIN['str.endswith'] = function (a) { var s = String(a[0]); return s.slice(s.length - String(a[1]).length) === String(a[1]); };
  BUILTIN['str.pos'] = function (a) { var i = String(a[0]).indexOf(a[1]); return i < 0 ? NA : i; };
  BUILTIN['str.substring'] = function (a) { return String(a[0]).substring(a[1], a[2] == null ? undefined : a[2]); };
  BUILTIN['str.replace_all'] = function (a) { return String(a[0]).split(a[1]).join(a[2]); };
  BUILTIN['str.replace'] = function (a) { var s = String(a[0]), parts = s.split(a[1]), n = a[3] || 0; if (n >= parts.length - 1) return s; return parts.slice(0, n + 1).join(a[1]) + a[2] + parts.slice(n + 1).join(a[1]); };
  BUILTIN['str.split'] = function (a) { return String(a[0]).split(a[1]); };
  BUILTIN['str.repeat'] = function (a) { return new Array(Math.max(0, a[1]) + 1).join(String(a[0]) + (a[2] || '')).slice(0, a[2] ? -String(a[2]).length || undefined : undefined); };
  BUILTIN['str.match'] = function (a) { var m = new RegExp(a[1]).exec(String(a[0])); return m ? m[0] : ''; };

  /* ---------- color ---------- */
  function parseColor(c) {
    if (isNa(c)) return null;
    var m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})?$/i.exec(c);
    if (m) return { r: parseInt(m[1], 16), g: parseInt(m[2], 16), b: parseInt(m[3], 16), a: m[4] ? parseInt(m[4], 16) / 255 : 1 };
    m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/i.exec(c);
    return m ? { r: +m[1], g: +m[2], b: +m[3], a: m[4] == null ? 1 : +m[4] } : null;
  }
  function hh(x) { return ('0' + Math.max(0, Math.min(255, Math.round(x))).toString(16)).slice(-2).toUpperCase(); }
  function hexColor(r, g, b, a) { return '#' + hh(r) + hh(g) + hh(b) + hh(a * 255); }
  BUILTIN['color.new'] = function (args) { var c = parseColor(args[0]); if (!c) return null; var t = isNa(args[1]) ? (1 - c.a) * 100 : args[1]; return hexColor(c.r, c.g, c.b, (100 - t) / 100); };
  BUILTIN['color.rgb'] = function (args) { return args.slice(0, 3).some(isNa) ? null : hexColor(args[0], args[1], args[2], (100 - (args[3] || 0)) / 100); };
  BUILTIN['color.r'] = function (args) { var c = parseColor(args[0]); return c ? c.r : NA; };
  BUILTIN['color.g'] = function (args) { var c = parseColor(args[0]); return c ? c.g : NA; };
  BUILTIN['color.b'] = function (args) { var c = parseColor(args[0]); return c ? c.b : NA; };
  BUILTIN['color.t'] = function (args) { var c = parseColor(args[0]); return c ? Math.round((1 - c.a) * 100) : NA; };
  BUILTIN['color.from_gradient'] = function (args) {
    var v = args[0], lo = args[1], hi = args[2], a = parseColor(args[3]), b = parseColor(args[4]);
    if (isNa(v) || !a || !b) return null;
    var k = hi === lo ? 1 : Math.max(0, Math.min(1, (v - lo) / (hi - lo)));
    return hexColor(a.r + (b.r - a.r) * k, a.g + (b.g - a.g) * k, a.b + (b.b - a.b) * k, a.a + (b.a - a.a) * k);
  };

  /* ---------- arrays (Pine arrays are references, like JS arrays) ---------- */
  function arrNew(args) { var a = [], n = isNa(args[0]) ? 0 : args[0] || 0; for (var i = 0; i < n; i++) a.push(args.length > 1 ? args[1] : NA); return a; }
  ['new', 'new_float', 'new_int', 'new_bool', 'new_string', 'new_color'].forEach(function (k) { BUILTIN['array.' + k] = function (args) { return arrNew(args); }; });
  BUILTIN['array.from'] = function (args) { return args.slice(); };
  function nums(a) { return a.filter(function (x) { return !isNa(x); }); }
  function at(a, i, node) { var k = i < 0 ? a.length + i : i; if (isNa(i) || k < 0 || k >= a.length) throw perr(node, 'Index ' + i + ' is outside the array (size ' + a.length + ')'); return k; }
  var A = {
    push: function (a, v) { a.push(v); return NA; }, unshift: function (a, v) { a.unshift(v); return NA; },
    pop: function (a, v, w, n) { if (!a.length) throw perr(n, 'The array is empty'); return a.pop(); },
    shift: function (a, v, w, n) { if (!a.length) throw perr(n, 'The array is empty'); return a.shift(); },
    get: function (a, i, w, n) { return a[at(a, i, n)]; }, set: function (a, i, v, n) { a[at(a, i, n)] = v; return NA; },
    size: function (a) { return a.length; }, clear: function (a) { a.length = 0; return NA; },
    insert: function (a, i, v) { a.splice(i, 0, v); return NA; }, remove: function (a, i, w, n) { return a.splice(at(a, i, n), 1)[0]; },
    first: function (a, v, w, n) { return a[at(a, 0, n)]; }, last: function (a, v, w, n) { return a[at(a, -1, n)]; },
    sum: function (a) { return nums(a).reduce(function (s, x) { return s + x; }, 0); },
    avg: function (a) { var x = nums(a); return x.length ? A.sum(x) / x.length : NA; },
    max: function (a) { var x = nums(a); return x.length ? Math.max.apply(null, x) : NA; }, min: function (a) { var x = nums(a); return x.length ? Math.min.apply(null, x) : NA; },
    range: function (a) { return A.max(a) - A.min(a); },
    variance: function (a) { var x = nums(a), m = A.avg(x); return x.length ? x.reduce(function (s, v) { return s + (v - m) * (v - m); }, 0) / x.length : NA; },
    stdev: function (a) { return Math.sqrt(A.variance(a)); },
    median: function (a) { var x = nums(a).sort(function (p, q) { return p - q; }), k = x.length; return k ? (k % 2 ? x[(k - 1) / 2] : (x[k / 2 - 1] + x[k / 2]) / 2) : NA; },
    sort: function (a, o) { a.sort(function (p, q) { return typeof p === 'string' ? (p < q ? -1 : p > q ? 1 : 0) : p - q; }); if (o === 'desc') a.reverse(); return NA; },
    reverse: function (a) { a.reverse(); return NA; },
    includes: function (a, v) { return a.indexOf(v) >= 0; }, indexof: function (a, v) { return a.indexOf(v); }, lastindexof: function (a, v) { return a.lastIndexOf(v); },
    copy: function (a) { return a.slice(); }, slice: function (a, i, j) { return a.slice(i, j); },
    fill: function (a, v, i, j) { for (var k = i || 0; k < (j == null ? a.length : j); k++) a[k] = v; return NA; },
    concat: function (a, b) { Array.prototype.push.apply(a, b); return a; }, join: function (a, s) { return a.map(function (x) { return fmtNum(x); }).join(s == null ? '' : s); },
    abs: function (a) { return a.map(function (x) { return Math.abs(x); }); }
  };
  Object.keys(A).forEach(function (k) {
    BUILTIN['array.' + k] = function (args, named, node) {
      if (!Array.isArray(args[0])) throw perr(node, 'array.' + k + ' needs an array');
      return A[k](args[0], args[1], args[2], node);
    };
  });

  /* ---------- inputs: one per call site, numbered in order; a saved value replaces the default ---------- */
  function inputDef(en, node, type, a, defval) {
    var ix = en.inputIx || (en.inputIx = {}), idx = ix[node.id];
    if (idx === undefined) {
      idx = ix[node.id] = en.out.inputs.length;
      en.out.inputs.push({ id: idx, type: type, title: a.title || ('Input ' + (idx + 1)), defval: defval, group: a.group || null, inline: a.inline || null, tooltip: a.tooltip || null,
        options: a.options || null, min: a.minval == null ? null : a.minval, max: a.maxval == null ? null : a.maxval, step: a.step || null });
    }
    var v = (en.opts.inputs || {})[idx];
    if (v === undefined || v === null || v === '') return defval;
    if (type === 'int' || type === 'float') { v = +v; if (!isFinite(v)) return defval; if (type === 'int') v = Math.round(v); if (a.minval != null) v = Math.max(a.minval, v); if (a.maxval != null) v = Math.min(a.maxval, v); }
    if (type === 'bool') v = v === true || v === 'true';
    if (a.options && a.options.indexOf(v) < 0) return defval;
    return v;
  }
  var INARGS = ['defval', 'title', 'minval', 'maxval', 'step', 'tooltip', 'inline', 'group', 'confirm', 'display'];
  ['int', 'float', 'bool', 'string', 'color', 'timeframe', 'session', 'time', 'price', 'text_area', 'symbol'].forEach(function (k) {
    BUILTIN['input.' + k] = function (args, named, node) {
      var a = argmap(args, named, k === 'string' || k === 'timeframe' || k === 'session' || k === 'symbol' ? ['defval', 'title', 'options', 'tooltip', 'inline', 'group', 'confirm', 'display'] : INARGS);
      return inputDef(this, node, k, a, a.defval);
    };
  });
  /* input.enum: a dropdown of the members' titles (or the options given); the saved title picks the member. */
  BUILTIN['input.enum'] = function (args, named, node) {
    var a = argmap(args, named, ['defval', 'title', 'options', 'tooltip', 'inline', 'group', 'confirm', 'display']), d = a.defval;
    if (!d || !d.__enum) throw perr(node, 'input.enum needs a member of an enum as its default');
    var e = this.prog.enums[d.__enum], list = Array.isArray(a.options) && a.options.length ? a.options : e.list;
    var t = inputDef(this, node, 'enum', { title: a.title, options: list.map(function (m) { return m.title; }), tooltip: a.tooltip, inline: a.inline, group: a.group }, d.title);
    for (var i = 0; i < list.length; i++) if (list[i].title === t) return list[i];
    return d;
  };
  /* input.source and input() keep the source's name, so the saved choice can be another series. */
  BUILTIN['input.source'] = function (args, named, node, ctx, env) {
    var src = args[0] || named.defval, tn = named.title || args[1];
    var title = tn ? this.eval(tn, env, ctx) : null, def = src && src.t === 'Name' && SERIES[src.path] ? src.path : 'close';
    var name = inputDef(this, node, 'source', { title: title, group: named.group ? this.eval(named.group, env, ctx) : null, inline: named.inline ? this.eval(named.inline, env, ctx) : null }, def);
    return SERIES[name] ? this.series(name, 0) : this.series(def, 0);
  };
  BUILTIN['input.source'].raw = true;
  BUILTIN.input = function (args, named, node, ctx, env) {
    var d = args[0] || named.defval;
    if (d && d.t === 'Name' && SERIES[d.path]) return BUILTIN['input.source'].call(this, args, named, node, ctx, env);
    var v = d ? this.eval(d, env, ctx) : NA, k = typeof v === 'boolean' ? 'bool' : typeof v === 'string' ? (/^#/.test(v) ? 'color' : 'string') : (d && d.t === 'Num' && d.int ? 'int' : 'float');
    return BUILTIN['input.' + k].call(this, [v].concat(this.args(args.slice(1), env, ctx)), this.named(named, env, ctx), node, ctx, env);
  };
  BUILTIN.input.raw = true;

  /* ---------- plotting ---------- */
  function colorOut(c) { return isNa(c) || c === false ? null : c; }
  function shapeOut(en, node, ctx, a, extra) {
    var key = ctx.key + '/' + node.id, s = en.byKey[key];
    if (!s) { s = en.byKey[key] = Object.assign({ id: en.out.shapes.length, title: a.title || 'Shape', location: a.location || 'abovebar', size: a.size || 'auto', offset: a.offset || 0, points: [] }, extra); en.out.shapes.push(s); }
    var on = s.location === 'absolute' ? !isNa(a.series) : truthy(a.series);
    if (on) s.points.push({ bi: en.bi, color: colorOut(a.color), text: a.text == null ? '' : String(a.text), textcolor: colorOut(a.textcolor), price: s.location === 'absolute' ? a.series : null });
    return NA;
  }
  BUILTIN.plotshape = function (args, named, node, ctx) {
    var a = argmap(args, named, ['series', 'title', 'style', 'location', 'color', 'offset', 'text', 'textcolor', 'editable', 'size', 'show_last', 'display', 'format', 'precision', 'force_overlay']);
    return shapeOut(this, node, ctx, a, { kind: 'shape', style: a.style || 'xcross', forceOverlay: a.force_overlay === true });
  };
  BUILTIN.plotchar = function (args, named, node, ctx) {
    var a = argmap(args, named, ['series', 'title', 'char', 'location', 'color', 'offset', 'text', 'textcolor', 'editable', 'size', 'show_last', 'display', 'format', 'precision', 'force_overlay']);
    return shapeOut(this, node, ctx, a, { kind: 'char', char: a.char || '★', forceOverlay: a.force_overlay === true });
  };
  BUILTIN.plotarrow = function (args, named, node, ctx) {
    var a = argmap(args, named, ['series', 'title', 'colorup', 'colordown']), v = a.series;
    shapeOut(this, { id: node.id + '_u' }, ctx, { title: (a.title || 'Arrow') + ' up', series: v > 0, location: 'belowbar', color: a.colorup || NAMED.green }, { kind: 'shape', style: 'arrowup' });
    return shapeOut(this, { id: node.id + '_d' }, ctx, { title: (a.title || 'Arrow') + ' down', series: v < 0, location: 'abovebar', color: a.colordown || NAMED.red }, { kind: 'shape', style: 'arrowdown' });
  };
  BUILTIN.hline = function (args, named, node, ctx) {
    var a = argmap(args, named, ['price', 'title', 'color', 'linestyle', 'linewidth', 'editable', 'display']), key = ctx.key + '/' + node.id, h = this.byKey[key];
    if (!h) { h = this.byKey[key] = { id: this.out.hlines.length, price: a.price, title: a.title || 'Line', color: colorOut(a.color) || '#787B86', style: a.linestyle || 'solid', width: a.linewidth || 1, display: a.display || 'all' }; this.out.hlines.push(h); }
    return { hline: h.id };
  };
  BUILTIN.fill = function (args, named, node, ctx) {
    var gradient = typeof args[2] === 'number';
    var a = argmap(args, named, gradient ? ['a', 'b', 'top_value', 'bottom_value', 'top_color', 'bottom_color', 'title'] : ['a', 'b', 'color', 'title', 'editable', 'show_last', 'fillgaps', 'display']);
    var key = ctx.key + '/' + node.id, f = this.byKey[key];
    if (!f) { f = this.byKey[key] = { id: this.out.fills.length, a: a.a, b: a.b, title: a.title || 'Fill', colors: [] }; this.out.fills.push(f); }
    f.colors[this.bi] = colorOut(gradient ? a.top_color : a.color);
    return NA;
  };
  /* plotcandle and plotbar: candles of the script's own; na in any of the four prices leaves that bar empty. */
  function candleOut(en, node, ctx, a, kind) {
    var key = ctx.key + '/' + node.id, c = en.byKey[key];
    if (!c) { c = en.byKey[key] = { id: en.out.candles.length, kind: kind, title: a.title || (kind === 'bar' ? 'Bars' : 'Candles'), open: [], high: [], low: [], close: [], colors: [], wick: [], border: [], display: a.display === undefined ? 'all' : a.display }; en.out.candles.push(c); }
    var o = a.open, h = a.high, l = a.low, cl = a.close, gone = [o, h, l, cl].some(isNa);
    c.open[en.bi] = gone ? NA : o; c.high[en.bi] = gone ? NA : h; c.low[en.bi] = gone ? NA : l; c.close[en.bi] = gone ? NA : cl;
    c.colors[en.bi] = colorOut(a.color); c.wick[en.bi] = colorOut(a.wickcolor); c.border[en.bi] = colorOut(a.bordercolor);
    return NA;
  }
  BUILTIN.plotcandle = function (args, named, node, ctx) {
    return candleOut(this, node, ctx, argmap(args, named, ['open', 'high', 'low', 'close', 'title', 'color', 'wickcolor', 'editable', 'show_last', 'bordercolor', 'display', 'format', 'precision', 'force_overlay']), 'candle');
  };
  BUILTIN.plotbar = function (args, named, node, ctx) {
    return candleOut(this, node, ctx, argmap(args, named, ['open', 'high', 'low', 'close', 'title', 'color', 'editable', 'show_last', 'display', 'format', 'precision', 'force_overlay']), 'bar');
  };
  BUILTIN.bgcolor = function (args, named) { var c = colorOut(argmap(args, named, ['color']).color); if (c !== null && c !== undefined) this.out.bg[this.bi] = c; return NA; };   // na paints nothing, so it leaves an earlier call's colour on this bar
  BUILTIN.barcolor = function (args, named) { this.out.barcolor[this.bi] = colorOut(argmap(args, named, ['color']).color); return NA; };
  BUILTIN.alertcondition = function (args, named, node, ctx) {
    var a = argmap(args, named, ['condition', 'title', 'message']), key = ctx.key + '/' + node.id, al = this.byKey[key];
    if (!al) { al = this.byKey[key] = { title: a.title || 'Alert', message: a.message || '', bars: [] }; this.out.alerts.push(al); }
    if (truthy(a.condition)) al.bars.push(this.bi);
    return NA;
  };
  BUILTIN.alert = function (args) { (this.out.alertCalls = this.out.alertCalls || []).push({ bi: this.bi, message: String(args[0]) }); return NA; };

  /* ---------- drawings: line, label, box and table objects, kept in out.draw ---------- */
  function drawOf(en) { return en.out.draw || (en.out.draw = { line: [], label: [], box: [], table: [], linefill: [], polyline: [], max: { line: 50, label: 50, box: 50, polyline: 100 } }); }
  /* How many of a kind are live, and where the oldest live one may be, so the limit costs nothing per drawing (walking
     every old drawing on each line.new made a line-per-bar script take seconds). Rebuilt when the list was replaced. */
  function drawCount(en, d, kind) {
    var cs = en.drawCnt || (en.drawCnt = {}), c = cs[kind], list = d[kind];
    if (!c || c.list !== list) { c = cs[kind] = { list: list, live: 0, head: 0 }; for (var i = 0; i < list.length; i++) if (!list[i].del) c.live++; }
    return c;
  }
  function addObj(en, o) {   // past the limit the oldest drawing drops out, as in Pine
    var d = drawOf(en), list = d[o.kind], max = d.max[o.kind], cnt = drawCount(en, d, o.kind);
    o.id = en.drawSeq = (en.drawSeq || 0) + 1; o.del = false;
    list.push(o); cnt.live++;
    if (max) while (cnt.live > max) {
      while (cnt.head < list.length && list[cnt.head].del) cnt.head++;
      if (cnt.head >= list.length) break;
      list[cnt.head].del = true; cnt.live--; cnt.head++;
    }
    return o;
  }
  function isObj(o, kind) { return !!o && typeof o === 'object' && o.kind === kind && !o.del; }
  function txt(v) { return v == null || isNa(v) ? '' : String(v); }
  function col(v, dflt) { return colorOut(v === undefined ? dflt : v); }
  function defNew(kind, names, make) {   // force_overlay: a pane script's drawing goes on the price chart
    BUILTIN[kind + '.new'] = function (args, named) { var a = argmap(args, named, names), o = make(a); if (o && typeof o === 'object' && o.kind) o.forceOverlay = a.force_overlay === true; return addObj(this, o); };
  }
  function defSet(kind, name, fields, conv) {
    BUILTIN[kind + '.set_' + name] = function (args) { var o = args[0]; if (isObj(o, kind)) fields.forEach(function (f, i) { o[f] = conv ? conv(args[i + 1]) : args[i + 1]; }); return NA; };
  }
  function defGet(kind, f) { BUILTIN[kind + '.get_' + f] = function (args) { return isObj(args[0], kind) ? args[0][f] : NA; }; }
  /* ---------- maps ---------- */
  ['new'].forEach(function (k) { BUILTIN['map.' + k] = function () { return new Map(); }; });
  var MP = {
    put: function (m, k, v) { var old = m.has(k) ? m.get(k) : NA; m.set(k, v); return old; }, get: function (m, k) { return m.has(k) ? m.get(k) : NA; },
    contains: function (m, k) { return m.has(k); }, remove: function (m, k) { var old = m.has(k) ? m.get(k) : NA; m.delete(k); return old; },
    keys: function (m) { return Array.from(m.keys()); }, values: function (m) { return Array.from(m.values()); }, size: function (m) { return m.size; },
    clear: function (m) { m.clear(); return NA; }, copy: function (m) { return new Map(m); }, put_all: function (m, o) { o.forEach(function (v, k) { m.set(k, v); }); return NA; }
  };
  Object.keys(MP).forEach(function (k) {
    BUILTIN['map.' + k] = function (args, named, node) { if (!(args[0] instanceof Map)) throw perr(node, 'map.' + k + ' needs a map'); return MP[k](args[0], args[1], args[2]); };
  });
  /* ---------- chart.point, linefill and polyline ---------- */
  function cpoint(time, index, price) { return { __type: 'chart.point', time: isNa(time) ? NA : time, index: isNa(index) ? NA : index, price: price }; }
  BUILTIN['chart.point.new'] = function (args, named) { var a = argmap(args, named, ['time', 'index', 'price']); return cpoint(a.time, a.index, a.price); };
  BUILTIN['chart.point.from_index'] = function (args, named) { var a = argmap(args, named, ['index', 'price']); return cpoint(NA, a.index, a.price); };
  BUILTIN['chart.point.from_time'] = function (args, named) { var a = argmap(args, named, ['time', 'price']); return cpoint(a.time, NA, a.price); };
  BUILTIN['chart.point.now'] = function (args, named) { var a = argmap(args, named, ['price']), b = this.bars[this.bi]; return cpoint(b ? b.time * 1000 : NA, this.bi, a.price === undefined ? (b ? b.close : NA) : a.price); };
  BUILTIN['chart.point.copy'] = function (args) { return args[0] && typeof args[0] === 'object' ? Object.assign({}, args[0]) : NA; };
  BUILTIN['linefill.new'] = function (args, named) {
    var a = argmap(args, named, ['line1', 'line2', 'color']);
    return addObj(this, { kind: 'linefill', a: a.line1, b: a.line2, color: colorOut(a.color === undefined ? '#2962FF33' : a.color) });
  };
  BUILTIN['linefill.set_color'] = function (args) { if (args[0] && args[0].kind === 'linefill') args[0].color = colorOut(args[1]); return NA; };
  BUILTIN['linefill.get_line1'] = function (args) { return args[0] && args[0].kind === 'linefill' ? args[0].a : NA; };
  BUILTIN['linefill.get_line2'] = function (args) { return args[0] && args[0].kind === 'linefill' ? args[0].b : NA; };
  BUILTIN['polyline.new'] = function (args, named) {
    var a = argmap(args, named, ['points', 'curved', 'closed', 'xloc', 'line_color', 'fill_color', 'line_style', 'line_width', 'force_overlay']);
    return addObj(this, { kind: 'polyline', forceOverlay: a.force_overlay === true, points: (a.points || []).map(function (p) { return Object.assign({}, p); }), curved: !!a.curved, closed: !!a.closed, xloc: a.xloc || 'bar_index',
      line_color: colorOut(a.line_color === undefined ? '#2962FF' : a.line_color), fill_color: colorOut(a.fill_color), line_style: a.line_style || 'solid', line_width: a.line_width || 1 });
  };
  DKINDS.forEach(function (kind) {
    BUILTIN[kind + '.delete'] = function (args) { if (isObj(args[0], kind)) { args[0].del = true; var d = drawOf(this), c = this.drawCnt && this.drawCnt[kind]; if (c && c.list === d[kind]) c.live--; } return NA; };
    BUILTIN[kind + '.copy'] = function (args) { var o = args[0]; if (!isObj(o, kind)) return NA; var c = Object.assign({}, o); if (o.cells) c.cells = JSON.parse(JSON.stringify(o.cells)); return addObj(this, c); };
    VARS[kind + '.all'] = function () { return drawOf(this)[kind].filter(function (o) { return !o.del; }); };
  });
  defNew('line', ['x1', 'y1', 'x2', 'y2', 'xloc', 'extend', 'color', 'style', 'width', 'force_overlay'], function (a) {
    return { kind: 'line', x1: a.x1, y1: a.y1, x2: a.x2, y2: a.y2, xloc: a.xloc || 'bar_index', extend: a.extend || 'none', color: col(a.color, '#2962FF'), style: a.style || 'solid', width: a.width || 1 };
  });
  [['x1', ['x1']], ['y1', ['y1']], ['x2', ['x2']], ['y2', ['y2']], ['xy1', ['x1', 'y1']], ['xy2', ['x2', 'y2']], ['style', ['style']], ['width', ['width']], ['extend', ['extend']], ['xloc', ['x1', 'x2', 'xloc']]]
    .forEach(function (x) { defSet('line', x[0], x[1]); });
  defSet('line', 'color', ['color'], colorOut);
  ['x1', 'y1', 'x2', 'y2'].forEach(function (f) { defGet('line', f); });
  BUILTIN['line.get_price'] = function (args) { var o = args[0], x = args[1]; return !isObj(o, 'line') || isNa(x) || o.x2 === o.x1 ? NA : o.y1 + (o.y2 - o.y1) * (x - o.x1) / (o.x2 - o.x1); };
  defNew('label', ['x', 'y', 'text', 'xloc', 'yloc', 'color', 'style', 'textcolor', 'size', 'textalign', 'tooltip', 'text_font_family', 'force_overlay'], function (a) {
    return { kind: 'label', x: a.x, y: a.y, text: txt(a.text), xloc: a.xloc || 'bar_index', yloc: a.yloc || 'price', color: col(a.color, '#2962FF'), style: a.style || 'label_down',
      textcolor: col(a.textcolor, '#FFFFFF'), size: a.size || 'normal', textalign: a.textalign || 'center', tooltip: txt(a.tooltip),
      text_font_family: a.text_font_family || 'default', text_formatting: a.text_formatting || 'none' };
  });
  [['x', ['x']], ['y', ['y']], ['xy', ['x', 'y']], ['style', ['style']], ['size', ['size']], ['yloc', ['yloc']], ['xloc', ['x', 'xloc']], ['textalign', ['textalign']]].forEach(function (x) { defSet('label', x[0], x[1]); });
  defSet('label', 'text', ['text'], txt); defSet('label', 'tooltip', ['tooltip'], txt); defSet('label', 'color', ['color'], colorOut); defSet('label', 'textcolor', ['textcolor'], colorOut);
  ['x', 'y', 'text'].forEach(function (f) { defGet('label', f); });
  defNew('box', ['left', 'top', 'right', 'bottom', 'border_color', 'border_width', 'border_style', 'extend', 'xloc', 'bgcolor', 'text', 'text_size', 'text_color', 'text_halign', 'text_valign', 'text_wrap', 'text_font_family', 'force_overlay'], function (a) {
    return { kind: 'box', left: a.left, top: a.top, right: a.right, bottom: a.bottom, border_color: col(a.border_color, '#2962FF'), border_width: a.border_width == null ? 1 : a.border_width,
      border_style: a.border_style || 'solid', extend: a.extend || 'none', xloc: a.xloc || 'bar_index', bgcolor: col(a.bgcolor, '#2962FF33'), text: txt(a.text), text_size: a.text_size || 'auto',
      text_color: col(a.text_color, '#FFFFFF'), text_halign: a.text_halign || 'center', text_valign: a.text_valign || 'center', text_wrap: a.text_wrap || 'none',
      text_font_family: a.text_font_family || 'default', text_formatting: a.text_formatting || 'none' };
  });
  [['left', ['left']], ['top', ['top']], ['right', ['right']], ['bottom', ['bottom']], ['lefttop', ['left', 'top']], ['rightbottom', ['right', 'bottom']], ['border_width', ['border_width']],
    ['border_style', ['border_style']], ['extend', ['extend']], ['text_size', ['text_size']], ['text_halign', ['text_halign']], ['text_valign', ['text_valign']]].forEach(function (x) { defSet('box', x[0], x[1]); });
  defSet('box', 'text', ['text'], txt);
  ['bgcolor', 'border_color', 'text_color'].forEach(function (f) { defSet('box', f, [f], colorOut); });
  ['left', 'top', 'right', 'bottom'].forEach(function (f) { defGet('box', f); });
  defNew('table', ['position', 'columns', 'rows', 'bgcolor', 'frame_color', 'frame_width', 'border_color', 'border_width', 'force_overlay'], function (a) {
    return { kind: 'table', position: a.position || 'top_right', columns: a.columns || 1, rows: a.rows || 1, bgcolor: colorOut(a.bgcolor), frame_color: colorOut(a.frame_color), frame_width: a.frame_width || 0,
      border_color: colorOut(a.border_color), border_width: a.border_width || 0, cells: {} };
  });
  ['position', 'frame_width', 'border_width'].forEach(function (f) { defSet('table', f, [f]); });
  ['bgcolor', 'frame_color', 'border_color'].forEach(function (f) { defSet('table', f, [f], colorOut); });
  BUILTIN['table.cell'] = function (args, named) {
    var a = argmap(args, named, ['table_id', 'column', 'row', 'text', 'width', 'height', 'text_color', 'text_halign', 'text_valign', 'text_size', 'bgcolor', 'tooltip', 'text_font_family', 'text_formatting']), t = a.table_id;
    if (isObj(t, 'table')) t.cells[a.column + ',' + a.row] = { text: txt(a.text), text_color: col(a.text_color, '#FFFFFF'), text_halign: a.text_halign || 'center', text_valign: a.text_valign || 'center',
      text_size: a.text_size || 'normal', bgcolor: colorOut(a.bgcolor), tooltip: txt(a.tooltip), text_font_family: a.text_font_family || 'default', text_formatting: a.text_formatting || 'none' };
    return NA;
  };
  ['text', 'bgcolor', 'text_color', 'text_size', 'text_halign', 'text_valign', 'tooltip', 'width', 'height', 'text_font_family'].forEach(function (f) {
    BUILTIN['table.cell_set_' + f] = function (args) {
      var t = args[0], c = isObj(t, 'table') && t.cells[args[1] + ',' + args[2]];
      if (c) c[f] = /color/.test(f) ? colorOut(args[3]) : f === 'text' || f === 'tooltip' ? txt(args[3]) : args[3];
      return NA;
    };
  });
  BUILTIN['table.clear'] = function (args) {
    var t = args[0], c0 = args[1], r0 = args[2], c1 = args[3] == null ? c0 : args[3], r1 = args[4] == null ? r0 : args[4];
    if (isObj(t, 'table')) for (var c = c0; c <= c1; c++) for (var r = r0; r <= r1; r++) delete t.cells[c + ',' + r];
    return NA;
  };
  BUILTIN['table.merge_cells'] = function () { return NA; };
  ['solid', 'dotted', 'dashed', 'arrow_left', 'arrow_right', 'arrow_both'].forEach(function (k) { CONST['line.style_' + k] = k; });
  ['label_up', 'label_down', 'label_left', 'label_right', 'label_center', 'label_lower_left', 'label_lower_right', 'label_upper_left', 'label_upper_right', 'none', 'circle', 'cross', 'xcross',
    'triangleup', 'triangledown', 'arrowup', 'arrowdown', 'flag', 'square', 'diamond', 'text_outline'].forEach(function (k) { CONST['label.style_' + k] = k; });
  ['top_left', 'top_center', 'top_right', 'middle_left', 'middle_center', 'middle_right', 'bottom_left', 'bottom_center', 'bottom_right'].forEach(function (k) { CONST['position.' + k] = k; });
  ['left', 'center', 'right', 'top', 'bottom'].forEach(function (k) { CONST['text.align_' + k] = k; });
  Object.assign(CONST, { 'text.wrap_auto': 'auto', 'text.wrap_none': 'none', 'font.family_default': 'default', 'font.family_monospace': 'monospace' });

  /* ---------- strategies: Pine's broker emulator ----------
     An order placed on a bar fills on the next bar: market orders at its open, stop and limit orders when its range
     reaches them (at the open if it gaps past). strategy.exit brackets close a position at a stop or a target; when one
     bar reaches both, the extreme nearer the open is taken first. Entries close first-in first-out. */
  function stratOf(en) {
    return en.strat || (en.strat = { cfg: { capital: 1000000, qtyType: 'fixed', qtyValue: 1, pyramiding: 0, commType: 'percent', commValue: 0, slippage: 0, onClose: false },
      orders: [], exits: {}, entries: [], trades: [], equity: [], sizes: [], net: 0, grossP: 0, grossL: 0, wins: 0, losses: 0, peak: null, maxDD: 0 });
  }
  function posSize(st) { var s = 0; st.entries.forEach(function (e) { s += e.qty * e.dir; }); return s; }
  function posAvg(st) { var q = 0, v = 0; st.entries.forEach(function (e) { q += e.qty; v += e.qty * e.price; }); return q ? v / q : NA; }
  function openPnl(st, px) { var s = 0; st.entries.forEach(function (e) { s += (px - e.price) * e.qty * e.dir; }); return s; }
  function commission(st, price, qty) {
    var c = st.cfg;
    return c.commType === 'percent' ? price * qty * c.commValue / 100 : c.commType === 'cash_per_contract' ? qty * c.commValue : c.commType === 'cash_per_order' ? c.commValue : 0;
  }
  /* Closes qty first-in first-out. Each closed trade keeps its ids, comments, commission and the best and worst open
     profit it saw (from the highs and lows of the bars it was open, and its exit price). */
  function closeQty(en, st, qty, price, bi, exitId, onlyId, exitComment) {
    var b = en.bars[bi];
    for (var i = 0; i < st.entries.length && qty > 1e-12;) {
      var e = st.entries[i];
      if (onlyId != null && e.id !== onlyId) { i++; continue; }
      var q = Math.min(e.qty, qty), cIn = commission(st, e.price, q), cOut = commission(st, price, q), pnl = (price - e.price) * q * e.dir - cIn - cOut;
      var hi = Math.max(e.hi == null ? price : e.hi, price), lo = Math.min(e.lo == null ? price : e.lo, price);
      var best = (e.dir > 0 ? hi - e.price : e.price - lo) * q, worst = (e.dir > 0 ? e.price - lo : hi - e.price) * q;
      st.trades.push({ id: e.id, dir: e.dir, qty: q, entryBar: e.bar, entryTime: e.time, entryPrice: e.price, exitBar: bi, exitTime: b.time, exitPrice: price, pnl: pnl,
        comment: exitComment || exitId || '', exitId: exitId || '', exitComment: exitComment || '', entryComment: e.comment || '', commission: cIn + cOut, runup: Math.max(0, best), drawdown: Math.max(0, worst) });
      st.dayFills = (st.dayFills || 0) + 1;
      st.net += pnl;
      if (pnl > 0) { st.wins++; st.grossP += pnl; } else if (pnl < 0) { st.losses++; st.grossL -= pnl; }
      e.qty -= q; qty -= q;
      if (e.qty <= 1e-12) st.entries.splice(i, 1); else i++;
    }
    return qty;
  }
  function fillOrder(en, st, o, price, bi) {
    var size = posSize(st), qty = o.qty;
    price += o.dir * st.cfg.slippage * (en.opts.mintick || 0.05);
    if (o.kind === 'close') { closeQty(en, st, qty, price, bi, o.from == null ? 'Close position order' : 'Close entry(s) order ' + o.from, o.from, o.comment); return; }
    var rk = st.risk || {}, allowed = !rk.allow || rk.allow === 'all' || rk.allow === (o.dir > 0 ? 'long' : 'short'), halted = st.halt || (st.haltDay != null && st.haltDay === dayIdx(en.bars[bi].time * 1000));
    if (size !== 0 && Math.sign(size) !== o.dir) {   // against the position: an entry closes all of it, an order nets against it
      var closing = o.kind === 'entry' ? Math.abs(size) : Math.min(qty, Math.abs(size));
      closeQty(en, st, closing, price, bi, o.id, null, o.comment);
      if (o.kind === 'order') qty -= closing;
      if (qty <= 1e-12) return;
    } else if (size !== 0 && o.kind === 'entry' && st.entries.length >= Math.max(1, st.cfg.pyramiding)) return;   // pyramiding: no more entries this way
    if (!allowed || halted) return;   // strategy.risk: this direction is not allowed, or trading has stopped
    if (rk.maxPos != null) { qty = Math.min(qty, rk.maxPos - Math.abs(posSize(st))); if (qty <= 1e-12) return; }
    st.entries.push({ id: o.id, dir: o.dir, qty: qty, price: price, bar: bi, time: en.bars[bi].time, comment: o.comment || '', hi: null, lo: null, comm: commission(st, price, qty) });
    st.dayFills = (st.dayFills || 0) + 1;
  }
  function stratProcess(en, bi) {
    var st = en.strat, b = en.bars[bi], rest = [];
    st.orders.forEach(function (o) { if (o.bar < bi && o.limit == null && o.stop == null) fillOrder(en, st, o, b.open, bi); else rest.push(o); });
    st.orders = rest; rest = [];
    st.orders.forEach(function (o) {
      var px = null;
      if (o.bar < bi) {
        if (o.stop != null) { if (o.dir > 0 ? b.high >= o.stop : b.low <= o.stop) px = o.dir > 0 ? Math.max(o.stop, b.open) : Math.min(o.stop, b.open); }
        else if (o.limit != null && (o.dir > 0 ? b.low <= o.limit : b.high >= o.limit)) px = o.dir > 0 ? Math.min(o.limit, b.open) : Math.max(o.limit, b.open);
      }
      if (px == null) rest.push(o); else fillOrder(en, st, o, px, bi);
    });
    st.orders = rest;
    var upFirst = (b.high - b.open) < (b.open - b.low), mt = en.opts.mintick || 0.05;
    Object.keys(st.exits).forEach(function (k) {
      var x = st.exits[k], es = st.entries.filter(function (e) { return x.from == null || e.id === x.from; });
      if (x.bar >= bi || !es.length) return;
      var dir = es[0].dir, qty = 0, val = 0;
      es.forEach(function (e) { qty += e.qty; val += e.qty * e.price; });
      var avg = val / qty, stop = x.stop != null ? x.stop : x.loss != null ? avg - dir * x.loss * mt : null, lim = x.limit != null ? x.limit : x.profit != null ? avg + dir * x.profit * mt : null;
      var hitS = stop != null && (dir > 0 ? b.low <= stop : b.high >= stop), hitL = lim != null && (dir > 0 ? b.high >= lim : b.low <= lim);
      if (hitS && hitL) { if (dir > 0 ? upFirst : !upFirst) hitS = false; else hitL = false; }
      var px = hitS ? (dir > 0 ? Math.min(stop, b.open) : Math.max(stop, b.open)) : hitL ? (dir > 0 ? Math.max(lim, b.open) : Math.min(lim, b.open)) : null;
      if (px == null) return;
      closeQty(en, st, x.qty != null ? Math.min(x.qty, qty) : qty * (x.pct == null ? 100 : x.pct) / 100, px, bi, x.id, x.from, (hitS ? x.commentLoss : x.commentProfit) || x.comment);
      delete st.exits[k];
    });
    Object.keys(st.exits).forEach(function (k) {   // a bracket lives while its entry is open or still waiting to fill
      var x = st.exits[k], alive = function (l) { return l.some(function (e) { return x.from == null || e.id === x.from; }); };
      if (!alive(st.entries) && !alive(st.orders)) delete st.exits[k];
    });
  }
  function stratAfter(en, bi) {
    var st = en.strat, b = en.bars[bi];
    if (st.cfg.onClose) {
      var rest = [];
      st.orders.forEach(function (o) { if (o.bar === bi && o.limit == null && o.stop == null) fillOrder(en, st, o, b.close, bi); else rest.push(o); });
      st.orders = rest;
    }
    st.entries.forEach(function (e) { if (e.bar <= bi) { e.hi = e.hi == null ? b.high : Math.max(e.hi, b.high); e.lo = e.lo == null ? b.low : Math.min(e.lo, b.low); } });
    var eq = st.cfg.capital + st.net + openPnl(st, b.close);
    st.equity[bi] = eq; st.sizes[bi] = posSize(st);
    if (st.peak == null || eq > st.peak) st.peak = eq;
    if (st.peak - eq > st.maxDD) { st.maxDD = st.peak - eq; st.maxDDpct = Math.max(st.maxDDpct || 0, 100 * (st.peak - eq) / st.peak); }
    if (st.trough == null || eq < st.trough) st.trough = eq;
    if (eq - st.trough > (st.maxRU || 0)) { st.maxRU = eq - st.trough; st.maxRUpct = Math.max(st.maxRUpct || 0, 100 * (eq - st.trough) / st.trough); }
    var ps = posSize(st);
    st.held = st.held || { all: 0, long: 0, short: 0 };
    st.held.all = Math.max(st.held.all, Math.abs(ps)); if (ps > 0) st.held.long = Math.max(st.held.long, ps); if (ps < 0) st.held.short = Math.max(st.held.short, -ps);
    riskCheck(en, st, bi, eq);
  }
  /* strategy.risk rules that act after a bar: the day's loss, the day's filled orders, the drawdown and losing days in a row
     close everything at this bar's close and stop new entries (for the day, or for good). */
  function riskCheck(en, st, bi, eq) {
    var rk = st.risk, b = en.bars[bi], d = dayIdx(b.time * 1000);
    if (st.day !== d) {
      if (st.day != null && rk && rk.consLoss) { st.lossDays = (eq - st.dayStartEq < 0) ? (st.lossDays || 0) + 1 : 0; }
      st.day = d; st.dayStartEq = st.equity[bi - 1] === undefined ? st.cfg.capital : st.equity[bi - 1]; st.dayFills = st.dayFills && bi && en.bars[bi - 1] && dayIdx(en.bars[bi - 1].time * 1000) === d ? st.dayFills : 0;
    }
    if (!rk) return;
    var why = null, forGood = false, loss = st.dayStartEq - eq;
    if (rk.dayLoss != null && loss >= (rk.dayLossType === 'percent_of_equity' ? st.dayStartEq * rk.dayLoss / 100 : rk.dayLoss)) why = 'max_intraday_loss';
    else if (rk.maxFills != null && (st.dayFills || 0) >= rk.maxFills) why = 'max_intraday_filled_orders';
    else if (rk.maxDD != null && (rk.maxDDType === 'percent_of_equity' ? (st.maxDDpct || 0) >= rk.maxDD : st.maxDD >= rk.maxDD)) { why = 'max_drawdown'; forGood = true; }
    else if (rk.consLoss != null && (st.lossDays || 0) >= rk.consLoss) { why = 'max_cons_loss_days'; forGood = true; }
    if (!why || (forGood ? st.halt : st.haltDay === d)) return;
    if (st.entries.length) closeQty(en, st, Infinity, b.close, bi, 'Risk management: ' + why, null, '');
    st.orders = []; st.exits = {};
    if (forGood) st.halt = why; else st.haltDay = d;
    st.equity[bi] = st.cfg.capital + st.net; st.sizes[bi] = 0;
  }
  BUILTIN.strategy = function (args, named) {
    if (this.bi > 0) return NA;
    var a = argmap(args, named, ['title', 'shorttitle', 'overlay', 'format', 'precision', 'scale', 'pyramiding', 'calc_on_order_fills', 'calc_on_every_tick', 'max_bars_back',
      'backtest_fill_limits_assumption', 'default_qty_type', 'default_qty_value', 'initial_capital', 'currency', 'slippage', 'commission_type', 'commission_value', 'process_orders_on_close']);
    BUILTIN.indicator.call(this, [], a);
    this.out.decl.strategy = true;
    var c = stratOf(this).cfg, num = function (v, d) { return v == null || isNa(v) ? d : v; };
    c.capital = num(a.initial_capital, c.capital); c.qtyType = a.default_qty_type || c.qtyType; c.qtyValue = num(a.default_qty_value, c.qtyValue); c.pyramiding = num(a.pyramiding, 0);
    c.commType = a.commission_type || c.commType; c.commValue = num(a.commission_value, 0); c.slippage = num(a.slippage, 0); c.onClose = a.process_orders_on_close === true;
    return NA;
  };
  function stQty(en, st, a) {
    if (a.qty != null && !isNa(a.qty)) return a.qty;
    var c = st.cfg, px = en.bars[en.bi].close, cash = c.qtyType === 'percent_of_equity' ? (c.capital + st.net) * c.qtyValue / 100 : c.qtyType === 'cash' ? c.qtyValue : null;
    return cash == null ? c.qtyValue : (Math.floor(cash / px) || +(cash / px).toFixed(4));
  }
  function placeOrder(en, kind, a) {
    var st = stratOf(en), id = String(a.id), nn = function (v) { return v == null || isNa(v) ? null : v; };
    st.orders = st.orders.filter(function (o) { return o.id !== id || o.kind === 'close'; });   // the same id replaces its waiting order
    st.orders.push({ id: id, kind: kind, dir: a.direction === 'short' ? -1 : 1, qty: stQty(en, st, a), limit: nn(a.limit), stop: nn(a.stop), bar: en.bi, comment: a.comment || '' });
    return NA;
  }
  var ORDER_ARGS = ['id', 'direction', 'qty', 'limit', 'stop', 'oca_name', 'oca_type', 'comment', 'alert_message', 'disable_alert'];
  BUILTIN['strategy.entry'] = function (args, named) { return placeOrder(this, 'entry', argmap(args, named, ORDER_ARGS)); };
  BUILTIN['strategy.order'] = function (args, named) { return placeOrder(this, 'order', argmap(args, named, ORDER_ARGS)); };
  function placeClose(en, id, a) {
    var st = stratOf(en), es = st.entries.filter(function (e) { return id == null || e.id === id; }), q = 0;
    es.forEach(function (e) { q += e.qty; });
    if (!q) return NA;
    if (a.qty != null && !isNa(a.qty)) q = Math.min(q, a.qty); else if (a.qty_percent != null && !isNa(a.qty_percent)) q = q * a.qty_percent / 100;
    st.orders = st.orders.filter(function (o) { return !(o.kind === 'close' && o.from === id); });
    st.orders.push({ id: id == null ? 'Close all' : 'Close ' + id, kind: 'close', from: id, dir: -es[0].dir, qty: q, limit: null, stop: null, bar: en.bi, comment: a.comment || '' });
    return NA;
  }
  BUILTIN['strategy.close'] = function (args, named) { var a = argmap(args, named, ['id', 'comment', 'qty', 'qty_percent', 'alert_message', 'immediately', 'disable_alert']); return placeClose(this, String(a.id), a); };
  BUILTIN['strategy.close_all'] = function (args, named) { return placeClose(this, null, argmap(args, named, ['comment', 'alert_message', 'immediately', 'disable_alert'])); };
  BUILTIN['strategy.exit'] = function (args, named) {
    var a = argmap(args, named, ['id', 'from_entry', 'qty', 'qty_percent', 'profit', 'limit', 'loss', 'stop', 'trail_price', 'trail_points', 'trail_offset', 'oca_name', 'comment', 'comment_profit', 'comment_loss', 'comment_trailing', 'alert_message']);
    var st = stratOf(this), nn = function (v) { return v == null || isNa(v) ? null : v; }, from = a.from_entry == null || a.from_entry === '' ? null : String(a.from_entry);
    st.exits[String(a.id) + '|' + (from || '')] = { id: String(a.id), from: from, qty: nn(a.qty), pct: nn(a.qty_percent), profit: nn(a.profit), limit: nn(a.limit), loss: nn(a.loss), stop: nn(a.stop), bar: this.bi, comment: a.comment || '',
      commentProfit: a.comment_profit || '', commentLoss: a.comment_loss || '' };
    return NA;
  };
  BUILTIN['strategy.cancel'] = function (args) {
    var st = stratOf(this), id = String(args[0]);
    st.orders = st.orders.filter(function (o) { return o.id !== id; });
    Object.keys(st.exits).forEach(function (k) { if (st.exits[k].id === id) delete st.exits[k]; });
    return NA;
  };
  BUILTIN['strategy.cancel_all'] = function () { var st = stratOf(this); st.orders = []; st.exits = {}; return NA; };
  var SVARS = {
    position_size: function (st, en, back) { return back ? (st.sizes[en.bi - back] === undefined ? 0 : st.sizes[en.bi - back]) : posSize(st); },
    position_avg_price: function (st) { return posAvg(st); }, openprofit: function (st, en) { return openPnl(st, en.bars[en.bi].close); },
    netprofit: function (st) { return st.net; }, equity: function (st, en) { return st.cfg.capital + st.net + openPnl(st, en.bars[en.bi].close); },
    closedtrades: function (st) { return st.trades.length; }, opentrades: function (st) { return st.entries.length; }, wintrades: function (st) { return st.wins; },
    losstrades: function (st) { return st.losses; }, eventrades: function (st) { return st.trades.length - st.wins - st.losses; }, initial_capital: function (st) { return st.cfg.capital; },
    grossprofit: function (st) { return st.grossP; }, grossloss: function (st) { return st.grossL; }, max_drawdown: function (st) { return st.maxDD; },
    position_entry_name: function (st) { return st.entries.length ? st.entries[st.entries.length - 1].id : ''; }
  };
  Object.keys(SVARS).forEach(function (k) { VARS['strategy.' + k] = function (back) { return SVARS[k](stratOf(this), this, back || 0); }; });
  Object.assign(CONST, { 'strategy.long': 'long', 'strategy.short': 'short', 'strategy.fixed': 'fixed', 'strategy.cash': 'cash', 'strategy.percent_of_equity': 'percent_of_equity',
    'strategy.commission.percent': 'percent', 'strategy.commission.cash_per_contract': 'cash_per_contract', 'strategy.commission.cash_per_order': 'cash_per_order',
    'strategy.direction.all': 'all', 'strategy.direction.long': 'long', 'strategy.direction.short': 'short', 'strategy.oca.none': 'none', 'strategy.oca.cancel': 'cancel', 'strategy.oca.reduce': 'reduce' });

  function crashed(e) { return { ok: false, errors: [{ line: 1, col: 1, message: 'ChartDesk Pine stopped on an internal error: ' + ((e && e.message) || e) }], outputs: null }; }
  function run(src, bars, opts) {
    var prog = src && src.ast ? src : compile(src, opts);
    if (!prog.ok) return { ok: false, errors: prog.errors, outputs: null };
    var en = new Engine(prog, bars, opts);
    try {
      for (var i = 0; i < bars.length; i++) {
        en.runBar(i);
        if (Date.now() - en.t0 > MAX_MS) throw perr(null, 'The script takes too long to run');
      }
    } catch (e) {
      if (e && e.pine) return { ok: false, errors: [e.pine], outputs: null };
      if (e === BRK || e === CONT) return { ok: false, errors: [{ line: 1, col: 1, message: '"break" and "continue" only work inside a loop' }], outputs: null };
      return crashed(e);
    }
    en.finish();
    return { ok: true, outputs: en.out, errors: [], engine: en };
  }

  /* A live session: closed bars run once; the forming bar runs again on every tick from a snapshot taken before it. */
  function start(src, bars, opts) {
    var prog = src && src.ast ? src : compile(src, opts);
    if (!prog.ok) return { ok: false, errors: prog.errors, outputs: null };
    var en = new Engine(prog, bars, opts), snap = null;
    en.barsVer = 0;
    function fail(e) {
      if (e && e.pine) return { ok: false, errors: [e.pine], outputs: null };
      if (e === BRK || e === CONT) return { ok: false, errors: [{ line: 1, col: 1, message: '"break" and "continue" only work inside a loop' }], outputs: null };
      return crashed(e);
    }
    function runFrom(i0) {
      var n = en.bars.length;
      for (var i = i0; i < n - 1; i++) { en.runBar(i); if (Date.now() - en.t0 > MAX_MS) throw perr(null, 'The script takes too long to run'); }
      snap = en.snapshot();
      if (n) en.runBar(n - 1);
      en.finish();
    }
    try { runFrom(0); } catch (e) { return fail(e); }
    return {
      ok: true, outputs: en.out, engine: en,
      update: function (nb) {
        try {
          en.t0 = Date.now(); en.barsVer++;
          var last = en.bars.length - 1;
          if (nb.length === en.bars.length && last >= 0) { en.bars = nb; en.dropBar(last); en.restore(snap); en.isTick = true; en.runBar(last); en.isTick = false; en.finish(); }
          else if (nb.length > en.bars.length && last >= 0) { en.bars = nb; en.dropBar(last); en.restore(snap); en.closing = true; en.runBar(last); en.closing = false; runFrom(last + 1); }
          else { en = new Engine(prog, nb, opts); en.barsVer = 0; runFrom(0); }
          return { ok: true, outputs: en.out, engine: en };
        } catch (e) { return fail(e); }
      }
    };
  }

  var api = { compile: compile, run: run, start: start, Engine: Engine, BUILTIN: BUILTIN, CONST: CONST, VARS: VARS, SERIES: SERIES, isNa: isNa, truthy: truthy, argmap: argmap, perr: perr, NA: NA, later: later,
    internal: { fmtNum: fmtNum, drawOf: drawOf, addObj: addObj, isObj: isObj, colorOut: colorOut, txt: txt, cpoint: cpoint, tfToMin: tfToMin, tfMin: tfMin, periodStart: periodStart, dayIdx: dayIdx, IST: IST,
      SYM: SYM, stratOf: stratOf, posSize: posSize, posAvg: posAvg, openPnl: openPnl, stQty: stQty, commission: commission, groupBars: groupBars, realtimeLast: realtimeLast, NAMED: NAMED } };
  if (PINETA && PINETA.install) PINETA.install(api);   // ta.* lives in pineta.js
  api.TA = PINETA && PINETA.S;
  if (PINEX && PINEX.install) PINEX.install(api);   // matrices and the rest of the v6 built-ins live in pinex.js
  return api;
}));
