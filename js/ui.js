/* IAC ui: router and the four views (Streams, one Stream, Recaps, Tools). ES5. */
(function (root) {
  'use strict';
  var IAC = root.IAC;
  var h = IAC.dom.h, dom = IAC.dom, T = IAC.time, S = IAC.schema, X = IAC.sec;
  var store = IAC.store, ex = IAC.exporter, viewer = IAC.viewer, recaps = IAC.recaps, collage = IAC.collage;

  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var main = null;
  var cur = { key: null };
  var vs = { q: '', country: '', fav: false, sort: 'date-desc' };
  var tools = {
    editId: null, rows: [], offset: '', cfgWhich: 'streams', mades: [],
    collage: { streamId: '', files: null, aspect: '16:9', scale: 1, mode: 'grid', hero: '', header: true, labels: true, result: null, busy: false }
  };
  var TOOL_TABS = [
    { id: 'import', label: 'Import clips' },
    { id: 'streams', label: 'Streams' },
    { id: 'collage', label: 'Collage maker' },
    { id: 'config', label: 'Config' },
    { id: 'export', label: 'Export' }
  ];

  /* ---------- helpers ---------- */
  function enc(s) { return encodeURIComponent(s); }
  function link(id, file) { return '#/stream/' + enc(id) + (file ? '/' + enc(file) : ''); }
  function recapLink(cid, file) { return '#/recaps' + (cid ? '/' + enc(cid) + (file ? '/' + enc(file) : '') : ''); }
  function fmtDate(s) {
    var p = T.parseDate(s);
    return p ? p.d + ' ' + MONTHS[p.m - 1] + ' ' + p.y : (s || '');
  }
  function zone(off) {
    var m = T.parseOffset(off);
    if (m === null) { return ''; }
    var a = Math.abs(m), hh = Math.floor(a / 60), mm = a % 60;
    return 'GMT' + (m < 0 ? '-' : '+') + hh + (mm ? ':' + T.pad(mm) : '');
  }
  function shortClock(s) { return /^\d{1,2}:\d{2}:00$/.test(s || '') ? s.slice(0, -3) : (s || ''); }
  function browserOffset() { return T.fmtOffset(-new Date().getTimezoneOffset()); }
  function draftActive() { return store.state.hasDraft || (recaps && recaps.state.hasDraft); }
  function notice(text, kind) { return h('p', { class: 'notice' + (kind ? ' notice-' + kind : ''), role: kind === 'error' ? 'alert' : 'status', text: text }); }
  function field(id, label, input, hint) {
    return h('div', { class: 'field' }, [h('label', { for: id, text: label }), input, hint ? h('p', { class: 'hint', text: hint }) : null]);
  }
  function input(id, extra) {
    var a = { class: 'input', id: id, type: 'text', autocomplete: 'off' };
    var k;
    for (k in extra) { if (Object.prototype.hasOwnProperty.call(extra, k)) { a[k] = extra[k]; } }
    return h('input', a);
  }
  function selectEl(id, options, value) {
    return h('select', { class: 'select', id: id, value: value }, options.map(function (o) { return h('option', { value: o[0], text: o[1] }); }));
  }
  function sortStreams(list, how) {
    var out = list.slice();
    out.sort(function (a, b) {
      if (how === 'city') { return a.city.localeCompare(b.city); }
      var ka = a.date + ' ' + (a.startTime || ''), kb = b.date + ' ' + (b.startTime || '');
      if (ka === kb) { return 0; }
      return how === 'date-asc' ? (ka < kb ? -1 : 1) : (ka < kb ? 1 : -1);
    });
    return out;
  }
  function backToTop() { try { root.scrollTo(0, 0); } catch (e) { /* ignore */ } }

  /* ---------- router ---------- */
  function parseRoute() {
    var raw = (root.location.hash || '').replace(/^#\/?/, '');
    var parts = raw.split('/').map(function (p) { try { return decodeURIComponent(p); } catch (e) { return p; } });
    if (parts[0] === 'stream' && parts[1]) { return { view: 'stream', id: parts[1], file: parts[2] || null }; }
    if (parts[0] === 'recaps') { return { view: 'recaps', id: parts[1] || null, file: parts[2] || null }; }
    if (parts[0] === 'tools') { return { view: 'tools', id: parts[1] || 'import', file: null }; }
    return { view: 'streams', id: null, file: null };
  }

  function navigate(streamId, file) {
    if (streamId && streamId.indexOf('recap-') === 0) { root.location.hash = recapLink(streamId.slice(6), file); }
    else { root.location.hash = link(streamId, file); }
  }

  function setNav(view) {
    var links = document.querySelectorAll('.nav-link'), i;
    for (i = 0; i < links.length; i++) {
      if (links[i].getAttribute('data-view') === view) { links[i].setAttribute('aria-current', 'page'); }
      else { links[i].removeAttribute('aria-current'); }
    }
  }

  function renderView(r) {
    dom.clear(main);
    var b = banner();
    if (b) { main.appendChild(b); }
    if (r.view === 'stream') { renderStream(r.id); }
    else if (r.view === 'recaps') { renderRecaps(r.id); }
    else if (r.view === 'tools') { renderTools(r.id); }
    else { renderStreams(); }
  }

  function route() {
    var r = parseRoute(), key = r.view + ':' + (r.id && r.view !== 'recaps' ? r.id : '');
    setNav(r.view);
    var changed = key !== cur.key || !main.firstChild;
    if (changed) {
      renderView(r);
      cur.key = key;
      if (!(r.view === 'recaps' && r.id)) { backToTop(); }
    }
    if (r.view === 'recaps' && r.id && !r.file) {
      var t = document.getElementById('c-' + r.id);
      if (t && t.scrollIntoView) { t.scrollIntoView(); }
    }
    if (r.file && (r.view === 'stream' || r.view === 'recaps')) {
      var vid = r.view === 'recaps' ? 'recap-' + r.id : r.id;
      if (!viewer.show(vid, r.file)) {
        viewer.hide();
        dom.toast('That image is not in the archive.', 'error');
        navigate(vid, null);
      }
    } else { viewer.hide(); }
  }

  function rerender() {
    var r = parseRoute();
    if (r.view === 'tools') { return; }
    var y = root.pageYOffset || 0;
    renderView(r);
    try { root.scrollTo(0, y); } catch (e) { /* ignore */ }
  }

  function banner() {
    var box = h('div', { class: 'banners' });
    if (store.state.loadError) { box.appendChild(notice(store.state.loadError, 'error')); }
    if (recaps && recaps.state.loadError) { box.appendChild(notice(recaps.state.loadError, 'error')); }
    if (draftActive()) {
      box.appendChild(h('p', { class: 'notice notice-info', role: 'status' }, [
        'You are viewing a local draft kept in this browser. ',
        h('a', { href: '#/tools/export', text: 'Export it' }),
        ' and commit the files to publish.'
      ]));
    }
    return box.firstChild ? box : null;
  }

  /* ---------- Streams ---------- */
  function renderStreams() {
    var data = store.data(), clipsTotal = 0, cities = {}, countries = {};
    data.streams.forEach(function (s) {
      clipsTotal += s.clips.length;
      cities[s.city.toLowerCase()] = 1;
      if (s.country) { countries[s.country] = 1; }
    });

    main.appendChild(h('section', { class: 'hero' }, [
      h('p', { class: 'eyebrow', text: 'Unofficial fan archive' }),
      h('h1', { class: 'display hero-title' }, ['Every frame,', h('br'), 'traced to its minute.']),
      h('p', { class: 'lede', text: 'Screenshots from the IShowSpeed Asia Tour streams, grouped by stream. Each one carries the moment it happened in the video.' }),
      h('pre', { class: 'code', 'aria-label': 'How a timecode is computed' }, [
        h('span', { class: 'c-k', text: 'timecode' }), ' = captured_at ', h('span', { class: 'c-o', text: '-' }), ' stream_start ', h('span', { class: 'c-o', text: '+' }), ' correction\n',
        h('span', { class: 'c-k', text: 'link    ' }), ' = video_url ', h('span', { class: 'c-o', text: '+' }), ' ', h('span', { class: 'c-s', text: '"&t="' }), ' ', h('span', { class: 'c-o', text: '+' }), ' seconds ', h('span', { class: 'c-o', text: '+' }), ' ', h('span', { class: 'c-s', text: '"s"' })
      ]),
      h('ul', { class: 'stats' }, [
        stat(data.streams.length, 'Streams'), stat(clipsTotal, 'Clips'),
        stat(Object.keys(cities).length, 'Cities'), stat(recaps ? recaps.totalCollages() : 0, 'Recap collages')
      ])
    ]));

    var countryOpts = [['', 'All countries']].concat(Object.keys(countries).sort().map(function (c) { return [c, c]; }));
    var q = input('f-q', { type: 'search', placeholder: 'Search city, title, tag or clip', value: vs.q, 'aria-label': 'Search streams' });
    var sel = selectEl('f-country', countryOpts, vs.country);
    var sort = selectEl('f-sort', [['date-desc', 'Newest first'], ['date-asc', 'Oldest first'], ['city', 'City A-Z']], vs.sort);
    var fav = h('button', { class: 'btn', type: 'button', id: 'f-fav', 'aria-pressed': vs.fav ? 'true' : 'false', text: 'Favorites only' });
    var grid = h('div', { class: 'grid-streams', id: 'stream-grid' });

    function paint() { fillStreamGrid(grid); }
    q.addEventListener('input', function () { vs.q = q.value; paint(); });
    sel.addEventListener('change', function () { vs.country = sel.value; paint(); });
    sort.addEventListener('change', function () { vs.sort = sort.value; paint(); });
    fav.addEventListener('click', function () {
      vs.fav = !vs.fav;
      fav.setAttribute('aria-pressed', vs.fav ? 'true' : 'false');
      paint();
    });
    main.appendChild(h('div', { class: 'toolbar', role: 'search' }, [
      h('div', { class: 'toolbar-grow' }, [q]), sel, sort, fav
    ]));
    main.appendChild(grid);
    paint();
  }

  function stat(n, label) {
    return h('li', { class: 'stat' }, [h('span', { class: 'stat-n', text: String(n) }), h('span', { class: 'stat-l', text: label })]);
  }

  function matchStream(s, q) {
    if (!q) { return true; }
    var hay = [s.city, s.title, s.country].concat(s.tags || []).concat(s.cityAliases || []);
    s.clips.forEach(function (c) { hay.push(c.title, c.file); (c.tags || []).forEach(function (t) { hay.push(t); }); });
    return hay.join(' ').toLowerCase().indexOf(q.toLowerCase()) >= 0;
  }

  function fillStreamGrid(grid) {
    var data = store.data();
    dom.clear(grid);
    if (!data.streams.length) {
      grid.appendChild(h('div', { class: 'empty' }, [
        h('h2', { class: 'display', text: 'No streams yet' }),
        h('p', { text: 'Add a stream, then import its screenshots. Or list them in data/streams.json and push.' }),
        h('div', { class: 'empty-actions' }, [
          h('a', { class: 'btn btn-primary', href: '#/tools/streams', text: 'Add a stream' }),
          h('a', { class: 'btn', href: '#/tools/import', text: 'Import clips' })
        ])
      ]));
      return;
    }
    var list = data.streams.filter(function (s) {
      if (vs.country && s.country !== vs.country) { return false; }
      if (vs.fav && !s.clips.some(function (c) { return c.favorite; })) { return false; }
      return matchStream(s, vs.q);
    });
    list = sortStreams(list, vs.sort);
    if (!list.length) { grid.appendChild(h('div', { class: 'empty' }, [h('h2', { class: 'display', text: 'Nothing matches' }), h('p', { text: 'Clear the search or the filters.' })])); return; }
    list.forEach(function (s) { grid.appendChild(streamCard(s)); });
  }

  function streamCard(s) {
    var entries = S.clipEntries(s), status = S.streamStatus(s), max = store.maxClips();
    var mosaic = h('div', { class: 'mosaic' + (entries.length ? '' : ' mosaic-empty') });
    if (entries.length) {
      entries.slice(0, 3).forEach(function (e) {
        var img = h('img', { alt: '', loading: 'lazy', decoding: 'async' });
        store.hydrate(img, s, e.clip, 'thumb');
        mosaic.appendChild(h('div', { class: 'mosaic-cell' }, [img]));
      });
    } else { mosaic.appendChild(h('span', { class: 'mosaic-label', text: 'No clips yet' })); }

    var seg = [], i;
    for (i = 0; i < Math.max(max, entries.length); i++) {
      seg.push(h('span', { class: 'meter-seg' + (i < entries.length ? (i >= max ? ' is-over' : ' is-on') : '') }));
    }
    var dot = status.total === 0 ? 'dot-idle' : (status.untimed || status.issues ? 'dot-warn' : 'dot-ok');
    var label = status.total === 0 ? 'Waiting for clips'
      : status.untimed ? status.total + ' clips, ' + status.untimed + ' without a timestamp'
        : status.issues ? status.total + ' clips, ' + status.issues + ' to check'
          : status.total + (status.total === 1 ? ' clip' : ' clips') + ', all timed';

    var infoId = 'info-' + s.id;
    var info = h('div', { class: 'card-info', id: infoId, hidden: true }, [infoList(s)]);
    var btn = h('button', { class: 'btn', type: 'button', 'aria-expanded': 'false', 'aria-controls': infoId, text: 'Info' });
    btn.addEventListener('click', function () {
      var open = info.hidden;
      info.hidden = !open;
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    });

    return h('article', { class: 'card' }, [
      mosaic,
      h('div', { class: 'card-body' }, [
        h('p', { class: 'card-meta', text: fmtDate(s.date) + '  \u00b7  ' + shortClock(s.startTime) + ' ' + zone(s.utcOffset) }),
        h('h2', { class: 'card-city display', text: s.city }),
        s.title ? h('p', { class: 'card-title', text: s.title }) : null,
        h('div', { class: 'meter', role: 'img', 'aria-label': entries.length + ' of ' + max + ' clips' }, seg),
        h('p', { class: 'status' }, [h('span', { class: 'dot ' + dot }), h('span', { text: label })]),
        h('div', { class: 'card-actions' }, [btn, h('a', { class: 'btn btn-primary', href: link(s.id), text: 'Open clips' })]),
        info
      ])
    ]);
  }

  function infoList(s) {
    var dl = h('dl', { class: 'kv' });
    function add(k, v) { if (v) { dl.appendChild(h('dt', { text: k })); dl.appendChild(h('dd', null, v)); } }
    add('Stream', s.title);
    add('Country', s.country);
    add('Date', fmtDate(s.date));
    add('Started', shortClock(s.startTime) + ' ' + zone(s.utcOffset));
    var dur = T.parseDuration(s.videoDuration);
    add('Video length', dur !== null ? T.fmt(dur) : '');
    if (s.startCorrection) { add('Start correction', s.startCorrection + ' s'); }
    var url = X.safeUrl(s.videoUrl);
    add('Video', url ? h('a', { href: url, target: '_blank', rel: 'noopener noreferrer', text: url.replace(/^https:\/\/(www\.)?/, '') }) : '');
    add('Notes', s.notes);
    add('Tags', (s.tags || []).join(', '));
    return dl;
  }

  /* ---------- one stream ---------- */
  function notFound(what, back, backLabel) {
    main.appendChild(h('div', { class: 'empty' }, [
      h('h2', { class: 'display', text: what + ' not found' }),
      h('a', { class: 'btn btn-primary', href: back, text: backLabel })
    ]));
  }

  function renderStream(id) {
    var s = store.getStream(id);
    if (!s) { notFound('Stream', '#/', 'Back to streams'); return; }
    var entries = S.clipEntries(s), url = X.safeUrl(s.videoUrl), dur = T.parseDuration(s.videoDuration);

    main.appendChild(h('nav', { class: 'crumbs', 'aria-label': 'Breadcrumb' }, [
      h('a', { href: '#/', text: 'Streams' }), h('span', { 'aria-hidden': 'true', text: '/' }), h('span', { text: s.city })
    ]));
    var actions = h('div', { class: 'head-actions' });
    if (url) { actions.appendChild(h('a', { class: 'btn btn-primary', href: url, target: '_blank', rel: 'noopener noreferrer', text: 'Watch the stream' })); }
    actions.appendChild(h('a', { class: 'btn', href: '#/tools/streams', onclick: function () { tools.editId = s.id; }, text: 'Edit stream' }));
    var recap = recapFor(s);
    if (recap) { actions.appendChild(h('a', { class: 'btn', href: recapLink(recap.cid, recap.file), text: 'View recap collage' })); }

    main.appendChild(h('header', { class: 'stream-head' }, [
      h('div', null, [
        h('h1', { class: 'display page-title', text: s.city }),
        h('p', { class: 'lede', text: s.title || '' }),
        h('ul', { class: 'chips' }, [
          s.country ? h('li', { class: 'chip', text: s.country }) : null,
          h('li', { class: 'chip', text: fmtDate(s.date) }),
          h('li', { class: 'chip mono', text: shortClock(s.startTime) + ' ' + zone(s.utcOffset) }),
          dur !== null ? h('li', { class: 'chip mono', text: 'video ' + T.fmt(dur) }) : null
        ])
      ]),
      actions
    ]));

    var tl = timeline(s, entries, dur);
    if (tl) { main.appendChild(tl); }

    var tsFmt = selectEl('ts-fmt', ex.FORMATS.map(function (f) { return [f.id, f.label]; }), 'plain');
    var tsBtn = h('button', { class: 'btn', type: 'button', text: 'Copy timestamps' });
    tsBtn.addEventListener('click', function () {
      dom.copy(ex.timestampText(s, tsFmt.value), function (ok) { dom.toast(ok ? 'Timestamps copied.' : 'Copy failed.', ok ? '' : 'error'); });
    });
    main.appendChild(h('div', { class: 'toolbar' }, [
      h('h2', { class: 'section-title', text: entries.length + (entries.length === 1 ? ' clip' : ' clips') }),
      h('div', { class: 'toolbar-grow' }), h('label', { class: 'sr-only', for: 'ts-fmt', text: 'Timestamp format' }), tsFmt, tsBtn
    ]));

    if (!entries.length) {
      main.appendChild(h('div', { class: 'empty' }, [
        h('h2', { class: 'display', text: 'No clips in this stream yet' }),
        h('p', { text: 'Name screenshots like ' + s.city.toLowerCase().replace(/\s+/g, '_') + '_moment.png and import them.' }),
        h('a', { class: 'btn btn-primary', href: '#/tools/import', text: 'Import clips' })
      ]));
      return;
    }
    var grid = h('div', { class: 'clips-grid' });
    entries.forEach(function (e) { grid.appendChild(clipCard(s, e)); });
    main.appendChild(grid);
  }

  function recapFor(s) {
    var found = null;
    if (!recaps) { return null; }
    recaps.data().countries.forEach(function (c) {
      c.collages.forEach(function (m) { if (m.streamId === s.id && !found) { found = { cid: c.id, file: m.file }; } });
    });
    return found;
  }

  function clipCard(s, e) {
    var img = h('img', { alt: (e.clip.title || e.clip.file), loading: 'lazy', decoding: 'async' });
    store.hydrate(img, s, e.clip, 'thumb');
    var tc = e.r.seconds === null ? 'No timestamp' : T.fmt(e.r.seconds);
    var fav = h('button', {
      class: 'fav', type: 'button', 'aria-pressed': e.clip.favorite ? 'true' : 'false',
      'aria-label': (e.clip.favorite ? 'Remove favorite: ' : 'Favorite: ') + (e.clip.title || e.clip.file), text: e.clip.favorite ? '\u2605' : '\u2606'
    });
    fav.addEventListener('click', function () { store.updateClip(s.id, e.clip.file, { favorite: e.clip.favorite ? '' : true }); });
    return h('div', { class: 'clip' }, [
      h('a', { class: 'clip-open', href: link(s.id, e.clip.file) }, [
        h('span', { class: 'clip-thumb' }, [img]),
        h('span', { class: 'clip-time' + (e.r.seconds === null ? ' is-none' : ''), text: tc }),
        h('span', { class: 'clip-info' }, [
          h('span', { class: 'clip-title', text: e.clip.title || e.clip.file.replace(/\.[^.]+$/, '') }),
          e.r.issue ? h('span', { class: 'clip-issue' }, [h('span', { class: 'dot dot-warn' }), e.r.issue]) : null
        ])
      ]),
      fav
    ]);
  }

  function timeline(s, entries, dur) {
    var timed = entries.filter(function (e) { return e.r.seconds !== null; });
    if (!timed.length && !dur) { return null; }
    var maxSec = dur || Math.max(60, Math.ceil(Math.max.apply(null, timed.map(function (e) { return e.r.seconds; })) * 1.08));
    var steps = [30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 10800], step = steps[steps.length - 1], i;
    for (i = 0; i < steps.length; i++) { if (maxSec / steps[i] <= 12) { step = steps[i]; break; } }
    var track = h('div', { class: 'tl-track' });
    var t;
    for (t = 0; t <= maxSec; t += step) {
      var tick = h('span', { class: 'tl-tick' }, [h('span', { class: 'tl-label', text: T.fmt(t) })]);
      tick.style.left = (t / maxSec * 100) + '%';
      track.appendChild(tick);
    }
    timed.forEach(function (e) {
      var m = h('a', {
        class: 'tl-mark' + (e.r.issue ? ' is-warn' : ''), href: link(s.id, e.clip.file),
        'aria-label': T.fmt(e.r.seconds) + ' ' + (e.clip.title || e.clip.file), title: T.fmt(e.r.seconds) + '  ' + (e.clip.title || e.clip.file)
      });
      m.style.left = (Math.min(e.r.seconds, maxSec) / maxSec * 100) + '%';
      track.appendChild(m);
    });
    return h('section', { class: 'tl', 'aria-label': 'Timeline of clips in the stream' }, [track]);
  }

  /* ---------- Recaps ---------- */
  function renderRecaps(focusId) {
    var data = recaps.data();
    main.appendChild(h('section', { class: 'hero hero-sm' }, [
      h('p', { class: 'eyebrow', text: 'Recaps' }),
      h('h1', { class: 'display hero-title' }, ['One image', h('br'), 'per stream.']),
      h('p', { class: 'lede', text: 'Each collage packs the clips of one stream into a single picture. They are grouped by country, so China can hold Shanghai, Hangzhou, Shenzhen and more.' })
    ]));
    var bar = h('div', { class: 'toolbar' }, [
      h('div', { class: 'toolbar-grow' }, [
        h('ul', { class: 'chips', 'aria-label': 'Jump to a country' }, data.countries.map(function (c) {
          return h('li', null, [h('a', { class: 'chip chip-link', href: recapLink(c.id), text: c.name + ' ' + c.collages.length })]);
        }))
      ]),
      h('a', { class: 'btn btn-primary', href: '#/tools/collage', text: 'Build a collage' })
    ]);
    main.appendChild(bar);

    if (!data.countries.length) {
      main.appendChild(h('div', { class: 'empty' }, [
        h('h2', { class: 'display', text: 'No recap collages yet' }),
        h('p', { text: 'Build one from a stream\u2019s clips, or add a collage image you made elsewhere. To publish, put images in recaps/<country>/ and list them in data/recaps.json.' }),
        h('div', { class: 'empty-actions' }, [h('a', { class: 'btn btn-primary', href: '#/tools/collage', text: 'Open the collage maker' })])
      ]));
      return;
    }
    data.countries.forEach(function (c) {
      var vstream = recaps.virtualStream('recap-' + c.id);
      var grid = h('div', { class: 'recap-grid' });
      vstream.clips.forEach(function (clip) {
        var img = h('img', { alt: clip.title, loading: 'lazy', decoding: 'async' });
        store.hydrate(img, vstream, clip, 'thumb');
        var linked = clip.streamId && store.getStream(clip.streamId);
        grid.appendChild(h('article', { class: 'recap' }, [
          h('a', { class: 'recap-open', href: recapLink(c.id, clip.file), 'aria-label': 'Open collage: ' + clip.title }, [h('span', { class: 'recap-img' }, [img])]),
          h('div', { class: 'recap-body' }, [
            h('h3', { class: 'recap-city display', text: clip.city }),
            h('p', { class: 'card-meta', text: (clip.date ? fmtDate(clip.date) + '  \u00b7  ' : '') + clip.title }),
            linked ? h('a', { class: 'btn btn-sm', href: link(clip.streamId), text: 'Stream clips' }) : null
          ])
        ]));
      });
      main.appendChild(h('section', { class: 'country', id: 'c-' + c.id, 'aria-labelledby': 'h-' + c.id }, [
        h('header', { class: 'country-head' }, [
          h('h2', { class: 'display country-name', id: 'h-' + c.id, text: c.name }),
          h('span', { class: 'chip mono', text: c.collages.length + (c.collages.length === 1 ? ' collage' : ' collages') })
        ]),
        grid
      ]));
    });
    void focusId;
  }

  /* ---------- Tools ---------- */
  function gotoTools(tab) {
    var target = '#/tools/' + tab;
    if (root.location.hash === target) { renderView(parseRoute()); } else { root.location.hash = target; }
  }

  function renderTools(tab) {
    var valid = TOOL_TABS.some(function (t) { return t.id === tab; });
    tab = valid ? tab : 'import';
    main.appendChild(h('header', { class: 'tools-head' }, [
      h('p', { class: 'eyebrow', text: 'Tools' }),
      h('h1', { class: 'display page-title', text: 'Manage the archive' }),
      h('p', { class: 'lede', text: 'Changes stay in this browser until you export them. Commit the exported files to publish.' })
    ]));
    main.appendChild(h('nav', { class: 'tabs', 'aria-label': 'Tools' }, TOOL_TABS.map(function (t) {
      return h('a', { class: 'tab', href: '#/tools/' + t.id, 'aria-current': t.id === tab ? 'page' : null, text: t.label });
    })));
    var panel;
    if (tab === 'streams') { panel = panelStreams(); }
    else if (tab === 'collage') { panel = panelCollage(); }
    else if (tab === 'config') { panel = panelConfig(); }
    else if (tab === 'export') { panel = panelExport(); }
    else { panel = panelImport(); }
    main.appendChild(panel);
  }

  function dropzone(id, text, onFiles) {
    var inp = h('input', { class: 'sr-only', id: id, type: 'file', accept: 'image/*', multiple: true });
    var lab = h('label', { class: 'dropzone', for: id }, [
      h('span', { class: 'dropzone-title', text: text }),
      h('span', { class: 'dropzone-sub', text: 'Drop images here or choose files' }), inp
    ]);
    inp.addEventListener('change', function () { if (inp.files && inp.files.length) { onFiles(inp.files); inp.value = ''; } });
    lab.addEventListener('dragover', function (e) { e.preventDefault(); lab.classList.add('is-over'); });
    lab.addEventListener('dragleave', function () { lab.classList.remove('is-over'); });
    lab.addEventListener('drop', function (e) {
      e.preventDefault();
      lab.classList.remove('is-over');
      if (e.dataTransfer && e.dataTransfer.files.length) { onFiles(e.dataTransfer.files); }
    });
    return lab;
  }

  function isImageFile(f) { return /^image\//.test(f.type) || /\.(png|jpe?g|webp|gif|avif)$/i.test(f.name); }

  function makeThumb(file, cb) {
    var url = URL.createObjectURL(file), img = new Image();
    img.onload = function () {
      URL.revokeObjectURL(url);
      collage.makeThumb(img, function (b, ext) { cb(b, ext, img.naturalWidth, img.naturalHeight); });
    };
    img.onerror = function () { URL.revokeObjectURL(url); cb(null, null, 0, 0); };
    img.src = url;
  }

  /* --- Import clips --- */
  function pickStream(matches, lm, off) {
    if (!matches.length) { return null; }
    if (lm !== null && matches.length > 1) {
      var day = T.isoFromEpoch(lm, off).slice(0, 10), i;
      for (i = 0; i < matches.length; i++) { if (matches[i].date === day) { return matches[i]; } }
    }
    return sortStreams(matches, 'date-desc')[0];
  }

  function buildRows(files) {
    var streams = store.data().streams, off = T.parseOffset(tools.offset);
    if (off === null) { off = T.parseOffset(browserOffset()); }
    var rows = [];
    Array.prototype.forEach.call(files, function (f) {
      if (!isImageFile(f)) { return; }
      var p = S.parseFilename(f.name, streams), lm = f.lastModified ? Math.floor(f.lastModified / 1000) : null;
      var st = pickStream(p.matches, lm, off);
      rows.push({
        file: f, name: X.cleanFileName(f.name), streamId: st ? st.id : '', title: S.titleCase(p.context),
        lm: lm, captured: lm === null ? '' : T.isoFromEpoch(lm, off), edited: false, url: URL.createObjectURL(f)
      });
    });
    return rows;
  }

  function rowState(row) {
    var st = row.streamId ? store.getStream(row.streamId) : null;
    if (!X.safeFile(row.name)) { return { kind: 'error', text: 'Unsupported file name or type' }; }
    if (!st) { return { kind: 'error', text: 'Pick a stream' }; }
    var r = T.resolveClip(st, { capturedAt: row.captured });
    if (r.issue && /^(Invalid|No time)/.test(r.issue)) { return { kind: 'error', text: r.issue }; }
    if (r.issue) { return { kind: 'warn', text: r.issue + ' (' + (r.seconds === null ? '--' : T.fmt(r.seconds)) + ')' }; }
    return { kind: 'ok', text: 'Timecode ' + T.fmt(r.seconds) };
  }

  function panelImport() {
    var streams = store.data().streams;
    if (!tools.offset) { tools.offset = browserOffset(); }
    var wrap = h('div', { class: 'panel' });
    if (!streams.length) { wrap.appendChild(notice('Add a stream first (Streams tab). Clips are matched to a stream by the city at the start of the file name.', 'warn')); }

    var offIn = input('imp-off', { class: 'input mono', value: tools.offset, spellcheck: 'false', 'aria-describedby': 'imp-off-hint' });
    wrap.appendChild(h('div', { class: 'card-plain' }, [
      h('h2', { class: 'section-title', text: 'Screenshots' }),
      h('p', { class: 'hint', text: 'Name files city_context.png, for example shanghai_ronaldo.png or hong_kong_street_food.png. Up to ' + store.maxClips() + ' clips per stream.' }),
      field('imp-off', 'Time zone of the file dates', offIn, 'Screenshots have no time in their name, so the capture time comes from when the file was saved, read in this zone.')
    ]));
    var area = h('div', { class: 'import-area' });
    var addBtn = h('button', { class: 'btn btn-primary', type: 'button', text: 'Add clips to the archive', disabled: true });
    var clearBtn = h('button', { class: 'btn', type: 'button', text: 'Clear list', disabled: true });
    var msg = h('p', { class: 'form-msg', role: 'status' });

    function refresh() {
      var bad = tools.rows.some(function (r) { return rowState(r).kind === 'error'; });
      addBtn.disabled = !tools.rows.length || bad;
      clearBtn.disabled = !tools.rows.length;
      var counts = {};
      tools.rows.forEach(function (r) { if (r.streamId) { counts[r.streamId] = (counts[r.streamId] || 0) + 1; } });
      var over = [];
      Object.keys(counts).forEach(function (id) {
        var st = store.getStream(id), existing = 0;
        tools.rows.forEach(function (r) { if (r.streamId === id && !store.findClip(st, r.name)) { existing++; } });
        if (st.clips.length + existing > store.maxClips()) { over.push(st.city); }
      });
      msg.className = 'form-msg' + (over.length ? ' is-warn' : '');
      msg.textContent = over.length ? 'Over the limit of ' + store.maxClips() + ' clips for: ' + over.join(', ') + '. You can still add them.' : '';
    }

    function paintRows() {
      dom.clear(area);
      if (!tools.rows.length) { refresh(); return; }
      var tbody = h('tbody');
      tools.rows.forEach(function (row) {
        var sel = h('select', { class: 'select', 'aria-label': 'Stream for ' + row.name, value: row.streamId },
          [h('option', { value: '', text: 'Choose a stream' })].concat(streams.map(function (s) { return h('option', { value: s.id, text: s.city + ' - ' + s.date }); })));
        var title = h('input', { class: 'input', type: 'text', value: row.title, maxlength: '80', 'aria-label': 'Title for ' + row.name, autocomplete: 'off' });
        var cap = h('input', { class: 'input mono', type: 'text', value: row.captured, 'aria-label': 'Capture time for ' + row.name, autocomplete: 'off', spellcheck: 'false', placeholder: '2026-12-08T19:58:12+07:00' });
        var status = h('span', { class: 'row-status' });
        function paintStatus() {
          var s = rowState(row);
          status.className = 'row-status is-' + s.kind;
          dom.clear(status);
          status.appendChild(h('span', { class: 'dot ' + (s.kind === 'ok' ? 'dot-ok' : s.kind === 'warn' ? 'dot-warn' : 'dot-err') }));
          status.appendChild(document.createTextNode(s.text));
          refresh();
        }
        sel.addEventListener('change', function () { row.streamId = sel.value; paintStatus(); });
        title.addEventListener('input', function () { row.title = title.value; });
        cap.addEventListener('input', function () { row.captured = cap.value; row.edited = true; paintStatus(); });
        row.capEl = cap;
        row.paint = paintStatus;
        paintStatus();
        tbody.appendChild(h('tr', null, [
          h('td', null, [h('img', { class: 'row-img', src: row.url, alt: '' })]),
          h('td', { class: 'mono', text: row.name }), h('td', null, [sel]), h('td', null, [title]), h('td', null, [cap]), h('td', null, [status])
        ]));
      });
      area.appendChild(h('div', { class: 'table-wrap' }, [
        h('table', { class: 'table' }, [
          h('thead', null, [h('tr', null, ['Preview', 'File', 'Stream', 'Title', 'Captured at', 'Status'].map(function (t) { return h('th', { scope: 'col', text: t }); }))]),
          tbody
        ])
      ]));
      refresh();
    }

    offIn.addEventListener('input', function () {
      tools.offset = offIn.value;
      var off = T.parseOffset(tools.offset);
      if (off === null) { return; }
      tools.rows.forEach(function (r) {
        if (!r.edited && r.lm !== null) { r.captured = T.isoFromEpoch(r.lm, off); if (r.capEl) { r.capEl.value = r.captured; } }
        if (r.paint) { r.paint(); }
      });
    });
    wrap.appendChild(dropzone('imp-files', 'Add screenshots', function (files) {
      var fresh = buildRows(files);
      if (!fresh.length) { dom.toast('Those files are not images.', 'error'); return; }
      tools.rows = tools.rows.concat(fresh);
      paintRows();
    }));
    wrap.appendChild(area);
    wrap.appendChild(msg);
    wrap.appendChild(h('div', { class: 'form-actions' }, [addBtn, clearBtn]));

    clearBtn.addEventListener('click', function () {
      tools.rows.forEach(function (r) { URL.revokeObjectURL(r.url); });
      tools.rows = [];
      paintRows();
    });
    addBtn.addEventListener('click', function () {
      addBtn.disabled = true;
      addBtn.textContent = 'Adding...';
      var items = [], rows = tools.rows.slice(), n = 0;
      (function next() {
        if (n >= rows.length) {
          store.addLocalClips(items, function (err) {
            if (err) { dom.toast(err.message, 'error'); addBtn.textContent = 'Add clips to the archive'; refresh(); return; }
            dom.toast(items.length + (items.length === 1 ? ' clip' : ' clips') + ' added in this browser.');
            rows.forEach(function (r) { URL.revokeObjectURL(r.url); });
            tools.rows = [];
            gotoTools('import');
          });
          return;
        }
        var row = rows[n++], base = row.name.replace(/\.[^.]+$/, '');
        makeThumb(row.file, function (tb, ext) {
          var clip = { file: row.name, title: row.title.trim(), capturedAt: row.captured.trim(), tags: [], favorite: false, note: '' };
          if (tb && ext) { clip.thumb = 'thumbs/' + X.cleanFileName(base) + '.' + ext; }
          items.push({ streamId: row.streamId, clip: clip, full: row.file, thumb: tb });
          next();
        });
      })();
    });
    paintRows();
    return wrap;
  }

  /* --- Streams --- */
  function panelStreams() {
    var wrap = h('div', { class: 'panel' }), streams = store.data().streams;
    var editing = tools.editId ? store.getStream(tools.editId) : null;
    if (tools.editId && !editing) { tools.editId = null; }

    var list = h('div', { class: 'card-plain' }, [h('h2', { class: 'section-title', text: 'Streams in the archive' })]);
    if (!streams.length) { list.appendChild(h('p', { class: 'hint', text: 'None yet. Use the form below.' })); }
    else {
      var tb = h('tbody');
      sortStreams(streams, 'date-desc').forEach(function (s) {
        tb.appendChild(h('tr', null, [
          h('td', { text: s.city }), h('td', { class: 'mono', text: s.date }), h('td', { class: 'mono', text: String(s.clips.length) }),
          h('td', null, [h('div', { class: 'row-actions' }, [
            h('button', { class: 'btn btn-sm', type: 'button', text: 'Edit', onclick: function () { tools.editId = s.id; gotoTools('streams'); } }),
            h('button', {
              class: 'btn btn-sm btn-danger', type: 'button', text: 'Delete',
              onclick: function () {
                if (root.confirm('Delete the stream "' + s.city + '" and its ' + s.clips.length + ' clips from this archive? Files already in the repo are not touched.')) {
                  store.deleteStream(s.id, function () { dom.toast('Stream deleted.'); gotoTools('streams'); });
                }
              }
            })
          ])])
        ]));
      });
      list.appendChild(h('div', { class: 'table-wrap' }, [h('table', { class: 'table' }, [
        h('thead', null, [h('tr', null, ['City', 'Date', 'Clips', ''].map(function (t) { return h('th', { scope: 'col', text: t }); }))]), tb
      ])]));
    }
    wrap.appendChild(list);

    var v = editing || { utcOffset: browserOffset() };
    var f = {
      city: input('s-city', { value: v.city || '', maxlength: '60', required: true }),
      country: input('s-country', { value: v.country || '', maxlength: '60' }),
      title: input('s-title', { value: v.title || '', maxlength: '120' }),
      date: input('s-date', { class: 'input mono', type: 'date', value: v.date || '' }),
      start: input('s-start', { class: 'input mono', type: 'time', step: '1', value: v.startTime || '' }),
      off: input('s-off', { class: 'input mono', value: v.utcOffset || '', spellcheck: 'false' }),
      url: input('s-url', { class: 'input mono', type: 'url', value: v.videoUrl || '', spellcheck: 'false', placeholder: 'https://www.youtube.com/watch?v=...' }),
      dur: input('s-dur', { class: 'input mono', value: v.videoDuration === undefined ? '' : String(v.videoDuration), placeholder: 'H:MM:SS', spellcheck: 'false' }),
      corr: input('s-corr', { class: 'input mono', type: 'number', step: '1', value: v.startCorrection === undefined ? '' : String(v.startCorrection) }),
      alias: input('s-alias', { value: (v.cityAliases || []).join(', ') }),
      tags: input('s-tags', { value: (v.tags || []).join(', ') })
    };
    var notes = h('textarea', { class: 'input', id: 's-notes', rows: '3', maxlength: '400' });
    notes.value = v.notes || '';
    var msg = h('div', { class: 'form-msg', role: 'status' });

    var form = h('form', { class: 'form card-plain', novalidate: true }, [
      h('h2', { class: 'section-title', text: editing ? 'Edit ' + editing.city : 'Add a stream' }),
      h('div', { class: 'form-grid' }, [
        field('s-city', 'City', f.city, 'Used to match screenshot file names.'),
        field('s-country', 'Country', f.country, 'Groups the recap collages.'),
        field('s-title', 'Stream title', f.title),
        field('s-date', 'Stream date', f.date, 'Local date the stream started.'),
        field('s-start', 'Stream start time', f.start, 'Local clock time the stream went live.'),
        field('s-off', 'UTC offset of that clock', f.off, 'For example +08:00 in China, +07:00 in Jakarta.'),
        field('s-url', 'Video link', f.url, 'Full https link. YouTube links get timestamp deep links.'),
        field('s-dur', 'Video length (optional)', f.dur, 'Flags clips that fall after the end.'),
        field('s-corr', 'Start correction in seconds (optional)', f.corr, 'Add when your recording started before (negative) or after (positive) the stream.'),
        field('s-alias', 'City aliases (optional)', f.alias, 'Other spellings used in file names, comma separated.'),
        field('s-tags', 'Tags (optional)', f.tags),
        field('s-notes', 'Notes (optional)', notes)
      ]),
      msg,
      h('div', { class: 'form-actions' }, [
        h('button', { class: 'btn btn-primary', type: 'submit', text: editing ? 'Save changes' : 'Add stream' }),
        editing ? h('button', { class: 'btn', type: 'button', text: 'Cancel', onclick: function () { tools.editId = null; gotoTools('streams'); } }) : null
      ])
    ]);
    function csv(s) { return s.split(',').map(function (t) { return t.trim(); }).filter(Boolean); }
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var s = {
        id: editing ? editing.id : '', title: f.title.value.trim(), city: f.city.value.trim(), country: f.country.value.trim(),
        date: f.date.value.trim(), startTime: f.start.value.trim(), utcOffset: f.off.value.trim(), videoUrl: f.url.value.trim(),
        videoDuration: f.dur.value.trim(), cityAliases: csv(f.alias.value), tags: csv(f.tags.value), notes: notes.value.trim()
      };
      if (f.corr.value.trim() !== '') { s.startCorrection = Number(f.corr.value); }
      ['title', 'country', 'videoUrl', 'videoDuration', 'notes'].forEach(function (k) { if (s[k] === '') { delete s[k]; } });
      if (!editing) {
        var base = X.slug(s.city + '-' + s.date) || 'stream', id = base, n = 2;
        while (store.getStream(id)) { id = base + '-' + n; n++; }
        s.id = id;
      }
      var probe = JSON.parse(JSON.stringify(store.data()));
      s.clips = editing ? editing.clips : [];
      var at = -1;
      probe.streams.forEach(function (x, i) { if (x.id === s.id) { at = i; } });
      if (at >= 0) { probe.streams[at] = s; } else { probe.streams.push(s); at = probe.streams.length - 1; }
      var prefix = 'streams[' + at + ']';
      var errs = S.validate(probe).errors.filter(function (x) { return x.path.indexOf(prefix) === 0 && x.path.indexOf('.clips') < 0; });
      if (errs.length) {
        dom.clear(msg);
        msg.className = 'form-msg is-error';
        errs.forEach(function (x) { msg.appendChild(h('div', { text: x.path.replace(prefix + '.', '') + ': ' + x.msg })); });
        return;
      }
      if (!store.upsertStream(s)) { dom.toast('Could not save (browser storage is full or blocked).', 'error'); return; }
      dom.toast(editing ? 'Stream saved in this browser.' : 'Stream added in this browser.');
      tools.editId = null;
      gotoTools('streams');
    });
    wrap.appendChild(form);
    return wrap;
  }

  /* --- Collage maker --- */
  function panelCollage() {
    var wrap = h('div', { class: 'panel' }), cs = tools.collage;
    var withClips = store.data().streams.filter(function (s) { return s.clips.length; });

    var maker = h('div', { class: 'card-plain' }, [
      h('h2', { class: 'section-title', text: 'Build a recap from a stream' }),
      h('p', { class: 'hint', text: 'Packs the clips of one stream into a single image. Save it to the recaps, or download the PNG.' })
    ]);
    if (!withClips.length) {
      maker.appendChild(notice('No stream has clips yet. Import some first.', 'warn'));
    } else {
      if (!cs.streamId || !store.getStream(cs.streamId) || !store.getStream(cs.streamId).clips.length) { cs.streamId = withClips[0].id; cs.files = null; cs.result = null; }
      var stream = store.getStream(cs.streamId), entries = S.clipEntries(stream);
      if (!cs.files) { cs.files = entries.slice(0, 12).map(function (e) { return e.clip.file; }); }

      var selStream = h('select', { class: 'select', id: 'cm-stream', value: cs.streamId }, withClips.map(function (s) { return h('option', { value: s.id, text: s.city + ' - ' + s.date }); }));
      selStream.addEventListener('change', function () { cs.streamId = selStream.value; cs.files = null; cs.result = null; cs.hero = ''; gotoTools('collage'); });
      var aspect = selectEl('cm-aspect', Object.keys(collage.PRESETS).map(function (k) { return [k, collage.PRESETS[k].label]; }), cs.aspect);
      var scale = selectEl('cm-scale', [['1', 'Standard (1x)'], ['2', 'High resolution (2x)']], String(cs.scale));
      var mode = selectEl('cm-mode', [['grid', 'Even grid'], ['featured', 'One featured clip']], cs.mode);
      var hero = h('select', { class: 'select', id: 'cm-hero', value: cs.hero }, [h('option', { value: '', text: 'First favorite, else first clip' })].concat(entries.map(function (e) { return h('option', { value: e.clip.file, text: e.clip.title || e.clip.file }); })));
      var heroField = field('cm-hero', 'Featured clip', hero);
      heroField.hidden = cs.mode !== 'featured';
      aspect.addEventListener('change', function () { cs.aspect = aspect.value; });
      scale.addEventListener('change', function () { cs.scale = Number(scale.value); });
      mode.addEventListener('change', function () { cs.mode = mode.value; heroField.hidden = cs.mode !== 'featured'; });
      hero.addEventListener('change', function () { cs.hero = hero.value; });

      var checks = h('ul', { class: 'check-list' }, entries.map(function (e, i) {
        var id = 'cm-c' + i;
        var cb = h('input', { type: 'checkbox', id: id, checked: cs.files.indexOf(e.clip.file) >= 0 });
        cb.addEventListener('change', function () {
          var at = cs.files.indexOf(e.clip.file);
          if (cb.checked && at < 0) { cs.files.push(e.clip.file); }
          if (!cb.checked && at >= 0) { cs.files.splice(at, 1); }
        });
        return h('li', null, [cb, h('label', { for: id }, [h('span', { class: 'mono', text: e.r.seconds === null ? '--:--' : T.fmt(e.r.seconds) }), ' ', e.clip.title || e.clip.file])]);
      }));
      var optHeader = h('input', { type: 'checkbox', id: 'cm-header', checked: cs.header });
      var optLabels = h('input', { type: 'checkbox', id: 'cm-labels', checked: cs.labels });
      optHeader.addEventListener('change', function () { cs.header = optHeader.checked; });
      optLabels.addEventListener('change', function () { cs.labels = optLabels.checked; });

      var preview = h('div', { class: 'collage-preview', 'aria-live': 'polite' });
      var msg = h('p', { class: 'form-msg', role: 'status' });
      var go = h('button', { class: 'btn btn-primary', type: 'button', text: cs.result ? 'Rebuild' : 'Build collage' });
      go.addEventListener('click', function () {
        if (!cs.files.length) { msg.textContent = 'Pick at least one clip.'; msg.className = 'form-msg is-error'; return; }
        go.disabled = true; msg.className = 'form-msg'; msg.textContent = 'Building...';
        collage.render(stream, { files: cs.files, aspect: cs.aspect, scale: cs.scale, mode: cs.mode, heroFile: cs.hero, header: cs.header, labels: cs.labels }, function (err, res) {
          go.disabled = false;
          if (err) { msg.textContent = err.message; msg.className = 'form-msg is-error'; return; }
          msg.textContent = '';
          cs.result = { canvas: res.canvas, width: res.width, height: res.height, streamId: stream.id };
          gotoTools('collage');
        });
      });

      maker.appendChild(h('div', { class: 'form-grid' }, [
        field('cm-stream', 'Stream', selStream), field('cm-aspect', 'Shape', aspect), field('cm-scale', 'Size', scale), field('cm-mode', 'Layout', mode), heroField
      ]));
      maker.appendChild(h('fieldset', { class: 'fieldset' }, [h('legend', { text: 'Clips in the collage' }), checks]));
      maker.appendChild(h('div', { class: 'check-row' }, [
        h('span', null, [optHeader, h('label', { for: 'cm-header', text: 'City header' })]),
        h('span', null, [optLabels, h('label', { for: 'cm-labels', text: 'Timecode on each clip' })])
      ]));
      maker.appendChild(msg);
      maker.appendChild(h('div', { class: 'form-actions' }, [go]));
      maker.appendChild(preview);

      if (cs.result && cs.result.streamId === stream.id) {
        var canvas = cs.result.canvas;
        canvas.className = 'collage-canvas';
        canvas.setAttribute('role', 'img');
        canvas.setAttribute('aria-label', 'Collage preview for ' + stream.city);
        preview.appendChild(canvas);
        preview.appendChild(h('p', { class: 'hint mono', text: cs.result.width + ' x ' + cs.result.height + ' px' }));
        maker.appendChild(saveForm(stream, canvas));
      }
    }
    wrap.appendChild(maker);

    wrap.appendChild(madeImagesCard());
    wrap.appendChild(countriesCard());
    return wrap;
  }

  function saveForm(stream, canvas) {
    var country = input('sv-country', { value: stream.country || '', list: 'sv-countries', maxlength: '60' });
    var dl = h('datalist', { id: 'sv-countries' }, recaps.data().countries.map(function (c) { return h('option', { value: c.name }); }));
    var city = input('sv-city', { value: stream.city, maxlength: '60' });
    var title = input('sv-title', { value: stream.city + ' recap', maxlength: '80' });
    var file = input('sv-file', { class: 'input mono', value: (X.slug(stream.city) || 'recap') + '-recap.png', spellcheck: 'false' });
    var msg = h('p', { class: 'form-msg', role: 'status' });
    var save = h('button', { class: 'btn btn-primary', type: 'button', text: 'Save to recaps' });
    var dlBtn = h('button', { class: 'btn', type: 'button', text: 'Download PNG' });

    function toBlob(cb) { canvas.toBlob(function (b) { cb(b); }, 'image/png'); }
    dlBtn.addEventListener('click', function () {
      toBlob(function (b) { if (!b) { dom.toast('Could not create the PNG.', 'error'); return; } dom.download(b, X.cleanFileName(file.value) || 'recap.png'); });
    });
    save.addEventListener('click', function () {
      var fname = X.cleanFileName(file.value.trim());
      if (!/\.png$/i.test(fname)) { fname += '.png'; }
      if (!country.value.trim() || !city.value.trim()) { msg.textContent = 'Country and city are required.'; msg.className = 'form-msg is-error'; return; }
      if (!X.safeFile(fname)) { msg.textContent = 'File name has unsupported characters.'; msg.className = 'form-msg is-error'; return; }
      save.disabled = true;
      toBlob(function (b) {
        if (!b) { save.disabled = false; msg.textContent = 'Could not create the PNG.'; msg.className = 'form-msg is-error'; return; }
        collage.makeThumb(canvas, function (tb, ext) {
          recaps.addCollage({
            countryName: country.value, city: city.value, title: title.value, date: stream.date, streamId: stream.id,
            file: fname, full: b, thumb: tb, thumbName: tb ? 'thumbs/' + X.cleanFileName(fname.replace(/\.[^.]+$/, '')) + '.' + ext : ''
          }, function (err) {
            save.disabled = false;
            if (err) { msg.textContent = err.message; msg.className = 'form-msg is-error'; return; }
            dom.toast('Collage saved to the recaps in this browser.');
            root.location.hash = recapLink(X.slug(country.value), null);
          });
        });
      });
    });
    return h('div', { class: 'form save-form' }, [
      h('h3', { class: 'section-title', text: 'Save this collage' }),
      h('div', { class: 'form-grid' }, [
        field('sv-country', 'Country', country), field('sv-city', 'City', city), field('sv-title', 'Title', title), field('sv-file', 'File name', file)
      ]), dl, msg, h('div', { class: 'form-actions' }, [save, dlBtn])
    ]);
  }

  function madeImagesCard() {
    var streams = store.data().streams, box = h('div', { class: 'card-plain' }, [
      h('h2', { class: 'section-title', text: 'Add a collage you made elsewhere' }),
      h('p', { class: 'hint', text: 'Drop finished collage images. The city is read from the file name (shanghai_recap.png) and matched to a stream for the country.' })
    ]);
    var area = h('div', { class: 'import-area' });
    var addBtn = h('button', { class: 'btn btn-primary', type: 'button', text: 'Add to recaps', disabled: true });
    var msg = h('p', { class: 'form-msg', role: 'status' });

    function bad(r) { return !r.country.trim() || !r.city.trim() || !X.safeFile(r.name) || (r.date.trim() && !T.parseDate(r.date.trim())); }
    function refresh() { addBtn.disabled = !tools.mades.length || tools.mades.some(bad); }

    function paint() {
      dom.clear(area);
      if (!tools.mades.length) { refresh(); return; }
      var tb = h('tbody');
      tools.mades.forEach(function (r) {
        var country = h('input', { class: 'input', type: 'text', value: r.country, 'aria-label': 'Country for ' + r.name, autocomplete: 'off', maxlength: '60' });
        var city = h('input', { class: 'input', type: 'text', value: r.city, 'aria-label': 'City for ' + r.name, autocomplete: 'off', maxlength: '60' });
        var title = h('input', { class: 'input', type: 'text', value: r.title, 'aria-label': 'Title for ' + r.name, autocomplete: 'off', maxlength: '80' });
        var date = h('input', { class: 'input mono', type: 'text', value: r.date, 'aria-label': 'Date for ' + r.name, placeholder: 'YYYY-MM-DD', autocomplete: 'off', spellcheck: 'false' });
        country.addEventListener('input', function () { r.country = country.value; refresh(); });
        city.addEventListener('input', function () { r.city = city.value; refresh(); });
        title.addEventListener('input', function () { r.title = title.value; });
        date.addEventListener('input', function () { r.date = date.value; refresh(); });
        tb.appendChild(h('tr', null, [
          h('td', null, [h('img', { class: 'row-img', src: r.url, alt: '' })]), h('td', { class: 'mono', text: r.name }),
          h('td', null, [country]), h('td', null, [city]), h('td', null, [title]), h('td', null, [date])
        ]));
      });
      area.appendChild(h('div', { class: 'table-wrap' }, [h('table', { class: 'table' }, [
        h('thead', null, [h('tr', null, ['Preview', 'File', 'Country', 'City', 'Title', 'Stream date'].map(function (t) { return h('th', { scope: 'col', text: t }); }))]), tb
      ])]));
      refresh();
    }
    box.appendChild(dropzone('mk-files', 'Add collage images', function (files) {
      Array.prototype.forEach.call(files, function (f) {
        if (!isImageFile(f)) { return; }
        var p = S.parseFilename(f.name, streams), st = p.matches[0] || null;
        tools.mades.push({
          file: f, name: X.cleanFileName(f.name), country: st ? (st.country || '') : '', city: st ? st.city : S.titleCase(p.city),
          title: st ? st.city + ' recap' : '', date: st ? st.date : '', streamId: st ? st.id : '', url: URL.createObjectURL(f)
        });
      });
      paint();
    }));
    box.appendChild(area);
    box.appendChild(msg);
    box.appendChild(h('div', { class: 'form-actions' }, [addBtn]));
    addBtn.addEventListener('click', function () {
      addBtn.disabled = true;
      var rows = tools.mades.slice(), n = 0;
      (function next() {
        if (n >= rows.length) {
          rows.forEach(function (r) { URL.revokeObjectURL(r.url); });
          tools.mades = [];
          dom.toast(rows.length + (rows.length === 1 ? ' collage' : ' collages') + ' added in this browser.');
          gotoTools('collage');
          return;
        }
        var r = rows[n++];
        makeThumb(r.file, function (tb, ext) {
          recaps.addCollage({
            countryName: r.country, city: r.city, title: r.title.trim() || r.city + ' recap', date: r.date.trim(), streamId: r.streamId,
            file: r.name, full: r.file, thumb: tb, thumbName: tb ? 'thumbs/' + X.cleanFileName(r.name.replace(/\.[^.]+$/, '')) + '.' + ext : ''
          }, function (err) {
            if (err) { dom.toast(err.message, 'error'); }
            next();
          });
        });
      })();
    });
    paint();
    return box;
  }

  function countriesCard() {
    var box = h('div', { class: 'card-plain' }, [h('h2', { class: 'section-title', text: 'Countries in the recaps' })]);
    var data = recaps.data();
    if (!data.countries.length) { box.appendChild(h('p', { class: 'hint', text: 'None yet.' })); return box; }
    var tb = h('tbody');
    data.countries.forEach(function (c) {
      tb.appendChild(h('tr', null, [
        h('td', null, [h('a', { href: recapLink(c.id), text: c.name })]), h('td', { class: 'mono', text: String(c.collages.length) }),
        h('td', null, [h('div', { class: 'row-actions' }, [h('button', {
          class: 'btn btn-sm btn-danger', type: 'button', text: 'Delete',
          onclick: function () {
            if (root.confirm('Delete ' + c.name + ' and its ' + c.collages.length + ' collages from the recaps? Files already in the repo are not touched.')) {
              recaps.removeCountry(c.id, function () { dom.toast('Country deleted.'); gotoTools('collage'); });
            }
          }
        })])])
      ]));
    });
    box.appendChild(h('div', { class: 'table-wrap' }, [h('table', { class: 'table' }, [
      h('thead', null, [h('tr', null, ['Country', 'Collages', ''].map(function (t) { return h('th', { scope: 'col', text: t }); }))]), tb
    ])]));
    return box;
  }

  /* --- Config --- */
  function panelConfig() {
    var wrap = h('div', { class: 'panel' }), which = tools.cfgWhich;
    function current() { return which === 'streams' ? store.data() : recaps.data(); }
    var area = h('textarea', { class: 'input code-area', id: 'cfg-text', rows: '22', spellcheck: 'false', 'aria-label': which === 'streams' ? 'Clips config JSON' : 'Recaps config JSON' });
    area.value = JSON.stringify(current(), null, 2);
    var results = h('div', { class: 'results', role: 'status' });

    function show(res, applied) {
      dom.clear(results);
      if (!res.errors.length && !res.warnings.length) { results.appendChild(notice(applied ? 'Applied. No problems found.' : 'Valid. No problems found.', 'ok')); return; }
      res.errors.forEach(function (x) { results.appendChild(h('p', { class: 'issue is-error' }, [h('span', { class: 'dot dot-err' }), h('span', { class: 'mono', text: x.path }), ' ' + x.msg])); });
      res.warnings.forEach(function (x) { results.appendChild(h('p', { class: 'issue is-warn' }, [h('span', { class: 'dot dot-warn' }), h('span', { class: 'mono', text: x.path }), ' ' + x.msg])); });
      if (applied) { results.insertBefore(notice(res.errors.length ? 'Not applied.' : 'Applied with warnings.', res.errors.length ? 'error' : 'warn'), results.firstChild); }
    }
    function check() {
      var raw;
      try { raw = JSON.parse(area.value); }
      catch (e) { return { parsed: null, res: { errors: [{ path: '$', msg: 'Not valid JSON: ' + e.message }], warnings: [] } }; }
      return { parsed: raw, res: which === 'streams' ? S.validate(raw) : S.validateRecaps(raw, store.data()) };
    }

    var pick = h('div', { class: 'segmented', role: 'group', 'aria-label': 'Which config' }, [
      h('button', { class: 'seg', type: 'button', 'aria-pressed': which === 'streams' ? 'true' : 'false', text: 'Clips (data/streams.json)', onclick: function () { tools.cfgWhich = 'streams'; gotoTools('config'); } }),
      h('button', { class: 'seg', type: 'button', 'aria-pressed': which === 'recaps' ? 'true' : 'false', text: 'Recaps (data/recaps.json)', onclick: function () { tools.cfgWhich = 'recaps'; gotoTools('config'); } })
    ]);
    wrap.appendChild(h('div', { class: 'card-plain' }, [
      h('h2', { class: 'section-title', text: 'Config' }), pick,
      h('p', { class: 'hint', text: 'Clips and recap collages live in two separate files. Entries marked "local": true hold images stored in this browser only; they are removed on export.' }),
      area, results,
      h('div', { class: 'form-actions' }, [
        h('button', { class: 'btn', type: 'button', text: 'Validate', onclick: function () { show(check().res, false); } }),
        h('button', {
          class: 'btn btn-primary', type: 'button', text: 'Apply',
          onclick: function () {
            var c = check();
            show(c.res, true);
            if (c.res.errors.length) { return; }
            var ok = which === 'streams' ? store.replaceData(c.parsed) : recaps.replaceData(c.parsed);
            if (!ok) { dom.toast('Could not save (browser storage is full or blocked).', 'error'); }
          }
        }),
        h('button', { class: 'btn', type: 'button', text: 'Reload current', onclick: function () { area.value = JSON.stringify(current(), null, 2); dom.clear(results); } }),
        h('button', { class: 'btn', type: 'button', text: 'Download', onclick: function () { dom.download(ex.toJson(which === 'streams' ? store.cleanData() : recaps.cleanData()), which === 'streams' ? 'streams.json' : 'recaps.json', 'application/json'); } })
      ])
    ]));
    return wrap;
  }

  /* --- Export --- */
  function panelExport() {
    var wrap = h('div', { class: 'panel' }), streams = store.data().streams;
    var progress = h('p', { class: 'form-msg', role: 'status' });
    var zipBtn = h('button', { class: 'btn btn-primary', type: 'button', text: 'Download full ZIP' });
    zipBtn.addEventListener('click', function () {
      zipBtn.disabled = true;
      ex.buildZip(function (i, n) { progress.className = 'form-msg'; progress.textContent = 'Reading image ' + i + ' of ' + n + '...'; }, function (err, res) {
        zipBtn.disabled = false;
        if (err) { progress.textContent = err.message; progress.className = 'form-msg is-error'; return; }
        dom.download(res.blob, 'ishowspeed-asia-clips.zip');
        progress.className = 'form-msg';
        progress.textContent = res.files + ' files in the ZIP (' + dom.fmtBytes(res.blob.size) + ')' + (res.skipped ? ', ' + res.skipped + ' could not be read and were left out.' : '.');
      });
    });
    wrap.appendChild(h('div', { class: 'card-plain' }, [
      h('h2', { class: 'section-title', text: 'Publish' }),
      h('p', { class: 'hint', text: 'The ZIP holds data/streams.json, data/recaps.json, clips/<stream>/ and recaps/<country>/. Unzip it over the repo root, commit and push.' }),
      h('div', { class: 'form-actions' }, [
        zipBtn,
        h('button', { class: 'btn', type: 'button', text: 'streams.json', onclick: function () { dom.download(ex.toJson(store.cleanData()), 'streams.json', 'application/json'); } }),
        h('button', { class: 'btn', type: 'button', text: 'recaps.json', onclick: function () { dom.download(ex.toJson(recaps.cleanData()), 'recaps.json', 'application/json'); } }),
        h('button', { class: 'btn', type: 'button', text: 'CSV of all clips', onclick: function () { dom.download(ex.toCsv(store.cleanData()), 'ishowspeed-asia-clips.csv', 'text/csv'); } })
      ]), progress
    ]));

    var ts = h('div', { class: 'card-plain' }, [h('h2', { class: 'section-title', text: 'Timestamp list' })]);
    if (!streams.length) { ts.appendChild(h('p', { class: 'hint', text: 'Add a stream with clips to build a list.' })); }
    else {
      var sSel = h('select', { class: 'select', id: 'ts-stream' }, streams.map(function (s) { return h('option', { value: s.id, text: s.city + ' - ' + s.date }); }));
      var fSel = selectEl('ts-format', ex.FORMATS.map(function (f) { return [f.id, f.label]; }), 'plain');
      var area = h('textarea', { class: 'input code-area', id: 'ts-out', rows: '10', readonly: true, 'aria-label': 'Timestamp list' });
      function paint() { area.value = ex.timestampText(store.getStream(sSel.value), fSel.value); }
      sSel.addEventListener('change', paint);
      fSel.addEventListener('change', paint);
      ts.appendChild(h('div', { class: 'form-grid' }, [field('ts-stream', 'Stream', sSel), field('ts-format', 'Format', fSel)]));
      ts.appendChild(area);
      ts.appendChild(h('div', { class: 'form-actions' }, [h('button', { class: 'btn', type: 'button', text: 'Copy', onclick: function () { dom.copy(area.value, function (ok) { dom.toast(ok ? 'Copied.' : 'Copy failed.', ok ? '' : 'error'); }); } })]));
      paint();
    }
    wrap.appendChild(ts);

    wrap.appendChild(h('div', { class: 'card-plain' }, [
      h('h2', { class: 'section-title', text: 'Local draft' }),
      h('p', { class: 'hint', text: draftActive() ? 'This browser holds changes that are not in the repo yet.' : 'No local changes. You are seeing exactly what is published.' }),
      h('div', { class: 'form-actions' }, [h('button', {
        class: 'btn btn-danger', type: 'button', text: 'Discard local changes', disabled: !draftActive(),
        onclick: function () {
          if (root.confirm('Discard every local change, including imported images stored in this browser?')) {
            store.reset(function () { dom.toast('Local changes discarded.'); gotoTools('export'); });
          }
        }
      })])
    ]));
    return wrap;
  }

  /* ---------- boot ---------- */
  function init() {
    main = document.getElementById('app');
    store.on(rerender);
    root.addEventListener('hashchange', route);
    route();
  }

  IAC.ui = { init: init, navigate: navigate };
})(typeof window !== 'undefined' ? window : this);
