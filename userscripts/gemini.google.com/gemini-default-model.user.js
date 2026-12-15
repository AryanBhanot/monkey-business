// ==UserScript==
// @name         Gemini Default Model
// @namespace    https://github.com/AryanBhanot/monkey-business
// @version      0.3.2
// @description  Starts every new Gemini chat on your model and thinking level, with a separate default for Task mode.
// @author       Aryan Bhanot
// @license      MIT
// @icon         https://www.gstatic.com/lamda/images/gemini_sparkle_4g_512_lt_f94943af3be039176192d.png
// @match        https://gemini.google.com/*
// @run-at       document-idle
// @noframes
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_addStyle
// @grant        GM_registerMenuCommand
// @homepageURL  https://github.com/AryanBhanot/monkey-business
// @supportURL   https://github.com/AryanBhanot/monkey-business/issues
// @updateURL    https://raw.githubusercontent.com/AryanBhanot/monkey-business/main/userscripts/gemini.google.com/gemini-default-model.user.js
// @downloadURL  https://raw.githubusercontent.com/AryanBhanot/monkey-business/main/userscripts/gemini.google.com/gemini-default-model.user.js
// ==/UserScript==

// How Gemini behaves (December 2026), which this script is built around:
// - Chat and Task share one model selection. Task offers no Auto and no thinking levels.
// - The thinking level is one setting for all models, not one per model. Auto has none.
// - Clicking the picker quickly several times can open a "periodic table" view instead of
//   the menu; its "List view" button brings the menu back.
// - The picker can arrive long after the page, sit there unresponsive at first, and go away and
//   come back without the address changing (voice does this), sometimes with Gemini's own model.
// Gemini enforces Trusted Types, so everything here is built with createElement, never innerHTML.
(() => {
  'use strict';

  const KEY = 'config';
  const blank = () => ({
    chat: { model: '', level: '' }, // '' = leave it to Gemini
    task: { model: '' },
    models: { chat: [], task: [] }, // [{id, name, sub}] as each mode's menu last showed them
    levels: [], // level names, as the menu last showed them
    v: 3,
  });
  let config = GM_getValue(KEY, null);
  if (!config || config.v !== 3) {
    // 0.1 and 0.2 kept a level per model; carry over the default model and its level.
    const old = config || {};
    config = blank();
    config.chat.model = old.model || '';
    config.chat.level = (old.levels && old.levels[old.model]) || '';
  }
  const save = () => GM_setValue(KEY, config);
  save();

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => [...document.querySelectorAll(sel)];
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let guard = null; // while a job runs: is the page still the one it started on?
  const until = async (test, ms = 3000) => {
    const end = Date.now() + ms;
    for (;;) {
      if (guard && !guard()) throw new Error('the page changed');
      const value = test();
      if (value) return value;
      if (Date.now() > end) throw new Error('timed out');
      await sleep(50);
    }
  };

  // ---------- Gemini's model menu ----------

  const visible = (node) => node.checkVisibility();
  // Only one you can see: voice may leave a hidden one behind.
  const picker = () => $$('[data-test-id="bard-mode-menu-button"]').find(visible);
  const menu = () => $('[data-test-id="gem-mode-menu"]');
  const tableView = () => $('.compact-picker');
  const modelItems = () => $$('gem-menu-item[data-mode-id]');
  const levelItems = () => $$('gem-menu-item[role="menuitemradio"]:not([data-mode-id])');
  const thinkingItem = () => $('gem-menu-item[value="thinking_level"]');
  const checked = (item) => item.getAttribute('aria-checked') === 'true';
  const label = (item) => item.querySelector('.label')?.textContent.trim() || '';
  const locked = (id) => id.startsWith('upsell_');
  // The Chat / Task switch, matched by position so it works in any language.
  const modeButtons = () => $$('button.gem-segmented-button-action[aria-pressed]');
  // While the switch is missing (still loading, or in voice) the mode is the last one seen.
  let lastMode = 'chat';
  const mode = () => {
    const on = modeButtons().findIndex((b) => b.getAttribute('aria-pressed') === 'true');
    if (on >= 0) lastMode = on === 1 ? 'task' : 'chat';
    return lastMode;
  };

  async function openMenu() {
    if (!menu() && !tableView()) picker().click();
    await until(() => menu() || tableView(), 5000);
    if (tableView()) {
      tableView().querySelector('.list-view-btn')?.click();
      await until(menu);
    }
    await until(() => modelItems().length);
  }

  async function closeMenu() {
    if (!menu() && !tableView()) return;
    picker()?.click();
    await until(() => !menu() && !tableView());
  }

  async function openLevels() {
    if (!thinkingItem()) return [];
    if (!levelItems().length) thinkingItem().click();
    return until(() => levelItems().length && levelItems());
  }

  // Remember what the open menu offers, so the settings list exactly your models.
  function learn() {
    const items = modelItems();
    if (!items.length) return;
    const models = items
      .filter((i) => !locked(i.dataset.modeId))
      .map((i) => ({ id: i.dataset.modeId, name: label(i), sub: i.querySelector('.sublabel')?.textContent.trim() || '' }));
    const levels = levelItems().map(label);
    const which = mode();
    let dirty = JSON.stringify(models) !== JSON.stringify(config.models[which]);
    if (dirty) config.models[which] = models;
    if (levels.length && JSON.stringify(levels) !== JSON.stringify(config.levels)) {
      config.levels = levels;
      dirty = true;
    }
    if (dirty) {
      save();
      if (panel.matches(':popover-open')) render();
    }
  }

  // A picker that can be used now, without cutting into your typing or a menu you have open.
  let lastKey = 0;
  const ready = () => {
    const button = picker();
    return button && !button.disabled && button.getAttribute('aria-disabled') !== 'true' && !menu() && !tableView() && Date.now() - lastKey > 300;
  };

  // Runs a job with the menu hidden, then puts focus back. Only start() runs jobs, one at a time,
  // once ready() holds. Resolves to whether the job finished.
  let busy = false;
  async function run(job) {
    const focused = document.activeElement;
    const from = { path: location.pathname, mode: mode() };
    let ok = false;
    busy = true;
    document.documentElement.classList.add('gdm-busy');
    guard = () => picker() && location.pathname === from.path && mode() === from.mode;
    try {
      await job();
      ok = true;
    } catch (err) {
      console.warn('[Gemini Default Model]', err);
    }
    guard = null;
    try {
      await closeMenu();
    } catch (err) {
      console.warn('[Gemini Default Model]', err);
    }
    await sleep(150); // let the closing animation finish while still hidden
    busy = false;
    document.documentElement.classList.remove('gdm-busy');
    // Unless you have moved on to something else meanwhile.
    const now = document.activeElement;
    const ours = !now || now === document.body || now === picker() || now.closest('.cdk-overlay-container, .cdk-overlay-popover');
    if (ours && focused?.isConnected && focused !== document.body) focused.focus();
    return ok;
  }

  // Put the current mode on its defaults, touching only what differs.
  const applyDefaults = () =>
    run(async () => {
      const which = mode();
      const want = config[which];
      const wanted = () => modelItems().find((i) => i.dataset.modeId === want.model);
      await openMenu();
      // A menu opened early can still be filling up.
      if (want.model) await until(wanted, 1500).catch(() => {});
      if (!guard()) return;
      learn();
      const item = wanted();
      if (item && !checked(item)) {
        item.click();
        await until(() => !menu());
        await sleep(250);
        await openMenu();
        await until(() => wanted() && checked(wanted()), 1500);
      }
      if (which === 'chat' && want.level) {
        const level = (await openLevels()).find((i) => label(i) === want.level);
        learn();
        if (level && !checked(level)) {
          level.click();
          await sleep(200);
        }
      }
    });

  // Fill in models and levels you have not seen yet, without changing anything.
  const read = () =>
    run(async () => {
      await openMenu();
      await openLevels().catch(() => {});
      learn();
    });

  // ---------- when to apply ----------

  const isNewChat = (path) => /^(\/u\/\d+)?\/(app|gem\/[^/]+)\/?$/.test(path);

  const MAX_TRIES = 5;
  const SETTLE = 10000;
  let due = 0; // when to apply the defaults; 0 = nothing to do
  let tries = 0; // since this new chat, or its picker, appeared
  let settled = 0; // until then, a model that changes by itself is Gemini's late start-up
  let applied = null; // what the picker read after the defaults went in
  let manual = false; // you picked a model yourself on this new chat
  let reads = 0; // attempts left to read the menu for the settings panel

  function schedule(delay = 900) {
    // Gemini sets its own model shortly after a page or mode appears, so wait for that first.
    due = Date.now() + delay;
    setTimeout(tick, delay + 10);
  }
  // A new chat, a new mode or new settings: your defaults count again.
  function begin(delay) {
    tries = 0;
    manual = false;
    applied = null;
    settled = Date.now() + SETTLE;
    schedule(delay);
  }

  let path = location.pathname;
  let current = mode();
  let seen; // the picker as last seen; undefined while there is none
  const reading = (button) => button.textContent.replace(/\s+/g, ' ').trim();

  function watch() {
    const modeChanged = mode() !== current;
    if (location.pathname !== path || modeChanged) {
      path = location.pathname;
      current = mode();
      // A new chat, or switching Chat/Task on one (which swaps Gemini's model).
      if (isNewChat(path)) begin(modeChanged ? 500 : 900);
      else due = 0;
    }
    if (busy) return;
    const button = picker();
    if (button !== seen) {
      // It loaded late, or came back (from voice, say).
      if (button && isNewChat(path) && !manual) {
        if (!seen) {
          tries = 0;
          settled = Date.now() + SETTLE;
        }
        applied = null;
        schedule();
      }
      seen = button;
    } else if (button && applied !== null && !manual && Date.now() < settled && reading(button) !== applied) {
      applied = null;
      schedule(500);
    }
  }

  async function start() {
    if (busy || !ready()) return;
    if (reads && panel.matches(':popover-open')) {
      reads = (await read()) ? 0 : reads - 1;
    } else if (due && Date.now() >= due) {
      due = 0;
      const want = config[mode()];
      if (!isNewChat(location.pathname) || manual || tries >= MAX_TRIES || (!want.model && !want.level)) return;
      tries++;
      const ok = await applyDefaults();
      // A picker Gemini redrew during the job is not news. If it has gone, watch() sees it return.
      seen = picker();
      if (ok && seen) applied = reading(seen);
      else if (!due) schedule(2000);
    }
  }

  // Runs on page changes and once a second, as hiding something or changing the address
  // need not touch anything the observer sees.
  function tick() {
    addButton();
    watch();
    // Learn from menus you open yourself too.
    if (!busy && menu()) learn();
    start();
  }

  document.addEventListener('keydown', (e) => e.isTrusted && (lastKey = Date.now()), true);
  // Picking a model or level yourself wins over the defaults until the next new chat.
  const picked = (e) => {
    if (busy || !e.isTrusted || (e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ')) return;
    const item = e.target.closest?.('gem-menu-item[role="menuitemradio"]');
    if (item && !locked(item.dataset.modeId || '')) manual = true;
  };
  document.addEventListener('click', picked, true);
  document.addEventListener('keydown', picked, true);

  document.addEventListener(
    'click',
    (event) => {
      if (!event.isTrusted) return;
      // "New chat" while already on a new chat does not change the address.
      const link = event.target.closest('a[href]');
      if (link && !event.ctrlKey && !event.metaKey && !event.shiftKey && isNewChat(link.pathname) && link.pathname === location.pathname) begin();
    },
    true
  );

  // ---------- settings ----------

  const el = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  };

  const GEAR =
    'M19.4 13a7.6 7.6 0 0 0 0-2l2.1-1.6a.5.5 0 0 0 .1-.6l-2-3.5a.5.5 0 0 0-.6-.2l-2.5 1a7.3 7.3 0 0 0-1.7-1l-.4-2.6a.5.5 0 0 0-.5-.5h-4a.5.5 0 0 0-.5.4l-.4 2.7a7.6 7.6 0 0 0-1.7 1l-2.5-1a.5.5 0 0 0-.6.2l-2 3.5a.5.5 0 0 0 .1.6L4.6 11a7.6 7.6 0 0 0 0 2l-2.1 1.6a.5.5 0 0 0-.1.6l2 3.5c.1.2.4.3.6.2l2.5-1c.5.4 1.1.7 1.7 1l.4 2.6c0 .3.2.5.5.5h4c.2 0 .5-.2.5-.4l.4-2.7c.6-.2 1.2-.6 1.7-1l2.5 1c.2.1.5 0 .6-.2l2-3.5a.5.5 0 0 0-.1-.6L19.4 13zM12 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z';
  const CHECK = 'M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z';
  function icon(d, size) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('fill', 'currentColor');
    svg.setAttribute('aria-hidden', 'true');
    const shape = document.createElementNS(ns, 'path');
    shape.setAttribute('d', d);
    svg.append(shape);
    return svg;
  }

  // A small panel, everything one click away. Escape or a click outside closes it.
  const panel = el('div', { className: 'gdm-panel', popover: 'manual' });
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Default model settings');
  // Keep Gemini's own keyboard shortcuts and outside-click handlers away from the panel.
  for (const type of ['keydown', 'pointerdown', 'mousedown', 'click']) panel.addEventListener(type, (e) => e.stopPropagation());
  let changed = false;

  function closeSettings() {
    if (!panel.matches(':popover-open')) return;
    panel.hidePopover();
    panel.remove();
    reads = 0;
    if (changed) begin(100);
    changed = false;
  }
  // A manual popover, so Gemini's own menus can't close it; outside clicks and Escape are handled here.
  document.addEventListener(
    'pointerdown',
    (e) => panel.matches(':popover-open') && !panel.contains(e.target) && !e.target.closest?.('.gdm-open') && closeSettings(),
    true
  );
  document.addEventListener('keydown', (e) => e.key === 'Escape' && closeSettings(), true);
  panel.addEventListener('keydown', (e) => e.key === 'Escape' && closeSettings());

  // Buttons where at most one is on; pressing the one that is on turns it off.
  // 'gdm-list' lays them out like Gemini's own menu rows, 'gdm-pills' like its Chat / Task switch.
  function segments(className, options, value, set, layout = 'gdm-list') {
    return el(
      'div',
      { className: `${layout} ${className}` },
      ...options.map(([key, text, sub]) => {
        const button =
          layout === 'gdm-list'
            ? el('button', { type: 'button' }, icon(CHECK, 18), el('span', { className: 'gdm-name' }, text, sub ? el('small', { textContent: sub }) : ''))
            : el('button', { type: 'button', textContent: text });
        button.dataset.key = key;
        button.setAttribute('aria-pressed', String(value === key));
        button.addEventListener('click', () => {
          set(value === key ? '' : key);
          save();
          changed = true;
          render();
          panel.querySelector(`.${className} [data-key="${CSS.escape(key)}"]`)?.focus();
        });
        return button;
      })
    );
  }

  const section = (title, ...rows) => el('section', {}, el('h2', { textContent: title }), ...rows);
  const note = (text) => el('p', { textContent: text });

  function render() {
    const { chat, task } = config;
    const chatModels = config.models.chat;
    const taskModels = config.models.task;
    // Auto picks its own thinking, so a level applies only when the default isn't Auto.
    const chatPick = chatModels.find((m) => m.id === chat.model);
    const autoPicked = chatPick && /^auto$/i.test(chatPick.name);
    panel.replaceChildren(
      el('div', { className: 'gdm-title', textContent: 'New chats start with' }),
      section(
        'Chat',
        chatModels.length
          ? segments('gdm-chat', chatModels.map((m) => [m.id, m.name, m.sub]), chat.model, (v) => (chat.model = v))
          : note('Reading your models…'),
        config.levels.length && !autoPicked
          ? el(
              'div',
              { className: 'gdm-line' },
              el('span', { textContent: 'Thinking' }),
              segments('gdm-level', config.levels.map((l) => [l, l]), chat.level, (v) => (chat.level = v), 'gdm-pills')
            )
          : ''
      ),
      el('hr'),
      section(
        'Task',
        taskModels.length
          ? segments('gdm-task', taskModels.map((m) => [m.id, m.name, m.sub]), task.model, (v) => (task.model = v))
          : note('Switch to Task once to list its models.')
      ),
      note('Click a choice again to leave it to Gemini.')
    );
  }

  // Below the gear, or above it when there is more room there.
  function place() {
    const gear = $$('.gdm-open').find(visible);
    if (!gear) return;
    const r = gear.getBoundingClientRect();
    const below = innerHeight - r.bottom;
    const up = panel.offsetHeight + 16 > below && r.top > below;
    Object.assign(panel.style, {
      margin: '0',
      left: `${Math.max(8, Math.min(r.right - panel.offsetWidth / 2, innerWidth - panel.offsetWidth - 8))}px`,
      right: 'auto',
      top: up ? 'auto' : `${r.bottom + 8}px`,
      bottom: up ? `${innerHeight - r.top + 8}px` : 'auto',
      maxHeight: `${(up ? r.top : below) - 16}px`,
    });
  }

  function openSettings() {
    if (panel.matches(':popover-open')) return;
    render();
    document.body.append(panel);
    panel.showPopover();
    place();
    panel.querySelector('button')?.focus();
    // First run, or levels never seen: read this mode's menu quietly and fill the panel in.
    if (!config.models[mode()].length || !config.levels.length) {
      reads = 3;
      tick();
    }
  }

  GM_registerMenuCommand('Default model settings', openSettings);

  function addButton() {
    const switcher = picker()?.closest('bard-mode-switcher');
    // Drop gears whose picker has gone, so voice doesn't show a lone one.
    for (const gear of $$('.gdm-open')) if (!switcher || gear.nextElementSibling !== switcher) gear.remove();
    if (!switcher || switcher.previousElementSibling?.matches('.gdm-open')) return;
    const button = el('button', { type: 'button', className: 'gdm-open', title: 'Default model settings' }, icon(GEAR, 18));
    button.setAttribute('aria-label', 'Default model settings');
    button.addEventListener('click', (e) => {
      e.stopPropagation();
      if (panel.matches(':popover-open')) closeSettings();
      else openSettings();
    });
    switcher.before(button);
  }

  GM_addStyle(`
    html.gdm-busy .cdk-overlay-container, html.gdm-busy .cdk-overlay-popover { opacity: 0 !important; }
    /* The picker has wide padding of its own, so the gear tucks into it. */
    .gdm-open { border: 0; padding: 0; margin: 0 -6px 0 0; position: relative; z-index: 1; background: none; color: inherit;
      opacity: .55; cursor: pointer; width: 32px; height: 32px; border-radius: 50%; align-self: center; flex: none;
      display: grid; place-items: center; transition: opacity .15s, background-color .15s; }
    .gdm-open:hover, .gdm-open:focus-visible { opacity: 1; background: var(--gdm-hover); outline: none; }
    .gdm-open svg { transition: transform .3s; }
    .gdm-open:hover svg { transform: rotate(45deg); }

    /* Colours taken from Gemini's own menu, dark by default with a light variant. */
    :root { --gdm-bg: #1f1f1f; --gdm-fg: #e3e3e3; --gdm-muted: rgba(255,255,255,.55); --gdm-hover: rgba(255,255,255,.08);
      --gdm-on: #333537; --gdm-line: rgba(255,255,255,.1); --gdm-accent: #a8c7fa; }
    body.light-theme { --gdm-bg: #fff; --gdm-fg: #1f1f1f; --gdm-muted: rgba(0,0,0,.55); --gdm-hover: rgba(0,0,0,.06);
      --gdm-on: #e3e3e3; --gdm-line: rgba(0,0,0,.1); --gdm-accent: #0b57d0; }

    .gdm-panel { box-sizing: border-box; width: 288px; max-width: calc(100vw - 16px); overflow: auto; padding: 8px; border: 0; border-radius: 20px;
      background: var(--gdm-bg); color: var(--gdm-fg); box-shadow: 0 0 20px rgba(0,0,0,.28);
      font: 13px/17px "Google Sans Flex", "Google Sans", Roboto, sans-serif; }
    .gdm-panel:popover-open { animation: gdm-in .14s ease-out; }
    @keyframes gdm-in { from { opacity: 0; transform: translateY(4px) scale(.98); } }
    .gdm-title { padding: 8px 12px 4px; font-weight: 500; font-size: 14px; }
    .gdm-panel h2 { margin: 0; padding: 8px 12px 4px; font: inherit; font-size: 12px; color: var(--gdm-muted); }
    .gdm-panel p { margin: 0; padding: 6px 12px 4px; font-size: 12px; color: var(--gdm-muted); }
    .gdm-panel hr { border: 0; border-top: 1px solid var(--gdm-line); margin: 6px 4px; }
    .gdm-panel button { font: inherit; color: inherit; background: none; border: 0; cursor: pointer; }
    .gdm-panel button:focus-visible { outline: 2px solid var(--gdm-accent); outline-offset: -2px; }

    /* Model rows, laid out like Gemini's menu items. */
    .gdm-list { display: flex; flex-direction: column; }
    .gdm-list button { display: flex; align-items: center; gap: 10px; padding: 8px 12px; border-radius: 12px; text-align: left; }
    .gdm-list button:hover { background: var(--gdm-hover); }
    .gdm-list svg { flex: none; visibility: hidden; color: var(--gdm-accent); }
    .gdm-list button[aria-pressed="true"] svg { visibility: visible; }
    .gdm-name small { display: block; font-size: 13px; color: var(--gdm-muted); }

    /* Thinking levels, as pills like Gemini's Chat / Task switch. */
    .gdm-line { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 4px 4px 40px; }
    .gdm-line > span { color: var(--gdm-muted); }
    .gdm-pills { display: flex; gap: 2px; }
    .gdm-pills button { padding: 5px 10px; border-radius: 9999px; }
    .gdm-pills button:hover { background: var(--gdm-hover); }
    .gdm-pills button[aria-pressed="true"] { background: var(--gdm-on); }
  `);

  let pending;
  new MutationObserver(() => {
    if (pending) return;
    pending = setTimeout(() => {
      pending = 0;
      tick();
    }, 200);
  }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-pressed', 'aria-checked'] });

  setInterval(tick, 1000);
  if (isNewChat(path)) begin();
  tick();
})();
