/* Lucide icons (https://lucide.dev, ISC license), built into the app: no network needed.
   Anywhere in the page, <i class="lu lu-NAME"></i> becomes the icon NAME. Changing the class later (play -> pause) redraws it. */
(function () {
  'use strict';
  var VOL = '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/>';
  var FILE = '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>';
  var P = {
    'mic': '<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/>',
    'disc-3': '<circle cx="12" cy="12" r="10"/><path d="M6 12c0-1.7.7-3.2 1.8-4.2"/><circle cx="12" cy="12" r="2"/><path d="M18 12c0 1.7-.7 3.2-1.8 4.2"/>',
    'file': FILE,
    'film': '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M7 3v18"/><path d="M3 7.5h4"/><path d="M3 12h18"/><path d="M3 16.5h4"/><path d="M17 3v18"/><path d="M17 7.5h4"/><path d="M17 16.5h4"/>',
    'music': '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
    'play': '<polygon points="6 3 20 12 6 21 6 3"/>',
    'pause': '<rect x="14" y="3" width="5" height="18" rx="1"/><rect x="5" y="3" width="5" height="18" rx="1"/>',
    'skip-back': '<polygon points="19 20 9 12 19 4 19 20"/><line x1="5" x2="5" y1="19" y2="5"/>',
    'skip-forward': '<polygon points="5 4 15 12 5 20 5 4"/><line x1="19" x2="19" y1="5" y2="19"/>',
    'volume-2': VOL + '<path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/>',
    'volume-1': VOL + '<path d="M15.54 8.46a5 5 0 0 1 0 7.07"/>',
    'volume-x': VOL + '<line x1="22" x2="16" y1="9" y2="15"/><line x1="16" x2="22" y1="9" y2="15"/>',
    'maximize': '<path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/>'
  };
  function svgOf(name) {
    var p = P[name];
    return p ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>' : '';
  }
  function paint(el) {
    var m = /(?:^|\s)lu-([a-z0-9-]+)/.exec(el.getAttribute('class') || '');
    var name = m ? m[1] : '';
    if (el.__lu === name && el.firstChild) return;
    el.__lu = name;
    el.innerHTML = svgOf(name);
  }
  function scan(root) {
    if (root.nodeType !== 1) return;
    if (root.matches && root.matches('i.lu')) paint(root);
    var list = root.querySelectorAll ? root.querySelectorAll('i.lu') : [];
    for (var i = 0; i < list.length; i++) paint(list[i]);
  }
  var mo = new MutationObserver(function (muts) {
    for (var i = 0; i < muts.length; i++) {
      var m = muts[i];
      if (m.type === 'attributes') { if (m.target.matches && m.target.matches('i.lu')) paint(m.target); }
      else for (var j = 0; j < m.addedNodes.length; j++) scan(m.addedNodes[j]);
    }
  });
  function start() {
    scan(document.body);
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  }
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
  window.luIcon = function (name, cls) { return '<i class="lu lu-' + name + (cls ? ' ' + cls : '') + '">' + svgOf(name) + '</i>'; };
})();
