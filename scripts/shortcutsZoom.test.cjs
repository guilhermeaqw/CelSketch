const { test } = require('node:test');
const assert = require('node:assert/strict');

const store = new Map();
global.localStorage = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v))
};

const {
  SHORTCUT_CATEGORIES, SHORTCUT_DEFINITIONS, getDefaultShortcuts,
  loadCustomShortcuts, matchesShortcutCombo, keyboardEventToCombo, sameZoomCombo
} = require('../src/utils/shortcuts.ts');
const { numberKeyZoomFactor, ZOOM_IN_FACTOR, ZOOM_OUT_FACTOR } = require('../src/utils/zoom.ts');

const ev = (key, mods = {}) => ({
  key, code: '', ctrlKey: !!mods.ctrl, metaKey: false,
  altKey: !!mods.alt, shiftKey: !!mods.shift
});

test('zoom in/out are remappable actions with Ctrl+= and Ctrl+- defaults', () => {
  const defaults = getDefaultShortcuts();
  assert.equal(defaults.zoom_in, 'ctrl+=');
  assert.equal(defaults.zoom_out, 'ctrl+-');
  const zoomDefs = SHORTCUT_DEFINITIONS.filter(d => d.id === 'zoom_in' || d.id === 'zoom_out');
  assert.deepEqual(zoomDefs.map(d => d.category), ['Zoom e navegação', 'Zoom e navegação']);
});

test('every shortcut belongs to a listed category, in display order', () => {
  const order = SHORTCUT_CATEGORIES.map(c => c.name);
  assert.deepEqual(order, ['Ferramentas', 'Zoom e navegação', 'Pincel e cor', 'Animação e visualização']);
  let last = -1;
  for (const def of SHORTCUT_DEFINITIONS) {
    const idx = order.indexOf(def.category);
    assert.ok(idx >= 0, def.id + ' has an unlisted category');
    assert.ok(idx >= last, def.id + ' is out of category order');
    last = idx;
  }
  const ids = SHORTCUT_DEFINITIONS.map(d => d.id);
  assert.equal(new Set(ids).size, ids.length);
  const combos = SHORTCUT_DEFINITIONS.map(d => d.defaultKey);
  assert.equal(new Set(combos).size, combos.length);
});

test('Ctrl+=, Ctrl++ and Ctrl+- match the zoom defaults; plain = does not', () => {
  assert.ok(matchesShortcutCombo(ev('=', { ctrl: true }), 'ctrl+='));
  assert.ok(matchesShortcutCombo(ev('+', { ctrl: true, shift: true }), 'ctrl+='));
  assert.ok(matchesShortcutCombo(ev('-', { ctrl: true }), 'ctrl+-'));
  assert.ok(matchesShortcutCombo(ev('_', { ctrl: true, shift: true }), 'ctrl+-'));
  assert.equal(matchesShortcutCombo(ev('='), 'ctrl+='), false);
  assert.equal(matchesShortcutCombo(ev('=', { ctrl: true, alt: true }), 'ctrl+='), false);
  assert.equal(matchesShortcutCombo(ev('-', { ctrl: true }), 'ctrl+='), false);
  // Recording Ctrl+Shift+= stores the '=' key, never an unparseable 'ctrl++'.
  assert.equal(keyboardEventToCombo(ev('+', { ctrl: true, shift: true })), 'ctrl+shift+=');
  assert.ok(sameZoomCombo('ctrl+shift+=', 'ctrl+='));
  assert.ok(sameZoomCombo('ctrl++', 'ctrl+='));
  assert.equal(sameZoomCombo('ctrl+=', 'ctrl+-'), false);
});

test('saved shortcuts survive; zoom never steals a combo already in use', () => {
  store.set('celsketch_custom_shortcuts_v1', JSON.stringify({ tool_brush: 'ctrl+=' }));
  let loaded = loadCustomShortcuts();
  assert.equal(loaded.tool_brush, 'ctrl+=');
  assert.equal(loaded.zoom_in, '');
  assert.equal(loaded.zoom_out, 'ctrl+-');

  store.set('celsketch_custom_shortcuts_v1', JSON.stringify({ zoom_in: 'alt+=', zoom_out: '' }));
  loaded = loadCustomShortcuts();
  assert.equal(loaded.zoom_in, 'alt+=');
  assert.equal(loaded.zoom_out, '');
  assert.ok(matchesShortcutCombo(ev('=', { alt: true }), loaded.zoom_in));
  assert.equal(matchesShortcutCombo(ev('=', { ctrl: true }), loaded.zoom_in), false);
});

test('keyboard keys 1 and 2 zoom in and out; modified keys do not', () => {
  assert.equal(numberKeyZoomFactor(ev('1')), ZOOM_IN_FACTOR);
  assert.equal(numberKeyZoomFactor(ev('2')), ZOOM_OUT_FACTOR);
  for (const key of ['0', '3', '5', 'z']) assert.equal(numberKeyZoomFactor(ev(key)), 0);
  assert.equal(numberKeyZoomFactor(ev('1', { ctrl: true })), 0);
  assert.equal(numberKeyZoomFactor(ev('2', { alt: true })), 0);
  assert.equal(numberKeyZoomFactor(ev('!', { shift: true })), 0);
});
