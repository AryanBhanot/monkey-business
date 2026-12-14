// ==UserScript==
// @name         Gemini Default Model
// @namespace    https://github.com/AryanBhanot/monkey-business
// @version      0.1.0
// @description  Picks your preferred Gemini model on every new chat, with its own thinking level for each model.
// @author       Aryan Bhanot
// @license      MIT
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
      enabled: true,
      existing: false, // also apply when opening an old chat
      onSwitch: true, // apply a model's level when you switch to it yourself
      model: '', // mode id, '' = leave as is
      levels: {}, // mode id -> level name
      catalog: [], // [{id, name, sub, locked, levels: null (not seen yet) | [names]}]
    },
    GM_getValue(KEY, {})
  );
  const save = () => GM_setValue(KEY, config);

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

  // Visit every model once to find its levels, then go back to where you were.
  const scan = () =>
    run(async () => {
      await openMenu();
      learn();
      const original = selectedId();
      for (const { id, locked } of config.catalog) {
        if (locked) continue;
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
  const isOldChat = (path) => /^(\/u\/\d+)?\/(app|gem\/[^/]+)\/[^/]+/.test(path);

  let timer;
  function schedule() {
    clearTimeout(timer);
    // Gemini sets its own model shortly after a page appears, so wait for that first.
    timer = setTimeout(() => config.enabled && applyDefaults(), 900);
  }

  let path = location.pathname;
  let openedFromLink = false;
  function watchNavigation() {
    if (location.pathname === path) return;
    const from = path;
    path = location.pathname;
    // Sending the first message also moves a new chat to its own address; leave that alone.
    const sentFirstMessage = isNewChat(from) && !openedFromLink;
    openedFromLink = false;
    if (isNewChat(path) || (config.existing && isOldChat(path) && !sentFirstMessage)) schedule();
  }

  document.addEventListener(
    'click',
    (event) => {
      if (!event.isTrusted) return;
      const model = event.target.closest('gem-menu-item[data-mode-id]');
      if (model) {
        const id = model.dataset.modeId;
        if (config.enabled && config.onSwitch && levelFor(id) && !id.startsWith('upsell_')) {
          setTimeout(() => run(() => selectLevel(levelFor(id))), 400);
        }
        return;
      }
      const link = event.target.closest('a[href]');
      if (!link || event.ctrlKey || event.metaKey || event.shiftKey) return;
      openedFromLink = true;
      // "New chat" while already on a new chat does not change the address.
      if (isNewChat(link.pathname) && link.pathname === location.pathname) schedule();
    },
    true
  );

  // ---------- settings ----------

  const el = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  };

  function select(options, value, onChange) {
    const node = el('select');
    for (const [v, label, disabled] of options) node.append(el('option', { value: v, textContent: label, disabled: !!disabled }));
    node.value = value;
    node.addEventListener('change', () => {
      onChange(node.value);
      save();
    });
    return node;
  }

  function toggle(label, key) {
    const box = el('input', { type: 'checkbox', checked: config[key] });
    box.addEventListener('change', () => {
      config[key] = box.checked;
      save();
    });
    return el('label', { className: 'gdm-check' }, box, label);
  }

  const dialog = el('dialog', { className: 'gdm-dialog' });
  // Keep Gemini's own keyboard shortcuts out of the dialog.
  dialog.addEventListener('keydown', (e) => e.stopPropagation());
  dialog.addEventListener('close', () => {
    dialog.remove();
    if (config.enabled && isNewChat(location.pathname)) applyDefaults();
  });

  function render() {
    const usable = config.catalog.filter((m) => !m.locked);
    const allLevels = [...new Set(usable.flatMap((m) => m.levels || []))];
    if (!allLevels.length) allLevels.push('Low', 'Medium', 'High');

    const models = [['', "Don't change"], ...config.catalog.map((m) => [m.id, `${m.name}${m.sub ? ` (${m.sub})` : ''}${m.locked ? ' 🔒' : ''}`, m.locked])];

    const rows = usable.map((m) => {
      const levels = m.levels ?? allLevels;
      const control = levels.length
        ? select([['', "Don't change"], ...levels.map((l) => [l, l])], levelFor(m.id), (v) => (config.levels[m.id] = v))
        : el('span', { className: 'gdm-none', textContent: 'No thinking levels' });
      return el('label', { className: 'gdm-row' }, el('span', {}, m.name, el('small', { textContent: m.sub })), control);
    });

    const rescan = el('button', { type: 'button', textContent: 'Rescan models' });
    rescan.addEventListener('click', async () => {
      rescan.disabled = true;
      rescan.textContent = 'Scanning…';
      dialog.close();
      await scan();
      openSettings();
    });
    const reset = el('button', { type: 'button', textContent: 'Reset' });
    reset.addEventListener('click', () => {
      Object.assign(config, { enabled: true, existing: false, onSwitch: true, model: '', levels: {} });
      save();
      render();
    });
    const done = el('button', { type: 'button', textContent: 'Done', className: 'gdm-done' });
    done.addEventListener('click', () => dialog.close());

    dialog.replaceChildren(
      el('h2', { textContent: 'Default model' }),
      el('label', { className: 'gdm-row' }, el('span', { textContent: 'Start new chats with' }), select(models, config.model, (v) => (config.model = v))),
      el('h3', { textContent: 'Thinking level for each model' }),
      ...(rows.length ? rows : [el('p', { textContent: 'No models found yet. Press "Rescan models".' })]),
      el('h3', { textContent: 'When to apply' }),
      toggle('Apply my defaults', 'enabled'),
      toggle('Also when opening an existing chat', 'existing'),
      toggle("Set a model's level when I switch to it", 'onSwitch'),
      el('div', { className: 'gdm-buttons' }, rescan, reset, done)
    );
  }

  async function openSettings() {
    if (dialog.open) return;
    // First time: go and look at every model.
    if (!config.catalog.length) await scan();
    render();
    document.body.append(dialog);
    dialog.showModal();
  }

  GM_registerMenuCommand('Default model settings', openSettings);

  function addButton() {
    const switcher = $('bard-mode-switcher');
    if (!switcher || switcher.parentElement.querySelector('.gdm-open')) return;
    const button = el('button', { type: 'button', className: 'gdm-open', textContent: '⚙', title: 'Default model settings' });
    button.setAttribute('aria-label', 'Default model settings');
    button.addEventListener('click', openSettings);
    switcher.before(button);
  }

  GM_addStyle(`
    html.gdm-busy .cdk-overlay-container, html.gdm-busy .cdk-overlay-popover { opacity: 0 !important; }
    .gdm-open { border: 0; background: none; color: inherit; opacity: .6; cursor: pointer; font-size: 17px;
      width: 32px; height: 32px; border-radius: 50%; align-self: center; flex: none; }
    .gdm-open:hover, .gdm-open:focus-visible { opacity: 1; background: rgba(128,128,128,.2); }
    .gdm-dialog { width: min(420px, 92vw); max-height: 85vh; overflow: auto; padding: 20px 24px; border-radius: 20px;
      border: 1px solid rgba(128,128,128,.35); background: Canvas; color: CanvasText; color-scheme: light dark;
      font: 14px/1.4 "Google Sans Flex", "Google Sans", Roboto, sans-serif; }
    body.dark-theme .gdm-dialog { color-scheme: dark; }
    body.light-theme .gdm-dialog { color-scheme: light; }
    .gdm-dialog::backdrop { background: rgba(0,0,0,.5); }
    .gdm-dialog h2 { margin: 0 0 12px; font-size: 18px; font-weight: 500; }
    .gdm-dialog h3 { margin: 18px 0 6px; font-size: 13px; font-weight: 500; opacity: .7; }
    .gdm-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 5px 0; }
    .gdm-row small { display: block; opacity: .6; }
    .gdm-dialog select { font: inherit; color: inherit; background: Canvas; border: 1px solid rgba(128,128,128,.5);
      border-radius: 8px; padding: 5px 8px; width: 190px; flex: none; }
    .gdm-none { width: 190px; flex: none; opacity: .6; }
    .gdm-check { display: flex; gap: 8px; align-items: center; padding: 4px 0; }
    .gdm-buttons { display: flex; gap: 8px; margin-top: 18px; }
    .gdm-buttons button { font: inherit; color: inherit; background: none; border: 1px solid rgba(128,128,128,.5);
      border-radius: 999px; padding: 6px 14px; cursor: pointer; }
    .gdm-buttons .gdm-done { margin-left: auto; background: #1a73e8; border-color: #1a73e8; color: #fff; }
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
  }).observe(document.body, { childList: true, subtree: true });

  addButton();
  if (isNewChat(path) || (config.existing && isOldChat(path))) schedule();
})();
