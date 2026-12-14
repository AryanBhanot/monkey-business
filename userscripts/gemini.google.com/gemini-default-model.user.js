// ==UserScript==
// @name         Gemini Default Model
// @namespace    https://github.com/AryanBhanot/monkey-business
// @version      0.2.1
// @description  Picks your preferred Gemini model on every new chat, with its own thinking level for each model.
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

// Gemini enforces Trusted Types, so everything here is built with createElement, never innerHTML.
(() => {
  'use strict';

  const KEY = 'config';
  const config = Object.assign(
    {
      model: '', // mode id, '' = keep Gemini's
      levels: {}, // mode id -> level name
      catalog: [], // [{id, name, sub, locked, levels: null (not seen yet) | [names]}]
    },
    GM_getValue(KEY, {})
  );
  const save = () => GM_setValue(KEY, config);
  // 0.2.0 could mistake Task mode's short menu for the whole lineup, so read the models again.
  if (config.read !== 2) {
    config.catalog = [];
    config.read = 2;
    save();
  }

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
  const modelItems = () => $$('gem-menu-item[data-mode-id]');
  const levelItems = () => $$('gem-menu-item[role="menuitemradio"]:not([data-mode-id])');
  const thinkingItem = () => $('gem-menu-item[value="thinking_level"]');
  const checked = (item) => item.getAttribute('aria-checked') === 'true';
  const text = (item, sel) => item.querySelector(sel)?.textContent.trim() || '';
  const selectedId = () => modelItems().find(checked)?.dataset.modeId;
  // The Chat / Task switch, matched by position so it works in any language.
  const taskMode = () => $$('button.gem-segmented-button-action[aria-pressed]')[1]?.getAttribute('aria-pressed') === 'true';

  async function openMenu() {
    if (menu()) return;
    picker().click();
    await until(() => modelItems().length);
  }

  async function closeMenu() {
    if (!menu()) return;
    picker().click();
    await until(() => !menu());
  }

  async function openLevels() {
    const item = thinkingItem();
    if (!item) return [];
    if (!levelItems().length) item.click();
    return until(() => levelItems().length && levelItems());
  }

  async function selectModel(id) {
    await openMenu();
    const item = modelItems().find((i) => i.dataset.modeId === id);
    if (!item || checked(item)) return;
    item.click();
    await until(() => !menu());
    await sleep(300);
  }

  async function selectLevel(name) {
    await openMenu();
    const item = (await openLevels()).find((i) => text(i, '.label') === name);
    if (item && !checked(item)) {
      item.click();
      await sleep(200);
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

  const levelFor = (id) => config.levels[id] || '';

  const applyDefaults = () =>
    run(async () => {
      if (!config.model && !Object.values(config.levels).some(Boolean)) return;
      await openMenu();
      learn();
      if (config.model) await selectModel(config.model);
      await openMenu();
      const level = levelFor(selectedId());
      if (level) await selectLevel(level);
    });

  // ---------- learning what the menu offers ----------

  // Remember models and levels from whatever the open menu shows, so the settings
  // follow your plan and pick up new models without a script update.
  function learn() {
    const items = modelItems();
    if (!items.length) return;
    // Task mode offers only some models and no thinking levels, so learn nothing from it.
    // An old Task chat has no switch to tell by, but its menu is shorter than what we know.
    if (taskMode() || (!thinkingItem() && items.length < config.catalog.length)) return;
    const old = config.catalog;
    const catalog = items.map((item) => {
      const id = item.dataset.modeId;
      const name = text(item, '.label');
      const before = old.find((m) => m.id === id) || old.find((m) => m.name === name);
      // Google changes ids when a model is replaced; carry your choices over by name.
      if (before && before.id !== id) {
        if (config.model === before.id) config.model = id;
        if (before.id in config.levels) config.levels[id] = config.levels[before.id];
        delete config.levels[before.id];
      }
      return {
        id,
        name,
        sub: text(item, '.sublabel'),
        locked: id.startsWith('upsell_') || !!item.querySelector('[fonticon="lock"]'),
        levels: before?.levels ?? null,
      };
    });
    const current = catalog.find((m) => m.id === selectedId());
    if (current) {
      const levels = levelItems().map((i) => text(i, '.label'));
      if (levels.length) current.levels = levels;
      else if (!thinkingItem()) current.levels = [];
    }
    if (JSON.stringify(catalog) !== JSON.stringify(old)) {
      config.catalog = catalog;
      save();
    }
  }

  const unseen = (m) => !m.locked && !m.levels;

  // Visit each model whose levels are not known yet, then go back to where you were.
  const scan = () =>
    run(async () => {
      await openMenu();
      learn();
      const original = selectedId();
      for (const { id } of config.catalog.filter(unseen)) {
        await selectModel(id);
        await openMenu();
        await openLevels();
        learn();
        await closeMenu();
      }
      if (original) await selectModel(original);
    });

  // ---------- when to apply ----------

  const isNewChat = (path) => /^(\/u\/\d+)?\/(app|gem\/[^/]+)\/?$/.test(path);

  let timer;
  function schedule() {
    clearTimeout(timer);
    // Gemini sets its own model shortly after a page appears, so wait for that first.
    timer = setTimeout(applyDefaults, 900);
  }

  let path = location.pathname;
  let task = taskMode();
  function watchNavigation() {
    // Switching between Chat and Task keeps the address, and Task may swap out your model.
    if (location.pathname === path && taskMode() === task) return;
    path = location.pathname;
    task = taskMode();
    if (isNewChat(path)) schedule();
  }

  document.addEventListener(
    'click',
    (event) => {
      if (!event.isTrusted) return;
      // Switching model yourself brings that model's level with it.
      const model = event.target.closest('gem-menu-item[data-mode-id]');
      if (model) {
        const id = model.dataset.modeId;
        if (!taskMode() && levelFor(id) && !id.startsWith('upsell_')) setTimeout(() => run(() => selectLevel(levelFor(id))), 400);
        return;
      }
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

  // A small panel with everything one click away; it closes on Escape or a click outside.
  const panel = el('div', { className: 'gdm-panel', popover: 'auto' });
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Default model settings');
  // Keep Gemini's own keyboard shortcuts out of the panel.
  panel.addEventListener('keydown', (e) => e.stopPropagation());
  let changed = false;
  panel.addEventListener('toggle', (event) => {
    if (event.newState !== 'closed') return;
    panel.remove();
    if (changed && isNewChat(location.pathname)) applyDefaults();
    changed = false;
  });

  // A button that is either on or off; pressing the one that is on turns it off.
  function choice(key, className, pressed, onClick, ...children) {
    const button = el('button', { type: 'button', className }, ...children);
    button.dataset.key = key;
    button.setAttribute('aria-pressed', String(pressed));
    button.addEventListener('click', () => {
      onClick(pressed);
      save();
      changed = true;
      render();
      panel.querySelector(`[data-key="${CSS.escape(key)}"]`)?.focus();
    });
    return button;
  }

  function render() {
    const rows = config.catalog
      .filter((m) => !m.locked)
      .map((m) => {
        const name = choice(
          m.id,
          'gdm-model',
          config.model === m.id,
          (on) => (config.model = on ? '' : m.id),
          el('span', {}, m.name, el('small', { textContent: m.sub }))
        );
        const levels = (m.levels || []).map((level) =>
          choice(`${m.id}/${level}`, 'gdm-level', levelFor(m.id) === level, (on) => (config.levels[m.id] = on ? '' : level), level)
        );
        return el('div', { className: 'gdm-row' }, name, levels.length ? el('div', { className: 'gdm-segments' }, ...levels) : '');
      });
    panel.replaceChildren(
      el('h2', { textContent: 'New chats start with' }),
      ...(rows.length ? rows : [el('p', { textContent: 'Switch to Chat and open this again to read your models.' })]),
      el('p', { textContent: "Pick a model and its thinking levels. Click a choice again to leave it to Gemini." })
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

  let opening = false;
  async function openSettings() {
    if (opening || panel.matches(':popover-open')) return;
    opening = true;
    // Models that have not been looked at yet (first run, or Google added one).
    if (!taskMode() && (!config.catalog.length || config.catalog.some(unseen))) {
      $('.gdm-open')?.classList.add('gdm-reading');
      await scan();
      $('.gdm-open')?.classList.remove('gdm-reading');
    }
    render();
    document.body.append(panel);
    panel.showPopover();
    place();
    opening = false;
  }

  GM_registerMenuCommand('Default model settings', openSettings);

  function addButton() {
    const switcher = $('bard-mode-switcher');
    if (!switcher || switcher.parentElement.querySelector('.gdm-open')) return;
    const button = el('button', { type: 'button', className: 'gdm-open', title: 'Default model settings' }, gearIcon());
    button.setAttribute('aria-label', 'Default model settings');
    // Pressing the gear closes an open panel by itself; don't reopen it straight away.
    let wasOpen = false;
    button.addEventListener('pointerdown', () => (wasOpen = panel.matches(':popover-open')));
    button.addEventListener('click', () => {
      if (wasOpen) panel.matches(':popover-open') && panel.hidePopover();
      else openSettings();
      wasOpen = false;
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
    .gdm-reading svg { animation: gdm-spin 1s linear infinite; }
    @keyframes gdm-spin { to { transform: rotate(360deg); } }
    .gdm-panel { box-sizing: border-box; width: min(400px, calc(100vw - 16px)); overflow: auto; padding: 14px; border-radius: 20px;
      border: 1px solid rgba(128,128,128,.35); background: Canvas; color: CanvasText; color-scheme: light dark;
      box-shadow: 0 8px 28px rgba(0,0,0,.35); font: 14px/1.35 "Google Sans Flex", "Google Sans", Roboto, sans-serif; }
    body.dark-theme .gdm-panel { color-scheme: dark; }
    body.light-theme .gdm-panel { color-scheme: light; }
    .gdm-panel h2 { margin: 0 8px 6px; font-size: 13px; font-weight: 500; opacity: .7; }
    .gdm-panel p { margin: 8px 8px 0; font-size: 12px; opacity: .6; }
    .gdm-panel button { font: inherit; color: inherit; background: none; border: 0; cursor: pointer; }
    .gdm-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .gdm-panel .gdm-model { display: flex; align-items: center; gap: 10px; flex: 1; text-align: left; padding: 7px 8px; border-radius: 12px; }
    .gdm-model::before { content: ""; width: 14px; height: 14px; box-sizing: border-box; border-radius: 50%; flex: none;
      border: 2px solid rgba(128,128,128,.7); }
    .gdm-model[aria-pressed="true"]::before { border: 4px solid #4c8df6; }
    .gdm-model:hover { background: rgba(128,128,128,.14); }
    .gdm-model small { display: block; font-size: 12px; opacity: .6; }
    .gdm-segments { display: flex; flex: none; border: 1px solid rgba(128,128,128,.4); border-radius: 999px; padding: 2px; }
    .gdm-panel .gdm-level { padding: 4px 10px; border-radius: 999px; font-size: 12px; }
    .gdm-level:hover { background: rgba(128,128,128,.2); }
    .gdm-panel .gdm-level[aria-pressed="true"] { background: #1a73e8; color: #fff; }
  `);

  let pending;
  new MutationObserver(() => {
    if (pending) return;
    pending = setTimeout(() => {
      pending = 0;
      addButton();
      watchNavigation();
      if (!busy && menu()) learn();
    }, 200);
  }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-pressed'] });

  addButton();
  if (isNewChat(path)) schedule();
})();
