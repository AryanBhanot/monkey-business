// ==UserScript==
// @name         Gemini Default Model
// @namespace    https://github.com/AryanBhanot/monkey-business
// @version      0.3.0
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
  const until = async (test, ms = 3000) => {
    const end = Date.now() + ms;
    for (;;) {
      const value = test();
      if (value) return value;
      if (Date.now() > end) throw new Error('timed out');
      await sleep(50);
    }
  };

  // ---------- Gemini's model menu ----------

  const picker = () => $('[data-test-id="bard-mode-menu-button"]');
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
  const mode = () => (modeButtons()[1]?.getAttribute('aria-pressed') === 'true' ? 'task' : 'chat');

  async function openMenu() {
    if (!menu() && !tableView()) picker().click();
    await until(() => menu() || tableView());
    if (tableView()) {
      tableView().querySelector('.list-view-btn')?.click();
      await until(menu);
    }
    await until(() => modelItems().length);
  }

  async function closeMenu() {
    if (!menu() && !tableView()) return;
    picker().click();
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

  // One menu job at a time, with the menu hidden and focus put back afterwards.
  let queue = Promise.resolve();
  let busy = false;
  function run(job) {
    queue = queue.then(async () => {
      const focused = document.activeElement;
      busy = true;
      document.documentElement.classList.add('gdm-busy');
      try {
        await until(picker, 15000);
        await job();
      } catch (err) {
        console.warn('[Gemini Default Model]', err);
      }
      try {
        await closeMenu();
      } catch (err) {
        console.warn('[Gemini Default Model]', err);
      }
      await sleep(150); // let the closing animation finish while still hidden
      busy = false;
      document.documentElement.classList.remove('gdm-busy');
      if (focused?.isConnected && focused !== document.body) focused.focus();
    });
    return queue;
  }

  // Put the current mode on its defaults, touching only what differs.
  const applyDefaults = () =>
    run(async () => {
      const which = mode();
      const want = config[which];
      if (!want.model && !want.level) return;
      await openMenu();
      learn();
      const item = modelItems().find((i) => i.dataset.modeId === want.model);
      if (item && !checked(item)) {
        item.click();
        await until(() => !menu());
        await sleep(250);
        await openMenu();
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

  let timer;
  function schedule(delay = 900) {
    clearTimeout(timer);
    // Gemini sets its own model shortly after a page or mode appears, so wait for that first.
    timer = setTimeout(() => isNewChat(location.pathname) && applyDefaults(), delay);
  }

  let path = location.pathname;
  let current = mode();
  function watch() {
    if (location.pathname === path && mode() === current) return;
    const modeChanged = mode() !== current;
    path = location.pathname;
    current = mode();
    // A new chat, or switching Chat/Task on one (which swaps Gemini's model).
    if (isNewChat(path)) schedule(modeChanged ? 500 : 900);
  }

  document.addEventListener(
    'click',
    (event) => {
      if (!event.isTrusted) return;
      // "New chat" while already on a new chat does not change the address.
      const link = event.target.closest('a[href]');
      if (link && !event.ctrlKey && !event.metaKey && !event.shiftKey && isNewChat(link.pathname) && link.pathname === location.pathname) schedule();
    },
    true
  );

  // ---------- settings ----------

  const el = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  };

  function gearIcon() {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '18');
    svg.setAttribute('height', '18');
    svg.setAttribute('fill', 'currentColor');
    const shape = document.createElementNS(ns, 'path');
    shape.setAttribute('d', 'M19.4 13a7.6 7.6 0 0 0 0-2l2.1-1.6a.5.5 0 0 0 .1-.6l-2-3.5a.5.5 0 0 0-.6-.2l-2.5 1a7.3 7.3 0 0 0-1.7-1l-.4-2.6a.5.5 0 0 0-.5-.5h-4a.5.5 0 0 0-.5.4l-.4 2.7a7.6 7.6 0 0 0-1.7 1l-2.5-1a.5.5 0 0 0-.6.2l-2 3.5a.5.5 0 0 0 .1.6L4.6 11a7.6 7.6 0 0 0 0 2l-2.1 1.6a.5.5 0 0 0-.1.6l2 3.5c.1.2.4.3.6.2l2.5-1c.5.4 1.1.7 1.7 1l.4 2.6c0 .3.2.5.5.5h4c.2 0 .5-.2.5-.4l.4-2.7c.6-.2 1.2-.6 1.7-1l2.5 1c.2.1.5 0 .6-.2l2-3.5a.5.5 0 0 0-.1-.6L19.4 13zM12 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z');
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
    if (changed) schedule(100);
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

  // A row of buttons where at most one is on; pressing the one that is on turns it off.
  function segments(className, options, value, set) {
    return el(
      'div',
      { className: `gdm-segments ${className}` },
      ...options.map(([key, text, title]) => {
        const button = el('button', { type: 'button', textContent: text, title: title || '' });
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
      section(
        'Chat',
        chatModels.length
          ? segments('gdm-chat', chatModels.map((m) => [m.id, m.name, m.sub]), chat.model, (v) => (chat.model = v))
          : note('Open the model menu in Chat once to list your models.'),
        config.levels.length && !autoPicked
          ? el('div', { className: 'gdm-line' }, el('span', { textContent: 'Thinking' }), segments('gdm-level', config.levels.map((l) => [l, l]), chat.level, (v) => (chat.level = v)))
          : ''
      ),
      section(
        'Task',
        taskModels.length
          ? segments('gdm-task', taskModels.map((m) => [m.id, m.name, m.sub]), task.model, (v) => (task.model = v))
          : note('Switch to Task once to list its models.'),
        note('Task mode has no thinking levels in Gemini.')
      ),
      note('New chats start like this. Click a choice again to leave it to Gemini.')
    );
  }

  // Below the gear, or above it when there is more room there.
  function place() {
    const gear = $('.gdm-open');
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
    if (!config.models[mode()].length || !config.levels.length) read();
  }

  GM_registerMenuCommand('Default model settings', openSettings);

  function addButton() {
    const switcher = $('bard-mode-switcher');
    if (!switcher || switcher.parentElement.querySelector('.gdm-open')) return;
    const button = el('button', { type: 'button', className: 'gdm-open', title: 'Default model settings' }, gearIcon());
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
    .gdm-open { border: 0; padding: 0; margin: 0 -8px 0 0; position: relative; z-index: 1; background: none; color: inherit;
      opacity: .6; cursor: pointer; width: 28px; height: 28px; border-radius: 50%; align-self: center; flex: none;
      display: grid; place-items: center; }
    .gdm-open:hover, .gdm-open:focus-visible { opacity: 1; background: rgba(128,128,128,.2); }
    .gdm-panel { box-sizing: border-box; width: min(380px, calc(100vw - 16px)); overflow: auto; padding: 14px; border-radius: 20px;
      border: 1px solid rgba(128,128,128,.35); background: Canvas; color: CanvasText; color-scheme: light dark;
      box-shadow: 0 8px 28px rgba(0,0,0,.35); font: 14px/1.35 "Google Sans Flex", "Google Sans", Roboto, sans-serif; }
    body.dark-theme .gdm-panel { color-scheme: dark; }
    body.light-theme .gdm-panel { color-scheme: light; }
    .gdm-panel section + section { margin-top: 14px; }
    .gdm-panel h2 { margin: 0 4px 6px; font-size: 13px; font-weight: 500; opacity: .7; }
    .gdm-panel p { margin: 6px 4px 0; font-size: 12px; opacity: .6; }
    .gdm-line { display: flex; align-items: center; gap: 10px; margin-top: 8px; padding-left: 4px; font-size: 13px; }
    .gdm-line span { opacity: .7; }
    .gdm-segments { display: flex; flex-wrap: wrap; gap: 2px; border: 1px solid rgba(128,128,128,.4); border-radius: 16px; padding: 2px; }
    .gdm-panel .gdm-segments button { flex: 1; font: inherit; font-size: 13px; color: inherit; background: none; border: 0; cursor: pointer;
      padding: 6px 10px; border-radius: 14px; white-space: nowrap; }
    .gdm-panel .gdm-segments button:hover { background: rgba(128,128,128,.2); }
    .gdm-panel .gdm-segments button[aria-pressed="true"] { background: #1a73e8; color: #fff; }
  `);

  let pending;
  new MutationObserver(() => {
    if (pending) return;
    pending = setTimeout(() => {
      pending = 0;
      addButton();
      watch();
      // Learn from menus you open yourself too.
      if (!busy && menu()) learn();
    }, 200);
  }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-pressed', 'aria-checked'] });

  addButton();
  if (isNewChat(path)) schedule();
})();
