/* IAC time engine: clock -> elapsed video time, timecodes, YouTube links. ES5, no deps. */
(function (root) {
  'use strict';

  function pad(n, w) {
    var s = String(n);
    w = w || 2;
    while (s.length < w) { s = '0' + s; }
    return s;
  }

  /* Howard Hinnant's civil date algorithms (days since 1970-01-01). */
  function daysFromCivil(y, m, d) {
    y -= m <= 2 ? 1 : 0;
    var era = Math.floor(y / 400);
    var yoe = y - era * 400;
    var doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
    var doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
    return era * 146097 + doe - 719468;
  }

  function civilFromDays(z) {
    z += 719468;
    var era = Math.floor(z / 146097);
    var doe = z - era * 146097;
    var yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
    var y = yoe + era * 400;
    var doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
    var mp = Math.floor((5 * doy + 2) / 153);
    var d = doy - Math.floor((153 * mp + 2) / 5) + 1;
    var m = mp < 10 ? mp + 3 : mp - 9;
    return { y: y + (m <= 2 ? 1 : 0), m: m, d: d };
  }

  function parseDate(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof s === 'string' ? s : '');
    if (!m) { return null; }
    var y = +m[1], mo = +m[2], d = +m[3];
    var back = civilFromDays(daysFromCivil(y, mo, d));
    if (back.y !== y || back.m !== mo || back.d !== d) { return null; }
    return { y: y, m: mo, d: d };
  }

  /* "H:MM", "HH:MM:SS" -> seconds since midnight, or null. */
  function parseClock(s) {
    var m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(typeof s === 'string' ? s.trim() : '');
    if (!m) { return null; }
    var h = +m[1], mi = +m[2], se = m[3] === undefined ? 0 : +m[3];
    if (h > 23 || mi > 59 || se > 59) { return null; }
    return h * 3600 + mi * 60 + se;
  }

  /* "+08:00", "+0800", "+08", "Z" -> minutes, or null. */
  function parseOffset(s) {
    if (typeof s !== 'string') { return null; }
    var m = /^(Z|z|([+-])(\d{2})(?::?(\d{2}))?)$/.exec(s.trim());
    if (!m) { return null; }
    if (m[1] === 'Z' || m[1] === 'z') { return 0; }
    var mins = m[4] === undefined ? 0 : +m[4];
    var total = (+m[3]) * 60 + mins;
    if (mins > 59 || total > 14 * 60) { return null; }
    return m[2] === '-' ? -total : total;
  }

  function fmtOffset(min) {
    var sign = min < 0 ? '-' : '+';
    var a = Math.abs(min);
    return sign + pad(Math.floor(a / 60)) + ':' + pad(a % 60);
  }

  function epochFrom(dateStr, clockSec, offsetMin) {
    var p = parseDate(dateStr);
    return daysFromCivil(p.y, p.m, p.d) * 86400 + clockSec - offsetMin * 60;
  }

  /* "YYYY-MM-DDTHH:MM[:SS][Z|+hh:mm]" -> epoch seconds. defOff is used when no zone is written. */
  function parseIso(s, defOff) {
    var m = /^(\d{4}-\d{2}-\d{2})[T ](\d{1,2}:\d{2}(?::\d{2})?)\s*(Z|z|[+-]\d{2}(?::?\d{2})?)?$/.exec(typeof s === 'string' ? s.trim() : '');
    if (!m) { return null; }
    if (!parseDate(m[1])) { return null; }
    var c = parseClock(m[2]);
    if (c === null) { return null; }
    var off = m[3] ? parseOffset(m[3]) : defOff;
    if (off === null || off === undefined) { return null; }
    return epochFrom(m[1], c, off);
  }

  function isoFromEpoch(sec, offMin) {
    var local = Math.floor(sec) + offMin * 60;
    var days = Math.floor(local / 86400);
    var rem = local - days * 86400;
    var c = civilFromDays(days);
    return c.y + '-' + pad(c.m) + '-' + pad(c.d) + 'T' + pad(Math.floor(rem / 3600)) + ':' +
      pad(Math.floor((rem % 3600) / 60)) + ':' + pad(rem % 60) + fmtOffset(offMin);
  }

  /* 3909 | "3909" | "1:05:09" | "65:09" | "1h5m9s" -> seconds, or null. */
  function parseDuration(v) {
    if (typeof v === 'number') { return (isFinite(v) && v >= 0) ? Math.floor(v) : null; }
    if (typeof v !== 'string') { return null; }
    var s = v.trim();
    if (!s) { return null; }
    if (/^\d+$/.test(s)) { return parseInt(s, 10); }
    var m = /^(\d+):(\d{2})(?::(\d{2}))?$/.exec(s);
    if (m) {
      if (m[3] === undefined) {
        if (+m[2] > 59) { return null; }
        return (+m[1]) * 60 + (+m[2]);
      }
      if (+m[2] > 59 || +m[3] > 59) { return null; }
      return (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]);
    }
    m = /^(?:(\d+)h)?\s*(?:(\d+)m)?\s*(?:(\d+)s)?$/i.exec(s);
    if (m && (m[1] || m[2] || m[3])) {
      return (+(m[1] || 0)) * 3600 + (+(m[2] || 0)) * 60 + (+(m[3] || 0));
    }
    return null;
  }

  /* 1692 -> "28:12", 3909 -> "1:05:09"; full=true -> "00:28:12". */
  function fmt(sec, full) {
    sec = Math.max(0, Math.floor(sec));
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    if (h > 0 || full) { return (full ? pad(h) : String(h)) + ':' + pad(m) + ':' + pad(s); }
    return m + ':' + pad(s);
  }

  function ytId(url) {
    if (typeof url !== 'string') { return null; }
    var m = /^https:\/\/(?:www\.|m\.)?youtube\.com\/watch\?(?:[^#]*&)?v=([A-Za-z0-9_-]{11})(?:[&#]|$)/.exec(url) ||
      /^https:\/\/(?:www\.|m\.)?youtube\.com\/(?:live|embed|shorts)\/([A-Za-z0-9_-]{11})(?:[?&#/]|$)/.exec(url) ||
      /^https:\/\/youtu\.be\/([A-Za-z0-9_-]{11})(?:[?&#]|$)/.exec(url);
    return m ? m[1] : null;
  }

  /* YouTube links get &t=Ns; any other https link is returned unchanged. */
  function videoLinkAt(url, sec) {
    var id = ytId(url);
    if (!id) { return url || ''; }
    return 'https://www.youtube.com/watch?v=' + id + '&t=' + Math.floor(sec) + 's';
  }

  function streamStartEpoch(stream) {
    var off = parseOffset(stream.utcOffset === undefined || stream.utcOffset === null ? '+00:00' : stream.utcOffset);
    var c = parseClock(stream.startTime);
    if (!parseDate(stream.date) || c === null || off === null) { return null; }
    return epochFrom(stream.date, c, off);
  }

  /*
   * Resolve one clip to elapsed video seconds.
   *   clip.videoTime  -> read straight off the player (wins when set)
   *   clip.capturedAt -> "HH:MM:SS" on the stream date in the stream zone, or a full ISO date-time
   * elapsed = capture - stream start + stream.startCorrection
   */
  function resolveClip(stream, clip) {
    var out = { seconds: null, source: 'none', issue: null, rolled: false, captureEpoch: null };
    var corr = typeof stream.startCorrection === 'number' && isFinite(stream.startCorrection) ? stream.startCorrection : 0;
    var dur = parseDuration(stream.videoDuration);
    var vt = clip.videoTime;

    if (vt !== undefined && vt !== null && vt !== '') {
      var v = parseDuration(vt);
      if (v === null) { out.issue = 'Invalid videoTime'; return out; }
      out.seconds = v;
      out.source = 'video';
    } else if (clip.capturedAt) {
      var start = streamStartEpoch(stream);
      if (start === null) { out.issue = 'Invalid stream date, startTime or utcOffset'; return out; }
      var off = parseOffset(stream.utcOffset === undefined || stream.utcOffset === null ? '+00:00' : stream.utcOffset);
      var s = String(clip.capturedAt).trim();
      var cap = parseIso(s, off);
      if (cap === null) {
        var c = parseClock(s);
        if (c === null) { out.issue = 'Invalid capturedAt'; return out; }
        cap = epochFrom(stream.date, c, off);
        if (cap < start) { cap += 86400; out.rolled = true; }
      }
      out.captureEpoch = cap;
      out.source = 'clock';
      var sec = cap - start + corr;
      if (sec < 0) { out.issue = 'Captured before the stream started'; return out; }
      out.seconds = sec;
    } else {
      out.issue = 'No time set';
      return out;
    }
    if (dur !== null && out.seconds > dur) { out.issue = 'Past the end of the video'; }
    return out;
  }

  var api = {
    pad: pad,
    daysFromCivil: daysFromCivil,
    civilFromDays: civilFromDays,
    parseDate: parseDate,
    parseClock: parseClock,
    parseOffset: parseOffset,
    fmtOffset: fmtOffset,
    epochFrom: epochFrom,
    parseIso: parseIso,
    isoFromEpoch: isoFromEpoch,
    parseDuration: parseDuration,
    fmt: fmt,
    ytId: ytId,
    videoLinkAt: videoLinkAt,
    streamStartEpoch: streamStartEpoch,
    resolveClip: resolveClip
  };

  if (typeof module !== 'undefined' && module.exports) { module.exports = api; }
  else { root.IAC = root.IAC || {}; root.IAC.time = api; }
})(typeof window !== 'undefined' ? window : this);
