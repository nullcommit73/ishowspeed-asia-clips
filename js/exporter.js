/* IAC exporter: JSON, CSV, copy-ready timestamp lists and a full ZIP backup. ES5. */
(function (root) {
  'use strict';

  var isNode = typeof module !== 'undefined' && module.exports;
  var IAC = isNode ? {} : (root.IAC = root.IAC || {});
  var T = isNode ? require('./time') : IAC.time;
  var S = isNode ? require('./schema') : IAC.schema;
  var Z = isNode ? require('./zip') : IAC.zip;

  function csvCell(v) {
    if (v === null || v === undefined) { return ''; }
    var s = String(v);
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) { s = "'" + s; }
    if (/[",\n\r]/.test(s)) { s = '"' + s.replace(/"/g, '""') + '"'; }
    return s;
  }

  function toJson(data) { return JSON.stringify(data, null, 2) + '\n'; }

  function toCsv(data) {
    var head = ['stream_id', 'city', 'country', 'stream_date', 'start_time', 'utc_offset', 'clip_file', 'clip_title',
      'captured_at', 'timecode', 'seconds', 'video_link', 'tags', 'favorite', 'note'];
    var rows = [head.join(',')];
    data.streams.forEach(function (s) {
      S.clipEntries(s).forEach(function (e) {
        var sec = e.r.seconds;
        rows.push([
          s.id, s.city, s.country || '', s.date, s.startTime, s.utcOffset, e.clip.file, e.clip.title || '',
          e.clip.capturedAt || '', sec === null ? '' : T.fmt(sec), sec === null ? '' : sec,
          sec === null || !s.videoUrl ? '' : T.videoLinkAt(s.videoUrl, sec),
          (e.clip.tags || []).join(' '), e.clip.favorite ? 'yes' : 'no', e.clip.note || ''
        ].map(csvCell).join(','));
      });
    });
    return rows.join('\n') + '\n';
  }

  var FORMATS = [
    { id: 'plain', label: 'Plain text' },
    { id: 'whatsapp', label: 'WhatsApp' },
    { id: 'discord', label: 'Discord' },
    { id: 'markdown', label: 'GitHub Markdown' }
  ];

  /* A list of "timecode - title - link" lines for one stream, formatted for where it will be pasted. */
  function timestampText(stream, fmtId) {
    var head = stream.city + ' - ' + stream.date + (stream.title ? ' - ' + stream.title : '');
    var lines = [], skipped = 0;
    S.clipEntries(stream).forEach(function (e) {
      if (e.r.seconds === null) { skipped++; return; }
      var tc = T.fmt(e.r.seconds);
      var label = e.clip.title || e.clip.file.replace(/\.[^.]+$/, '');
      var url = stream.videoUrl ? T.videoLinkAt(stream.videoUrl, e.r.seconds) : '';
      if (fmtId === 'discord') { lines.push(url ? '[' + tc + '](<' + url + '>) - ' + label : tc + ' - ' + label); }
      else if (fmtId === 'markdown') { lines.push(url ? '- [' + tc + '](' + url + ') - ' + label : '- ' + tc + ' - ' + label); }
      else if (fmtId === 'whatsapp') { lines.push('* ' + tc + ' - ' + label + (url ? '\n  ' + url : '')); }
      else { lines.push(tc + ' ' + label + (url ? ' ' + url : '')); }
    });
    var title = fmtId === 'discord' ? '**' + head + '**' : fmtId === 'whatsapp' ? '*' + head + '*' : fmtId === 'markdown' ? '### ' + head : head;
    var out = title + '\n' + (lines.length ? lines.join('\n') : '(no timed clips yet)');
    if (skipped) { out += '\n\n' + skipped + ' clip' + (skipped === 1 ? '' : 's') + ' without a timestamp left out.'; }
    return out;
  }

  /* ---------- ZIP (browser only) ---------- */
  function blobToBytes(blob, cb) {
    var fr = new FileReader();
    fr.onload = function () { cb(null, new Uint8Array(fr.result)); };
    fr.onerror = function () { cb(fr.error); };
    fr.readAsArrayBuffer(blob);
  }

  /* Builds streams.json + every image that can be read. cb(err, { blob, files, skipped }). */
  function buildZip(progress, cb) {
    var store = IAC.store, data = store.cleanData(), jobs = [], files = [], skipped = 0, i = 0;
    files.push({ name: 'data/streams.json', data: Z.utf8(toJson(data)) });
    data.streams.forEach(function (s) {
      var live = store.getStream(s.id);
      s.clips.forEach(function (c) {
        var lc = store.findClip(live, c.file);
        jobs.push({ stream: live, clip: lc, kind: 'full', name: 'clips/' + s.id + '/' + c.file });
        if (c.thumb) { jobs.push({ stream: live, clip: lc, kind: 'thumb', name: 'clips/' + s.id + '/' + c.thumb }); }
      });
    });
    if (IAC.recaps) {
      files.push({ name: 'data/recaps.json', data: Z.utf8(toJson(IAC.recaps.cleanData())) });
      IAC.recaps.data().countries.forEach(function (c) {
        var vs = IAC.recaps.virtualStream('recap-' + c.id);
        vs.clips.forEach(function (clip) {
          jobs.push({ stream: vs, clip: clip, kind: 'full', name: 'recaps/' + c.id + '/' + clip.file });
          if (clip.thumb) { jobs.push({ stream: vs, clip: clip, kind: 'thumb', name: 'recaps/' + c.id + '/' + clip.thumb }); }
        });
      });
    }
    (function next() {
      if (i >= jobs.length) {
        var bytes = Z.build(files);
        cb(null, { blob: new Blob([bytes], { type: 'application/zip' }), files: files.length, skipped: skipped });
        return;
      }
      var j = jobs[i++];
      if (progress) { progress(i, jobs.length); }
      store.getBlob(j.stream, j.clip, j.kind, function (err, blob) {
        if (err || !blob) { skipped++; next(); return; }
        blobToBytes(blob, function (e2, bytes) {
          if (e2) { skipped++; } else { files.push({ name: j.name, data: bytes }); }
          next();
        });
      });
    })();
  }

  var api = { FORMATS: FORMATS, toJson: toJson, toCsv: toCsv, timestampText: timestampText, buildZip: buildZip, csvCell: csvCell };

  if (isNode) { module.exports = api; }
  else { IAC.exporter = api; }
})(typeof window !== 'undefined' ? window : this);
