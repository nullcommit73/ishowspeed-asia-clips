/* IAC zip: store-only ZIP writer (no compression, no dependencies). ES5. */
(function (root) {
  'use strict';

  var table = (function () {
    var t = [], c, n, k;
    for (n = 0; n < 256; n++) {
      c = n;
      for (k = 0; k < 8; k++) { c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); }
      t[n] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    var c = 0xFFFFFFFF, i;
    for (i = 0; i < bytes.length; i++) { c = table[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8); }
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  function utf8(str) {
    var s = unescape(encodeURIComponent(str)), a = new Uint8Array(s.length), i;
    for (i = 0; i < s.length; i++) { a[i] = s.charCodeAt(i); }
    return a;
  }

  /* files: [{ name: 'dir/file.ext', data: Uint8Array }] -> Uint8Array */
  function build(files) {
    var now = new Date();
    var dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    var dosDate = ((Math.max(1980, now.getFullYear()) - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    var prepared = [], total = 0, i, f, nameB, size;

    for (i = 0; i < files.length; i++) {
      f = files[i];
      nameB = utf8(f.name);
      size = f.data.length;
      prepared.push({ name: nameB, data: f.data, crc: crc32(f.data), size: size, offset: 0 });
    }
    var cenSize = 0;
    for (i = 0; i < prepared.length; i++) {
      total += 30 + prepared[i].name.length + prepared[i].size;
      cenSize += 46 + prepared[i].name.length;
    }
    var out = new Uint8Array(total + cenSize + 22);
    var dv = new DataView(out.buffer);
    var pos = 0, p;

    for (i = 0; i < prepared.length; i++) {
      p = prepared[i];
      p.offset = pos;
      dv.setUint32(pos, 0x04034b50, true);
      dv.setUint16(pos + 4, 20, true);
      dv.setUint16(pos + 6, 0x0800, true);
      dv.setUint16(pos + 8, 0, true);
      dv.setUint16(pos + 10, dosTime, true);
      dv.setUint16(pos + 12, dosDate, true);
      dv.setUint32(pos + 14, p.crc, true);
      dv.setUint32(pos + 18, p.size, true);
      dv.setUint32(pos + 22, p.size, true);
      dv.setUint16(pos + 26, p.name.length, true);
      dv.setUint16(pos + 28, 0, true);
      out.set(p.name, pos + 30);
      out.set(p.data, pos + 30 + p.name.length);
      pos += 30 + p.name.length + p.size;
    }
    var cenStart = pos;
    for (i = 0; i < prepared.length; i++) {
      p = prepared[i];
      dv.setUint32(pos, 0x02014b50, true);
      dv.setUint16(pos + 4, 20, true);
      dv.setUint16(pos + 6, 20, true);
      dv.setUint16(pos + 8, 0x0800, true);
      dv.setUint16(pos + 10, 0, true);
      dv.setUint16(pos + 12, dosTime, true);
      dv.setUint16(pos + 14, dosDate, true);
      dv.setUint32(pos + 16, p.crc, true);
      dv.setUint32(pos + 20, p.size, true);
      dv.setUint32(pos + 24, p.size, true);
      dv.setUint16(pos + 28, p.name.length, true);
      dv.setUint16(pos + 30, 0, true);
      dv.setUint16(pos + 32, 0, true);
      dv.setUint16(pos + 34, 0, true);
      dv.setUint16(pos + 36, 0, true);
      dv.setUint32(pos + 38, 0, true);
      dv.setUint32(pos + 42, p.offset, true);
      out.set(p.name, pos + 46);
      pos += 46 + p.name.length;
    }
    dv.setUint32(pos, 0x06054b50, true);
    dv.setUint16(pos + 4, 0, true);
    dv.setUint16(pos + 6, 0, true);
    dv.setUint16(pos + 8, prepared.length, true);
    dv.setUint16(pos + 10, prepared.length, true);
    dv.setUint32(pos + 12, pos - cenStart, true);
    dv.setUint32(pos + 16, cenStart, true);
    dv.setUint16(pos + 20, 0, true);
    return out;
  }

  var api = { crc32: crc32, utf8: utf8, build: build };

  if (typeof module !== 'undefined' && module.exports) { module.exports = api; }
  else { root.IAC = root.IAC || {}; root.IAC.zip = api; }
})(typeof window !== 'undefined' ? window : this);
