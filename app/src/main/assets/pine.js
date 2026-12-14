/* ChartDesk Pine Script v6 parser: source into a syntax tree. Every node carries line and col (1-based).
   Lines group into logical lines: an unclosed ( or [ , an indentation that is not a multiple of 4, or a line ending in an
   operator or comma continues the line before. Blocks are indented one level (4 spaces or a tab). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PINE = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var KW = { and: 1, or: 1, not: 1, if: 1, else: 1, for: 1, to: 1, by: 1, in: 1, while: 1, switch: 1, var: 1, varip: 1, true: 1, false: 1,
    break: 1, continue: 1, import: 1, export: 1, method: 1, type: 1 };
  var TYPES = { int: 1, float: 1, bool: 1, string: 1, color: 1, line: 1, label: 1, box: 1, table: 1, linefill: 1, polyline: 1, array: 1, matrix: 1, map: 1 };
  var QUALS = { series: 1, simple: 1, const: 1 };
  var OPS = [':=', '+=', '-=', '*=', '/=', '%=', '==', '!=', '<=', '>=', '=>', '+', '-', '*', '/', '%', '<', '>', '=', '?', ':', '(', ')', '[', ']', ',', '.'];
  var CONT_END = { '+': 1, '-': 1, '*': 1, '/': 1, '%': 1, '==': 1, '!=': 1, '<': 1, '>': 1, '<=': 1, '>=': 1, '?': 1, ':': 1, ',': 1, and: 1, or: 1, '=': 1, ':=': 1 };
  var ASSIGN = { ':=': 1, '+=': 1, '-=': 1, '*=': 1, '/=': 1, '%=': 1 };

  function fail(line, col, message) { var e = new Error(message); e.pine = { line: line, col: col, message: message }; return e; }

  function lexLine(text, ln, out) {
    var i = 0, n = text.length, m;
    while (i < n) {
      var ch = text[i];
      if (ch === ' ' || ch === '\t' || ch === '\r') { i++; continue; }
      var col = i + 1, rest = text.slice(i);
      if (ch === '/' && text[i + 1] === '/') break;
      if ((m = /^(\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)/.exec(rest))) { out.push({ k: 'num', v: parseFloat(m[1]), int: /^\d+$/.test(m[1]), line: ln, col: col }); i += m[1].length; continue; }
      if (ch === '"' || ch === "'") {
        var j = i + 1, s = '';
        while (j < n && text[j] !== ch) {
          if (text[j] === '\\' && j + 1 < n) { var x = text[j + 1]; s += x === 'n' ? '\n' : x === 't' ? '\t' : x; j += 2; } else s += text[j++];
        }
        if (j >= n) throw fail(ln, col, 'This string is not closed');
        out.push({ k: 'str', v: s, line: ln, col: col }); i = j + 1; continue;
      }
      if (ch === '#' && (m = /^#([0-9a-fA-F]{8}|[0-9a-fA-F]{6})(?![0-9a-fA-F])/.exec(rest))) { out.push({ k: 'color', v: '#' + m[1].toUpperCase(), line: ln, col: col }); i += m[0].length; continue; }
      if ((m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(rest))) { out.push({ k: KW[m[0]] ? 'kw' : 'id', v: m[0], line: ln, col: col }); i += m[0].length; continue; }
      var op = null;
      for (var q = 0; q < OPS.length; q++) if (rest.slice(0, OPS[q].length) === OPS[q]) { op = OPS[q]; break; }
      if (op) { out.push({ k: 'op', v: op, line: ln, col: col }); i += op.length; continue; }
      throw fail(ln, col, 'Unexpected character "' + ch + '"');
    }
  }

  function logical(src) {
    var lines = [], version = null, depth = 0, cur = null;
    String(src).replace(/\r\n?/g, '\n').split('\n').forEach(function (text, k) {
      var ln = k + 1, vm = /^\s*\/\/\s*@version\s*=\s*(\d+)/.exec(text);
      if (vm) version = +vm[1];
      var toks = [];
      lexLine(text, ln, toks);
      if (!toks.length) return;
      var ws = /^[ \t]*/.exec(text)[0], indent = 0;
      for (var w = 0; w < ws.length; w++) indent += ws[w] === '\t' ? 4 : 1;
      var last = cur && cur.toks[cur.toks.length - 1];
      if (cur && (depth > 0 || indent % 4 !== 0 || (last && (last.k === 'op' || last.k === 'kw') && CONT_END[last.v]))) cur.toks = cur.toks.concat(toks);
      else { cur = { level: indent / 4, toks: toks, line: ln, col: indent + 1 }; lines.push(cur); }
      toks.forEach(function (t) { if (t.k === 'op') { if (t.v === '(' || t.v === '[') depth++; else if (t.v === ')' || t.v === ']') depth = Math.max(0, depth - 1); } });
    });
    return { lines: lines, version: version };
  }

  function Parser(lines) { this.L = lines; this.li = 0; this.T = []; this.p = 0; }
  var P = Parser.prototype;
  P.peek = function (o) { return this.T[this.p + (o || 0)]; };
  P.is = function (v, o) { var t = this.peek(o); return !!t && (t.k === 'op' || t.k === 'kw') && t.v === v; };
  P.next = function () { return this.T[this.p++]; };
  P.endTok = function () { var t = this.T[this.T.length - 1]; return t || { line: (this.L[this.li - 1] || {}).line || 1, col: 1 }; };
  P.expect = function (v) {
    var t = this.peek();
    if (!t || t.v !== v || (t.k !== 'op' && t.k !== 'kw')) { var at = t || this.endTok(); throw fail(at.line, t ? at.col : at.col + String(at.v || '').length, 'Expected "' + v + '"' + (t ? ' but found "' + t.v + '"' : ' at the end of the line')); }
    return this.next();
  };
  P.done = function () { return this.p >= this.T.length; };
  P.mustEnd = function () { if (!this.done()) { var t = this.peek(); throw fail(t.line, t.col, 'Unexpected "' + t.v + '"'); } };
  P.node = function (t, tok, o) { o = o || {}; o.t = t; o.line = tok.line; o.col = tok.col; return o; };
  P.load = function () { var l = this.L[this.li++]; this.T = l.toks; this.p = 0; return l; };

  P.block = function (level) {
    var out = [];
    while (this.li < this.L.length) {
      var l = this.L[this.li];
      if (l.level < level) break;
      if (l.level !== level) throw fail(l.line, l.col, l.level % 1 ? 'Indent blocks by 4 spaces or a tab' : 'Unexpected indentation');
      out.push(this.statement(level));
    }
    return out;
  };
  P.skipNested = function (level) { while (this.li < this.L.length && this.L[this.li].level > level) this.li++; };

  P.statement = function (level) {
    this.load();
    var t = this.peek(), n;
    if (t.k === 'kw') {
      if (t.v === 'if' || t.v === 'for' || t.v === 'while' || t.v === 'switch') { n = this.structure(level); this.mustEnd(); return n; }
      if (t.v === 'break' || t.v === 'continue') { this.next(); this.mustEnd(); return this.node(t.v === 'break' ? 'Break' : 'Continue', t); }
      var exported = false;
      if (t.v === 'export') {   // export f(…) =>, export type, export enum, export method: what a library offers to scripts that import it
        this.next(); exported = true; t = this.peek();
        if (!t) throw fail(this.endTok().line, 1, 'Expected a function, type, enum or method after "export"');
        if (t.k === 'id' && t.v === 'enum') { this.next(); n = this.enumDef(level, t); n.exported = true; return n; }
        if (t.k === 'id' && this.is('(', 1) && this.isFunc()) { n = this.func(level); n.exported = true; return n; }
        if (t.k !== 'kw' || (t.v !== 'type' && t.v !== 'method')) throw fail(t.line, t.col, 'Only functions, types, enums and methods can be exported');
      }
      if (t.v === 'type') { this.next(); n = this.typeDef(level, t); n.exported = exported; return n; }
      if (t.v === 'method') { this.next(); n = this.func(level); n.method = true; n.exported = exported; n.recvType = n.params[0] ? n.params[0].type : null; return n; }
      if (t.v === 'import') { this.next(); n = this.importOf(t); this.mustEnd(); return n; }
      if (t.v === 'var' || t.v === 'varip') { this.next(); n = this.decl(t.v, level, t); this.mustEnd(); return n; }
    }
    if (t.k === 'id' && t.v === 'enum' && this.peek(1) && this.peek(1).k === 'id' && this.T.length === 2) { this.next(); return this.enumDef(level, t); }
    if (t.k === 'id' && this.is('(', 1) && this.isFunc()) return this.func(level);
    n = this.simple(level);
    var items = [n];
    while (this.is(',')) { this.next(); items.push(this.simple(level)); }   // a := 1, b := 2 on one line
    this.mustEnd();
    return items.length > 1 ? this.node('Seq', t, { items: items }) : n;
  };
  P.isFunc = function () {
    var d = 0;
    for (var q = this.p + 1; q < this.T.length; q++) {
      var v = this.T[q].k === 'op' ? this.T[q].v : null;
      if (v === '(') d++; else if (v === ')') { d--; if (d === 0) return !!this.T[q + 1] && this.T[q + 1].k === 'op' && this.T[q + 1].v === '=>'; }
    }
    return false;
  };
  /* A declaration, reassignment, tuple declaration or expression on one line (also a switch case's body). */
  /* A type written before a name: int, float, a type of your own, chart.point, array<float>, map<string, float>, float[]. */
  P.typeName = function () {
    var T = this.T, q = this.p, out = '';
    while (T[q] && T[q].k === 'id' && QUALS[T[q].v]) q++;
    if (!T[q] || T[q].k !== 'id') return null;
    out = T[q].v; q++;
    while (T[q] && T[q].v === '.' && T[q + 1] && T[q + 1].k === 'id') { out += '.' + T[q + 1].v; q += 2; }
    if (T[q] && T[q].v === '<') { var d = 0, g = []; do { if (T[q].v === '<') d++; else if (T[q].v === '>') d--; else if (T[q].v !== ',') g.push(T[q].v); q++; } while (T[q] && d > 0); out += '<' + g.join(',') + '>'; }
    if (T[q] && T[q].v === '[' && T[q + 1] && T[q + 1].v === ']') { out += '[]'; q += 2; }
    if (!T[q] || T[q].k !== 'id') return null;   // a type is always followed by the name it types
    this.p = q;
    return out;
  };
  /* type Name, then one field a line: [varip] type name [= default]. */
  P.typeDef = function (level, at) {
    var nm = this.next();
    if (!nm || nm.k !== 'id') throw fail(at.line, at.col, 'Expected the name of the type');
    this.mustEnd();
    var fields = [];
    while (this.li < this.L.length && this.L[this.li].level === level + 1) {
      this.load();
      if (this.is('varip')) this.next();
      var ft = this.typeName(), fn = this.next();
      if (!ft || !fn || fn.k !== 'id') { var b = fn || this.endTok(); throw fail(b.line, b.col, 'A field needs a type and a name'); }
      var def = null;
      if (this.is('=')) { this.next(); def = this.expr(); }
      this.mustEnd();
      fields.push({ name: fn.v, type: ft, def: def });
    }
    return this.node('TypeDef', at, { name: nm.v, fields: fields });
  };
  /* enum Name, then one member a line: name [= "title"]. */
  P.enumDef = function (level, at) {
    var nm = this.next();
    if (!nm || nm.k !== 'id') throw fail(at.line, at.col, 'Expected the name of the enum');
    this.mustEnd();
    var fields = [];
    while (this.li < this.L.length && this.L[this.li].level === level + 1) {
      this.load();
      var fn = this.next();
      if (!fn || fn.k !== 'id') { var b = fn || this.endTok(); throw fail(b.line, b.col, 'An enum member needs a name'); }
      var title = null;
      if (this.is('=')) { this.next(); var tt = this.next(); if (!tt || tt.k !== 'str') throw fail((tt || fn).line, (tt || fn).col, 'An enum member’s title must be a string'); title = tt.v; }
      this.mustEnd();
      fields.push({ name: fn.v, title: title });
    }
    if (!fields.length) throw fail(at.line, at.col, 'An enum needs at least one member');
    return this.node('EnumDef', at, { name: nm.v, fields: fields });
  };
  /* import user/Library/version [as alias] */
  P.importOf = function (at) {
    var parts = [], tk;
    for (;;) {
      tk = this.next();
      if (!tk || (tk.k !== 'id' && tk.k !== 'num')) throw fail((tk || at).line, (tk || at).col, 'Write import as: import user/Library/1 as name');
      parts.push(String(tk.v));
      if (!this.is('/')) break;
      this.next();
    }
    if (parts.length !== 3) throw fail(at.line, at.col, 'Write import as: import user/Library/1 as name');
    var alias = parts[1];
    if (this.peek() && this.peek().k === 'id' && this.peek().v === 'as') { this.next(); var al = this.next(); if (!al || al.k !== 'id') throw fail(at.line, at.col, 'Expected a name after "as"'); alias = al.v; }
    return this.node('Import', at, { user: parts[0], name: parts[1], version: parts[2], alias: alias });
  };
  P.simple = function (level) {
    var t = this.peek();
    if (t.k === 'id' && this.is('.', 1)) {   // a field assignment: obj.field := …, obj.a.b += …
      var q = this.p, path = [t.v];
      while (this.T[q + 1] && this.T[q + 1].v === '.' && this.T[q + 2] && this.T[q + 2].k === 'id') { path.push(this.T[q + 2].v); q += 2; }
      var opT = this.T[q + 1];
      if (opT && opT.k === 'op' && ASSIGN[opT.v]) { this.p = q + 2; return this.node('Assign', t, { op: opT.v, name: path[0], fields: path.slice(1), expr: this.valueExpr(level) }); }
    }
    if (this.is('[')) {
      var save = this.p, names = [];
      this.next();
      while (this.peek() && this.peek().k === 'id') { names.push(this.next().v); if (!this.is(',')) break; this.next(); }
      if (this.is(']') && this.is('=', 1)) { this.next(); this.next(); return this.node('Decl', t, { kind: 'let', names: names, expr: this.valueExpr(level) }); }
      this.p = save;
    }
    var tq = this.typeAt(this.p);
    if (tq !== false) return this.decl('let', level, t);
    var save2 = this.p, ut = this.typeName();
    if (ut !== null && this.peek() && this.peek().k === 'id' && this.is('=', 1)) { var dn = this.next(); this.next(); return this.node('Decl', t, { kind: 'let', type: ut, name: dn.v, expr: this.valueExpr(level) }); }
    this.p = save2;
    if (t.k === 'id' && this.peek(1) && this.peek(1).k === 'op' && ASSIGN[this.peek(1).v]) { this.next(); var op = this.next().v; return this.node('Assign', t, { op: op, name: t.v, expr: this.valueExpr(level) }); }
    if (t.k === 'id' && this.is('=', 1)) { this.next(); this.next(); return this.node('Decl', t, { kind: 'let', type: null, name: t.v, expr: this.valueExpr(level) }); }
    return this.valueExpr(level);
  };
  /* Where a typed declaration starts ("series float x =", "array<float> a =", "int[] a ="), the index of its name, else false. */
  P.typeAt = function (q) {
    var T = this.T;
    while (T[q] && T[q].k === 'id' && QUALS[T[q].v]) q++;
    if (!T[q] || T[q].k !== 'id' || !TYPES[T[q].v]) return false;
    q++;
    if (T[q] && T[q].v === '<') { var d = 0; do { if (T[q].v === '<') d++; else if (T[q].v === '>') d--; q++; } while (T[q] && d > 0); }
    if (T[q] && T[q].v === '[' && T[q + 1] && T[q + 1].v === ']') q += 2;
    return T[q] && T[q].k === 'id' && T[q + 1] && T[q + 1].k === 'op' && T[q + 1].v === '=' ? q : false;
  };
  P.decl = function (kind, level, at) {
    var type = null, q = this.typeAt(this.p);
    if (q !== false) {
      while (QUALS[this.peek().v]) this.next();
      type = this.next().v;
      if (this.is('<')) { var d = 0, g = []; do { var x = this.next(); if (x.v === '<') d++; else if (x.v === '>') d--; else g.push(x.v); } while (d > 0); type += '<' + g.join(',') + '>'; }
      if (this.is('[') && this.is(']', 1)) { this.next(); this.next(); type += '[]'; }
    } else { var s3 = this.p, tn = this.typeName(); if (tn !== null) type = tn; else this.p = s3; }   // var Zone z = …, var array<Seg> s = …
    var name = this.peek();
    if (!name || name.k !== 'id') { var b = name || this.endTok(); throw fail(b.line, b.col, 'Expected a variable name'); }
    this.next();
    this.expect('=');
    return this.node('Decl', at, { kind: kind, type: type, name: name.v, expr: this.valueExpr(level) });
  };
  /* The right-hand side of a declaration: an expression, or if / switch / for / while whose blocks give the value. */
  P.valueExpr = function (level) {
    var t = this.peek();
    if (!t) { var e = this.endTok(); throw fail(e.line, e.col + String(e.v || '').length, 'Expected a value'); }
    if (t.k === 'kw' && (t.v === 'if' || t.v === 'switch' || t.v === 'for' || t.v === 'while')) return this.structure(level);
    return this.expr();
  };
  P.structure = function (level) {
    var t = this.next(), n;
    if (t.v === 'if') {
      n = this.node('If', t, { cond: this.expr(), elifs: [], else: null });
      this.mustEnd();
      n.then = this.block(level + 1);
      while (this.li < this.L.length && this.L[this.li].level === level && this.L[this.li].toks[0].k === 'kw' && this.L[this.li].toks[0].v === 'else') {
        var saveT = this.T, saveP = this.p;
        this.load(); this.next();
        if (this.is('if')) { this.next(); var c = this.expr(); this.mustEnd(); n.elifs.push({ cond: c, body: this.block(level + 1) }); }
        else { this.mustEnd(); n.else = this.block(level + 1); this.T = saveT; this.p = saveP; break; }
        this.T = saveT; this.p = saveP;
      }
      return n;
    }
    if (t.v === 'while') { n = this.node('While', t, { cond: this.expr() }); this.mustEnd(); n.body = this.block(level + 1); return n; }
    if (t.v === 'for') {
      if (this.is('[')) {
        this.next(); var names = [this.next().v]; this.expect(','); names.push(this.next().v); this.expect(']'); this.expect('in');
        n = this.node('ForIn', t, { names: names, expr: this.expr() });
      } else {
        var v = this.next();
        if (!v || v.k !== 'id') throw fail(t.line, t.col, 'Expected a loop variable after "for"');
        if (this.is('in')) { this.next(); n = this.node('ForIn', t, { names: [v.v], expr: this.expr() }); }
        else {
          this.expect('='); var from = this.expr(); this.expect('to'); var to = this.expr(), by = null;
          if (this.is('by')) { this.next(); by = this.expr(); }
          n = this.node('For', t, { name: v.v, from: from, to: to, by: by });
        }
      }
      this.mustEnd(); n.body = this.block(level + 1); return n;
    }
    /* switch */
    n = this.node('Switch', t, { subject: this.done() ? null : this.expr(), cases: [], def: null });
    this.mustEnd();
    var saveT2 = this.T, saveP2 = this.p;
    while (this.li < this.L.length && this.L[this.li].level === level + 1) {
      this.load();
      var isDef = this.is('=>'), cond = null;
      if (isDef) this.next(); else { cond = this.expr(); this.expect('=>'); }
      var body = this.done() ? this.block(level + 2) : this.simple(level + 1);
      if (!Array.isArray(body)) this.mustEnd();
      if (isDef) n.def = { body: body }; else n.cases.push({ cond: cond, body: body });
    }
    this.T = saveT2; this.p = saveP2;
    return n;
  };
  P.func = function (level) {
    var t = this.next(), params = [];
    this.expect('(');
    while (!this.is(')')) {
      var save = this.p, ptype = this.typeName();
      if (ptype === null) this.p = save;
      var pn = this.next();
      if (!pn || pn.k !== 'id') throw fail((pn || t).line, (pn || t).col, 'Expected a parameter name');
      var def = null;
      if (this.is('=')) { this.next(); def = this.expr(); }
      params.push({ name: pn.v, def: def, type: ptype });
      if (!this.is(')')) this.expect(',');
    }
    this.expect(')'); this.expect('=>');
    var n = this.node('Func', t, { name: t.v, params: params });
    if (this.done()) n.body = this.block(level + 1);
    else { n.expr = this.simple(level); this.mustEnd(); }
    return n;
  };

  /* Expressions, lowest precedence first: ?:, or, and, == !=, < > <= >=, + -, * / %, unary, postfix. */
  P.expr = function () {
    var c = this.or();
    if (this.is('?')) { var t = this.next(), a = this.expr(); this.expect(':'); return this.node('Tern', t, { cond: c, a: a, b: this.expr() }); }
    return c;
  };
  P.binLoop = function (sub, ops) {
    var l = this[sub]();
    while (this.peek() && (this.peek().k === 'op' || this.peek().k === 'kw') && ops[this.peek().v]) { var t = this.next(); l = this.node('Bin', t, { op: t.v, a: l, b: this[sub]() }); }
    return l;
  };
  P.or = function () { return this.binLoop('and', { or: 1 }); };
  P.and = function () { return this.binLoop('eq', { and: 1 }); };
  P.eq = function () { return this.binLoop('cmp', { '==': 1, '!=': 1 }); };
  P.cmp = function () { return this.binLoop('add', { '<': 1, '>': 1, '<=': 1, '>=': 1 }); };
  P.add = function () { return this.binLoop('mul', { '+': 1, '-': 1 }); };
  P.mul = function () { return this.binLoop('unary', { '*': 1, '/': 1, '%': 1 }); };
  P.unary = function () {
    var t = this.peek();
    if (t && ((t.k === 'kw' && t.v === 'not') || (t.k === 'op' && (t.v === '-' || t.v === '+')))) { this.next(); return this.node('Un', t, { op: t.v, a: this.unary() }); }
    return this.postfix();
  };
  P.postfix = function () {
    var e = this.primary();
    for (;;) {
      var t = this.peek();
      if (!t || t.k !== 'op') break;
      if (t.v === '(') e = this.call(e);
      else if (t.v === '[') { this.next(); var n = this.expr(); this.expect(']'); e = this.node('Index', t, { expr: e, n: n }); }
      else if (t.v === '.') {
        this.next(); var nm = this.next();
        if (!nm || (nm.k !== 'id' && nm.k !== 'kw')) throw fail(t.line, t.col, 'Expected a name after "."');
        if (e.t === 'Name' && !e.gen) e.path += '.' + nm.v; else e = this.node('Member', t, { expr: e, name: nm.v });
      } else if (t.v === '<' && e.t === 'Name' && /(^|\.)new(_\w+)?$/.test(e.path) && this.peek(1) && this.peek(1).k === 'id') {
        this.next(); var g = [];
        while (this.peek() && !this.is('>')) { var x = this.next(); if (x.v !== ',') g.push(x.v); }
        this.expect('>'); e.gen = g.join(',');
      } else break;
    }
    return e;
  };
  P.call = function (callee) {
    var t = this.expect('('), args = [], named = {};
    while (!this.is(')')) {
      if (!this.peek()) { var e = this.endTok(); throw fail(e.line, e.col, 'Expected ")"'); }
      if (this.peek().k === 'id' && this.is('=', 1)) { var k = this.next().v; this.next(); named[k] = this.expr(); }
      else args.push(this.expr());
      if (!this.is(')')) this.expect(',');
    }
    this.next();
    return this.node('Call', t, { callee: callee, args: args, named: named });
  };
  P.primary = function () {
    var t = this.peek();
    if (!t) { var e = this.endTok(); throw fail(e.line, e.col + String(e.v || '').length, 'Expected a value'); }
    if (t.k === 'num') { this.next(); return this.node('Num', t, { v: t.v, int: t.int }); }
    if (t.k === 'str') { this.next(); return this.node('Str', t, { v: t.v }); }
    if (t.k === 'color') { this.next(); return this.node('Color', t, { v: t.v }); }
    if (t.k === 'kw' && (t.v === 'true' || t.v === 'false')) { this.next(); return this.node('Bool', t, { v: t.v === 'true' }); }
    if (t.k === 'id') {
      this.next();
      if (t.v === 'na' && !this.is('(')) return this.node('Na', t);
      return this.node('Name', t, { path: t.v });
    }
    if (t.k === 'op' && t.v === '(') { this.next(); var x = this.expr(); this.expect(')'); return x; }
    if (t.k === 'op' && t.v === '[') {
      this.next(); var items = [];
      while (!this.is(']')) { items.push(this.expr()); if (!this.is(']')) this.expect(','); }
      this.next();
      return this.node('Tuple', t, { items: items });
    }
    throw fail(t.line, t.col, 'Unexpected "' + t.v + '"');
  };

  /* Code pasted from a website, a chat or a PDF often carries characters Pine does not use: non-breaking and other wide
     spaces, invisible zero-width characters and a byte-order mark, Windows line ends, and, outside strings, curly quotes
     and a typographic minus. They become plain spaces, nothing, '\n', straight quotes and '-'. Text inside strings and
     comments stays as written (only its odd spaces become plain ones). */
  var SPACES = /[   -   　]/g, INVISIBLE = /[​-‍⁠﻿­]/g;
  function clean(src) {
    var t = String(src == null ? '' : src).replace(/\r\n?/g, '\n').replace(INVISIBLE, '').replace(SPACES, ' '), out = '', q = null, i = 0;
    while (i < t.length) {
      var c = t.charAt(i);
      if (q) {   // inside a string: it ends at its own quote (a curly opening quote ends at either curly or straight closing quote)
        if (c === '\\' && i + 1 < t.length) { out += c + t.charAt(i + 1); i += 2; continue; }
        if (c === '\n') q = null;
        else if (q === '"' && c === '"') q = null;
        else if (q === "'" && c === "'") q = null;
        else if (q === '“' && (c === '”' || c === '“' || c === '"')) { out += '"'; q = null; i++; continue; }
        else if (q === '‘' && (c === '’' || c === '‘' || c === "'")) { out += "'"; q = null; i++; continue; }
        out += c; i++; continue;
      }
      if (c === '/' && t.charAt(i + 1) === '/') { var e = t.indexOf('\n', i); if (e < 0) e = t.length; out += t.slice(i, e); i = e; continue; }   // a comment stays as written
      if (c === '"' || c === "'") { q = c; out += c; i++; continue; }
      if (c === '“' || c === '”') { q = '“'; out += '"'; i++; continue; }
      if (c === '‘' || c === '’') { q = '‘'; out += "'"; i++; continue; }
      out += c === '−' ? '-' : c; i++;
    }
    return out;
  }
  function parse(src) {
    src = clean(src);
    try {
      var lg = logical(src), ps = new Parser(lg.lines), body = ps.block(0);
      if (ps.li < lg.lines.length) { var l = lg.lines[ps.li]; throw fail(l.line, l.col, 'Unexpected indentation'); }
      return { ok: true, ast: { t: 'Script', body: body, version: lg.version }, version: lg.version };
    } catch (e) {
      if (e && e.pine) return { ok: false, errors: [e.pine] };
      throw e;
    }
  }

  return { parse: parse, clean: clean };
}));
