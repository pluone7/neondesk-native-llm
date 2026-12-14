/* ChartDesk Pine v6, the rest of the language: matrices and every built-in the core engine does not hold itself (array
   statistics, drawing setters, strategy trade data and risk rules, ta extras, ticker modifiers, logs, data requests,
   symbol and chart facts). install(RT) adds them to the engine's tables. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PINEX = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var NA = NaN;
  function isNa(v) { return v === null || v === undefined || (typeof v === 'number' && v !== v); }
  function num(v, d) { return v === undefined || v === null || (typeof v === 'number' && v !== v) ? d : v; }

  /* ---------- matrices: { __matrix, r, c, d: rows of values } ---------- */
  function mat(r, c, v) { var d = []; for (var i = 0; i < r; i++) { var row = []; for (var j = 0; j < c; j++) row.push(v); d.push(row); } return { __matrix: true, r: r, c: c, d: d }; }
  function fromRows(rows) { return { __matrix: true, r: rows.length, c: rows.length ? rows[0].length : 0, d: rows }; }
  function isM(m) { return !!m && m.__matrix === true; }
  function cloneM(m) { return fromRows(m.d.map(function (r) { return r.slice(); })); }
  function all(m) { var o = []; m.d.forEach(function (r) { r.forEach(function (x) { o.push(x); }); }); return o; }
  function sq(m) { return m.r === m.c && m.r > 0; }
  function mmul(a, b) {
    var o = mat(a.r, b.c, 0);
    for (var i = 0; i < a.r; i++) for (var j = 0; j < b.c; j++) { var s = 0; for (var k = 0; k < a.c; k++) s += a.d[i][k] * b.d[k][j]; o.d[i][j] = s; }
    return o;
  }
  function transpose(m) { var o = mat(m.c, m.r, 0); for (var i = 0; i < m.r; i++) for (var j = 0; j < m.c; j++) o.d[j][i] = m.d[i][j]; return o; }
  function ident(n) { var o = mat(n, n, 0); for (var i = 0; i < n; i++) o.d[i][i] = 1; return o; }
  function det(m) {
    var a = m.d.map(function (r) { return r.slice(); }), n = m.r, d = 1;
    for (var c = 0; c < n; c++) {
      var p = c;
      for (var i = c + 1; i < n; i++) if (Math.abs(a[i][c]) > Math.abs(a[p][c])) p = i;
      if (a[p][c] === 0) return 0;
      if (p !== c) { var t = a[p]; a[p] = a[c]; a[c] = t; d = -d; }
      d *= a[c][c];
      for (var r = c + 1; r < n; r++) { var f = a[r][c] / a[c][c]; for (var k = c; k < n; k++) a[r][k] -= f * a[c][k]; }
    }
    return d;
  }
  function inv(m) {
    var n = m.r, a = m.d.map(function (r, i) { var row = r.slice(); for (var j = 0; j < n; j++) row.push(i === j ? 1 : 0); return row; });
    for (var c = 0; c < n; c++) {
      var p = c;
      for (var i = c + 1; i < n; i++) if (Math.abs(a[i][c]) > Math.abs(a[p][c])) p = i;
      if (Math.abs(a[p][c]) < 1e-14) return mat(n, n, NA);   // singular: no inverse
      var t = a[p]; a[p] = a[c]; a[c] = t;
      var pv = a[c][c];
      for (var k = 0; k < 2 * n; k++) a[c][k] /= pv;
      for (var r = 0; r < n; r++) if (r !== c) { var f = a[r][c]; if (f) for (var q = 0; q < 2 * n; q++) a[r][q] -= f * a[c][q]; }
    }
    return fromRows(a.map(function (r) { return r.slice(n); }));
  }
  function rank(m) {
    var a = m.d.map(function (r) { return r.slice(); }), R = m.r, C = m.c, rk = 0, mx = 0;
    all(m).forEach(function (x) { mx = Math.max(mx, Math.abs(x)); });
    var tol = Math.max(R, C) * mx * 1e-12;
    for (var c = 0; c < C && rk < R; c++) {
      var p = rk;
      for (var i = rk + 1; i < R; i++) if (Math.abs(a[i][c]) > Math.abs(a[p][c])) p = i;
      if (Math.abs(a[p][c]) <= tol) continue;
      var t = a[p]; a[p] = a[rk]; a[rk] = t;
      for (var r = rk + 1; r < R; r++) { var f = a[r][c] / a[rk][c]; for (var k = c; k < C; k++) a[r][k] -= f * a[rk][k]; }
      rk++;
    }
    return rk;
  }
  function isSym(m, anti) { if (!sq(m)) return false; for (var i = 0; i < m.r; i++) for (var j = 0; j < m.c; j++) if (m.d[i][j] !== (anti ? -m.d[j][i] : m.d[j][i])) return false; return true; }
  /* Jacobi rotations: the eigenvalues and eigenvectors (as columns) of a symmetric matrix, largest first. */
  function jacobi(m) {
    var n = m.r, a = m.d.map(function (r) { return r.slice(); }), v = ident(n).d;
    for (var sweep = 0; sweep < 100; sweep++) {
      var off = 0;
      for (var i = 0; i < n; i++) for (var j = i + 1; j < n; j++) off += a[i][j] * a[i][j];
      if (off < 1e-30) break;
      for (var p = 0; p < n; p++) for (var q = p + 1; q < n; q++) {
        if (Math.abs(a[p][q]) < 1e-300) continue;
        var th = (a[q][q] - a[p][p]) / (2 * a[p][q]), t = (th >= 0 ? 1 : -1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
        for (var k = 0; k < n; k++) { var akp = a[k][p], akq = a[k][q]; a[k][p] = c * akp - s * akq; a[k][q] = s * akp + c * akq; }
        for (var k2 = 0; k2 < n; k2++) { var apk = a[p][k2], aqk = a[q][k2]; a[p][k2] = c * apk - s * aqk; a[q][k2] = s * apk + c * aqk; }
        for (var k3 = 0; k3 < n; k3++) { var vkp = v[k3][p], vkq = v[k3][q]; v[k3][p] = c * vkp - s * vkq; v[k3][q] = s * vkp + c * vkq; }
      }
    }
    var order = []; for (var i2 = 0; i2 < n; i2++) order.push(i2);
    order.sort(function (x, y) { return a[y][y] - a[x][x]; });
    return { values: order.map(function (k) { return a[k][k]; }), vectors: fromRows(v.map(function (row) { return order.map(function (k) { return row[k]; }); })) };
  }
  /* A general square matrix: shifted QR iterations give its real eigenvalues; inverse iteration gives each vector. */
  function eigGeneral(m) {
    var n = m.r, a = cloneM(m);
    for (var it = 0; it < 500 * n; it++) {
      var mu = a.d[n - 1][n - 1], sh = mat(n, n, 0);
      for (var i = 0; i < n; i++) for (var j = 0; j < n; j++) sh.d[i][j] = a.d[i][j] - (i === j ? mu : 0);
      var qr = gramSchmidt(sh), na = mmul(qr.r, qr.q);
      for (var i2 = 0; i2 < n; i2++) na.d[i2][i2] += mu;
      a = na;
      var low = 0; for (var r = 1; r < n; r++) for (var c = 0; c < r; c++) low += Math.abs(a.d[r][c]);
      if (low < 1e-12) break;
    }
    var vals = []; for (var k = 0; k < n; k++) vals.push(a.d[k][k]);
    vals.sort(function (x, y) { return y - x; });
    var vecs = mat(n, n, NA);
    vals.forEach(function (lam, col) {
      var b = mat(n, n, 0); for (var i = 0; i < n; i++) for (var j = 0; j < n; j++) b.d[i][j] = m.d[i][j] - (i === j ? lam + 1e-10 : 0);
      var bi = inv(b), x = []; for (var q = 0; q < n; q++) x.push(1);
      for (var s = 0; s < 20 && !isNa(bi.d[0][0]); s++) {
        var y = bi.d.map(function (row) { var t = 0; for (var u = 0; u < n; u++) t += row[u] * x[u]; return t; }), nm = Math.sqrt(y.reduce(function (t, z) { return t + z * z; }, 0));
        x = y.map(function (z) { return z / nm; });
      }
      for (var w = 0; w < n; w++) vecs.d[w][col] = x[w];
    });
    return { values: vals, vectors: vecs };
  }
  function gramSchmidt(a) {
    var n = a.r, q = mat(n, n, 0), r = mat(n, n, 0);
    for (var j = 0; j < n; j++) {
      var v = []; for (var i = 0; i < n; i++) v.push(a.d[i][j]);
      for (var k = 0; k < j; k++) { var d = 0; for (var i2 = 0; i2 < n; i2++) d += q.d[i2][k] * a.d[i2][j]; r.d[k][j] = d; for (var i3 = 0; i3 < n; i3++) v[i3] -= d * q.d[i3][k]; }
      var nm = Math.sqrt(v.reduce(function (s, x) { return s + x * x; }, 0)); r.d[j][j] = nm;
      for (var i4 = 0; i4 < n; i4++) q.d[i4][j] = nm ? v[i4] / nm : 0;
    }
    return { q: q, r: r };
  }
  function eig(m) { return isSym(m) ? jacobi(m) : eigGeneral(m); }
  /* Moore-Penrose inverse: A+ = (AᵀA)+ Aᵀ, with (AᵀA)+ from its eigen-decomposition (tiny eigenvalues count as zero). */
  function pinv(m) {
    var at = transpose(m), e = jacobi(mmul(at, m)), n = m.c, mx = Math.max.apply(null, e.values.map(Math.abs).concat([0])), tol = mx * n * 1e-12, d = mat(n, n, 0);
    e.values.forEach(function (l, i) { d.d[i][i] = Math.abs(l) > tol ? 1 / l : 0; });
    return mmul(mmul(mmul(e.vectors, d), transpose(e.vectors)), at);
  }
  function sortNums(a) { return a.filter(function (x) { return !isNa(x); }).sort(function (x, y) { return x - y; }); }
  function median(a) { var x = sortNums(a), k = x.length; return k ? (k % 2 ? x[(k - 1) / 2] : (x[k / 2 - 1] + x[k / 2]) / 2) : NA; }
  function mode(a) {   // the most frequent value; on a tie the smallest
    var x = sortNums(a), best = NA, bn = 0, i = 0;
    while (i < x.length) { var j = i; while (j < x.length && x[j] === x[i]) j++; if (j - i > bn) { bn = j - i; best = x[i]; } i = j; }
    return best;
  }

  function installMatrix(RT) {
    var B = RT.BUILTIN, perr = RT.perr;
    function need(m, node, what) { if (!isM(m)) throw perr(node, (what || 'This') + ' needs a matrix'); return m; }
    function rowOk(m, i, node) { if (isNa(i) || i < 0 || i >= m.r || i % 1) throw perr(node, 'Row ' + i + ' is outside the matrix (' + m.r + ' rows)'); return i; }
    function colOk(m, j, node) { if (isNa(j) || j < 0 || j >= m.c || j % 1) throw perr(node, 'Column ' + j + ' is outside the matrix (' + m.c + ' columns)'); return j; }
    function elementwise(a, b, f, node) {
      if (isM(b)) { if (a.r !== b.r || a.c !== b.c) throw perr(node, 'The matrices must have the same size'); return fromRows(a.d.map(function (r, i) { return r.map(function (x, j) { return f(x, b.d[i][j]); }); })); }
      return fromRows(a.d.map(function (r) { return r.map(function (x) { return f(x, b); }); }));
    }
    var F = {
      new: function (a) { return mat(Math.max(0, num(a[0], 0)), Math.max(0, num(a[1], 0)), a.length > 2 ? a[2] : NA); },
      get: function (a, n) { var m = a[0]; return m.d[rowOk(m, a[1], n)][colOk(m, a[2], n)]; },
      set: function (a, n) { var m = a[0]; m.d[rowOk(m, a[1], n)][colOk(m, a[2], n)] = a[3]; return NA; },
      rows: function (a) { return a[0].r; }, columns: function (a) { return a[0].c; }, elements_count: function (a) { return a[0].r * a[0].c; },
      row: function (a, n) { return a[0].d[rowOk(a[0], a[1], n)].slice(); },
      col: function (a, n) { var m = a[0], j = colOk(m, a[1], n); return m.d.map(function (r) { return r[j]; }); },
      add_row: function (a, n) {
        var m = a[0], at = num(a[1], m.r), arr = a[2];
        if (at < 0 || at > m.r) throw perr(n, 'Row ' + at + ' is outside the matrix (' + m.r + ' rows)');
        if (Array.isArray(arr)) { if (m.r === 0 && m.c === 0) m.c = arr.length; if (arr.length !== m.c) throw perr(n, 'The array has ' + arr.length + ' values; the matrix has ' + m.c + ' columns'); m.d.splice(at, 0, arr.slice()); }
        else { var row = []; for (var j = 0; j < m.c; j++) row.push(NA); m.d.splice(at, 0, row); }
        m.r++; return NA;
      },
      add_col: function (a, n) {
        var m = a[0], at = num(a[1], m.c), arr = a[2];
        if (at < 0 || at > m.c) throw perr(n, 'Column ' + at + ' is outside the matrix (' + m.c + ' columns)');
        if (Array.isArray(arr)) {
          if (m.r === 0 && m.c === 0) { m.r = arr.length; for (var k = 0; k < arr.length; k++) m.d.push([]); }
          if (arr.length !== m.r) throw perr(n, 'The array has ' + arr.length + ' values; the matrix has ' + m.r + ' rows');
          m.d.forEach(function (r, i) { r.splice(at, 0, arr[i]); });
        } else m.d.forEach(function (r) { r.splice(at, 0, NA); });
        m.c++; return NA;
      },
      remove_row: function (a, n) { var m = a[0], i = rowOk(m, num(a[1], m.r - 1), n), out = m.d.splice(i, 1)[0]; m.r--; if (!m.r) m.c = 0; return out; },
      remove_col: function (a, n) { var m = a[0], j = colOk(m, num(a[1], m.c - 1), n), out = m.d.map(function (r) { return r.splice(j, 1)[0]; }); m.c--; if (!m.c) { m.r = 0; m.d = []; } return out; },
      swap_rows: function (a, n) { var m = a[0], i = rowOk(m, a[1], n), j = rowOk(m, a[2], n), t = m.d[i]; m.d[i] = m.d[j]; m.d[j] = t; return NA; },
      swap_columns: function (a, n) { var m = a[0], i = colOk(m, a[1], n), j = colOk(m, a[2], n); m.d.forEach(function (r) { var t = r[i]; r[i] = r[j]; r[j] = t; }); return NA; },
      fill: function (a) { var m = a[0]; for (var i = num(a[2], 0); i < Math.min(num(a[3], m.r), m.r); i++) for (var j = num(a[4], 0); j < Math.min(num(a[5], m.c), m.c); j++) m.d[i][j] = a[1]; return NA; },
      copy: function (a) { return cloneM(a[0]); },
      submatrix: function (a, n) {
        var m = a[0], r0 = num(a[1], 0), r1 = num(a[2], m.r), c0 = num(a[3], 0), c1 = num(a[4], m.c);
        if (r0 < 0 || r1 > m.r || c0 < 0 || c1 > m.c || r0 >= r1 || c0 >= c1) throw perr(n, 'The submatrix is outside the matrix');
        return fromRows(m.d.slice(r0, r1).map(function (r) { return r.slice(c0, c1); }));
      },
      reverse: function (a) { var m = a[0]; m.d.reverse(); m.d.forEach(function (r) { r.reverse(); }); return NA; },
      reshape: function (a, n) {
        var m = a[0], R = a[1], C = a[2], v = all(m);
        if (R * C !== v.length) throw perr(n, 'A ' + m.r + '×' + m.c + ' matrix cannot become ' + R + '×' + C);
        m.d = []; for (var i = 0; i < R; i++) m.d.push(v.slice(i * C, i * C + C)); m.r = R; m.c = C; return NA;
      },
      concat: function (a, n) { var m = a[0], o = need(a[1], n); if (m.c !== o.c && m.r) throw perr(n, 'Both matrices need the same number of columns'); o.d.forEach(function (r) { m.d.push(r.slice()); }); m.r += o.r; if (!m.c) m.c = o.c; return m; },
      sum: function (a, n) { return elementwise(a[0], a[1], function (x, y) { return x + y; }, n); },
      diff: function (a, n) { return elementwise(a[0], a[1], function (x, y) { return x - y; }, n); },
      mult: function (a, n) {
        var m = a[0], b = a[1];
        if (isM(b)) { if (m.c !== b.r) throw perr(n, 'To multiply, the first matrix needs as many columns as the second has rows'); return mmul(m, b); }
        if (Array.isArray(b)) { if (b.length !== m.c) throw perr(n, 'The array needs ' + m.c + ' values'); return m.d.map(function (r) { var s = 0; for (var k = 0; k < m.c; k++) s += r[k] * b[k]; return s; }); }
        return elementwise(m, b, function (x, y) { return x * y; }, n);
      },
      avg: function (a) { var v = all(a[0]).filter(function (x) { return !isNa(x); }); return v.length ? v.reduce(function (s, x) { return s + x; }, 0) / v.length : NA; },
      max: function (a) { var v = sortNums(all(a[0])); return v.length ? v[v.length - 1] : NA; }, min: function (a) { var v = sortNums(all(a[0])); return v.length ? v[0] : NA; },
      median: function (a) { return median(all(a[0])); }, mode: function (a) { return mode(all(a[0])); },
      sort: function (a, n) {
        var m = a[0], j = colOk(m, num(a[1], 0), n), desc = a[2] === 'desc';
        m.d.sort(function (x, y) { var p = x[j], q = y[j], o = typeof p === 'string' ? (p < q ? -1 : p > q ? 1 : 0) : p - q; return desc ? -o : o; }); return NA;
      },
      transpose: function (a) { return transpose(a[0]); },
      det: function (a, n) { if (!sq(a[0])) throw perr(n, 'det needs a square matrix'); return det(a[0]); },
      inv: function (a, n) { if (!sq(a[0])) throw perr(n, 'inv needs a square matrix'); return inv(a[0]); },
      pinv: function (a) { return pinv(a[0]); }, rank: function (a) { return rank(a[0]); },
      trace: function (a, n) { var m = a[0], s = 0; if (!sq(m)) throw perr(n, 'trace needs a square matrix'); for (var i = 0; i < m.r; i++) s += m.d[i][i]; return s; },
      pow: function (a, n) {
        var m = a[0], p = a[1];
        if (!sq(m)) throw perr(n, 'pow needs a square matrix');
        if (isNa(p) || p < 0 || p % 1) throw perr(n, 'pow needs a whole power of 0 or more');
        var o = ident(m.r), b = cloneM(m);
        while (p > 0) { if (p & 1) o = mmul(o, b); b = mmul(b, b); p = Math.floor(p / 2); }
        return o;
      },
      kron: function (a, n) {
        var x = a[0], y = need(a[1], n), o = mat(x.r * y.r, x.c * y.c, 0);
        for (var i = 0; i < x.r; i++) for (var j = 0; j < x.c; j++) for (var k = 0; k < y.r; k++) for (var l = 0; l < y.c; l++) o.d[i * y.r + k][j * y.c + l] = x.d[i][j] * y.d[k][l];
        return o;
      },
      eigenvalues: function (a, n) { if (!sq(a[0])) throw perr(n, 'eigenvalues needs a square matrix'); return eig(a[0]).values; },
      eigenvectors: function (a, n) { if (!sq(a[0])) throw perr(n, 'eigenvectors needs a square matrix'); return eig(a[0]).vectors; },
      is_square: function (a) { return sq(a[0]); },
      is_identity: function (a) { var m = a[0]; if (!sq(m)) return false; for (var i = 0; i < m.r; i++) for (var j = 0; j < m.c; j++) if (m.d[i][j] !== (i === j ? 1 : 0)) return false; return true; },
      is_binary: function (a) { return all(a[0]).every(function (x) { return x === 0 || x === 1; }); },
      is_zero: function (a) { return all(a[0]).every(function (x) { return x === 0; }); },
      is_symmetric: function (a) { return isSym(a[0]); }, is_antisymmetric: function (a) { return isSym(a[0], true); },
      is_diagonal: function (a) { var m = a[0]; if (!sq(m)) return false; for (var i = 0; i < m.r; i++) for (var j = 0; j < m.c; j++) if (i !== j && m.d[i][j] !== 0) return false; return true; },
      is_antidiagonal: function (a) { var m = a[0]; if (!sq(m)) return false; for (var i = 0; i < m.r; i++) for (var j = 0; j < m.c; j++) if (i + j !== m.r - 1 && m.d[i][j] !== 0) return false; return true; },
      is_triangular: function (a) {
        var m = a[0], up = true, lo = true; if (!sq(m)) return false;
        for (var i = 0; i < m.r; i++) for (var j = 0; j < m.c; j++) { if (j < i && m.d[i][j] !== 0) up = false; if (j > i && m.d[i][j] !== 0) lo = false; }
        return up || lo;
      },
      is_stochastic: function (a) { var m = a[0]; return m.r > 0 && m.d.every(function (r) { return r.every(function (x) { return x >= 0; }) && Math.abs(r.reduce(function (s, x) { return s + x; }, 0) - 1) < 1e-9; }); }
    };
    Object.keys(F).forEach(function (k) {
      B['matrix.' + k] = function (args, named, node) {
        if (k !== 'new') need(args[0], node, 'matrix.' + k);
        var a = args.slice(), names = MARGS[k] || [], off = k === 'new' ? 0 : 1;   // matrix.new has no matrix argument first
        names.forEach(function (nm, i) { if (named && Object.prototype.hasOwnProperty.call(named, nm)) a[i + off] = named[nm]; });
        return F[k](a, node);
      };
    });
  }
  var MARGS = { add_row: ['row', 'array_id'], add_col: ['column', 'array_id'], remove_row: ['row'], remove_col: ['column'], fill: ['value', 'from_row', 'to_row', 'from_column', 'to_column'],
    submatrix: ['from_row', 'to_row', 'from_column', 'to_column'], sort: ['column', 'order'], new: ['rows', 'columns', 'initial_value'] };

  /* ---------- arrays ---------- */
  function installArrays(RT) {
    var B = RT.BUILTIN, perr = RT.perr;
    function arr(a, node, k) { if (!Array.isArray(a)) throw perr(node, 'array.' + k + ' needs an array'); return a; }
    function mean(x) { return x.reduce(function (s, v) { return s + v; }, 0) / x.length; }
    var F = {
      binary_search: function (a, v) {   // a sorted ascending; the index of v, or -1
        var lo = 0, hi = a.length - 1;
        while (lo <= hi) { var mid = (lo + hi) >> 1; if (a[mid] === v) return mid; if (a[mid] < v) lo = mid + 1; else hi = mid - 1; }
        return -1;
      },
      binary_search_leftmost: function (a, v) {   // the first index of v; else the index of the largest value below it (-1 if none)
        var lo = 0, hi = a.length;
        while (lo < hi) { var mid = (lo + hi) >> 1; if (a[mid] < v) lo = mid + 1; else hi = mid; }
        return lo < a.length && a[lo] === v ? lo : lo - 1;
      },
      binary_search_rightmost: function (a, v) {   // the last index of v; else the index of the smallest value above it
        var lo = 0, hi = a.length;
        while (lo < hi) { var mid = (lo + hi) >> 1; if (a[mid] <= v) lo = mid + 1; else hi = mid; }
        return lo > 0 && a[lo - 1] === v ? lo - 1 : lo;
      },
      covariance: function (a, b, biased) {
        if (!Array.isArray(b) || a.length !== b.length || !a.length) return NA;
        var ma = mean(a), mb = mean(b), s = 0;
        for (var i = 0; i < a.length; i++) s += (a[i] - ma) * (b[i] - mb);
        return s / (biased === false ? a.length - 1 : a.length);
      },
      every: function (a) { return a.every(function (x) { return RT.truthy(x); }); },
      some: function (a) { return a.some(function (x) { return RT.truthy(x); }); },
      mode: function (a) { return mode(a); },
      percentile_linear_interpolation: function (a, p) {
        var x = sortNums(a), n = x.length; if (!n || isNa(p)) return NA;
        var pos = Math.max(0, Math.min(1, p / 100)) * (n - 1), i = Math.floor(pos), f = pos - i;
        return i + 1 < n ? x[i] + (x[i + 1] - x[i]) * f : x[i];
      },
      percentile_nearest_rank: function (a, p) { var x = sortNums(a), n = x.length; if (!n || isNa(p)) return NA; return x[Math.max(0, Math.min(n - 1, Math.ceil(p / 100 * n) - 1))]; },
      percentrank: function (a, i, w, node) {
        var k = i < 0 ? a.length + i : i;
        if (isNa(i) || k < 0 || k >= a.length) throw perr(node, 'Index ' + i + ' is outside the array (size ' + a.length + ')');
        if (a.length < 2) return NA;
        var v = a[k], c = 0; for (var j = 0; j < a.length; j++) if (j !== k && a[j] <= v) c++;
        return 100 * c / (a.length - 1);
      },
      sort_indices: function (a, order) {
        var idx = a.map(function (x, i) { return i; });
        idx.sort(function (p, q) { var x = a[p], y = a[q], o = typeof x === 'string' ? (x < y ? -1 : x > y ? 1 : 0) : x - y; return o || p - q; });
        if (order === 'desc') idx.reverse();
        return idx;
      },
      standardize: function (a) {
        var x = a.filter(function (v) { return !isNa(v); }); if (!x.length) return a.map(function () { return NA; });
        var m = mean(x), sd = Math.sqrt(x.reduce(function (s, v) { return s + (v - m) * (v - m); }, 0) / x.length);
        return a.map(function (v) { return sd ? (v - m) / sd : NA; });
      }
    };
    Object.keys(F).forEach(function (k) { B['array.' + k] = function (args, named, node) { return F[k](arr(args[0], node, k), args[1], args[2], node); }; });
    ['line', 'label', 'box', 'table', 'linefill', 'polyline', 'chart.point'].forEach(function (k) {
      B['array.new_' + k.replace('chart.', '')] = function (args) { var a = [], n = num(args[0], 0); for (var i = 0; i < n; i++) a.push(args.length > 1 ? args[1] : NA); return a; };
    });
  }

  /* ---------- drawing setters added in v6 ---------- */
  function installDrawing(RT) {
    var B = RT.BUILTIN, I = RT.internal;
    function pt(o, p, xf, yf) { if (!p || typeof p !== 'object') return; o[xf] = o.xloc === 'bar_time' ? p.time : p.index; o[yf] = p.price; }
    function set(kind, name, fn) { B[kind + '.set_' + name] = function (args) { var o = args[0]; if (I.isObj(o, kind)) fn(o, args); return NA; }; }
    set('box', 'top_left_point', function (o, a) { pt(o, a[1], 'left', 'top'); });
    set('box', 'bottom_right_point', function (o, a) { pt(o, a[1], 'right', 'bottom'); });
    set('box', 'xloc', function (o, a) { o.left = a[1]; o.right = a[2]; o.xloc = a[3]; });
    set('box', 'text_font_family', function (o, a) { o.text_font_family = a[1]; });
    set('box', 'text_formatting', function (o, a) { o.text_formatting = a[1]; });
    set('box', 'text_wrap', function (o, a) { o.text_wrap = a[1]; });
    set('label', 'point', function (o, a) { pt(o, a[1], 'x', 'y'); });
    set('label', 'text_font_family', function (o, a) { o.text_font_family = a[1]; });
    set('label', 'text_formatting', function (o, a) { o.text_formatting = a[1]; });
    set('line', 'first_point', function (o, a) { pt(o, a[1], 'x1', 'y1'); });
    set('line', 'second_point', function (o, a) { pt(o, a[1], 'x2', 'y2'); });
    B['table.cell_set_text_formatting'] = function (args) { var t = args[0], c = I.isObj(t, 'table') && t.cells[args[1] + ',' + args[2]]; if (c) c.text_formatting = args[3]; return NA; };
  }

  /* ---------- logs, runtime.error, math, strings and time ---------- */
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  /* The offset in minutes of a time zone at ms: UTC, GMT±h[:mm], UTC±h, or an IANA name (Asia/Kolkata by default). */
  function zoneOffset(tz, ms) {
    if (tz == null || tz === '' || tz === 'Asia/Kolkata' || tz === 'exchange' || tz === 'syminfo.timezone') return 330;
    var m = /^(?:UTC|GMT)\s*(?:([+-])(\d{1,2})(?::?(\d{2}))?)?$/i.exec(String(tz).trim());
    if (m) return m[1] ? (m[1] === '-' ? -1 : 1) * (+m[2] * 60 + (+m[3] || 0)) : 0;
    try {
      var p = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(ms)), v = {};
      p.forEach(function (x) { v[x.type] = +x.value; });
      return Math.round((Date.UTC(v.year, v.month - 1, v.day, v.hour % 24, v.minute) - Math.floor(ms / 60000) * 60000) / 60000);
    } catch (e) { return 330; }
  }
  function pad(n, w) { var s = String(Math.abs(n)); while (s.length < w) s = '0' + s; return s; }
  /* Pine's format_time patterns (Java style): yyyy yy MMMM MMM MM M dd d EEEE EEE HH H hh h mm m ss s SSS a Z XXX, 'quoted text'. */
  function formatTime(ms, fmt, tz) {
    var off = zoneOffset(tz, ms), d = new Date(ms + off * 60000);
    var f = { yyyy: d.getUTCFullYear(), yy: pad(d.getUTCFullYear() % 100, 2), MMMM: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][d.getUTCMonth()],
      MMM: MON[d.getUTCMonth()], MM: pad(d.getUTCMonth() + 1, 2), M: d.getUTCMonth() + 1, dd: pad(d.getUTCDate(), 2), d: d.getUTCDate(),
      EEEE: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d.getUTCDay()], EEE: DAY[d.getUTCDay()], HH: pad(d.getUTCHours(), 2), H: d.getUTCHours(),
      hh: pad(d.getUTCHours() % 12 || 12, 2), h: d.getUTCHours() % 12 || 12, mm: pad(d.getUTCMinutes(), 2), m: d.getUTCMinutes(), ss: pad(d.getUTCSeconds(), 2), s: d.getUTCSeconds(),
      SSS: pad(d.getUTCMilliseconds(), 3), a: d.getUTCHours() < 12 ? 'AM' : 'PM', Z: (off < 0 ? '-' : '+') + pad(Math.floor(Math.abs(off) / 60), 2) + pad(Math.abs(off) % 60, 2),
      XXX: (off < 0 ? '-' : '+') + pad(Math.floor(Math.abs(off) / 60), 2) + ':' + pad(Math.abs(off) % 60, 2) };
    return String(fmt).replace(/'([^']*)'|yyyy|yy|MMMM|MMM|MM|M|dd|d|EEEE|EEE|HH|H|hh|h|mm|m|ss|s|SSS|a|Z|XXX/g, function (t, q) { return q !== undefined ? q : String(f[t]); });
  }
  function installMisc(RT) {
    var B = RT.BUILTIN, I = RT.internal, perr = RT.perr;
    ['info', 'warning', 'error'].forEach(function (lv) {
      B['log.' + lv] = function (args) {
        var msg = args.length > 1 ? B['str.format'].call(this, args) : I.fmtNum(args[0], undefined, this), b = this.bars[this.bi], L = this.out.logs || (this.out.logs = []);
        L.push({ bi: this.bi, time: b ? b.time * 1000 : NA, level: lv, message: msg });
        if (L.length > 10000) L.splice(0, L.length - 10000);
        return NA;
      };
    });
    B['runtime.error'] = function (args, named, node) { throw perr(node, String(args[0] == null ? 'Runtime error' : args[0])); };
    B['math.cbrt'] = function (args) { return isNa(args[0]) ? NA : Math.cbrt(args[0]); };
    B['str.format_time'] = function (args, named) {
      var a = RT.argmap(args, named, ['time', 'format', 'timezone']);
      return isNa(a.time) ? '' : formatTime(a.time, a.format == null ? "yyyy-MM-dd'T'HH:mm:ssZ" : a.format, a.timezone);
    };
    B['timeframe.from_seconds'] = function (args) {
      var s = args[0]; if (isNa(s) || s <= 0) return '';
      if (s < 60) return Math.round(s) + 'S';
      if (s % 2592000 === 0 && s >= 2592000) return (s / 2592000) + 'M';
      if (s % 604800 === 0) return (s / 604800) + 'W';
      if (s % 86400 === 0) return (s / 86400) + 'D';
      if (s % 60 === 0 && s < 86400) return String(s / 60);
      return Math.round(s) + 'S';
    };
    B['syminfo.prefix'] = function (args) { var t = parseTicker(args[0]).symbol; return t.indexOf(':') > 0 ? t.split(':')[0] : I.SYM.prefix(this.opts); };
    B['syminfo.ticker'] = function (args) { var t = parseTicker(args[0]).symbol; return t.indexOf(':') > 0 ? t.split(':')[1] : t; };
  }

  /* ---------- tickers: a plain "EXCH:SYMBOL", or ={json} when it carries a chart type or session/adjustment settings ---------- */
  function parseTicker(t) {
    t = t == null ? '' : String(t);
    if (t.charAt(0) === '=') { try { var o = JSON.parse(t.slice(1)); if (o && o.symbol != null) return o; } catch (e) { /* not ours */ } }
    return { symbol: t };
  }
  function makeTicker(o) { var keys = Object.keys(o).filter(function (k) { return o[k] != null && o[k] !== ''; }); return keys.length === 1 && keys[0] === 'symbol' ? o.symbol : '=' + JSON.stringify(o); }
  function chartTypes() { try { return typeof self !== 'undefined' && self.CTYPE ? self.CTYPE : require('./charttypes.js'); } catch (e) { return null; } }
  function heikin(bars) {
    var out = [];
    bars.forEach(function (b, i) {
      var c = (b.open + b.high + b.low + b.close) / 4, o = i ? (out[i - 1].open + out[i - 1].close) / 2 : (b.open + b.close) / 2;
      out.push({ time: b.time, open: o, high: Math.max(b.high, o, c), low: Math.min(b.low, o, c), close: c, volume: b.volume });
    });
    return out;
  }
  function atrOf(bars, len) {
    var v = NaN, n = 0, sum = 0;
    for (var i = 0; i < bars.length; i++) {
      var b = bars[i], p = bars[i - 1], tr = p ? Math.max(b.high - b.low, Math.abs(b.high - p.close), Math.abs(b.low - p.close)) : b.high - b.low;
      if (n < len) { n++; sum += tr; v = sum / n; } else v = (v * (len - 1) + tr) / len;
    }
    return v;
  }
  /* The bars of a modified ticker: Heikin Ashi, or Renko / Line break / Kagi / Point & figure through the chart's own transforms. */
  function transformBars(mod, bars) {
    if (!mod.type || !bars || !bars.length) return bars;
    if (mod.type === 'heikinashi') return heikin(bars);
    var CT = chartTypes(); if (!CT) return bars;
    var size = function (style, param) { return /atr/i.test(style || '') ? atrOf(bars, Math.max(1, Math.round(param || 14))) : /percent/i.test(style || '') ? bars[bars.length - 1].close * (param || 1) / 100 : (param > 0 ? param : CT.autoBox(bars)); };
    var src = mod.source === 'hl' ? bars : bars.map(function (b) { return { time: b.time, open: b.close, high: b.close, low: b.close, close: b.close, volume: b.volume }; });
    if (mod.type === 'renko') return CT.transform('renko', mod.source === 'hl' || mod.wicks ? bars : src, size(mod.style, mod.param));
    if (mod.type === 'linebreak') return CT.transform('linebreak', bars, mod.lines || 3);
    if (mod.type === 'kagi') return CT.transform('kagi', bars, mod.reversal > 0 ? mod.reversal : CT.autoBox(bars));
    if (mod.type === 'pointfigure') return CT.transform('pnf', src, size(mod.style, mod.param));
    return bars;
  }
  function installTickers(RT) {
    var B = RT.BUILTIN, I = RT.internal;
    function tk(sym, en) { return parseTicker(sym == null || sym === '' ? I.SYM.tickerid(en.opts) : sym); }
    B['ticker.new'] = function (args, named) { var a = RT.argmap(args, named, ['prefix', 'ticker', 'session', 'adjustment', 'backadjustment', 'settlement_as_close']); return makeTicker({ symbol: a.prefix + ':' + a.ticker, session: a.session, adjustment: a.adjustment, backadjustment: a.backadjustment, settlement_as_close: a.settlement_as_close }); };
    B['ticker.modify'] = function (args, named) { var a = RT.argmap(args, named, ['tickerid', 'session', 'adjustment', 'backadjustment', 'settlement_as_close']), o = tk(a.tickerid, this); ['session', 'adjustment', 'backadjustment', 'settlement_as_close'].forEach(function (k) { if (a[k] != null) o[k] = a[k]; }); return makeTicker(o); };
    B['ticker.standard'] = function (args) { return tk(args[0], this).symbol; };
    B['ticker.inherit'] = function (args) { var o = tk(args[0], this), c = {}; Object.keys(o).forEach(function (k) { c[k] = o[k]; }); c.symbol = tk(args[1], this).symbol; return makeTicker(c); };
    B['ticker.heikinashi'] = function (args) { var o = tk(args[0], this); o.type = 'heikinashi'; return makeTicker(o); };
    B['ticker.renko'] = function (args, named) { var a = RT.argmap(args, named, ['symbol', 'style', 'param', 'request_wicks', 'source']), o = tk(a.symbol, this); o.type = 'renko'; o.style = a.style || 'ATR'; o.param = a.param; o.wicks = !!a.request_wicks; o.source = a.source || 'close'; return makeTicker(o); };
    B['ticker.linebreak'] = function (args, named) { var a = RT.argmap(args, named, ['symbol', 'number_of_lines']), o = tk(a.symbol, this); o.type = 'linebreak'; o.lines = a.number_of_lines || 3; return makeTicker(o); };
    B['ticker.kagi'] = function (args, named) { var a = RT.argmap(args, named, ['symbol', 'reversal']), o = tk(a.symbol, this); o.type = 'kagi'; o.reversal = a.reversal; return makeTicker(o); };
    B['ticker.pointfigure'] = function (args, named) { var a = RT.argmap(args, named, ['symbol', 'source', 'style', 'param', 'reversal']), o = tk(a.symbol, this); o.type = 'pointfigure'; o.source = a.source || 'hl'; o.style = a.style || 'ATR'; o.param = a.param; o.reversal = a.reversal || 3; return makeTicker(o); };
  }

  /* ---------- strategy: trade data, risk rules, quantities ---------- */
  function installStrategy(RT) {
    var B = RT.BUILTIN, V = RT.VARS, I = RT.internal, perr = RT.perr;
    function tradeAt(list, i, node, what) {
      if (isNa(i) || i < 0 || i >= list.length || i % 1) throw perr(node, 'There is no ' + what + ' trade number ' + i + ' (there are ' + list.length + ')');
      return list[i];
    }
    var CT = {   // closed trades, from the engine's trade records
      entry_id: function (t) { return t.id; }, entry_comment: function (t) { return t.entryComment || ''; }, entry_price: function (t) { return t.entryPrice; },
      entry_bar_index: function (t) { return t.entryBar; }, entry_time: function (t) { return t.entryTime * 1000; },
      exit_id: function (t) { return t.exitId || ''; }, exit_comment: function (t) { return t.exitComment || ''; }, exit_price: function (t) { return t.exitPrice; },
      exit_bar_index: function (t) { return t.exitBar; }, exit_time: function (t) { return t.exitTime * 1000; },
      size: function (t) { return t.qty * t.dir; }, profit: function (t) { return t.pnl; }, profit_percent: function (t) { return 100 * t.pnl / (t.entryPrice * t.qty); },
      commission: function (t) { return t.commission || 0; }, max_runup: function (t) { return t.runup || 0; }, max_drawdown: function (t) { return t.drawdown || 0; },
      max_runup_percent: function (t) { return 100 * (t.runup || 0) / (t.entryPrice * t.qty); }, max_drawdown_percent: function (t) { return 100 * (t.drawdown || 0) / (t.entryPrice * t.qty); }
    };
    Object.keys(CT).forEach(function (k) { B['strategy.closedtrades.' + k] = function (args, named, node) { return CT[k](tradeAt(I.stratOf(this).trades, args[0], node, 'closed')); }; });
    function openOf(en, e) {
      var px = en.bars[en.bi].close, hi = e.hi == null ? px : Math.max(e.hi, px), lo = e.lo == null ? px : Math.min(e.lo, px);
      return { pnl: (px - e.price) * e.qty * e.dir, runup: Math.max(0, (e.dir > 0 ? hi - e.price : e.price - lo) * e.qty), dd: Math.max(0, (e.dir > 0 ? e.price - lo : hi - e.price) * e.qty) };
    }
    var OT = {
      entry_id: function (e) { return e.id; }, entry_comment: function (e) { return e.comment || ''; }, entry_price: function (e) { return e.price; }, entry_bar_index: function (e) { return e.bar; },
      entry_time: function (e) { return e.time * 1000; }, size: function (e) { return e.qty * e.dir; }, commission: function (e) { return e.comm || 0; },
      profit: function (e, en) { return openOf(en, e).pnl; }, profit_percent: function (e, en) { return 100 * openOf(en, e).pnl / (e.price * e.qty); },
      max_runup: function (e, en) { return openOf(en, e).runup; }, max_drawdown: function (e, en) { return openOf(en, e).dd; },
      max_runup_percent: function (e, en) { return 100 * openOf(en, e).runup / (e.price * e.qty); }, max_drawdown_percent: function (e, en) { return 100 * openOf(en, e).dd / (e.price * e.qty); }
    };
    Object.keys(OT).forEach(function (k) { B['strategy.opentrades.' + k] = function (args, named, node) { return OT[k](tradeAt(I.stratOf(this).entries, args[0], node, 'open'), this); }; });
    B['strategy.default_entry_qty'] = function (args) { var st = I.stratOf(this), c = st.cfg, px = num(args[0], this.bars[this.bi].close), cash = c.qtyType === 'percent_of_equity' ? (c.capital + st.net) * c.qtyValue / 100 : c.qtyType === 'cash' ? c.qtyValue : null; return cash == null ? c.qtyValue : (Math.floor(cash / px) || +(cash / px).toFixed(4)); };
    B['strategy.convert_to_account'] = function (args) { return args[0]; };   // one currency (INR): nothing to convert
    B['strategy.convert_to_symbol'] = function (args) { return args[0]; };
    function risk(en) { var st = I.stratOf(en); return st.risk || (st.risk = {}); }
    B['strategy.risk.allow_entry_in'] = function (args) { risk(this).allow = args[0] || 'all'; return NA; };
    B['strategy.risk.max_position_size'] = function (args) { risk(this).maxPos = num(args[0], null); return NA; };
    B['strategy.risk.max_intraday_loss'] = function (args, named) { var a = RT.argmap(args, named, ['value', 'type', 'alert_message']), r = risk(this); r.dayLoss = num(a.value, null); r.dayLossType = a.type || 'cash'; return NA; };
    B['strategy.risk.max_drawdown'] = function (args, named) { var a = RT.argmap(args, named, ['value', 'type', 'alert_message']), r = risk(this); r.maxDD = num(a.value, null); r.maxDDType = a.type || 'cash'; return NA; };
    B['strategy.risk.max_intraday_filled_orders'] = function (args) { risk(this).maxFills = num(args[0], null); return NA; };
    B['strategy.risk.max_cons_loss_days'] = function (args) { risk(this).consLoss = num(args[0], null); return NA; };
    /* statistics */
    function st(en) { return I.stratOf(en); }
    function trs(en, f) { return st(en).trades.filter(f || function () { return true; }); }
    function avg(list, f) { return list.length ? list.reduce(function (s, t) { return s + f(t); }, 0) / list.length : NA; }
    var SV = {
      avg_trade: function (en) { return avg(trs(en), function (t) { return t.pnl; }); },
      avg_trade_percent: function (en) { return avg(trs(en), CT.profit_percent); },
      avg_winning_trade: function (en) { return avg(trs(en, function (t) { return t.pnl > 0; }), function (t) { return t.pnl; }); },
      avg_winning_trade_percent: function (en) { return avg(trs(en, function (t) { return t.pnl > 0; }), CT.profit_percent); },
      avg_losing_trade: function (en) { return avg(trs(en, function (t) { return t.pnl < 0; }), function (t) { return -t.pnl; }); },
      avg_losing_trade_percent: function (en) { return avg(trs(en, function (t) { return t.pnl < 0; }), function (t) { return -CT.profit_percent(t); }); },
      grossprofit_percent: function (en) { return 100 * st(en).grossP / st(en).cfg.capital; }, grossloss_percent: function (en) { return 100 * st(en).grossL / st(en).cfg.capital; },
      netprofit_percent: function (en) { return 100 * st(en).net / st(en).cfg.capital; },
      openprofit_percent: function (en) { var s = st(en), v = 0; s.entries.forEach(function (e) { v += e.price * e.qty; }); return v ? 100 * I.openPnl(s, en.bars[en.bi].close) / v : 0; },
      max_drawdown_percent: function (en) { return st(en).maxDDpct || 0; }, max_runup: function (en) { return st(en).maxRU || 0; }, max_runup_percent: function (en) { return st(en).maxRUpct || 0; },
      max_contracts_held_all: function (en) { return (st(en).held || {}).all || 0; }, max_contracts_held_long: function (en) { return (st(en).held || {}).long || 0; },
      max_contracts_held_short: function (en) { return (st(en).held || {}).short || 0; },
      margin_liquidation_price: function () { return NA; }, account_currency: function () { return 'INR'; },
      'opentrades.capital_held': function (en) { var v = 0; st(en).entries.forEach(function (e) { v += e.price * e.qty; }); return v; }
    };
    Object.keys(SV).forEach(function (k) { V['strategy.' + k] = function () { return SV[k](this); }; });
  }

  /* ---------- ta extras ---------- */
  function installTa(RT) {
    var B = RT.BUILTIN, V = RT.VARS, I = RT.internal;
    function stateful(en, node, ctx, step) {   // the same base/current scheme as pineta.js, so a live tick never counts twice
      var s = en.state(node, ctx);
      if (s.bi !== en.bi) { s.base = s.cur === undefined ? {} : s.cur; s.bi = en.bi; }
      var r = step(s.base); s.cur = r[0]; return r[1];
    }
    function win(s, x, len) { var w = (s.w || []).slice(); w.push(x); if (w.length > len) w.splice(0, w.length - len); return w; }
    function def(name, params, fn) { B['ta.' + name] = function (args, named, node, ctx) { var a = RT.argmap(args, named, params), en = this; return stateful(en, node, ctx, function (s) { return fn(s, a, en); }); }; }
    function full(w, len) { return w.length === len && !w.some(isNa); }
    def('cmo', ['source', 'length'], function (s, a) {
      var ch = isNa(s.prev) ? NA : a.source - s.prev, w = win({ w: s.w }, ch, a.length);
      if (!full(w, a.length)) return [{ prev: a.source, w: w }, NA];
      var up = 0, dn = 0; w.forEach(function (c) { if (c > 0) up += c; else dn -= c; });
      return [{ prev: a.source, w: w }, up + dn === 0 ? 0 : 100 * (up - dn) / (up + dn)];
    });
    def('cog', ['source', 'length'], function (s, a) {
      var w = win(s, a.source, a.length); if (!full(w, a.length)) return [{ w: w }, NA];
      var n = 0, d = 0; for (var i = 0; i < a.length; i++) { var x = w[w.length - 1 - i]; n += x * (i + 1); d += x; }
      return [{ w: w }, d === 0 ? NA : -n / d];
    });
    def('max', ['source'], function (s, a) { var m = isNa(a.source) ? s.m : isNa(s.m) || s.m === undefined ? a.source : Math.max(s.m, a.source); return [{ m: m }, m === undefined ? NA : m]; });
    def('min', ['source'], function (s, a) { var m = isNa(a.source) ? s.m : isNa(s.m) || s.m === undefined ? a.source : Math.min(s.m, a.source); return [{ m: m }, m === undefined ? NA : m]; });
    def('mode', ['source', 'length'], function (s, a) { var w = win(s, a.source, a.length); return [{ w: w }, w.length === a.length ? mode(w) : NA]; });
    def('range', ['source', 'length'], function (s, a) { var w = win(s, a.source, a.length); if (!full(w, a.length)) return [{ w: w }, NA]; return [{ w: w }, Math.max.apply(null, w) - Math.min.apply(null, w)]; });
    def('percentile_nearest_rank', ['source', 'length', 'percentage'], function (s, a) {
      var w = win(s, a.source, a.length); if (!full(w, a.length)) return [{ w: w }, NA];
      var x = sortNums(w); return [{ w: w }, x[Math.max(0, Math.min(x.length - 1, Math.ceil(a.percentage / 100 * x.length) - 1))]];
    });
    def('percentile_linear_interpolation', ['source', 'length', 'percentage'], function (s, a) {
      var w = win(s, a.source, a.length); if (!full(w, a.length)) return [{ w: w }, NA];
      var x = sortNums(w), pos = Math.max(0, Math.min(1, a.percentage / 100)) * (x.length - 1), i = Math.floor(pos);
      return [{ w: w }, i + 1 < x.length ? x[i] + (x[i + 1] - x[i]) * (pos - i) : x[i]];
    });
    var EMA = RT.TA && RT.TA.ema;
    def('tsi', ['source', 'short_length', 'long_length'], function (s, a) {
      var pc = isNa(s.prev) || s.prev === undefined ? NA : a.source - s.prev;
      var e1 = EMA(s.e1 || {}, pc, a.long_length), e2 = EMA(s.e2 || {}, e1[1], a.short_length), f1 = EMA(s.f1 || {}, isNa(pc) ? NA : Math.abs(pc), a.long_length), f2 = EMA(s.f2 || {}, f1[1], a.short_length);
      return [{ prev: a.source, e1: e1[0], e2: e2[0], f1: f1[0], f2: f2[0] }, isNa(e2[1]) || isNa(f2[1]) || f2[1] === 0 ? NA : e2[1] / f2[1]];
    });
    /* Pivot point levels from the last finished period (each anchor starts a new one):
       [P, R1, S1, R2, S2, R3, S3, R4, S4, R5, S5], na where a type has no such level. */
    function levels(type, H, L, C, O) {
      var P = (H + L + C) / 3, R = H - L, x = function (a) { while (a.length < 11) a.push(NA); return a; };
      switch (String(type)) {
        case 'Fibonacci': return x([P, P + 0.382 * R, P - 0.382 * R, P + 0.618 * R, P - 0.618 * R, P + R, P - R]);
        case 'Woodie': var W = (H + L + 2 * C) / 4; return x([W, 2 * W - L, 2 * W - H, W + R, W - R, H + 2 * (W - L), L - 2 * (H - W), H + 2 * (W - L) + R, L - 2 * (H - W) - R]);
        case 'Classic': return x([P, 2 * P - L, 2 * P - H, P + R, P - R, P + 2 * R, P - 2 * R, P + 3 * R, P - 3 * R]);
        case 'DM': var X = C > O ? 2 * H + L + C : C < O ? H + 2 * L + C : H + L + 2 * C; return x([X / 4, X / 2 - L, X / 2 - H]);
        case 'Camarilla': var R5 = L ? (H / L) * C : NA; return x([P, C + R * 1.1 / 12, C - R * 1.1 / 12, C + R * 1.1 / 6, C - R * 1.1 / 6, C + R * 1.1 / 4, C - R * 1.1 / 4, C + R * 1.1 / 2, C - R * 1.1 / 2, R5, C - (R5 - C)]);
        default: return x([P, 2 * P - L, 2 * P - H, P + R, P - R, 2 * P + (H - 2 * L), 2 * P - (2 * H - L), 3 * P + (H - 3 * L), 3 * P - (3 * H - L), 4 * P + (H - 4 * L), 4 * P - (4 * H - L)]);
      }
    }
    def('pivot_point_levels', ['type', 'anchor', 'developing'], function (s, a, en) {
      var b = en.bars[en.bi], n = { o: s.o, h: s.h, l: s.l, c: s.c, lv: s.lv };
      if (RT.truthy(a.anchor) && s.h !== undefined) { n.lv = levels(a.type, s.h, s.l, s.c, s.o); n.o = undefined; }
      if (n.o === undefined || (RT.truthy(a.anchor) && s.h !== undefined)) { n.o = b.open; n.h = b.high; n.l = b.low; }
      else { n.h = Math.max(n.h, b.high); n.l = Math.min(n.l, b.low); }
      n.c = b.close;
      if (a.developing) return [n, levels(a.type, n.h, n.l, n.c, n.o)];
      return [n, n.lv ? n.lv.slice() : levels('none', NA, NA, NA, NA).map(function () { return NA; })];
    });
    /* cumulative volume series, worked out once per bar and kept */
    function cum(name, f) {
      V['ta.' + name] = function (back) {
        var en = this, i0 = en.bi - (back || 0), c = (en.cache = en.cache || {})[name] || (en.cache[name] = []);
        if (i0 < 0) return NA;
        for (var i = 0; i <= i0; i++) if (c[i] === undefined) c[i] = f(en.bars[i], en.bars[i - 1], i ? c[i - 1] : undefined);
        return c[i0];
      };
    }
    cum('accdist', function (b, p, prev) { var mfm = b.high === b.low ? 0 : ((b.close - b.low) - (b.high - b.close)) / (b.high - b.low); return (prev || 0) + mfm * (b.volume || 0); });
    cum('pvt', function (b, p, prev) { return (prev || 0) + (p && p.close ? (b.close - p.close) / p.close * (b.volume || 0) : 0); });
    cum('nvi', function (b, p, prev) { var v = prev === undefined ? 1 : prev; return p && (b.volume || 0) < (p.volume || 0) && p.close ? v + (b.close - p.close) / p.close * v : v; });
    cum('pvi', function (b, p, prev) { var v = prev === undefined ? 1 : prev; return p && (b.volume || 0) > (p.volume || 0) && p.close ? v + (b.close - p.close) / p.close * v : v; });
    cum('wad', function (b, p, prev) { if (!p) return 0; var d = b.close > p.close ? b.close - Math.min(b.low, p.close) : b.close < p.close ? b.close - Math.max(b.high, p.close) : 0; return prev + d; });
    V['ta.iii'] = function (back) { var b = this.bars[this.bi - (back || 0)]; return !b || b.high === b.low || !b.volume ? NA : (2 * b.close - b.high - b.low) / ((b.high - b.low) * b.volume); };
    V['ta.wvad'] = function (back) { var b = this.bars[this.bi - (back || 0)]; return !b || b.high === b.low ? NA : (b.close - b.open) / (b.high - b.low) * (b.volume || 0); };
  }

  /* ---------- the variables and constants v6 lists that the core engine does not ---------- */
  function installVars(RT) {
    var V = RT.VARS, C = RT.CONST, I = RT.internal;
    function o(en) { return en.opts || {}; }
    var CH = o;
    V['chart.bg_color'] = function () { return CH(this).chartBg || '#131722'; };
    V['chart.fg_color'] = function () { return CH(this).chartFg || '#D1D4DC'; };
    ['heikinashi', 'kagi', 'linebreak', 'pnf', 'range', 'renko'].forEach(function (k) { V['chart.is_' + k] = function () { var t = CH(this).chartType || 'candles'; return t === k || (k === 'heikinashi' && t === 'ha'); }; });
    V['chart.is_standard'] = function () { var t = CH(this).chartType || 'candles'; return ['heikinashi', 'ha', 'kagi', 'linebreak', 'pnf', 'range', 'renko'].indexOf(t) < 0; };
    V['chart.left_visible_bar_time'] = function () { var v = CH(this).visibleFrom; return v != null ? v : this.bars.length ? this.bars[0].time * 1000 : NA; };
    V['chart.right_visible_bar_time'] = function () { var v = CH(this).visibleTo; return v != null ? v : this.bars.length ? this.bars[this.bars.length - 1].time * 1000 : NA; };
    V.time_tradingday = function (back) { var b = this.bars[this.bi - (back || 0)]; return b ? I.dayIdx(b.time * 1000) * 86400000 - I.IST : NA; };
    /* symbol facts: what Angel One gives; company fundamentals are not available, so they are na */
    var mt = function (en) { return o(en).mintick || 0.05; }, scale = function (en) { var m = mt(en), p = 1; while (Math.abs(Math.round(m * p) - m * p) > 1e-9 && p < 1e8) p *= 10; return p; };
    V['syminfo.pricescale'] = function () { return scale(this); };
    V['syminfo.minmove'] = function () { return Math.round(mt(this) * scale(this)); };
    V['syminfo.mincontract'] = function () { return 1; };
    V['syminfo.country'] = function () { return 'IN'; };
    V['syminfo.main_tickerid'] = function () { return I.SYM.tickerid(o(this)); };
    V['syminfo.current_contract'] = function () { return o(this).currentContract || ''; };
    V['syminfo.expiration_date'] = function () { return o(this).expiry != null ? o(this).expiry : NA; };
    V['syminfo.sector'] = V['syminfo.industry'] = function () { return o(this).sector || ''; };
    ['employees', 'shareholders', 'shares_outstanding_float', 'shares_outstanding_total', 'recommendations_buy', 'recommendations_buy_strong', 'recommendations_date', 'recommendations_hold',
      'recommendations_sell', 'recommendations_sell_strong', 'recommendations_total', 'target_price_average', 'target_price_date', 'target_price_estimates', 'target_price_high', 'target_price_low',
      'target_price_median'].forEach(function (k) { V['syminfo.' + k] = function () { return NA; }; });
    ['future_amount', 'future_ex_date', 'future_pay_date'].forEach(function (k) { V['dividends.' + k] = function () { return NA; }; });
    ['future_eps', 'future_period_end_time', 'future_revenue', 'future_time'].forEach(function (k) { V['earnings.' + k] = function () { return NA; }; });
    Object.assign(C, {
      'adjustment.none': 'none', 'adjustment.dividends': 'dividends', 'adjustment.splits': 'splits',
      'backadjustment.inherit': 'inherit', 'backadjustment.on': 'on', 'backadjustment.off': 'off',
      'settlement_as_close.inherit': 'inherit', 'settlement_as_close.on': 'on', 'settlement_as_close.off': 'off',
      'session.regular': 'regular', 'session.extended': 'extended', 'display.pine_screener': 'pine_screener',
      'dividends.gross': 'gross', 'dividends.net': 'net', 'earnings.actual': 'actual', 'earnings.estimate': 'estimate', 'earnings.standardized': 'standardized',
      'splits.denominator': 'denominator', 'splits.numerator': 'numerator', 'scale.left': 'left', 'scale.right': 'right', 'scale.none': 'none',
      'text.format_bold': 'bold', 'text.format_italic': 'italic', 'text.format_none': 'none',
      'plot.linestyle_solid': 'solid', 'plot.linestyle_dashed': 'dashed', 'plot.linestyle_dotted': 'dotted', 'currency.NONE': 'NONE'
    });
    ['AED', 'ARS', 'AUD', 'BDT', 'BHD', 'BRL', 'BTC', 'CAD', 'CHF', 'CLP', 'CNY', 'COP', 'CZK', 'DKK', 'EGP', 'ETH', 'EUR', 'GBP', 'HKD', 'HUF', 'IDR', 'ILS', 'ISK', 'JPY', 'KES', 'KRW', 'KWD', 'LKR',
      'MAR', 'MXN', 'MYR', 'NGN', 'NOK', 'NZD', 'PEN', 'PHP', 'PKR', 'PLN', 'QAR', 'RON', 'RSD', 'RUB', 'SAR', 'SEK', 'SGD', 'THB', 'TND', 'TRY', 'TWD', 'USDT', 'VES', 'VND', 'ZAR'].forEach(function (k) { C['currency.' + k] = k; });
  }

  /* ---------- data requests that need data Angel One does not provide: they return na, with a note to the script's log ---------- */
  function installRequests(RT) {
    var B = RT.BUILTIN;
    function noData(en, fn, why) {
      var w = en.out.warnings || (en.out.warnings = []), msg = fn + ' returns na in ChartDesk: ' + why;
      if (w.indexOf(msg) < 0) w.push(msg);
    }
    var WHY = { financial: 'Angel One provides no company financials', economic: 'Angel One provides no economic data', dividends: 'Angel One provides no dividend data',
      earnings: 'Angel One provides no earnings data', splits: 'Angel One provides no split data', quandl: 'Nasdaq Data Link is not connected', seed: 'TradingView seed repositories are not available',
      footprint: 'footprint requests need TradingView volume footprints' };
    Object.keys(WHY).forEach(function (k) {
      B['request.' + k] = function (args, named, node) {
        noData(this, 'request.' + k, WHY[k]);
        var ex = named && named.expression ? named.expression : (k === 'seed' || k === 'quandl') ? args[2] : null;
        return Array.isArray(ex) ? ex.map(function () { return NA; }) : NA;
      };
    });
    B['request.currency_rate'] = function (args) {
      var from = String(args[0] || ''), to = String(args[1] || '');
      if (!from || !to || from === to || from === 'NONE' || to === 'NONE') return 1;
      noData(this, 'request.currency_rate', 'only INR prices are available, so ' + from + '→' + to + ' has no rate');
      return NA;
    };
  }

  function install(RT) {
    installStrategy(RT);
    installTa(RT);
    installVars(RT);
    installRequests(RT);
    installMatrix(RT);
    installArrays(RT);
    installDrawing(RT);
    installMisc(RT);
    installTickers(RT);
    if (RT.installMore) RT.installMore.forEach(function (f) { f(RT); });
  }
  /* A script with overlay=false draws in its own lower pane. There, its labels, shape markers and line segments are drawn
     as markers on the pane's first series and as short line series, since the price chart has no room for them.
     Returns { markers: [{ bi, position, color, shape, text }] sorted by bar, lines: [{ pts: [{ time, value }], color, width, dash }] }. */
  function lowerPane(out, bars) {
    var res = { markers: [], lines: [] };
    if (!out || !out.decl || out.decl.overlay || !bars || !bars.length) return res;
    var n = bars.length, shapeOf = { triangleup: 'arrowUp', arrowup: 'arrowUp', labelup: 'arrowUp', triangledown: 'arrowDown', arrowdown: 'arrowDown', labeldown: 'arrowDown', square: 'square', diamond: 'square', flag: 'square' };
    var at = function (x) { var i = Math.round(x); return i >= 0 && i < n ? i : -1; };
    (out.shapes || []).forEach(function (sh) {
      if (sh.forceOverlay) return;   // force_overlay: drawn on the price chart instead
      var below = sh.location === 'belowbar' || sh.location === 'bottom', ch = sh.kind === 'char';
      (sh.points || []).forEach(function (pt) {
        var i = pt.bi + (sh.offset || 0);
        if (i >= 0 && i < n) res.markers.push({ bi: i, position: below ? 'belowBar' : 'aboveBar', color: pt.color || '#2962FF', shape: ch ? 'circle' : shapeOf[sh.style] || 'circle',
          text: (ch ? sh.char + (pt.text ? ' ' : '') : '') + (pt.text || '') });
      });
    });
    ((out.draw && out.draw.label) || []).forEach(function (o) {
      var i = at(o.x);
      if (o.del || o.forceOverlay || i < 0) return;
      var up = o.style === 'label_up', dn = o.style === 'label_down';
      res.markers.push({ bi: i, position: o.yloc === 'belowbar' || up ? 'belowBar' : 'aboveBar', color: o.color || '#2962FF',
        shape: up ? 'arrowUp' : dn ? 'arrowDown' : 'circle', text: o.text || '' });
    });
    ((out.draw && out.draw.line) || []).forEach(function (o) {
      var i1 = at(o.x1), i2 = at(o.x2);
      if (o.del || o.forceOverlay || i1 < 0 || i2 < 0 || i1 >= i2 || !(o.y1 === o.y1) || !(o.y2 === o.y2)) return;
      res.lines.push({ pts: [{ time: bars[i1].time, value: o.y1 }, { time: bars[i2].time, value: o.y2 }], color: o.color || '#2962FF', width: o.width || 1, dash: o.style || 'solid' });
    });
    res.markers.sort(function (a, b) { return a.bi - b.bi; });
    return res;
  }
  /* The Strategy Tester's figures, as TradingView's Performance summary and List of trades, from a strategy's closed
     trades, its equity per bar and the chart's bars (for buy and hold). */
  function strategyReport(sr, bars) {
    var cap = (sr.cfg && sr.cfg.capital) || 0, trades = sr.trades || [];
    function side(list) {
      var w = list.filter(function (t) { return t.pnl > 0; }), l = list.filter(function (t) { return t.pnl < 0; });
      var sum = function (a, f) { return a.reduce(function (x, t) { return x + f(t); }, 0); }, bars = function (t) { return t.exitBar - t.entryBar; };
      var gp = sum(w, function (t) { return t.pnl; }), gl = -sum(l, function (t) { return t.pnl; }), net = sum(list, function (t) { return t.pnl; });
      var streak = function (good) { var best = 0, run = 0; list.forEach(function (t) { if (good ? t.pnl > 0 : t.pnl < 0) { run++; best = Math.max(best, run); } else run = 0; }); return best; };
      var avg = function (a, f) { return a.length ? sum(a, f) / a.length : 0; };
      return {
        net: net, netPct: cap ? net / cap * 100 : 0, grossProfit: gp, grossLoss: gl, commission: sum(list, function (t) { return t.commission || 0; }),
        trades: list.length, wins: w.length, losses: l.length, even: list.length - w.length - l.length, winRate: list.length ? w.length / list.length * 100 : 0,
        avgTrade: avg(list, function (t) { return t.pnl; }), avgWin: avg(w, function (t) { return t.pnl; }), avgLoss: avg(l, function (t) { return t.pnl; }),
        largestWin: w.length ? Math.max.apply(null, w.map(function (t) { return t.pnl; })) : 0, largestLoss: l.length ? Math.min.apply(null, l.map(function (t) { return t.pnl; })) : 0,
        profitFactor: gl > 0 ? gp / gl : null, ratio: l.length && w.length ? avg(w, function (t) { return t.pnl; }) / -avg(l, function (t) { return t.pnl; }) : null,
        avgBars: avg(list, bars), avgBarsWin: avg(w, bars), avgBarsLoss: avg(l, bars), maxWinStreak: streak(true), maxLossStreak: streak(false)
      };
    }
    var eq = (sr.equity || []).map(function (v) { return v == null ? null : +v; }), peak = null, trough = null, maxDD = 0, ddPct = 0, maxRU = 0, dd = [];
    eq.forEach(function (v) {
      if (v == null) { dd.push(null); return; }
      if (peak == null || v > peak) peak = v;
      if (trough == null || v < trough) trough = v;
      var d = peak - v; dd.push(d);
      if (d > maxDD) { maxDD = d; ddPct = peak ? d / peak * 100 : 0; }
      maxRU = Math.max(maxRU, v - trough);
    });
    var cum = 0, list = trades.map(function (t, i) {
      cum += t.pnl;
      return Object.assign({}, t, { n: i + 1, cum: cum, bars: t.exitBar - t.entryBar, pnlPct: t.entryPrice && t.qty ? t.pnl / (t.entryPrice * t.qty) * 100 : 0 });
    });
    var b0 = bars && bars.length ? bars[0].close : 0, b1 = bars && bars.length ? bars[bars.length - 1].close : 0;
    return { all: side(trades), long: side(trades.filter(function (t) { return t.dir > 0; })), short: side(trades.filter(function (t) { return t.dir < 0; })),
      maxDrawdown: maxDD, maxDrawdownPct: ddPct, maxRunup: maxRU, buyHoldPct: b0 ? (b1 - b0) / b0 * 100 : 0, drawdown: dd, list: list, capital: cap };
  }
  return { strategyReport: strategyReport, lowerPane: lowerPane, install: install, isMatrix: isM, cloneMatrix: cloneM, mode: mode, median: median, sortNums: sortNums, num: num, parseTicker: parseTicker, transformBars: transformBars, formatTime: formatTime };
}));
