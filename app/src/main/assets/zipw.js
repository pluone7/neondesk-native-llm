/* ChartDesk ZIP writer: several text files in one .zip (the option recorder's "Export all"). Entries are deflated with the
   browser's CompressionStream when it has one, otherwise stored. Plain ZIP (no ZIP64): fine up to 4 GB, far above a phone's
   recordings. b64Chunks cuts the file into base64 pieces that each decode on their own, for the native save path. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ZIPW = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var TABLE = (function () {
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
  }());
  function crc32(u8) {
    var c = 0xFFFFFFFF;
    for (var i = 0; i < u8.length; i++) c = TABLE[(c ^ u8[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  function canDeflate() { return typeof CompressionStream === 'function'; }
  function deflateRaw(u8) {
    var cs = new CompressionStream('deflate-raw'), w = cs.writable.getWriter();
    w.write(u8); w.close();
    return new Response(cs.readable).arrayBuffer().then(function (b) { return new Uint8Array(b); });
  }
  function dosTime(ms) {   // the local (IST) time of the export, in DOS date and time fields
    var d = new Date(ms + 19800000), y = Math.max(1980, d.getUTCFullYear());
    return { time: (d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | (d.getUTCSeconds() >> 1), date: ((y - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate() };
  }
  /* files: [{ name, text }] or [{ name, data: Uint8Array }]. Resolves to the .zip bytes. opts.deflate: false to store. */
  function make(files, opts) {
    var o = opts || {}, deflate = o.deflate !== false && canDeflate(), enc = new TextEncoder(), dt = dosTime(o.now || Date.now());
    var prepared = [];
    var chain = Promise.resolve();
    files.forEach(function (f) {
      chain = chain.then(function () {
        var raw = f.data || enc.encode(f.text || ''), crc = crc32(raw);
        var p = deflate && raw.length ? deflateRaw(raw) : Promise.resolve(raw);
        return p.then(function (body) {
          var useDeflate = deflate && raw.length > 0 && body.length < raw.length;
          prepared.push({ name: enc.encode(f.name), crc: crc, size: raw.length, body: useDeflate ? body : raw, method: useDeflate ? 8 : 0 });
          if (o.onProgress) o.onProgress(prepared.length, files.length);
        });
      });
    });
    return chain.then(function () {
      var total = 22, i;
      prepared.forEach(function (e) { total += 30 + e.name.length + e.body.length + 46 + e.name.length; });
      var out = new Uint8Array(total), dv = new DataView(out.buffer), pos = 0, central = [];
      prepared.forEach(function (e) {
        e.offset = pos;
        dv.setUint32(pos, 0x04034b50, true); dv.setUint16(pos + 4, 20, true); dv.setUint16(pos + 6, 0x0800, true);   // UTF-8 names
        dv.setUint16(pos + 8, e.method, true); dv.setUint16(pos + 10, dt.time, true); dv.setUint16(pos + 12, dt.date, true);
        dv.setUint32(pos + 14, e.crc, true); dv.setUint32(pos + 18, e.body.length, true); dv.setUint32(pos + 22, e.size, true);
        dv.setUint16(pos + 26, e.name.length, true); dv.setUint16(pos + 28, 0, true);
        out.set(e.name, pos + 30); pos += 30 + e.name.length;
        out.set(e.body, pos); pos += e.body.length;
      });
      var cdStart = pos;
      prepared.forEach(function (e) {
        dv.setUint32(pos, 0x02014b50, true); dv.setUint16(pos + 4, 20, true); dv.setUint16(pos + 6, 20, true); dv.setUint16(pos + 8, 0x0800, true);
        dv.setUint16(pos + 10, e.method, true); dv.setUint16(pos + 12, dt.time, true); dv.setUint16(pos + 14, dt.date, true);
        dv.setUint32(pos + 16, e.crc, true); dv.setUint32(pos + 20, e.body.length, true); dv.setUint32(pos + 24, e.size, true);
        dv.setUint16(pos + 28, e.name.length, true);   // extra, comment, disk, attributes: 0
        dv.setUint32(pos + 42, e.offset, true);
        out.set(e.name, pos + 46); pos += 46 + e.name.length;
      });
      i = pos;
      dv.setUint32(i, 0x06054b50, true); dv.setUint16(i + 8, prepared.length, true); dv.setUint16(i + 10, prepared.length, true);
      dv.setUint32(i + 12, pos - cdStart, true); dv.setUint32(i + 16, cdStart, true);
      return out;
    });
  }
  function b64Chunks(u8, size) {   // size: a multiple of 4 characters (3 bytes each 4)
    var per = Math.max(3, Math.floor((size || 60000) / 4) * 3), out = [];
    for (var i = 0; i < u8.length; i += per) {
      var s = '', end = Math.min(u8.length, i + per);
      for (var j = i; j < end; j += 8192) s += String.fromCharCode.apply(null, u8.subarray(j, Math.min(end, j + 8192)));
      out.push(btoa(s));
    }
    return out;
  }
  return { crc32: crc32, make: make, b64Chunks: b64Chunks, canDeflate: canDeflate };
}));
