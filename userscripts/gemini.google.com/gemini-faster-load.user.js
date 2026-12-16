// ==UserScript==
// @name         Gemini Faster Load
// @namespace    https://github.com/AryanBhanot/monkey-business
// @version      0.1.0
// @description  Makes Gemini finish loading sooner by cutting the time its startup spends waiting for the browser to be idle.
// @author       Aryan Bhanot
// @license      MIT
// @icon         https://www.gstatic.com/lamda/images/gemini_sparkle_4g_512_lt_f94943af3be039176192d.png
// @match        https://gemini.google.com/*
// @run-at       document-start
// @noframes
// @grant        unsafeWindow
// @homepageURL  https://github.com/AryanBhanot/monkey-business
// @supportURL   https://github.com/AryanBhanot/monkey-business/issues
// @updateURL    https://raw.githubusercontent.com/AryanBhanot/monkey-business/main/userscripts/gemini.google.com/gemini-faster-load.user.js
// @downloadURL  https://raw.githubusercontent.com/AryanBhanot/monkey-business/main/userscripts/gemini.google.com/gemini-faster-load.user.js
// ==/UserScript==

// Gemini queues much of its startup with requestIdleCallback, and each step waits for the browser
// to have nothing else to do. During startup, this runs those steps as ordinary tasks instead, one
// at a time so the page can still respond. Afterwards the browser's own version takes over again.
(() => {
  'use strict';

  const STARTUP_MS = 15000;
  const SLICE_MS = 30; // how long each step is told it may run
  const FIRST_ID = 1e9; // keeps our ids clear of the browser's

  const page = unsafeWindow;
  const request = page.requestIdleCallback;
  const cancel = page.cancelIdleCallback;
  if (!request || !cancel) return;

  // Firefox may run userscripts outside the page, where anything handed to it must be exported.
  const outside = typeof exportFunction === 'function' && typeof cloneInto === 'function';
  const expose = (name, fn) => { page[name] = outside ? exportFunction(fn, page) : fn; };
  const give = (obj) => (outside ? cloneInto(obj, page, { cloneFunctions: true }) : obj);

  const queue = new Map();
  const channel = new MessageChannel();
  let last = FIRST_ID;

  channel.port1.onmessage = ({ data: id }) => {
    const callback = queue.get(id);
    if (!callback) return;
    queue.delete(id);
    const end = performance.now() + SLICE_MS;
    callback(give({ didTimeout: false, timeRemaining: () => Math.max(0, end - performance.now()) }));
  };

  expose('requestIdleCallback', (callback, options) => {
    if (performance.now() > STARTUP_MS || typeof callback !== 'function') {
      return options === undefined ? request.call(page, callback) : request.call(page, callback, options);
    }
    queue.set(++last, callback);
    channel.port2.postMessage(last);
    return last;
  });

  expose('cancelIdleCallback', (id) => {
    if (id > FIRST_ID) queue.delete(id);
    else cancel.call(page, id);
  });
})();
