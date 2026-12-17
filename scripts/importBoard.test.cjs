const { test } = require('node:test');
const assert = require('node:assert/strict');
const { packProjectToZip } = require('../src/utils/projectCodec.ts');
const { readBoardFile, appendBoard } = require('../src/components/reference/importBoard.ts');
const { bounds } = require('../src/components/reference/layout.ts');

test('toolbar offers both formats in docked and standalone windows', () => {
  const { renderToStaticMarkup } = require('react-dom/server');
  const { createElement } = require('react');
  const { outputFiles } = require('esbuild').buildSync({
    entryPoints: [require.resolve('../src/components/reference/RefToolbar.tsx')],
    write: false, bundle: true, platform: 'node', packages: 'external', jsx: 'automatic'
  });
  const mod = { exports: {} };
  new Function('module', 'require', outputFiles[0].text)(mod, require);
  for (const standalone of [true, false]) {
    const html = renderToStaticMarkup(createElement(mod.exports.RefToolbar, { standalone, winOpacity: 1 }));
    assert.match(html, /Importar referências de CelSketch \(\.celsketch\)/);
    assert.match(html, /Importar referências de PureRef \(\.pur\)/);
  }
});

const src = 'data:image/png;base64,AQID';
const photo = { id: 'p', kind: 'image', src, x: -10, y: 10, w: 40, h: 60, rotation: 90 };
const board = {
  items: [
    { ...photo, groupId: 'g', links: ['note', 'missing'] },
    { id: 'note', kind: 'text', text: 'Oi', x: 90, y: 20, w: 50, h: 40, groupId: 'g' }
  ],
  groups: [{ id: 'g', name: 'Tema', color: '#fff' }],
  grayscale: true, view: { zoom: 2, pan: { x: 20, y: 30 } }
};
const legacy = referenceBoard => new File([JSON.stringify({ referenceBoard })], 'arquivo.celsketch');

test('ZIP restores assets and remaps internal links and groups on each import', async () => {
  const zip = await packProjectToZip({ layers: [], referenceBoard: board });
  const file = new File([zip], 'arquivo.CELSKETCH');
  const first = await readBoardFile(file);
  const second = await readBoardFile(file);
  const [image, note] = first.items;
  assert.equal(image.src, src);
  assert.equal(note.text, 'Oi');
  assert.deepEqual(image.links, [note.id]);
  assert.notEqual(image.id, photo.id);
  assert.notEqual(image.id, second.items[0].id);
  assert.equal(image.groupId, first.groups[0].id);
  assert.equal(note.groupId, image.groupId);
  assert.notEqual(image.groupId, second.groups[0].id);
  assert.equal(first.groups[0].name, 'Tema');
  assert.deepEqual(Object.keys(first).sort(), ['groups', 'items']);
});

test('legacy JSON appends beside existing rotated references without changing their position', async () => {
  const { items } = await readBoardFile(legacy(board));
  const current = Object.freeze([Object.freeze({ ...photo })]);
  const merged = appendBoard(current, items);
  assert.equal(merged.length, 3);
  assert.equal(merged[0], current[0]);
  assert.ok(bounds(merged.slice(1)).minX > bounds(current).maxX);
  assert.equal(merged[2].x - merged[1].x, 100);
  assert.equal(merged[2].y - merged[1].y, 10);
});

test('PureRef receives original ArrayBuffer and returns scaled image rectangles', async () => {
  const file = new File([new Uint8Array([1, 2])], 'teste.PUR');
  const { items, groups } = await readBoardFile(file, async buffer => {
    assert.ok(buffer instanceof ArrayBuffer);
    assert.deepEqual([...new Uint8Array(buffer)], [1, 2]);
    return [{ src, x: -45, y: 8, width: 123, height: 70 }];
  });
  assert.deepEqual(groups, []);
  const [item] = appendBoard([], items);
  assert.deepEqual([item.kind, item.src, item.x, item.y, item.w, item.h], ['image', src, 0, 0, 123, 70]);
});

test('empty and malformed files never produce partial additions', async () => {
  const current = [photo];
  assert.equal(appendBoard(current, (await readBoardFile(legacy(undefined))).items), current);
  await assert.rejects(readBoardFile(legacy({ items: [photo, photo] })));
  await assert.rejects(readBoardFile(legacy({ items: [photo, { ...photo, id: 'bad', w: -1 }] })));
  await assert.rejects(readBoardFile(new File(['oops'], 'bad.celsketch')));
  await assert.rejects(readBoardFile(new File([], 'bad.pur'), async () => { throw Error('bad'); }));
});
