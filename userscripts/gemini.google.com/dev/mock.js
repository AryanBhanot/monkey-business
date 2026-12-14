// Fake userscript manager and fake Gemini picker for mock.html.
window.GM_getValue = (key, fallback) => JSON.parse(localStorage.getItem(key)) ?? fallback;
window.GM_setValue = (key, value) => localStorage.setItem(key, JSON.stringify(value));
window.GM_addStyle = (css) => {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(css);
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
};
window.GM_registerMenuCommand = () => {};

const MODELS = [
  ['auto', 'Auto', 'Adapts to your needs', false],
  ['hyd', 'Everyday help', '4 Hydrogen', true],
  ['neon', 'Deeper analysis', '4 Neon', true],
  ['upsell_ULTRA', 'Code and complex work', '4 Carbon', true],
];
const state = { model: 'neon', level: { hyd: 'Low', neon: 'Low' }, log: [] };
window.mock = state;

history.replaceState(null, '', '/app');

const button = document.querySelector('[data-test-id="bard-mode-menu-button"]');
const paint = () => (button.textContent = `${state.model} / ${state.level[state.model] || '-'}`);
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

function open() {
  overlay = document.createElement('div');
  overlay.className = 'cdk-overlay-container';
  const menu = document.createElement('div');
  menu.dataset.testId = 'gem-mode-menu';
  // Task mode offers fewer models and no thinking levels.
  for (const [id, label, sub] of MODELS.filter((m) => !state.task || m[0] !== 'auto')) {
    menu.append(
      item(label, sub, state.model === id, { role: 'menuitemradio', 'data-mode-id': id }, () => {
        state.log.push(`model ${id}`);
        if (!id.startsWith('upsell_')) state.model = id;
        paint();
        setTimeout(close, 30);
      })
    );
  }
  if (!state.task && MODELS.find((m) => m[0] === state.model)[3]) {
    let shown = false;
    menu.append(
      item('Thinking level', '', false, { role: 'menuitem', value: 'thinking_level' }, () => {
        if (shown) return;
        shown = true;
        setTimeout(() => {
          for (const level of ['Low', 'Medium', 'High']) {
            menu.append(
              item(level, '', state.level[state.model] === level, { role: 'menuitemradio' }, () => {
                state.log.push(`level ${state.model} ${level}`);
                state.level[state.model] = level;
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

button.addEventListener('click', () => (overlay ? close() : setTimeout(open, 50)));

const modes = [...document.querySelectorAll('.gem-segmented-button-action')];
modes.forEach((mode, index) =>
  mode.addEventListener('click', () => {
    state.task = index === 1;
    modes.forEach((m, i) => m.setAttribute('aria-pressed', String(i === index)));
    if (state.task && state.model === 'auto') state.model = 'hyd';
    paint();
  })
);

// Real Gemini is a single-page app: links change the address without reloading.
for (const link of document.querySelectorAll('a')) {
  link.addEventListener('click', (e) => {
    e.preventDefault();
    history.pushState(null, '', link.getAttribute('href'));
    state.model = 'neon';
    paint();
    document.body.append(document.createElement('i')); // nudge observers, as a re-render would
  });
}
paint();
