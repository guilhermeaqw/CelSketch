const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const {
  HISTORY_BYTES,
  pushHistory,
  appendHistoryStrokes,
  registerMaterializedStrokes,
  isDirectStrokeAppend
} = require('../src/store/historyBudget.ts');

const frame = strokes => ({ layers: [{ id: 'ink', frames: { 1: strokes } }] });
const stroke = (id, points = 4) => ({
  id,
  tool: 'brush',
  color: '#000',
  size: 8,
  points: Array.from({ length: points }, (_, i) => ({ x: i, y: i, pressure: 0.5 }))
});

test('brush move path records no history; commit is the single entry point', () => {
  const read = rel => readFileSync(path.resolve(__dirname, '..', rel), 'utf8');
  // During the stroke the draft lives in a ref: no store history writes.
  for (const rel of [
    'src/components/stage/createPaintDrag.tsx',
    'src/components/canvas/pointerInput.ts'
  ]) {
    const source = read(rel);
    assert.doesNotMatch(source, /addStroke|addStrokesBatch|pushHistory|makeSnapshot|pushUndoSnapshot/, rel);
  }
  // Pen-up commits through one addStroke/addStrokesBatch call site, and
  // each of those pushes exactly one history snapshot in the store.
  const commit = read('src/components/stage/commitDraftStroke.ts');
  assert.match(commit, /addStrokesBatch\(\[committed, \.\.\.copies\]/);
  assert.match(commit, /addStroke\(committed\)/);
  const slice = read('src/store/slices/strokeSlice.ts');
  const addStroke = slice.slice(slice.indexOf('addStroke:'), slice.indexOf('addStrokesBatch:'));
  const batch = slice.slice(slice.indexOf('addStrokesBatch:'), slice.indexOf('moveStrokes:'));
  assert.equal(addStroke.match(/pushHistory\(/g).length, 1);
  assert.equal(batch.match(/pushHistory\(/g).length, 1);
});

test('materialized held cel charges header delta without claiming direct append', () => {
  const origin = Array.from({ length: 2000 }, (_, i) => stroke('s' + i));
  let stack = pushHistory([], frame(origin));
  // Repeated materialize + append, as eraser strokes on held frames do.
  // Each pair must charge the copied headers, so byte budget trims the
  // stack well before the entry limit, and the newest always survives.
  let base = origin;
  for (let i = 0; i < 200; i++) {
    const copy = base.map((s, j) => ({ ...s, id: `mat-${i}-${j}` }));
    registerMaterializedStrokes(copy, base);
    const result = appendHistoryStrokes(copy, [stroke('new' + i)]);
    assert.equal(isDirectStrokeAppend(base, result), false);
    stack = pushHistory(stack, frame(result));
    base = result;
  }
  assert.ok(stack.length < 200, `stack ${stack.length} should trim by bytes`);
  assert.equal(stack.at(-1).layers[0].frames[1].at(-1).id, 'new199');
  assert.ok(HISTORY_BYTES > 0);
});

test('materialized pair keeps undo direction charged and bounded', () => {
  const origin = Array.from({ length: 500 }, (_, i) => stroke('s' + i, 200));
  const copy = origin.map((s, j) => ({ ...s, id: 'mat-' + j }));
  registerMaterializedStrokes(copy, origin);
  const result = appendHistoryStrokes(copy, [stroke('new', 200)]);
  // Forward (undo stack) and reverse (redo stack) both retain both sides.
  assert.equal(pushHistory([frame(origin)], frame(result)).length, 2);
  assert.equal(pushHistory([frame(result)], frame(origin)).length, 2);
});
