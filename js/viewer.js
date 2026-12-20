/*
 * IAC viewer: the clip inspector. Pan, wheel / pinch zoom, 1:1 pixel view, minimap,
 * side-by-side compare with synced zoom, and a details + edit panel. ES5.
 */
(function (root) {
  'use strict';
  var IAC = root.IAC;
  var h = IAC.dom.h, dom = IAC.dom, T = IAC.time, S = IAC.schema, X = IAC.sec, store = IAC.store;

  var MAX_SCALE = 32;
  var el = {};
  var st = {
    open: false, streamId: null, file: null, entries: [], index: 0,
    scale: 1, tx: 0, ty: 0, fit: 1, nw: 0, nh: 0, nwB: 0, nhB: 0,
    compare: false, cmpFile: null, ptrs: {}, drag: null, pinch: null,
    lastFocus: null, navigate: null
  };

  function $(id) { return document.getElementById(id); }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  function init(navigate) {
    st.navigate = navigate;
    var ids = ['inspector', 'insp-close', 'insp-title', 'z-out', 'z-in', 'z-read', 'z-fit', 'z-one', 'z-cmp',
      'insp-stages', 'stage-a', 'stage-b', 'img-a', 'img-b', 'cmp-select', 'minimap', 'mini-img', 'mini-rect',
      'coords', 'insp-side'];
    ids.forEach(function (id) { el[id] = $(id); });

    el['insp-close'].addEventListener('click', function () { go(null); });
    el['z-in'].addEventListener('click', function () { zoomBy(1.4); });
    el['z-out'].addEventListener('click', function () { zoomBy(1 / 1.4); });
    el['z-fit'].addEventListener('click', setFit);
    el['z-one'].addEventListener('click', setOne);
    el['z-cmp'].addEventListener('click', toggleCompare);
    el['cmp-select'].addEventListener('change', function () { loadB(el['cmp-select'].value); });

    var stages = [el['stage-a'], el['stage-b']];
    stages.forEach(function (stg) {
      stg.addEventListener('wheel', onWheel, { passive: false });
      stg.addEventListener('pointerdown', onDown);
      stg.addEventListener('pointermove', onMove);
      stg.addEventListener('pointerup', onUp);
      stg.addEventListener('pointercancel', onUp);
      stg.addEventListener('dblclick', onDbl);
    });
    el['stage-a'].addEventListener('pointermove', onCoords);
    el['stage-a'].addEventListener('pointerleave', function () { el.coords.textContent = ''; });
    el['minimap'].addEventListener('pointerdown', onMini);
    el['minimap'].addEventListener('pointermove', function (e) { if (e.buttons) { onMini(e); } });
    el['img-a'].addEventListener('load', onLoadA);
    el['img-b'].addEventListener('load', onLoadB);
    document.addEventListener('keydown', onKey);
    root.addEventListener('resize', function () { if (st.open) { recomputeFit(false); } });
    store.on(function () { if (st.open) { refreshFromStore(); } });
  }

  function go(file) { if (st.navigate) { st.navigate(st.streamId, file); } }

  /* ---------- open / close ---------- */
  function show(streamId, file) {
    var stream = lookup(streamId);
    if (!stream) { return false; }
    var entries = S.clipEntries(stream), idx = -1, i;
    for (i = 0; i < entries.length; i++) { if (entries[i].clip.file === file) { idx = i; } }
    if (idx < 0) { return false; }
    var wasOpen = st.open;
    if (!wasOpen) {
      st.lastFocus = document.activeElement;
      st.open = true;
      el.inspector.hidden = false;
      document.documentElement.classList.add('noscroll');
      var app = $('app'), hdr = $('site-header'), ftr = $('site-footer');
      [app, hdr, ftr].forEach(function (n) { if (n) { n.setAttribute('inert', ''); } });
    }
    st.streamId = streamId;
    st.entries = entries;
    if (!wasOpen || st.file !== file) { loadClip(idx); }
    else { st.index = idx; renderSide(); }
    return true;
  }

  function hide() {
    if (!st.open) { return; }
    st.open = false;
    el.inspector.hidden = true;
    document.documentElement.classList.remove('noscroll');
    ['app', 'site-header', 'site-footer'].forEach(function (id) { var n = $(id); if (n) { n.removeAttribute('inert'); } });
    el['img-a'].removeAttribute('src');
    el['img-b'].removeAttribute('src');
    el['mini-img'].removeAttribute('src');
    st.file = null;
    st.compare = false;
    el['stage-b'].hidden = true;
    el['insp-stages'].classList.remove('is-compare');
    el['z-cmp'].setAttribute('aria-pressed', 'false');
    if (st.lastFocus && st.lastFocus.focus) { try { st.lastFocus.focus(); } catch (e) { /* ignore */ } }
  }

  /* Real streams first; "recap-<country>" ids resolve to a virtual stream built from data/recaps.json. */
  function lookup(id) {
    return store.getStream(id) || (IAC.recaps ? IAC.recaps.virtualStream(id) : null);
  }
  function currentStream() { return lookup(st.streamId); }

  function loadClip(idx) {
    var stream = currentStream(), entry = st.entries[idx];
    st.index = idx;
    st.file = entry.clip.file;
    st.nw = 0; st.nh = 0;
    el['img-a'].removeAttribute('src');
    el['img-a'].setAttribute('alt', (stream.city + ' - ' + (entry.clip.title || entry.clip.file)));
    store.hydrate(el['img-a'], stream, entry.clip, 'full', function () {
      if (el['img-a'].complete && el['img-a'].naturalWidth) { onLoadA(); }
    });
    store.hydrate(el['mini-img'], stream, entry.clip, 'thumb');
    el['insp-title'].textContent = stream.city + ' / ' + (entry.clip.title || entry.clip.file);
    if (st.compare) { ensureCompareTarget(); }
    renderSide();
    var f = el['insp-close'];
    if (f && f.focus) { f.focus(); }
  }

  function onLoadA() {
    var img = el['img-a'];
    if (!img.naturalWidth) { return; }
    st.nw = img.naturalWidth; st.nh = img.naturalHeight;
    boxImg(img, st.nw, st.nh);
    recomputeFit(true);
    renderSide();
  }
  function onLoadB() {
    var img = el['img-b'];
    if (!img.naturalWidth) { return; }
    st.nwB = img.naturalWidth; st.nhB = img.naturalHeight;
    boxImg(img, st.nwB, st.nhB);
    apply();
  }
  function boxImg(img, w, hh) {
    img.style.width = w + 'px';
    img.style.height = hh + 'px';
    img.style.marginLeft = (-w / 2) + 'px';
    img.style.marginTop = (-hh / 2) + 'px';
  }

  /* ---------- transform ---------- */
  function stageSize() { return { w: el['stage-a'].clientWidth || 1, h: el['stage-a'].clientHeight || 1 }; }

  function recomputeFit(reset) {
    if (!st.nw) { return; }
    var sz = stageSize();
    var wasFit = Math.abs(st.scale - st.fit) < 0.0001;
    st.fit = Math.min(sz.w / st.nw, sz.h / st.nh, 8);
    if (reset || wasFit) { st.scale = st.fit; st.tx = 0; st.ty = 0; }
    apply();
  }

  function clampPan() {
    var sz = stageSize();
    var mx = Math.max(0, (st.nw * st.scale + sz.w) / 2 - 56);
    var my = Math.max(0, (st.nh * st.scale + sz.h) / 2 - 56);
    st.tx = clamp(st.tx, -mx, mx);
    st.ty = clamp(st.ty, -my, my);
  }

  function apply() {
    clampPan();
    var tf = 'translate(' + st.tx + 'px,' + st.ty + 'px) scale(' + st.scale + ')';
    el['img-a'].style.transform = tf;
    var pix = st.scale >= 3;
    el['img-a'].classList.toggle('pixel', pix);
    if (st.compare && st.nwB && st.nw) {
      var k = st.nw / st.nwB;
      el['img-b'].style.transform = 'translate(' + st.tx + 'px,' + st.ty + 'px) scale(' + (st.scale * k) + ')';
      el['img-b'].classList.toggle('pixel', st.scale * k >= 3);
    }
    el['z-read'].textContent = Math.round(st.scale * 100) + '%';
    updateMini();
  }

  function zoomAt(next, px, py) {
    var s2 = clamp(next, st.fit * 0.5, MAX_SCALE);
    st.tx = px - (px - st.tx) * (s2 / st.scale);
    st.ty = py - (py - st.ty) * (s2 / st.scale);
    st.scale = s2;
    apply();
  }
  function zoomBy(f) { zoomAt(st.scale * f, 0, 0); }
  function setFit() { st.scale = st.fit; st.tx = 0; st.ty = 0; apply(); }
  function setOne() { zoomAt(1, 0, 0); }

  function relPoint(e) {
    var r = el['stage-a'].getBoundingClientRect();
    if (e.currentTarget === el['stage-b']) { r = el['stage-b'].getBoundingClientRect(); }
    return { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 };
  }

  function onWheel(e) {
    e.preventDefault();
    var p = relPoint(e);
    var d = e.deltaY * (e.deltaMode === 1 ? 16 : 1);
    zoomAt(st.scale * Math.exp(-d * (e.ctrlKey ? 0.01 : 0.0016)), p.x, p.y);
  }

  function onDbl(e) {
    var p = relPoint(e);
    if (st.scale > st.fit * 1.05) { setFit(); } else { zoomAt(Math.max(1, st.fit * 2), p.x, p.y); }
  }

  function onDown(e) {
    if (e.target.closest && e.target.closest('.minimap, select, button')) { return; }
    var stg = e.currentTarget;
    try { stg.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    st.ptrs[e.pointerId] = { x: e.clientX, y: e.clientY };
    var ids = Object.keys(st.ptrs);
    if (ids.length === 1) {
      st.drag = { x: e.clientX, y: e.clientY, tx: st.tx, ty: st.ty };
      stg.classList.add('is-dragging');
    } else if (ids.length === 2) {
      var a = st.ptrs[ids[0]], b = st.ptrs[ids[1]];
      st.pinch = { d: Math.sqrt(Math.pow(a.x - b.x, 2) + Math.pow(a.y - b.y, 2)) || 1, s: st.scale };
      st.drag = null;
    }
  }

  function onMove(e) {
    if (!st.ptrs[e.pointerId]) { return; }
    st.ptrs[e.pointerId] = { x: e.clientX, y: e.clientY };
    var ids = Object.keys(st.ptrs);
    if (ids.length === 2 && st.pinch) {
      var a = st.ptrs[ids[0]], b = st.ptrs[ids[1]];
      var d = Math.sqrt(Math.pow(a.x - b.x, 2) + Math.pow(a.y - b.y, 2)) || 1;
      var r = el['stage-a'].getBoundingClientRect();
      var cx = (a.x + b.x) / 2 - r.left - r.width / 2, cy = (a.y + b.y) / 2 - r.top - r.height / 2;
      zoomAt(st.pinch.s * (d / st.pinch.d), cx, cy);
    } else if (st.drag) {
      st.tx = st.drag.tx + (e.clientX - st.drag.x);
      st.ty = st.drag.ty + (e.clientY - st.drag.y);
      apply();
    }
  }

  function onUp(e) {
    delete st.ptrs[e.pointerId];
    var ids = Object.keys(st.ptrs);
    if (ids.length < 2) { st.pinch = null; }
    if (ids.length === 1) {
      var p = st.ptrs[ids[0]];
      st.drag = { x: p.x, y: p.y, tx: st.tx, ty: st.ty };
    }
    if (!ids.length) {
      st.drag = null;
      el['stage-a'].classList.remove('is-dragging');
      el['stage-b'].classList.remove('is-dragging');
    }
  }

  function onCoords(e) {
    if (!st.nw) { return; }
    var p = relPoint({ clientX: e.clientX, clientY: e.clientY, currentTarget: el['stage-a'] });
    var ix = Math.floor((p.x - st.tx) / st.scale + st.nw / 2), iy = Math.floor((p.y - st.ty) / st.scale + st.nh / 2);
    el.coords.textContent = (ix >= 0 && iy >= 0 && ix < st.nw && iy < st.nh) ? 'x ' + ix + '  y ' + iy + ' px' : '';
  }

  /* ---------- minimap ---------- */
  function updateMini() {
    var show = st.nw && st.scale > st.fit * 1.05;
    el.minimap.hidden = !show;
    if (!show) { return; }
    var mw = 150, mh = Math.max(40, Math.round(mw * st.nh / st.nw));
    el.minimap.style.width = mw + 'px';
    el.minimap.style.height = mh + 'px';
    var sz = stageSize();
    var x1 = (-sz.w / 2 - st.tx) / st.scale + st.nw / 2, x2 = (sz.w / 2 - st.tx) / st.scale + st.nw / 2;
    var y1 = (-sz.h / 2 - st.ty) / st.scale + st.nh / 2, y2 = (sz.h / 2 - st.ty) / st.scale + st.nh / 2;
    var l = clamp(x1 / st.nw, 0, 1), r = clamp(x2 / st.nw, 0, 1), t = clamp(y1 / st.nh, 0, 1), b = clamp(y2 / st.nh, 0, 1);
    el['mini-rect'].style.left = (l * 100) + '%';
    el['mini-rect'].style.top = (t * 100) + '%';
    el['mini-rect'].style.width = ((r - l) * 100) + '%';
    el['mini-rect'].style.height = ((b - t) * 100) + '%';
  }

  function onMini(e) {
    e.stopPropagation();
    var r = el.minimap.getBoundingClientRect();
    var qx = clamp((e.clientX - r.left) / r.width, 0, 1) * st.nw;
    var qy = clamp((e.clientY - r.top) / r.height, 0, 1) * st.nh;
    st.tx = -(qx - st.nw / 2) * st.scale;
    st.ty = -(qy - st.nh / 2) * st.scale;
    apply();
  }

  /* ---------- compare ---------- */
  function ensureCompareTarget() {
    var stream = currentStream(), opts = st.entries.filter(function (e) { return e.clip.file !== st.file; });
    dom.clear(el['cmp-select']);
    opts.forEach(function (e) {
      el['cmp-select'].appendChild(h('option', {
        value: e.clip.file,
        text: (e.r.seconds === null ? '--:--' : T.fmt(e.r.seconds)) + '  ' + (e.clip.title || e.clip.file)
      }));
    });
    if (!opts.length) { toggleCompare(); dom.toast('Compare needs at least two clips in the stream.'); return; }
    var keep = opts.filter(function (e) { return e.clip.file === st.cmpFile; }).length;
    if (!keep) { st.cmpFile = (st.entries[st.index + 1] && st.entries[st.index + 1].clip.file !== st.file ? st.entries[st.index + 1] : opts[0]).clip.file; }
    el['cmp-select'].value = st.cmpFile;
    loadB(st.cmpFile);
    void stream;
  }

  function loadB(file) {
    var stream = currentStream(), clip = stream && store.findClip(stream, file);
    if (!clip) { return; }
    st.cmpFile = file;
    el['img-b'].removeAttribute('src');
    el['img-b'].setAttribute('alt', stream.city + ' - ' + (clip.title || clip.file));
    store.hydrate(el['img-b'], stream, clip, 'full', function () {
      if (el['img-b'].complete && el['img-b'].naturalWidth) { onLoadB(); }
    });
  }

  function toggleCompare() {
    st.compare = !st.compare;
    el['z-cmp'].setAttribute('aria-pressed', st.compare ? 'true' : 'false');
    el['stage-b'].hidden = !st.compare;
    el['insp-stages'].classList.toggle('is-compare', st.compare);
    if (st.compare) { ensureCompareTarget(); }
    else { el['img-b'].removeAttribute('src'); }
    root.setTimeout(function () { recomputeFit(false); }, 30);
  }

  /* ---------- keyboard ---------- */
  function typing(t) { return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT'); }

  function onKey(e) {
    if (!st.open) { return; }
    if (e.key === 'Escape') { e.preventDefault(); go(null); return; }
    if (e.key === 'Tab') { trapTab(e); return; }
    if (typing(e.target) || e.ctrlKey || e.metaKey || e.altKey) { return; }
    var k = e.key;
    if (k === 'ArrowLeft') { step(-1); e.preventDefault(); }
    else if (k === 'ArrowRight') { step(1); e.preventDefault(); }
    else if (k === '+' || k === '=') { zoomBy(1.25); }
    else if (k === '-' || k === '_') { zoomBy(1 / 1.25); }
    else if (k === '0') { setFit(); }
    else if (k === '1') { setOne(); }
    else if (k === 'c' || k === 'C') { toggleCompare(); }
    else if (k === 'f' || k === 'F') { toggleFav(); }
  }

  function trapTab(e) {
    var nodes = el.inspector.querySelectorAll('button, a[href], input, select, textarea, summary, [tabindex="0"]');
    var list = [], i;
    for (i = 0; i < nodes.length; i++) {
      if (nodes[i].offsetParent !== null && !nodes[i].disabled) { list.push(nodes[i]); }
    }
    if (!list.length) { return; }
    var first = list[0], last = list[list.length - 1];
    if (e.shiftKey && document.activeElement === first) { last.focus(); e.preventDefault(); }
    else if (!e.shiftKey && document.activeElement === last) { first.focus(); e.preventDefault(); }
  }

  function step(d) {
    var n = st.index + d;
    if (n < 0 || n >= st.entries.length) { return; }
    go(st.entries[n].clip.file);
  }

  function toggleFav() {
    var stream = currentStream(), clip = stream && store.findClip(stream, st.file);
    if (!clip || stream.isRecap) { return; }
    store.updateClip(st.streamId, st.file, { favorite: clip.favorite ? '' : true });
  }

  /* ---------- store sync ---------- */
  function refreshFromStore() {
    var stream = currentStream();
    if (!stream) { go(null); return; }
    var entries = S.clipEntries(stream), idx = -1, i;
    for (i = 0; i < entries.length; i++) { if (entries[i].clip.file === st.file) { idx = i; } }
    st.entries = entries;
    if (idx < 0) {
      if (entries.length) { go(entries[Math.min(st.index, entries.length - 1)].clip.file); } else { go(null); }
      return;
    }
    st.index = idx;
    el['insp-title'].textContent = stream.city + ' / ' + (entries[idx].clip.title || entries[idx].clip.file);
    renderSide();
  }

  /* ---------- side panel ---------- */
  function row(label, value) {
    return [h('dt', { text: label }), h('dd', null, value)];
  }

  function renderSide() {
    var stream = currentStream();
    if (!stream || !st.entries.length) { return; }
    var entry = st.entries[st.index], clip = entry.clip, r = entry.r;
    var side = dom.clear(el['insp-side']);
    if (stream.isRecap) { renderRecapSide(side, stream, entry); return; }
    var url = X.safeUrl(stream.videoUrl);
    var dur = T.parseDuration(stream.videoDuration);
    var link = (url && r.seconds !== null) ? T.videoLinkAt(url, r.seconds) : '';

    side.appendChild(h('div', { class: 'insp-kicker' }, [
      h('span', { class: 'dot ' + (r.seconds !== null && !r.issue ? 'dot-ok' : 'dot-warn') }),
      h('span', { text: stream.city + ' - ' + stream.date })
    ]));
    side.appendChild(h('h2', { class: 'insp-name display', text: clip.title || clip.file.replace(/\.[^.]+$/, '') }));
    side.appendChild(h('div', { class: 'insp-time' }, [
      h('span', { class: 'timecode', text: r.seconds === null ? 'No timestamp' : T.fmt(r.seconds) }),
      r.seconds !== null && dur ? h('span', { class: 'insp-of', text: 'of ' + T.fmt(dur) + ' (' + (r.seconds / dur * 100).toFixed(1) + '%)' }) : null
    ]));
    if (r.issue) { side.appendChild(h('p', { class: 'notice notice-warn', role: 'status', text: r.issue + '.' })); }

    var acts = h('div', { class: 'insp-actions' });
    if (link) { acts.appendChild(h('a', { class: 'btn btn-primary', href: link, target: '_blank', rel: 'noopener noreferrer', text: 'Open video at ' + T.fmt(r.seconds) })); }
    if (link) { acts.appendChild(h('button', { class: 'btn', type: 'button', text: 'Copy link', onclick: function () { dom.copy(link, function (ok) { dom.toast(ok ? 'Timestamp link copied.' : 'Copy failed.', ok ? '' : 'error'); }); } })); }
    if (r.seconds !== null) { acts.appendChild(h('button', { class: 'btn', type: 'button', text: 'Copy timecode', onclick: function () { dom.copy(T.fmt(r.seconds), function (ok) { dom.toast(ok ? 'Timecode copied.' : 'Copy failed.', ok ? '' : 'error'); }); } })); }
    acts.appendChild(h('button', { class: 'btn', type: 'button', text: 'Download image', onclick: function () { downloadImage(stream, clip); } }));
    acts.appendChild(h('button', { class: 'btn', type: 'button', 'aria-pressed': clip.favorite ? 'true' : 'false', text: clip.favorite ? 'Favorited' : 'Favorite', onclick: toggleFav }, null));
    side.appendChild(acts);

    var dl = h('dl', { class: 'kv' });
    if (clip.capturedAt) { row('Captured', clip.capturedAt).forEach(function (n) { dl.appendChild(n); }); }
    if (clip.videoTime !== undefined && clip.videoTime !== '') { row('Video time', String(clip.videoTime)).forEach(function (n) { dl.appendChild(n); }); }
    row('Stream start', stream.startTime + ' ' + 'GMT' + stream.utcOffset).forEach(function (n) { dl.appendChild(n); });
    if (stream.startCorrection) { row('Start correction', stream.startCorrection + ' s').forEach(function (n) { dl.appendChild(n); }); }
    row('File', clip.file).forEach(function (n) { dl.appendChild(n); });
    if (st.nw) { row('Size', st.nw + ' x ' + st.nh + ' px').forEach(function (n) { dl.appendChild(n); }); }
    if (r.source !== 'none') { row('Source', r.source === 'video' ? 'Read from the video player' : (r.rolled ? 'Capture clock (next day)' : 'Capture clock')).forEach(function (n) { dl.appendChild(n); }); }
    side.appendChild(dl);

    if (clip.note) { side.appendChild(h('p', { class: 'insp-note', text: clip.note })); }
    if (clip.tags && clip.tags.length) {
      side.appendChild(h('ul', { class: 'chips' }, clip.tags.map(function (t) { return h('li', { class: 'chip', text: t }); })));
    }

    side.appendChild(h('div', { class: 'insp-nav' }, [
      h('button', { class: 'btn', type: 'button', disabled: st.index === 0, onclick: function () { step(-1); } }, ['Prev ', h('kbd', { text: '\u2190' })]),
      h('span', { class: 'insp-count', text: (st.index + 1) + ' / ' + st.entries.length }),
      h('button', { class: 'btn', type: 'button', disabled: st.index === st.entries.length - 1, onclick: function () { step(1); } }, ['Next ', h('kbd', { text: '\u2192' })])
    ]));

    side.appendChild(editForm(stream, clip));
  }

  function navRow() {
    return h('div', { class: 'insp-nav' }, [
      h('button', { class: 'btn', type: 'button', disabled: st.index === 0, onclick: function () { step(-1); } }, ['Prev ', h('kbd', { text: '\u2190' })]),
      h('span', { class: 'insp-count', text: (st.index + 1) + ' / ' + st.entries.length }),
      h('button', { class: 'btn', type: 'button', disabled: st.index === st.entries.length - 1, onclick: function () { step(1); } }, ['Next ', h('kbd', { text: '\u2192' })])
    ]);
  }

  /* Side panel for a recap collage: no timecode, link back to the stream it recaps. */
  function renderRecapSide(side, stream, entry) {
    var clip = entry.clip;
    side.appendChild(h('div', { class: 'insp-kicker' }, [
      h('span', { class: 'dot dot-ok' }),
      h('span', { text: stream.country + ' - recap collage' })
    ]));
    side.appendChild(h('h2', { class: 'insp-name display', text: clip.title }));

    var acts = h('div', { class: 'insp-actions' });
    if (clip.streamId && store.getStream(clip.streamId)) {
      acts.appendChild(h('a', { class: 'btn btn-primary', href: '#/stream/' + encodeURIComponent(clip.streamId), text: 'Open the stream clips' }));
    }
    acts.appendChild(h('button', { class: 'btn', type: 'button', text: 'Download image', onclick: function () { downloadImage(stream, clip); } }));
    side.appendChild(acts);

    var dl = h('dl', { class: 'kv' });
    row('Country', stream.country).forEach(function (n) { dl.appendChild(n); });
    row('City', clip.city).forEach(function (n) { dl.appendChild(n); });
    if (clip.date) { row('Stream date', clip.date).forEach(function (n) { dl.appendChild(n); }); }
    row('File', clip.file).forEach(function (n) { dl.appendChild(n); });
    if (st.nw) { row('Size', st.nw + ' x ' + st.nh + ' px').forEach(function (n) { dl.appendChild(n); }); }
    side.appendChild(dl);
    if (clip.note) { side.appendChild(h('p', { class: 'insp-note', text: clip.note })); }
    if (clip.tags && clip.tags.length) {
      side.appendChild(h('ul', { class: 'chips' }, clip.tags.map(function (t) { return h('li', { class: 'chip', text: t }); })));
    }
    side.appendChild(navRow());
    side.appendChild(recapEditForm(stream, clip));
  }

  function recapEditForm(stream, clip) {
    var fTitle = h('input', { class: 'input', id: 'r-title', type: 'text', value: clip.title || '', maxlength: '80', autocomplete: 'off' });
    var fCity = h('input', { class: 'input', id: 'r-city', type: 'text', value: clip.city || '', maxlength: '60', autocomplete: 'off' });
    var fDate = h('input', { class: 'input mono', id: 'r-date', type: 'text', value: clip.date || '', placeholder: 'YYYY-MM-DD', autocomplete: 'off', spellcheck: 'false' });
    var fTags = h('input', { class: 'input', id: 'r-tags', type: 'text', value: (clip.tags || []).join(', '), autocomplete: 'off' });
    var fNote = h('textarea', { class: 'input', id: 'r-note', rows: '3', maxlength: '400' });
    fNote.value = clip.note || '';
    var msg = h('p', { class: 'form-msg', role: 'status' });
    function lab(id, text, input) { return h('div', { class: 'field' }, [h('label', { for: id, text: text }), input]); }
    return h('details', { class: 'edit' }, [
      h('summary', { text: 'Edit collage' }),
      h('form', {
        class: 'form', novalidate: true,
        onsubmit: function (e) {
          e.preventDefault();
          if (!fCity.value.trim()) { msg.textContent = 'City is required.'; msg.className = 'form-msg is-error'; return; }
          if (fDate.value.trim() && !T.parseDate(fDate.value.trim())) { msg.textContent = 'Date must look like 2026-12-08.'; msg.className = 'form-msg is-error'; return; }
          IAC.recaps.updateItem(stream.id, clip.file, {
            title: fTitle.value.trim(), city: fCity.value.trim(), date: fDate.value.trim(),
            tags: fTags.value.split(',').map(function (t) { return t.trim(); }).filter(Boolean).slice(0, 12),
            note: fNote.value.trim()
          });
          dom.toast('Collage saved in this browser. Export to publish it.');
        }
      }, [
        lab('r-title', 'Title', fTitle), lab('r-city', 'City', fCity), lab('r-date', 'Stream date', fDate),
        lab('r-tags', 'Tags (comma separated)', fTags), lab('r-note', 'Note', fNote), msg,
        h('div', { class: 'form-actions' }, [
          h('button', { class: 'btn btn-primary', type: 'submit', text: 'Save' }),
          h('button', {
            class: 'btn btn-danger', type: 'button', text: 'Delete collage',
            onclick: function () {
              if (root.confirm('Delete "' + clip.file + '" from the recaps? Files already in the repo are not touched.')) {
                IAC.recaps.removeItem(stream.id, clip.file);
              }
            }
          })
        ])
      ])
    ]);
  }

  function downloadImage(stream, clip) {
    store.getBlob(stream, clip, 'full', function (err, blob) {
      if (err || !blob) { dom.toast('Could not read the image.', 'error'); return; }
      dom.download(blob, clip.file);
    });
  }

  function editForm(stream, clip) {
    var fTitle = h('input', { class: 'input', id: 'e-title', type: 'text', value: clip.title || '', maxlength: '80', autocomplete: 'off' });
    var fCap = h('input', { class: 'input mono', id: 'e-cap', type: 'text', value: clip.capturedAt || '', placeholder: '19:58:12 or 2026-12-08T19:58:12+07:00', autocomplete: 'off', spellcheck: 'false' });
    var fVid = h('input', { class: 'input mono', id: 'e-vid', type: 'text', value: clip.videoTime === undefined ? '' : String(clip.videoTime), placeholder: '0:28:12 (overrides the clock)', autocomplete: 'off', spellcheck: 'false' });
    var fTags = h('input', { class: 'input', id: 'e-tags', type: 'text', value: (clip.tags || []).join(', '), placeholder: 'funny, crowd', autocomplete: 'off' });
    var fNote = h('textarea', { class: 'input', id: 'e-note', rows: '3', maxlength: '400' });
    fNote.value = clip.note || '';
    var msg = h('p', { class: 'form-msg', role: 'status' });

    function lab(id, text, input) { return h('div', { class: 'field' }, [h('label', { for: id, text: text }), input]); }

    return h('details', { class: 'edit' }, [
      h('summary', { text: 'Edit clip' }),
      h('form', {
        class: 'form', novalidate: true,
        onsubmit: function (e) {
          e.preventDefault();
          var tags = fTags.value.split(',').map(function (t) { return t.trim(); }).filter(Boolean).slice(0, 12);
          var patch = { title: fTitle.value.trim(), capturedAt: fCap.value.trim(), videoTime: fVid.value.trim(), tags: tags, note: fNote.value.trim() };
          var probe = { capturedAt: patch.capturedAt, videoTime: patch.videoTime };
          var rr = T.resolveClip(stream, probe);
          if (rr.issue && /^Invalid/.test(rr.issue)) { msg.textContent = rr.issue + '.'; msg.className = 'form-msg is-error'; return; }
          if (!patch.tags.length) { patch.tags = []; }
          store.updateClip(stream.id, clip.file, patch);
          dom.toast('Clip saved in this browser. Export to publish it.');
        }
      }, [
        lab('e-title', 'Title', fTitle),
        lab('e-cap', 'Captured at', fCap),
        lab('e-vid', 'Video time', fVid),
        lab('e-tags', 'Tags (comma separated)', fTags),
        lab('e-note', 'Note', fNote),
        msg,
        h('div', { class: 'form-actions' }, [
          h('button', { class: 'btn btn-primary', type: 'submit', text: 'Save' }),
          h('button', {
            class: 'btn btn-danger', type: 'button', text: 'Delete clip',
            onclick: function () {
              if (root.confirm('Delete "' + clip.file + '" from the archive? Files already in the repo are not touched.')) {
                store.removeClip(stream.id, clip.file);
              }
            }
          })
        ])
      ])
    ]);
  }

  IAC.viewer = { init: init, show: show, hide: hide, isOpen: function () { return st.open; } };
})(typeof window !== 'undefined' ? window : this);
