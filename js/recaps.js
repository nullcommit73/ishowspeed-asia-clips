/*
 * IAC recaps: one collage image per stream, grouped by country (data/recaps.json, files in recaps/<country>/).
 * Kept apart from the clip config. Edits are a local draft until exported, same as the clips. ES5.
 */
(function (root) {
  'use strict';
  var IAC = root.IAC = root.IAC || {};
  var S = IAC.schema, X = IAC.sec;

  var LS_KEY = 'iac.recaps.draft.v1';
  var state = { base: null, data: S.emptyRecaps(), hasDraft: false, loadError: null };

  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function lsGet(k) { try { return root.localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { root.localStorage.setItem(k, v); return true; } catch (e) { return false; } }
  function lsDel(k) { try { root.localStorage.removeItem(k); } catch (e) { /* ignore */ } }

  function load(cb) {
    var x = new XMLHttpRequest();
    x.open('GET', 'data/recaps.json?v=' + new Date().getTime(), true);
    x.onreadystatechange = function () {
      if (x.readyState !== 4) { return; }
      if (x.status === 200) {
        try { state.base = S.normalizeRecaps(JSON.parse(x.responseText)); }
        catch (e) { state.loadError = 'data/recaps.json is not valid JSON: ' + e.message; }
      } else if (x.status !== 404 && x.status !== 0) {
        state.loadError = 'Could not load data/recaps.json (HTTP ' + x.status + ').';
      }
      var draft = lsGet(LS_KEY);
      if (draft) {
        try { state.data = S.normalizeRecaps(JSON.parse(draft)); state.hasDraft = true; }
        catch (e2) { lsDel(LS_KEY); }
      }
      if (!state.hasDraft) { state.data = state.base ? clone(state.base) : S.emptyRecaps(); }
      cb();
    };
    try { x.send(); } catch (e3) { cb(); }
  }

  function data() { return state.data; }

  function getCountry(id) {
    var i, c = state.data.countries;
    for (i = 0; i < c.length; i++) { if (c[i].id === id) { return c[i]; } }
    return null;
  }

  function countryIndex(d, id) {
    var i;
    for (i = 0; i < d.countries.length; i++) { if (d.countries[i].id === id) { return i; } }
    return -1;
  }

  function commit(next) {
    var n = S.normalizeRecaps(next);
    if (!lsSet(LS_KEY, JSON.stringify(n))) { return false; }
    state.data = n;
    state.hasDraft = true;
    IAC.store.notify();
    return true;
  }

  /* The inspector and image loader work on "streams"; a country becomes a virtual one. */
  function virtualStream(vid) {
    if (typeof vid !== 'string' || vid.indexOf('recap-') !== 0) { return null; }
    var c = getCountry(vid.slice(6));
    if (!c) { return null; }
    return {
      id: vid, isRecap: true, basePath: 'recaps/' + c.id, city: c.name, country: c.name,
      date: '', startTime: '', utcOffset: '+00:00',
      clips: c.collages.map(function (m) {
        return {
          file: m.file, title: m.title || (m.city + ' recap'), city: m.city, date: m.date || '', streamId: m.streamId || '',
          thumb: m.thumb, local: !!m.local, tags: m.tags || [], note: m.note || '', favorite: false
        };
      })
    };
  }

  function sortCollages(c) {
    c.collages.sort(function (a, b) {
      var da = a.date || '9999', db = b.date || '9999';
      if (da !== db) { return da < db ? -1 : 1; }
      return String(a.city).localeCompare(String(b.city));
    });
  }

  /*
   * item: { countryName, city, title, date, streamId, file, full: Blob, thumb: Blob|null, thumbName: 'thumbs/x.webp'|'' }
   * Creates the country when needed and replaces a collage with the same file name.
   */
  function addCollage(item, cb) {
    var d = clone(state.data), cid = X.slug(item.countryName);
    if (!cid) { cb(new Error('Country is required.')); return; }
    if (!X.safeFile(item.file)) { cb(new Error('File name must be a png, jpg, webp, gif or avif with plain characters.')); return; }
    var ci = countryIndex(d, cid), c;
    if (ci < 0) { c = { id: cid, name: String(item.countryName).trim(), collages: [] }; d.countries.push(c); }
    else { c = d.countries[ci]; }
    IAC.store.putBlobs('recap-' + cid, item.file, item.full, item.thumb, function (err) {
      if (err) { cb(err); return; }
      var entry = { file: item.file, city: String(item.city).trim(), title: String(item.title || '').trim(), local: true, tags: [], note: '' };
      if (item.date) { entry.date = item.date; }
      if (item.streamId) { entry.streamId = item.streamId; }
      if (item.thumb && item.thumbName) { entry.thumb = item.thumbName; }
      var k, hit = -1;
      for (k = 0; k < c.collages.length; k++) { if (c.collages[k].file === item.file) { hit = k; } }
      if (hit >= 0) { entry.tags = c.collages[hit].tags || []; entry.note = c.collages[hit].note || ''; c.collages[hit] = entry; }
      else { c.collages.push(entry); }
      sortCollages(c);
      cb(commit(d) ? null : new Error('Could not save the recap config (browser storage is full or blocked).'));
    });
  }

  function updateItem(vid, file, patch) {
    var d = clone(state.data), ci = countryIndex(d, vid.slice(6));
    if (ci < 0) { return false; }
    var list = d.countries[ci].collages, i;
    for (i = 0; i < list.length; i++) {
      if (list[i].file === file) {
        Object.keys(patch).forEach(function (k) {
          if (patch[k] === '' || patch[k] === null || patch[k] === undefined) { delete list[i][k]; }
          else { list[i][k] = patch[k]; }
        });
        sortCollages(d.countries[ci]);
        return commit(d);
      }
    }
    return false;
  }

  function removeItem(vid, file, cb) {
    var d = clone(state.data), ci = countryIndex(d, vid.slice(6));
    if (ci < 0) { if (cb) { cb(); } return; }
    var list = d.countries[ci].collages, i, wasLocal = false;
    for (i = 0; i < list.length; i++) {
      if (list[i].file === file) { wasLocal = !!list[i].local; list.splice(i, 1); break; }
    }
    if (!list.length) { d.countries.splice(ci, 1); }
    commit(d);
    if (wasLocal) { IAC.store.dropBlob(vid, file, function () { if (cb) { cb(); } }); }
    else if (cb) { cb(); }
  }

  function removeCountry(id, cb) {
    var c = getCountry(id), pending = [];
    if (!c) { if (cb) { cb(); } return; }
    c.collages.forEach(function (m) { if (m.local) { pending.push(m.file); } });
    (function next() {
      if (pending.length) { IAC.store.dropBlob('recap-' + id, pending.shift(), next); return; }
      var d = clone(state.data);
      d.countries.splice(countryIndex(d, id), 1);
      commit(d);
      if (cb) { cb(); }
    })();
  }

  function replaceData(obj) { return commit(obj); }

  function cleanData() {
    var d = clone(state.data);
    d.countries.forEach(function (c) { c.collages.forEach(function (m) { delete m.local; }); });
    return d;
  }

  function totalCollages() {
    var n = 0;
    state.data.countries.forEach(function (c) { n += c.collages.length; });
    return n;
  }

  function afterReset() {
    lsDel(LS_KEY);
    state.data = state.base ? clone(state.base) : S.emptyRecaps();
    state.hasDraft = false;
  }

  IAC.recaps = {
    state: state, load: load, data: data, getCountry: getCountry, virtualStream: virtualStream,
    addCollage: addCollage, updateItem: updateItem, removeItem: removeItem, removeCountry: removeCountry,
    replaceData: replaceData, cleanData: cleanData, totalCollages: totalCollages, afterReset: afterReset
  };
})(typeof window !== 'undefined' ? window : this);
