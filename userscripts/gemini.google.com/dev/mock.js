// Fake userscript manager and fake Gemini picker for mock.html.
// Copies how Gemini behaved in December 2026: one model shared by Chat and Task, one thinking
// level for all models, no Auto or levels in Task, and a "periodic table" view that can open
// instead of the menu (set mock.table = true to make the next open show it).
window.GM_getValue = (key, fallback) => JSON.parse(localStorage.getItem(key)) ?? fallback;
window.GM_setValue = (key, value) => localStorage.setItem(key, JSON.stringify(value));
window.GM_addStyle = (css) => {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(css);
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
};
window.GM_registerMenuCommand = () => {};

const MODELS = [
  ['auto', 'Auto', 'Adapts to your needs'],
  ['hyd', 'Everyday help', '4 Hydrogen'],
  ['neon', 'Deeper analysis', '4 Neon'],
  ['upsell_ULTRA', 'Code and complex work', '4 Carbon'],
];
const state = { model: 'neon', chatModel: 'neon', level: 'Low', task: false, table: false, log: [] };
window.mock = state;

window.mockQuery = location.search;
history.replaceState(null, '', '/app');

const button = document.querySelector('[data-test-id="bard-mode-menu-button"]');
const hasLevels = () => !state.task && state.model !== 'auto';
const paint = () => (button.textContent = state.model + (hasLevels() ? ` / ${state.level}` : ''));
let overlay;
const close = () => {
  overlay?.remove();
  overlay = null;
};

function item(label, sub, isChecked, attrs, onClick) {
  const node = document.createElement('gem-menu-item');
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  node.setAttribute('aria-checked', String(isChecked));
  const a = document.createElement('span');
  a.className = 'label';
  a.textContent = label;
  const b = document.createElement('div');
  b.className = 'sublabel';
  b.textContent = sub;
  node.append(a, b);
  node.addEventListener('click', (e) => {
    e.stopPropagation();
    onClick(node);
  });
  return node;
}

function openTable() {
  overlay = document.createElement('div');
  overlay.className = 'cdk-overlay-container';
  const table = document.createElement('div');
  table.className = 'compact-picker';
  const list = document.createElement('button');
  list.className = 'list-view-btn';
  list.textContent = 'List view';
  list.addEventListener('click', () => {
    state.log.push('list view');
    state.table = false;
    close();
    setTimeout(openMenu, 50);
  });
  table.append('The periodic table of Gemini ', list);
  overlay.append(table);
  document.body.append(overlay);
}

function openMenu() {
  overlay = document.createElement('div');
  overlay.className = 'cdk-overlay-container';
  const menu = document.createElement('div');
  menu.dataset.testId = 'gem-mode-menu';
  for (const [id, label, sub] of MODELS.filter((m) => !state.task || m[0] !== 'auto')) {
    menu.append(
      item(label, sub, state.model === id, { role: 'menuitemradio', 'data-mode-id': id }, () => {
        state.log.push(`model ${id}`);
        if (!id.startsWith('upsell_')) {
          state.model = state.chatModel = id;
        }
        paint();
        setTimeout(close, 30);
      })
    );
  }
  if (hasLevels()) {
    let shown = false;
    menu.append(
      item('Thinking level', '', false, { role: 'menuitem', value: 'thinking_level' }, () => {
        if (shown) return;
        shown = true;
        setTimeout(() => {
          for (const level of ['Low', 'Medium', 'High']) {
            menu.append(
              item(level, '', state.level === level, { role: 'menuitemradio' }, () => {
                state.log.push(`level ${level}`);
                state.level = level;
                paint();
                setTimeout(close, 30);
              })
            );
          }
        }, 80);
      })
    );
  }
  overlay.append(menu);
  document.body.append(overlay);
}

button.addEventListener('click', () => {
  state.log.push('picker');
  if (state.dead) return; // drawn but not working yet, as on a slow load
  return (overlay ? close() : setTimeout(state.table ? openTable : openMenu, 50));
});

// Voice takes the picker away and puts a fresh-looking one back, on Gemini's own model, with no
// address change. state.voiceHides = true hides it instead of removing it.
const switcher = document.querySelector('bard-mode-switcher');
const row = switcher.parentElement;
state.voice = (on) => {
  close();
  if (on && state.voiceHides) switcher.style.display = 'none';
  else if (on) switcher.remove();
  else {
    switcher.style.display = '';
    row.append(switcher);
    state.reset('neon');
  }
};
state.reset = (model) => {
  state.model = state.chatModel = model;
  paint();
};

const modes = [...document.querySelectorAll('.gem-segmented-button-action')];
modes.forEach((mode, index) =>
  mode.addEventListener('click', () => {
    state.task = index === 1;
    modes.forEach((m, i) => m.setAttribute('aria-pressed', String(i === index)));
    // Task has no Auto, so it falls back to Hydrogen; Chat gets Auto back afterwards.
    if (state.task && state.model === 'auto') state.model = 'hyd';
    if (!state.task) state.model = state.chatModel;
    paint();
  })
);

// Real Gemini is a single-page app: links change the address without reloading.
for (const link of document.querySelectorAll('a')) {
  link.addEventListener('click', (e) => {
    e.preventDefault();
    history.pushState(null, '', link.getAttribute('href'));
    state.model = state.chatModel = 'neon';
    paint();
    document.body.append(document.createElement('i')); // nudge observers, as a re-render would
  });
}
paint();

// mock.html?late=20 : the picker arrives after 20s and ignores clicks for 6s more.
const late = Number(new URLSearchParams(window.mockQuery ?? '').get('late'));
if (late) {
  switcher.remove();
  state.dead = true;
  setTimeout(() => row.append(switcher), late * 1000);
  setTimeout(() => (state.dead = false), late * 1000 + 6000);
}
