/* IAC boot: load the data, then start the inspector and the router. ES5. */
(function (root) {
  'use strict';
  var IAC = root.IAC;

  function start() {
    IAC.store.load(function () {
      IAC.viewer.init(IAC.ui.navigate);
      IAC.ui.init();
      var boot = document.getElementById('boot');
      if (boot && boot.parentNode) { boot.parentNode.removeChild(boot); }
    });
  }

  if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', start); }
  else { start(); }
})(window);
