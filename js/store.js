/*
 * IAC store: data/streams.json is the published truth. Edits made in the browser are a local
 * draft (localStorage for the config, IndexedDB for imported image blobs) until exported. ES5.
 */
(function (root) {
  'use strict';
  var IAC = root.IAC = root.IAC || {};
  var S = IAC.schema;

  var LS_KEY = 'iac.draft.v1';
  var DB_NAME = 'iac-blobs';
  var db = null;
  var listeners = [];
  var urlCache = {};
  var state = { base: null, data: S.emptyData(), hasDraft: false, loadError: null, ready: false };

  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function once(cb) {
    var done = false;
    return function () {
      if (done) { return; }
      done = true;
      if (cb) { cb.apply(null, arguments); }
    };
  }
  function emit() {
    var i;
    for (i = 0; i < listeners.length; i++) {
      try { listeners[i](); } catch (e) { if (root.console) { root.console.error(e); } }
    }
  }
  function on(fn) { listeners.push(fn); }

  /* ---------- localStorage (can throw: private mode, quota) ---------- */
  function lsGet(k) { try { return root.localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { root.localStorage.setItem(k, v); return true; } catch (e) { return false; } }
  function lsDel(k) { try { root.localStorage.removeItem(k); } catch (e) { /* ignore */ } }

  /* ---------- XHR ---------- */
  function xhr(url, type, cb) {
    var x = new XMLHttpRequest();
    x.open('GET', url, true);
    if (type) { x.responseType = type; }
    x.onreadystatechange = function () {
      if (x.readyState !== 4) { return; }
      if (x.status === 200) { cb(null, type ? x.response : x.responseText); }
      else { cb(new Error('HTTP ' + x.status)); }
    };
    try { x.send(); } catch (e) { cb(e); }
  }

  /* ---------- IndexedDB ---------- */
  function openDb(cb) {
    if (db || !root.indexedDB) { cb(); return; }
    var r;
    try { r = root.indexedDB.open(DB_NAME, 1); } catch (e) { cb(); return; }
    r.onupgradeneeded = function () {
      var d = r.result;
      if (!d.objectStoreNames.contains('full')) { d.createObjectStore('full'); }
      if (!d.objectStoreNames.contains('thumb')) { d.createObjectStore('thumb'); }
    };
    r.onsuccess = function () { db = r.result; cb(); };
    r.onerror = function () { cb(); };
  }
  function idbPut(store, key, val, cb) {
    cb = once(cb);
    if (!db) { cb(new Error('Browser storage is unavailable.')); return; }
    var tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).put(val, key);
    tx.oncomplete = function () { cb(null); };
    tx.onerror = tx.onabort = function () { cb(tx.error || new Error('Could not save the image in this browser.')); };
  }
  function idbGet(store, key, cb) {
    cb = once(cb);
    if (!db) { cb(null, null); return; }
    var req = db.transaction(store, 'readonly').objectStore(store).get(key);
    req.onsuccess = function () { cb(null, req.result || null); };
    req.onerror = function () { cb(req.error, null); };
  }
  function idbDel(key, cb) {
    cb = once(cb);
    if (!db) { cb(); return; }
    var tx = db.transaction(['full', 'thumb'], 'readwrite');
    tx.objectStore('full').delete(key);
    tx.objectStore('thumb').delete(key);
    tx.oncomplete = tx.onerror = tx.onabort = function () { cb(); };
  }
  function idbClear(cb) {
    cb = once(cb);
    if (!db) { cb(); return; }
    var tx = db.transaction(['full', 'thumb'], 'readwrite');
    tx.objectStore('full').clear();
    tx.objectStore('thumb').clear();
    tx.oncomplete = tx.onerror = tx.onabort = function () { cb(); };
  }

  /* ---------- load ---------- */
  function load(cb) {
    xhr('data/streams.json?v=' + new Date().getTime(), null, function (err, text) {
      if (err) {
        state.loadError = (root.location && root.location.protocol === 'file:')
          ? 'Browsers block local files. Serve this folder over http (for example "npx serve") or open the GitHub Pages link.'
          : 'Could not load data/streams.json (' + err.message + ').';
      } else {
        try { state.base = S.normalize(JSON.parse(text)); }
        catch (e) { state.loadError = 'data/streams.json is not valid JSON: ' + e.message; }
      }
      var draft = lsGet(LS_KEY);
      if (draft) {
        try { state.data = S.normalize(JSON.parse(draft)); state.hasDraft = true; }
        catch (e2) { lsDel(LS_KEY); }
      }
      if (!state.hasDraft) { state.data = state.base ? clone(state.base) : S.emptyData(); }
      openDb(function () {
        if (IAC.recaps) { IAC.recaps.load(function () { state.ready = true; cb(); }); }
        else { state.ready = true; cb(); }
      });
    });
  }

  /* ---------- reads ---------- */
  function data() { return state.data; }
  function getStream(id) {
    var i, s = state.data.streams;
    for (i = 0; i < s.length; i++) { if (s[i].id === id) { return s[i]; } }
    return null;
  }
  function findClip(stream, file) {
    var i;
    for (i = 0; i < stream.clips.length; i++) { if (stream.clips[i].file === file) { return stream.clips[i]; } }
    return null;
  }
  function maxClips() { return state.data.settings.maxClipsPerStream; }

  /* ---------- writes ---------- */
  function commit(next) {
    var n = S.normalize(next);
    if (!lsSet(LS_KEY, JSON.stringify(n))) { return false; }
    state.data = n;
    state.hasDraft = true;
    emit();
    return true;
  }

  function streamIndex(d, id) {
    var i;
    for (i = 0; i < d.streams.length; i++) { if (d.streams[i].id === id) { return i; } }
    return -1;
  }

  function upsertStream(stream) {
    var d = clone(state.data), i = streamIndex(d, stream.id);
    if (i >= 0) {
      if (!stream.clips) { stream.clips = d.streams[i].clips; }
      d.streams[i] = stream;
    } else {
      if (!stream.clips) { stream.clips = []; }
      d.streams.push(stream);
    }
    return commit(d);
  }

  function dropBlob(streamId, file, cb) {
    var key = streamId + '/' + file;
    delete urlCache['full:' + key];
    delete urlCache['thumb:' + key];
    idbDel(key, cb);
  }

  function deleteStream(id, cb) {
    var s = getStream(id), pending = [], i;
    if (!s) { if (cb) { cb(); } return; }
    for (i = 0; i < s.clips.length; i++) { if (s.clips[i].local) { pending.push(s.clips[i].file); } }
    (function next() {
      if (pending.length) { dropBlob(id, pending.shift(), next); return; }
      var d = clone(state.data);
      d.streams.splice(streamIndex(d, id), 1);
      commit(d);
      if (cb) { cb(); }
    })();
  }

  /* items: [{ streamId, clip, full: Blob, thumb: Blob|null }] */
  function addLocalClips(items, cb) {
    var list = items.slice(), failed = null;
    (function next() {
      if (!list.length) {
        if (failed) { cb(failed); return; }
        var d = clone(state.data);
        items.forEach(function (it) {
          var si = streamIndex(d, it.streamId);
          if (si < 0) { return; }
          var clips = d.streams[si].clips, k, hit = -1;
          for (k = 0; k < clips.length; k++) { if (clips[k].file === it.clip.file) { hit = k; } }
          it.clip.local = true;
          if (hit >= 0) { clips[hit] = it.clip; } else { clips.push(it.clip); }
        });
        cb(commit(d) ? null : new Error('Could not save the config (browser storage is full or blocked).'));
        return;
      }
      var it = list.shift(), key = it.streamId + '/' + it.clip.file;
      delete urlCache['full:' + key];
      delete urlCache['thumb:' + key];
      idbPut('full', key, it.full, function (err) {
        if (err) { failed = err; next(); return; }
        if (it.thumb) { idbPut('thumb', key, it.thumb, function (err2) { if (err2) { failed = err2; } next(); }); }
        else { next(); }
      });
    })();
  }

  function updateClip(streamId, file, patch) {
    var d = clone(state.data), si = streamIndex(d, streamId);
    if (si < 0) { return false; }
    var clips = d.streams[si].clips, i;
    for (i = 0; i < clips.length; i++) {
      if (clips[i].file === file) {
        Object.keys(patch).forEach(function (k) {
          if (patch[k] === '' || patch[k] === null || patch[k] === undefined) { delete clips[i][k]; }
          else { clips[i][k] = patch[k]; }
        });
        return commit(d);
      }
    }
    return false;
  }

  function removeClip(streamId, file, cb) {
    var d = clone(state.data), si = streamIndex(d, streamId);
    if (si < 0) { if (cb) { cb(); } return; }
    var clips = d.streams[si].clips, i, wasLocal = false;
    for (i = 0; i < clips.length; i++) {
      if (clips[i].file === file) { wasLocal = !!clips[i].local; clips.splice(i, 1); break; }
    }
    commit(d);
    if (wasLocal) { dropBlob(streamId, file, function () { if (cb) { cb(); } }); }
    else if (cb) { cb(); }
  }

  function replaceData(obj) { return commit(obj); }

  function reset(cb) {
    lsDel(LS_KEY);
    urlCache = {};
    idbClear(function () {
      state.data = state.base ? clone(state.base) : S.emptyData();
      state.hasDraft = false;
      if (IAC.recaps) { IAC.recaps.afterReset(); }
      emit();
      if (cb) { cb(); }
    });
  }

  /* Save an image (and optional thumbnail) under streamId/file. Used for clips and recap collages. */
  function putBlobs(streamId, file, full, thumb, cb) {
    var key = streamId + '/' + file;
    delete urlCache['full:' + key];
    delete urlCache['thumb:' + key];
    idbPut('full', key, full, function (err) {
      if (err) { cb(err); return; }
      if (thumb) { idbPut('thumb', key, thumb, function (e2) { cb(e2 || null); }); }
      else { cb(null); }
    });
  }

  /* JSON that is safe to publish: no browser-only flags. */
  function cleanData() {
    var d = clone(state.data);
    d.streams.forEach(function (s) {
      s.clips.forEach(function (c) { delete c.local; });
    });
    return d;
  }

  /* ---------- images ---------- */
  function staticPath(stream, rel) {
    var base = stream.basePath ? stream.basePath.split('/').map(encodeURIComponent).join('/') : 'clips/' + encodeURIComponent(stream.id);
    return base + '/' + rel.split('/').map(encodeURIComponent).join('/');
  }
  function clipPath(stream, clip) { return 'clips/' + stream.id + '/' + clip.file; }

  /* Point an <img> at the clip. Local (imported) clips resolve asynchronously from IndexedDB. */
  function hydrate(img, stream, clip, kind, cb) {
    var key = stream.id + '/' + clip.file, ck = kind + ':' + key;
    img.setAttribute('data-want', ck);
    if (!clip.local) {
      img.src = (kind === 'thumb' && clip.thumb) ? staticPath(stream, clip.thumb) : staticPath(stream, clip.file);
      if (cb) { cb(); }
      return;
    }
    if (urlCache[ck]) { img.src = urlCache[ck]; if (cb) { cb(); } return; }
    idbGet(kind === 'thumb' ? 'thumb' : 'full', key, function (err, blob) {
      if (img.getAttribute('data-want') !== ck) { return; }
      if (!blob) {
        if (kind === 'thumb') { hydrate(img, stream, clip, 'full', cb); return; }
        img.removeAttribute('src');
        img.setAttribute('alt', 'Image missing from this browser. Re-import it.');
        if (cb) { cb(); }
        return;
      }
      urlCache[ck] = URL.createObjectURL(blob);
      img.src = urlCache[ck];
      if (cb) { cb(); }
    });
  }

  /* cb(err, Blob|null). kind 'full' | 'thumb'. */
  function getBlob(stream, clip, kind, cb) {
    var key = stream.id + '/' + clip.file;
    if (clip.local) { idbGet(kind === 'thumb' ? 'thumb' : 'full', key, cb); return; }
    if (kind === 'thumb' && !clip.thumb) { cb(null, null); return; }
    xhr(kind === 'thumb' ? staticPath(stream, clip.thumb) : staticPath(stream, clip.file), 'blob', cb);
  }

  IAC.store = {
    on: on,
    load: load,
    state: state,
    data: data,
    cleanData: cleanData,
    getStream: getStream,
    findClip: findClip,
    maxClips: maxClips,
    upsertStream: upsertStream,
    deleteStream: deleteStream,
    addLocalClips: addLocalClips,
    updateClip: updateClip,
    removeClip: removeClip,
    replaceData: replaceData,
    reset: reset,
    hydrate: hydrate,
    getBlob: getBlob,
    clipPath: clipPath,
    notify: emit,
    putBlobs: putBlobs,
    dropBlob: dropBlob
  };
})(typeof window !== 'undefined' ? window : this);
