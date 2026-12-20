/* IAC dom helpers: element builder, toasts, clipboard, downloads. ES5. */
(function (root) {
  'use strict';
  var IAC = root.IAC = root.IAC || {};

  function append(el, children) {
    var i;
    if (children === null || children === undefined || children === false) { return; }
    if (Array.isArray(children)) {
      for (i = 0; i < children.length; i++) { append(el, children[i]); }
      return;
    }
    if (typeof children === 'string' || typeof children === 'number') {
      el.appendChild(document.createTextNode(String(children)));
      return;
    }
    el.appendChild(children);
  }

  /* h('div', { class: 'x', onclick: fn }, [children]) - text goes in as text nodes, never as HTML. */
  function h(tag, attrs, children) {
    var el = document.createElement(tag), k, v, pendingValue;
    if (attrs) {
      for (k in attrs) {
        if (!Object.prototype.hasOwnProperty.call(attrs, k)) { continue; }
        v = attrs[k];
        if (v === null || v === undefined || v === false) { continue; }
        if (k === 'class') { el.className = v; }
        else if (k === 'text') { el.textContent = v; }
        else if (k.slice(0, 2) === 'on' && typeof v === 'function') { el.addEventListener(k.slice(2), v); }
        else if (k === 'value') { pendingValue = v; }
        else if (k === 'hidden' || k === 'disabled' || k === 'checked' || k === 'selected' || k === 'multiple' || k === 'required') { el[k] = !!v; }
        else { el.setAttribute(k, v === true ? '' : String(v)); }
      }
    }
    append(el, children);
    if (pendingValue !== undefined) { el.value = pendingValue; }
    return el;
  }

  function clear(el) {
    while (el.firstChild) { el.removeChild(el.firstChild); }
    return el;
  }

  function toast(msg, kind) {
    var box = document.getElementById('toasts');
    if (!box) { return; }
    var t = h('div', { class: 'toast' + (kind ? ' toast-' + kind : ''), role: kind === 'error' ? 'alert' : 'status', text: msg });
    box.appendChild(t);
    setTimeout(function () { if (t.parentNode) { t.parentNode.removeChild(t); } }, kind === 'error' ? 6000 : 3200);
  }

  function copy(text, done) {
    function fallback() {
      var ta = h('textarea', { 'aria-hidden': 'true', tabindex: '-1' });
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      document.body.removeChild(ta);
      if (done) { done(ok); }
    }
    if (root.navigator && navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { if (done) { done(true); } }, fallback);
    } else { fallback(); }
  }

  function download(data, filename, mime) {
    var blob = (typeof Blob !== 'undefined' && data instanceof Blob) ? data : new Blob([data], { type: mime || 'text/plain' });
    var url = URL.createObjectURL(blob);
    var a = h('a', { href: url, download: filename });
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }

  function fmtBytes(n) {
    if (n < 1024) { return n + ' B'; }
    if (n < 1048576) { return (n / 1024).toFixed(1) + ' KB'; }
    return (n / 1048576).toFixed(1) + ' MB';
  }

  IAC.dom = { h: h, clear: clear, toast: toast, copy: copy, download: download, fmtBytes: fmtBytes };
})(typeof window !== 'undefined' ? window : this);
