/* IAC security helpers: escaping, URL / id / file-name allow-lists. ES5. */
(function (root) {
  'use strict';

  var IMG_EXT = /\.(png|jpe?g|webp|gif|avif)$/i;

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* Only absolute https URLs without quotes, spaces or angle brackets. */
  function safeUrl(u) {
    if (typeof u !== 'string') { return ''; }
    var t = u.replace(/^\s+|\s+$/g, '');
    if (!/^https:\/\/[^\s"'<>\\]+$/i.test(t)) { return ''; }
    return t;
  }

  function safeId(id) {
    return typeof id === 'string' && /^[a-z0-9][a-z0-9-]{0,63}$/.test(id);
  }

  function safeFile(name) {
    return typeof name === 'string' && name.length <= 140 &&
      /^[A-Za-z0-9][A-Za-z0-9._ -]*$/.test(name) &&
      name.indexOf('..') === -1 && IMG_EXT.test(name);
  }

  function safeThumb(p) {
    return typeof p === 'string' && p.length <= 160 && p.indexOf('..') === -1 &&
      /^thumbs\/[A-Za-z0-9][A-Za-z0-9._ -]*\.(webp|jpe?g|png)$/i.test(p);
  }

  function slug(s) {
    var t = String(s === undefined || s === null ? '' : s);
    if (t.normalize) { t = t.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
    return t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  }

  /* Turn any user file name into one that passes safeFile (keeps the extension). */
  function cleanFileName(name) {
    var t = String(name || '').replace(/[^A-Za-z0-9._ -]+/g, '-').replace(/\.{2,}/g, '.').replace(/^[^A-Za-z0-9]+/, '');
    return t;
  }

  var api = {
    escapeHtml: escapeHtml,
    safeUrl: safeUrl,
    safeId: safeId,
    safeFile: safeFile,
    safeThumb: safeThumb,
    slug: slug,
    cleanFileName: cleanFileName
  };

  if (typeof module !== 'undefined' && module.exports) { module.exports = api; }
  else { root.IAC = root.IAC || {}; root.IAC.sec = api; }
})(typeof window !== 'undefined' ? window : this);
