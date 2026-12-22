const { test } = require('node:test');
const assert = require('node:assert/strict');
const { commandsForScene } = require('../src/commands/editorCommands.ts');
const { wheelActions, wheelCatalog, normalizeWheels } = require('../src/utils/toolWheels.ts');

test('rodas preservam Esfumar Suave apenas em atalhos salvos', () => {
  const items=['blur_soft','blur_drag','blur_smudge'];
  const saved=normalizeWheels({wheels:[{id:'old',name:'Borrar',items}]});
  assert.deepEqual(saved.wheels[0].items,items);
  assert.deepEqual(wheelActions.filter(a=>items.includes(a.id)).map(a=>a.id),items.slice(1));
});

test('wheel dispatches each saved ID exactly once without loading the store', () => {
  const methods = {
    undo: 'undo', redo: 'redo', layer: 'addLayer', play: 'togglePlay',
    onion: 'toggleOnionSkin', duplicate: 'duplicateFrameToNext', prev: 'prevFrame',
    next: 'nextFrame', swap: 'swapColors', values: 'toggleGrayscaleMode'
  };
  const tools = 'brush pencil eraser paint eyedropper lasso hand zoom enclosefill magicwand liquify gradient line curve rectangle ellipse polygon star arrow text polylasso lassofill polylassofill rectselect ellipseselect'.split(' ');
  const presets=wheelActions.filter(a=>a.kind==='preset').map(a=>a.id);
  assert.ok(presets.includes('sai_pen'));
  const calls = [];
  const target = { activeSceneId: 'a', selectBrushPreset:id=>calls.push(id), setTool: id => calls.push(id) };
  for (const method of Object.values(methods)) target[method] = () => calls.push(method);
  const execute = commandsForScene('a', () => target);
  assert.deepEqual(wheelActions.map(a => a.id), [...tools, ...Object.keys(methods), ...presets]);
  for (const item of wheelActions) {
    assert.equal('run' in item, false);
    assert.equal(execute(item), true);
  }
  assert.deepEqual(calls, [...tools, ...Object.values(methods), ...presets]);
});

test('custom wheels retain fill and selection tools in saved order', () => {
  const items = ['ellipseselect', 'lassofill', 'rectselect', 'polylassofill'];
  const settings = normalizeWheels({ wheels: [{ id: 'custom', name: 'Seleção', items: [...items] }] });
  assert.deepEqual(settings.wheels[0].items, items);
  for (const id of items) {
    assert.equal(wheelCatalog.get(id).kind, 'tool');
    assert.ok(wheelCatalog.get(id).icon);
  }
});

test('commands use fresh state and reject a different active scene', () => {
  let calls = 0;
  let state = { activeSceneId: 'a', undo: () => assert.fail('stale state') };
  const execute = commandsForScene('a', () => state);
  state = { activeSceneId: 'a', undo: () => calls++ };
  assert.equal(execute(wheelCatalog.get('undo')), true);
  state.activeSceneId = 'b';
  assert.equal(execute(wheelCatalog.get('undo')), false);
  assert.equal(execute(wheelCatalog.get('brush')), false);
  assert.equal(calls, 1);
});

test('wheels.v1 preserves custom order and repairs invalid selections', () => {
  const settings = normalizeWheels({
    wheels: [{ id: 'mine', name: 'Meu', items: ['undo', 'missing', 'brush', 'undo'] }],
    active: { illustration: 'mine', animation: 'missing' }
  });
  assert.deepEqual(settings.active, { illustration: 'mine', animation: 'animation' });
  assert.deepEqual(settings.wheels[0].items, ['undo', 'brush']);
  for (const w of settings.wheels) assert.ok(w.items.every(id => wheelCatalog.has(id)));
  settings.wheels[1].items.length = 0;
  assert.equal(normalizeWheels({}).wheels[0].items.length, 8);
});
