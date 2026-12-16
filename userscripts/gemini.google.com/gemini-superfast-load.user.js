// ==UserScript==
// @name         Gemini Superfast Load
// @namespace    https://github.com/AryanBhanot/monkey-business
// @version      0.1.0
// @description  Puts the chat box first when Gemini loads: no trackers, usage logs or promos, and everything else waits its turn.
// @author       Aryan Bhanot
// @license      MIT
// @icon         https://www.gstatic.com/lamda/images/gemini_sparkle_4g_512_lt_f94943af3be039176192d.png
// @match        https://gemini.google.com/*
// @run-at       document-start
// @noframes
// @grant        unsafeWindow
// @grant        GM_addStyle
// @homepageURL  https://github.com/AryanBhanot/monkey-business
// @supportURL   https://github.com/AryanBhanot/monkey-business/issues
// @updateURL    https://raw.githubusercontent.com/AryanBhanot/monkey-business/main/userscripts/gemini.google.com/gemini-superfast-load.user.js
// @downloadURL  https://raw.githubusercontent.com/AryanBhanot/monkey-business/main/userscripts/gemini.google.com/gemini-superfast-load.user.js
// ==/UserScript==

// Replaces Gemini Faster Load; run only one of the two, since both change requestIdleCallback.
(() => {
  'use strict';

  const CHAT_BOX = 'rich-textarea .ql-editor[contenteditable="true"]';
  const GIVE_UP_MS = 6000; // pages without a chat box count as ready after this long
  const SETTLE_MS = 500; // animations return this long after the page is ready
  const STARTUP_MS = 15000; // background work gets the browser's normal timing after this
  const MAX_IDLE_WAIT_MS = 200; // longest a background step is held up before the page is ready
  const SLICE_MS = 30; // how long each background step is told it may run
  const FIRST_ID = 1e9; // keeps our ids clear of the browser's

  // Tag Manager is what loads Analytics, DoubleClick and the ad pixels, so stopping it stops them all.
  const TRACKER = /^https:\/\/www\.googletagmanager\.com\//;
  const ACCOUNT_BAR = /^https:\/\/www\.gstatic\.com\/og\/_\/js\//;
  // Usage logs, and the account bar's promos.
  const UNWANTED = /^https:\/\/(play\.google\.com\/log\b|ogads-pa\.clients6\.google\.com\/)/;

  const page = unsafeWindow;
  // Firefox may run userscripts outside the page, where anything handed to it must be exported.
  const outside = typeof exportFunction === 'function' && typeof cloneInto === 'function';

  // --- When the page is ready ---

  let ready = false;
  const whenReady = [];

  function markReady() {
    if (ready) return;
    ready = true;
    clearTimeout(giveUp);
    // A new task, so the chat box can be drawn first.
    setTimeout(() => whenReady.forEach((fn) => fn()), 0);
  }
  const giveUp = setTimeout(markReady, GIVE_UP_MS);

  // --- Scripts: drop trackers, hold the account bar ---

  // A script only runs in the document it started in, so moving it here cancels it even mid-download.
  const bin = document.implementation.createHTMLDocument('');
  const held = [];

  function checkScript(script) {
    if (TRACKER.test(script.src)) {
      bin.adoptNode(script);
    } else if (!ready && ACCOUNT_BAR.test(script.src)) {
      // If it has already started, this does nothing and it simply runs at its usual time.
      held.push(script);
      script.remove();
    }
  }

  new MutationObserver((records, observer) => {
    for (const { addedNodes } of records) {
      for (const node of addedNodes) if (node.localName === 'script') checkScript(node);
    }
    if (!ready && document.querySelector(CHAT_BOX)) markReady();
    // Trackers are only added during startup; stop watching so long chats pay nothing for this.
    if (ready && performance.now() > STARTUP_MS) observer.disconnect();
  }).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['contenteditable'] });

  whenReady.push(() => document.head.append(...held));

  // --- Styles: hide promos, skip animations while loading ---

  GM_addStyle(`
    desktop-get-app-button,
    .app-upsell-banner,
    :is(top-bar-actions, side-navigation-content) :is([class*="upsell" i], [class*="upgrade-b" i], [data-test-id*="upsell" i]) {
      display: none !important;
    }
  `);

  // Near-zero rather than none, so code waiting for an animation to end still hears about it.
  const still = GM_addStyle(`
    *, ::before, ::after {
      animation-duration: 0.01ms !important;
      animation-delay: 0s !important;
      animation-iteration-count: 1 !important;
      transition-duration: 0.01ms !important;
      transition-delay: 0s !important;
    }
  `);
  whenReady.push(() => setTimeout(() => still.remove(), SETTLE_MS));

  // --- Background work: after the chat box, then as fast as possible ---

  const request = page.requestIdleCallback;
  const cancel = page.cancelIdleCallback;

  if (request && cancel) {
    const expose = (name, fn) => { page[name] = outside ? exportFunction(fn, page) : fn; };
    const give = (obj) => (outside ? cloneInto(obj, page, { cloneFunctions: true }) : obj);
    const queue = new Map();
    const channel = new MessageChannel();
    let last = FIRST_ID;

    const run = (id) => {
      const callback = queue.get(id);
      if (!callback) return;
      queue.delete(id);
      const end = performance.now() + SLICE_MS;
      callback(give({ didTimeout: false, timeRemaining: () => Math.max(0, end - performance.now()) }));
    };
    channel.port1.onmessage = ({ data }) => run(data);

    expose('requestIdleCallback', (callback, options) => {
      if (performance.now() > STARTUP_MS || typeof callback !== 'function') {
        return options === undefined ? request.call(page, callback) : request.call(page, callback, options);
      }
      const id = ++last;
      queue.set(id, callback);
      if (ready) {
        channel.port2.postMessage(id);
      } else {
        // Still runs if the browser goes quiet or time is up: the chat box itself may depend on it.
        const step = () => run(id);
        request.call(page, outside ? exportFunction(step, page) : step, give({ timeout: MAX_IDLE_WAIT_MS }));
      }
      return id;
    });

    expose('cancelIdleCallback', (id) => {
      if (id > FIRST_ID) queue.delete(id);
      else cancel.call(page, id);
    });

    whenReady.push(() => { for (const id of queue.keys()) channel.port2.postMessage(id); });
  }

  // --- Requests: answer usage logs and promos here, so the page neither waits nor retries ---

  if (outside) return; // not worth the complexity of faking responses across Firefox's boundary

  const EMPTY = '[]';
  const unwanted = (url) => {
    try {
      return UNWANTED.test(new URL(url, location.href).href);
    } catch {
      return false;
    }
  };

  const { fetch } = page;
  page.fetch = function (input, init) {
    if (unwanted(input instanceof Request ? input.url : input)) {
      return Promise.resolve(new Response(EMPTY, { headers: { 'content-type': 'application/json' } }));
    }
    return fetch.call(this ?? page, input, init);
  };

  const { sendBeacon } = Navigator.prototype;
  Navigator.prototype.sendBeacon = function (url, data) {
    return unwanted(url) || sendBeacon.call(this, url, data);
  };

  const xhr = XMLHttpRequest.prototype;
  const { open, send, abort } = xhr;
  const faked = new WeakMap(); // request -> its pending answer
  const FAKE_PROPS = ['readyState', 'status', 'statusText', 'response', 'responseText'];

  xhr.open = function (method, url, ...rest) {
    if (faked.has(this)) {
      clearTimeout(faked.get(this));
      faked.delete(this);
      for (const name of FAKE_PROPS) delete this[name];
    }
    if (unwanted(url)) faked.set(this, 0);
    return open.call(this, method, url, ...(rest.length ? rest : [true]));
  };

  xhr.send = function (body) {
    if (!faked.has(this)) return send.call(this, body);
    faked.set(this, setTimeout(() => {
      const values = [4, 200, 'OK', this.responseType === 'json' ? [] : EMPTY, EMPTY];
      FAKE_PROPS.forEach((name, i) => Object.defineProperty(this, name, { value: values[i], configurable: true }));
      this.dispatchEvent(new Event('readystatechange'));
      this.dispatchEvent(new ProgressEvent('load'));
      this.dispatchEvent(new ProgressEvent('loadend'));
    }, 0));
  };

  xhr.abort = function () {
    if (faked.has(this)) clearTimeout(faked.get(this));
    return abort.call(this);
  };
})();
