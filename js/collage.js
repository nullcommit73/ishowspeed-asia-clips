/*
 * IAC collage: lays out one stream's clips as a single recap image on a canvas.
 * layout() is pure (tested in Node); render() needs a browser. ES5.
 */
(function (root) {
  'use strict';

  var isNode = typeof module !== 'undefined' && module.exports;
  var IAC = isNode ? {} : (root.IAC = root.IAC || {});
  var T = isNode ? require('./time') : IAC.time;

  var PRESETS = {
    '16:9': { w: 1920, h: 1080, label: '16:9 landscape' },
    '4:5': { w: 1080, h: 1350, label: '4:5 portrait' },
    '1:1': { w: 1080, h: 1080, label: '1:1 square' }
  };
  var FONT_UI = 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
  var FONT_MONO = 'ui-monospace, "SF Mono", "Cascadia Code", Menlo, Consolas, "Liberation Mono", monospace';
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  /* Best rows x cols for n screenshots (16:9 cells). hero = reserve a 2x2 block for a featured clip. */
  function pickGrid(n, aw, ah, gap, hero) {
    var best = null, need = hero ? n + 3 : n, rows, cols, cw, ch, score;
    for (rows = 1; rows <= 6; rows++) {
      for (cols = 1; cols <= 8; cols++) {
        if (rows * cols < need) { continue; }
        if (hero && (rows < 2 || cols < 2)) { continue; }
        cw = (aw - (cols - 1) * gap) / cols;
        ch = (ah - (rows - 1) * gap) / rows;
        score = Math.abs(Math.log((cw / ch) / (16 / 9))) + (rows * cols - need) * 0.12;
        if (!best || score < best.score) { best = { rows: rows, cols: cols, score: score }; }
      }
    }
    return best;
  }

  /* Returns n rects {x,y,w,h} inside an aw x ah area. With mode 'featured', rect 0 is the 2x2 hero. */
  function layout(n, aw, ah, gap, mode) {
    var rects = [], r, c, cw, ch, g;
    if (n <= 0) { return rects; }
    if (mode === 'featured' && n >= 4) {
      g = pickGrid(n, aw, ah, gap, true);
      cw = (aw - (g.cols - 1) * gap) / g.cols;
      ch = (ah - (g.rows - 1) * gap) / g.rows;
      rects.push({ x: 0, y: 0, w: 2 * cw + gap, h: 2 * ch + gap });
      for (r = 0; r < g.rows && rects.length < n; r++) {
        for (c = 0; c < g.cols && rects.length < n; c++) {
          if (r < 2 && c < 2) { continue; }
          rects.push({ x: c * (cw + gap), y: r * (ch + gap), w: cw, h: ch });
        }
      }
      return rects;
    }
    g = pickGrid(n, aw, ah, gap, false);
    var cols = g.cols, rowsEff = Math.ceil(n / cols);
    cw = (aw - (cols - 1) * gap) / cols;
    ch = (ah - (rowsEff - 1) * gap) / rowsEff;
    for (r = 0; r < rowsEff; r++) {
      var inRow = Math.min(cols, n - r * cols);
      var off = (cols - inRow) * (cw + gap) / 2;
      for (c = 0; c < inRow; c++) { rects.push({ x: off + c * (cw + gap), y: r * (ch + gap), w: cw, h: ch }); }
    }
    return rects;
  }

  function fmtDate(s) {
    var p = T.parseDate(s);
    return p ? p.d + ' ' + MONTHS[p.m - 1] + ' ' + p.y : '';
  }

  function roundRect(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawCover(ctx, img, x, y, w, h) {
    var ir = img.naturalWidth / img.naturalHeight, cr = w / h, sx = 0, sy = 0, sw = img.naturalWidth, sh = img.naturalHeight;
    if (ir > cr) { sw = sh * cr; sx = (img.naturalWidth - sw) / 2; }
    else { sh = sw / cr; sy = (img.naturalHeight - sh) / 2; }
    ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
  }

  function loadImage(blob, cb) {
    var url = URL.createObjectURL(blob), img = new Image();
    img.onload = function () { cb(null, img, url); };
    img.onerror = function () { URL.revokeObjectURL(url); cb(new Error('An image could not be decoded.')); };
    img.src = url;
  }

  /*
   * stream: a real stream. opts: { files: [file names, in order], aspect, scale (1|2), mode ('grid'|'featured'),
   * heroFile, header (bool), labels (bool) }.  cb(err, { canvas, width, height }).
   */
  function render(stream, opts, cb) {
    var store = IAC.store, S = IAC.schema;
    var preset = PRESETS[opts.aspect] || PRESETS['16:9'];
    var sc = opts.scale === 2 ? 2 : 1;
    var W = preset.w * sc, H = preset.h * sc, k = W / 1920;
    var entries = S.clipEntries(stream).filter(function (e) { return opts.files.indexOf(e.clip.file) >= 0; });
    if (!entries.length) { cb(new Error('Pick at least one clip.')); return; }
    if (opts.mode === 'featured') {
      var hi = -1, i;
      for (i = 0; i < entries.length; i++) { if (entries[i].clip.file === opts.heroFile) { hi = i; } }
      if (hi < 0) { for (i = 0; i < entries.length; i++) { if (entries[i].clip.favorite) { hi = i; break; } } }
      if (hi > 0) { entries.unshift(entries.splice(hi, 1)[0]); }
    }
    var loaded = [], urls = [], idx = 0;

    (function next() {
      if (idx >= entries.length) { draw(); return; }
      var e = entries[idx++];
      store.getBlob(stream, e.clip, 'full', function (err, blob) {
        if (err || !blob) { cb(new Error('Could not read ' + e.clip.file + '.')); return; }
        loadImage(blob, function (err2, img, url) {
          if (err2) { cb(err2); return; }
          urls.push(url);
          loaded.push({ img: img, entry: e });
          next();
        });
      });
    })();

    function draw() {
      var canvas = document.createElement('canvas');
      canvas.width = W; canvas.height = H;
      var ctx = canvas.getContext('2d');
      ctx.fillStyle = '#0b0d10';
      ctx.fillRect(0, 0, W, H);

      var pad = Math.round(36 * k), gap = Math.round(10 * k);
      var headH = opts.header === false ? 0 : Math.round(H * (opts.aspect === '16:9' ? 0.15 : 0.13));
      var areaX = pad, areaY = headH ? headH + Math.round(pad * 0.4) : pad;
      var areaW = W - pad * 2, areaH = H - areaY - pad;

      if (headH) { drawHeader(ctx, stream, entries.length, W, headH, pad, k); }

      var rects = layout(loaded.length, areaW, areaH, gap, opts.mode);
      loaded.forEach(function (item, n) {
        var r = rects[n], x = areaX + r.x, y = areaY + r.y;
        ctx.save();
        roundRect(ctx, x, y, r.w, r.h, 12 * k);
        ctx.clip();
        drawCover(ctx, item.img, x, y, r.w, r.h);
        ctx.restore();
        ctx.lineWidth = Math.max(1, k);
        ctx.strokeStyle = 'rgba(255,255,255,0.10)';
        roundRect(ctx, x + 0.5, y + 0.5, r.w - 1, r.h - 1, 12 * k);
        ctx.stroke();
        if (opts.labels !== false && item.entry.r.seconds !== null) { drawChip(ctx, T.fmt(item.entry.r.seconds), x, y, r, k); }
      });
      urls.forEach(function (u) { URL.revokeObjectURL(u); });
      cb(null, { canvas: canvas, width: W, height: H });
    }
  }

  function drawChip(ctx, text, x, y, r, k) {
    var fs = Math.max(13 * k, Math.min(r.h * 0.085, 30 * k));
    ctx.font = '600 ' + fs + 'px ' + FONT_MONO;
    var tw = ctx.measureText(text).width, px = fs * 0.55, py = fs * 0.4, dot = fs * 0.34;
    var bw = tw + px * 2 + dot * 2 + fs * 0.35, bh = fs + py * 2, bx = x + 10 * k, by = y + r.h - bh - 10 * k;
    ctx.fillStyle = 'rgba(11,13,16,0.84)';
    roundRect(ctx, bx, by, bw, bh, bh / 2);
    ctx.fill();
    ctx.fillStyle = '#ff3b4a';
    ctx.beginPath();
    ctx.arc(bx + px + dot, by + bh / 2, dot, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e6e9ee';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, bx + px + dot * 2 + fs * 0.35, by + bh / 2 + fs * 0.04);
  }

  function drawHeader(ctx, stream, count, W, headH, pad, k) {
    var city = String(stream.city || '').toUpperCase();
    var barW = 7 * k;
    ctx.fillStyle = '#ff3b4a';
    ctx.fillRect(pad, pad * 0.55, barW, headH - pad * 0.9);

    var left = pad + barW + 22 * k, maxW = W * 0.6, fs = headH * 0.5;
    ctx.textBaseline = 'alphabetic';
    ctx.font = 'italic 800 ' + fs + 'px ' + FONT_UI;
    while (ctx.measureText(city).width > maxW && fs > 18) { fs -= 2; ctx.font = 'italic 800 ' + fs + 'px ' + FONT_UI; }
    ctx.fillStyle = '#e6e9ee';
    ctx.fillText(city, left, pad * 0.55 + fs * 0.86);

    var meta = [String(stream.country || '').toUpperCase(), fmtDate(stream.date), count + (count === 1 ? ' CLIP' : ' CLIPS')]
      .filter(Boolean).join('   \u00b7   ');
    var mfs = Math.max(13 * k, headH * 0.15);
    ctx.font = '600 ' + mfs + 'px ' + FONT_MONO;
    ctx.fillStyle = '#8b95a3';
    ctx.fillText(meta, left, headH - pad * 0.55);

    ctx.textAlign = 'right';
    var rfs = Math.max(13 * k, headH * 0.15);
    ctx.font = 'italic 800 ' + rfs + 'px ' + FONT_UI;
    ctx.fillStyle = '#ff3b4a';
    ctx.fillText('ISHOWSPEED ASIA CLIPS', W - pad, pad * 0.55 + rfs * 0.9);
    ctx.font = '600 ' + (rfs * 0.7) + 'px ' + FONT_MONO;
    ctx.fillStyle = '#8b95a3';
    ctx.fillText('UNOFFICIAL FAN ARCHIVE', W - pad, headH - pad * 0.55);
    ctx.textAlign = 'left';
  }

  /* Small WebP (JPEG fallback) preview for the recap page. cb(blob, 'webp'|'jpg'). */
  function makeThumb(source, cb) {
    var sw = source.width || source.naturalWidth, sh = source.height || source.naturalHeight;
    var scale = Math.min(1, 640 / sw);
    var c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(sw * scale));
    c.height = Math.max(1, Math.round(sh * scale));
    c.getContext('2d').drawImage(source, 0, 0, c.width, c.height);
    c.toBlob(function (b) {
      if (b && b.type === 'image/webp') { cb(b, 'webp'); return; }
      c.toBlob(function (b2) { cb(b2, 'jpg'); }, 'image/jpeg', 0.84);
    }, 'image/webp', 0.84);
  }

  var api = { PRESETS: PRESETS, layout: layout, pickGrid: pickGrid, render: render, makeThumb: makeThumb };

  if (isNode) { module.exports = api; }
  else { IAC.collage = api; }
})(typeof window !== 'undefined' ? window : this);
