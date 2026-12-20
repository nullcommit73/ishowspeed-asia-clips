/* IAC schema: config validation, normalising, file-name parsing, clip ordering. ES5. */
(function (root) {
  'use strict';

  var isNode = typeof module !== 'undefined' && module.exports;
  var T = isNode ? require('./time') : root.IAC.time;
  var X = isNode ? require('./security') : root.IAC.sec;

  var DEFAULT_MAX = 10;

  function isObj(o) { return o !== null && typeof o === 'object' && !Array.isArray(o); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  function emptyData() {
    return { version: 1, settings: { maxClipsPerStream: DEFAULT_MAX }, streams: [] };
  }

  function normalize(input) {
    var d = clone(isObj(input) ? input : {});
    if (!isObj(d.settings)) { d.settings = {}; }
    if (!(d.settings.maxClipsPerStream > 0)) { d.settings.maxClipsPerStream = DEFAULT_MAX; }
    d.version = 1;
    if (!Array.isArray(d.streams)) { d.streams = []; }
    d.streams = d.streams.filter(isObj);
    d.streams.forEach(function (s) {
      if (!Array.isArray(s.clips)) { s.clips = []; }
      s.clips = s.clips.filter(isObj);
      if (!Array.isArray(s.tags)) { s.tags = []; }
      if (!Array.isArray(s.cityAliases)) { s.cityAliases = []; }
      s.clips.forEach(function (c) {
        if (!Array.isArray(c.tags)) { c.tags = []; }
      });
    });
    return d;
  }

  /* Returns { errors: [{path,msg}], warnings: [{path,msg}] }. Works on raw, un-normalised input. */
  function validate(data) {
    var errors = [], warnings = [];
    function err(p, m) { errors.push({ path: p, msg: m }); }
    function warn(p, m) { warnings.push({ path: p, msg: m }); }

    if (!isObj(data)) { err('$', 'The config must be a JSON object.'); return { errors: errors, warnings: warnings }; }
    var max = DEFAULT_MAX;
    if (data.settings !== undefined) {
      if (!isObj(data.settings)) { err('settings', 'settings must be an object.'); }
      else if (data.settings.maxClipsPerStream !== undefined) {
        var mx = data.settings.maxClipsPerStream;
        if (typeof mx !== 'number' || mx < 1 || Math.floor(mx) !== mx) { err('settings.maxClipsPerStream', 'Must be a whole number of 1 or more.'); }
        else { max = mx; }
      }
    }
    if (!Array.isArray(data.streams)) { err('streams', 'streams must be an array.'); return { errors: errors, warnings: warnings }; }

    var ids = {};
    data.streams.forEach(function (s, i) {
      var p = 'streams[' + i + ']';
      if (!isObj(s)) { err(p, 'A stream must be an object.'); return; }
      if (!X.safeId(s.id)) { err(p + '.id', 'Use 1-64 characters: lowercase letters, digits and hyphens.'); }
      else if (s.id.indexOf('recap-') === 0) { err(p + '.id', 'Ids starting with "recap-" are reserved for the recap page.'); }
      else if (ids[s.id]) { err(p + '.id', 'Duplicate stream id "' + s.id + '".'); }
      else { ids[s.id] = true; }
      if (typeof s.city !== 'string' || !s.city.trim()) { err(p + '.city', 'City is required.'); }
      if (s.title !== undefined && typeof s.title !== 'string') { err(p + '.title', 'title must be text.'); }
      if (s.country !== undefined && typeof s.country !== 'string') { err(p + '.country', 'country must be text.'); }
      if (!T.parseDate(s.date)) { err(p + '.date', 'Use YYYY-MM-DD.'); }
      if (T.parseClock(s.startTime) === null) { err(p + '.startTime', 'Use HH:MM or HH:MM:SS (24-hour).'); }
      if (s.utcOffset === undefined || T.parseOffset(s.utcOffset) === null) { err(p + '.utcOffset', 'Use an offset such as +08:00 or -05:00.'); }
      if (s.videoUrl !== undefined && s.videoUrl !== '' && !X.safeUrl(s.videoUrl)) { err(p + '.videoUrl', 'Must be a full https:// link.'); }
      else if (s.videoUrl && !T.ytId(s.videoUrl)) { warn(p + '.videoUrl', 'Not a YouTube link, so clips cannot deep-link to a timestamp.'); }
      if (s.videoDuration !== undefined && s.videoDuration !== '' && T.parseDuration(s.videoDuration) === null) { err(p + '.videoDuration', 'Use H:MM:SS, MM:SS or seconds.'); }
      if (s.startCorrection !== undefined && (typeof s.startCorrection !== 'number' || !isFinite(s.startCorrection))) { err(p + '.startCorrection', 'Must be a number of seconds.'); }
      if (s.tags !== undefined && !Array.isArray(s.tags)) { err(p + '.tags', 'tags must be an array of text.'); }
      if (s.cityAliases !== undefined && !Array.isArray(s.cityAliases)) { err(p + '.cityAliases', 'cityAliases must be an array of text.'); }
      if (s.clips !== undefined && !Array.isArray(s.clips)) { err(p + '.clips', 'clips must be an array.'); return; }
      var clips = s.clips || [];
      if (clips.length > max) { warn(p + '.clips', clips.length + ' clips, above the limit of ' + max + ' per stream.'); }
      var files = {};
      clips.forEach(function (c, j) {
        var q = p + '.clips[' + j + ']';
        if (!isObj(c)) { err(q, 'A clip must be an object.'); return; }
        if (!X.safeFile(c.file)) { err(q + '.file', 'File name must be a png, jpg, webp, gif or avif with plain characters.'); }
        else if (files[c.file]) { err(q + '.file', 'Duplicate file "' + c.file + '" in this stream.'); }
        else { files[c.file] = true; }
        if (c.thumb !== undefined && c.thumb !== '' && !X.safeThumb(c.thumb)) { err(q + '.thumb', 'Thumb must look like thumbs/name.webp.'); }
        if (c.tags !== undefined && !Array.isArray(c.tags)) { err(q + '.tags', 'tags must be an array of text.'); }
        if (isObj(s) && T.parseDate(s.date) && T.parseClock(s.startTime) !== null && T.parseOffset(s.utcOffset) !== null) {
          var r = T.resolveClip(s, c);
          if (r.issue) {
            if (/^Invalid/.test(r.issue)) { err(q, r.issue + '.'); }
            else { warn(q, r.issue + '.'); }
          }
        }
      });
    });
    return { errors: errors, warnings: warnings };
  }

  /* ---------- file names: [city]_[context].png ---------- */

  function norm(s) {
    var t = String(s || '');
    if (t.normalize) { t = t.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
    return t.toLowerCase().replace(/[^a-z0-9]+/g, '');
  }

  function titleCase(s) {
    return String(s || '').replace(/\b([a-z])/g, function (c) { return c.toUpperCase(); });
  }

  /*
   * "shanghai_ronaldo.png"            -> city shanghai, context "ronaldo"
   * "hong_kong_ronaldo_penalty.png"   -> with a stream whose city is "Hong Kong": city Hong Kong, context "ronaldo penalty"
   * Returns { city, context, matches: [streams whose city or alias fits] }.
   */
  function parseFilename(name, streams) {
    var base = String(name || '').replace(/\.[^.\/\\]+$/, '');
    var tokens = base.split(/[_\s]+/).filter(Boolean);
    if (tokens.length < 2) { tokens = base.split(/-+/).filter(Boolean); }
    var out = { city: tokens[0] || '', context: tokens.slice(1).join(' '), matches: [] };
    if (!tokens.length) { return out; }
    var list = streams || [];
    var n, i, j, cand, hits;
    for (n = tokens.length; n >= 1; n--) {
      cand = norm(tokens.slice(0, n).join(''));
      hits = [];
      for (i = 0; i < list.length; i++) {
        var names = [list[i].city].concat(list[i].cityAliases || []);
        for (j = 0; j < names.length; j++) {
          if (norm(names[j]) === cand && cand) { hits.push(list[i]); break; }
        }
      }
      if (hits.length) {
        out.city = hits[0].city;
        out.context = tokens.slice(n).join(' ');
        out.matches = hits;
        return out;
      }
    }
    return out;
  }

  /* Clips of a stream with their resolved time, earliest first, untimed last. */
  function clipEntries(stream) {
    if (stream.isRecap) {
      /* Recap collages carry no video time; keep the order they are listed in. */
      return (stream.clips || []).map(function (c, i) {
        return { clip: c, r: { seconds: null, source: 'none', issue: null, rolled: false, captureEpoch: null }, index: i };
      });
    }
    var out = (stream.clips || []).map(function (c, i) {
      return { clip: c, r: T.resolveClip(stream, c), index: i };
    });
    out.sort(function (a, b) {
      var as = a.r.seconds, bs = b.r.seconds;
      if (as === null && bs === null) { return a.index - b.index; }
      if (as === null) { return 1; }
      if (bs === null) { return -1; }
      return (as - bs) || (a.index - b.index);
    });
    return out;
  }

  function streamStatus(stream) {
    var e = clipEntries(stream), untimed = 0, issues = 0;
    e.forEach(function (x) {
      if (x.r.seconds === null) { untimed++; }
      if (x.r.issue) { issues++; }
    });
    return { total: e.length, untimed: untimed, issues: issues };
  }

  /* ---------- recap collages: data/recaps.json ---------- */

  function emptyRecaps() { return { version: 1, countries: [] }; }

  function normalizeRecaps(input) {
    var d = clone(isObj(input) ? input : {});
    d.version = 1;
    if (!Array.isArray(d.countries)) { d.countries = []; }
    d.countries = d.countries.filter(isObj);
    d.countries.forEach(function (c) {
      if (!Array.isArray(c.collages)) { c.collages = []; }
      c.collages = c.collages.filter(isObj);
      c.collages.forEach(function (m) { if (!Array.isArray(m.tags)) { m.tags = []; } });
    });
    return d;
  }

  /* streamsData is optional; when given, streamId links are checked against it. */
  function validateRecaps(data, streamsData) {
    var errors = [], warnings = [];
    function err(p, m) { errors.push({ path: p, msg: m }); }
    function warn(p, m) { warnings.push({ path: p, msg: m }); }
    if (!isObj(data)) { err('$', 'The recap config must be a JSON object.'); return { errors: errors, warnings: warnings }; }
    if (!Array.isArray(data.countries)) { err('countries', 'countries must be an array.'); return { errors: errors, warnings: warnings }; }
    var known = {};
    if (streamsData && Array.isArray(streamsData.streams)) {
      streamsData.streams.forEach(function (s) { if (isObj(s) && s.id) { known[s.id] = true; } });
    }
    var ids = {};
    data.countries.forEach(function (c, i) {
      var p = 'countries[' + i + ']';
      if (!isObj(c)) { err(p, 'A country must be an object.'); return; }
      if (!X.safeId(c.id)) { err(p + '.id', 'Use 1-64 characters: lowercase letters, digits and hyphens.'); }
      else if (ids[c.id]) { err(p + '.id', 'Duplicate country id "' + c.id + '".'); }
      else { ids[c.id] = true; }
      if (typeof c.name !== 'string' || !c.name.trim()) { err(p + '.name', 'Country name is required.'); }
      if (c.collages !== undefined && !Array.isArray(c.collages)) { err(p + '.collages', 'collages must be an array.'); return; }
      var files = {};
      (c.collages || []).forEach(function (m, j) {
        var q = p + '.collages[' + j + ']';
        if (!isObj(m)) { err(q, 'A collage must be an object.'); return; }
        if (!X.safeFile(m.file)) { err(q + '.file', 'File name must be a png, jpg, webp, gif or avif with plain characters.'); }
        else if (files[m.file]) { err(q + '.file', 'Duplicate file "' + m.file + '" in this country.'); }
        else { files[m.file] = true; }
        if (typeof m.city !== 'string' || !m.city.trim()) { err(q + '.city', 'City is required.'); }
        if (m.title !== undefined && typeof m.title !== 'string') { err(q + '.title', 'title must be text.'); }
        if (m.date !== undefined && m.date !== '' && !T.parseDate(m.date)) { err(q + '.date', 'Use YYYY-MM-DD.'); }
        if (m.thumb !== undefined && m.thumb !== '' && !X.safeThumb(m.thumb)) { err(q + '.thumb', 'Thumb must look like thumbs/name.webp.'); }
        if (m.tags !== undefined && !Array.isArray(m.tags)) { err(q + '.tags', 'tags must be an array of text.'); }
        if (m.streamId && streamsData && !known[m.streamId]) { warn(q + '.streamId', 'No stream with id "' + m.streamId + '" in the clips config.'); }
      });
    });
    return { errors: errors, warnings: warnings };
  }

  var api = {
    DEFAULT_MAX: DEFAULT_MAX,
    emptyRecaps: emptyRecaps,
    normalizeRecaps: normalizeRecaps,
    validateRecaps: validateRecaps,
    emptyData: emptyData,
    normalize: normalize,
    validate: validate,
    parseFilename: parseFilename,
    titleCase: titleCase,
    clipEntries: clipEntries,
    streamStatus: streamStatus
  };

  if (isNode) { module.exports = api; }
  else { root.IAC = root.IAC || {}; root.IAC.schema = api; }
})(typeof window !== 'undefined' ? window : this);
