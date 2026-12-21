const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  editableSelectionVertices, moveSelectionVertex, MAX_EDITABLE_SELECTION_VERTICES
} = require('../src/components/stage/selectionVertices.ts');

const square = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];

test('vertices are listed per polygon and dense contours get no dots', () => {
  assert.deepEqual(
    editableSelectionVertices([square, square]).map(v => [v.poly, v.index]),
    [[0, 0], [0, 1], [0, 2], [0, 3], [1, 0], [1, 1], [1, 2], [1, 3]]);
  const dense = [Array.from({ length: MAX_EDITABLE_SELECTION_VERTICES + 1 }, (_, i) => ({ x: i, y: i }))];
  assert.deepEqual(editableSelectionVertices(dense), []);
  assert.deepEqual(editableSelectionVertices([[{ x: 0, y: 0 }, { x: 1, y: 1 }]]), []);
  assert.deepEqual(editableSelectionVertices([]), []);
});

test('moving a vertex copies only its polygon and ignores bad indexes', () => {
  const other = square.map(p => ({ ...p }));
  const moved = moveSelectionVertex([square, other], 0, 1, { x: 14, y: -3 });
  assert.deepEqual(moved[0][1], { x: 14, y: -3 });
  assert.deepEqual(square[1], { x: 10, y: 0 });
  assert.equal(moved[1], other);
  const same = [square];
  assert.equal(moveSelectionVertex(same, 0, 99, { x: 0, y: 0 }), same);
  assert.equal(moveSelectionVertex(same, 4, 0, { x: 0, y: 0 }), same);
});

test('dots only appear with a selection tool and no lasso in progress', () => {
  const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const stage = read('src/components/stage/renderStage.tsx');
  assert.match(stage, /editable=\{!gesture\.isDrawing && selection\.lassoPoints\.length === 0/);
  assert.match(stage, /\['polylasso', 'rectselect', 'ellipseselect', 'magicwand'\]/);
  const outline = read('src/components/stage/SelectionOutline.tsx');
  assert.match(outline, /data-selection-vertex/);
  assert.match(outline, /setPointerCapture/);
  // Alt on an existing point deletes it. The edge keeps the subtract gesture.
  assert.match(outline, /event\.shiftKey \|\| event\.metaKey \|\| event\.ctrlKey/);
  assert.match(outline, /if \(event\.altKey\)[\s\S]*if \(!existing \|\| !onRemoveVertex\) return;/);
});

test('freehand previews keep the outline without vertex dots, even on short gestures', () => {
  const ts = require('typescript');
  const source = fs.readFileSync(path.join(__dirname, '../src/components/canvas/drawSelectionOverlay.ts'), 'utf8');
  const overlay = {};
  const js = ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS}}).outputText;
  new Function('exports', 'require', js)(overlay, () => ({}));
  for (const activeTool of ['lasso', 'lassofill', 'polylasso', 'polylassofill']) {
    let dots = 0, strokes = 0;
    const ctx = {save(){}, restore(){}, beginPath(){}, moveTo(){}, lineTo(){}, setLineDash(){},
      stroke(){ strokes++; }, arc(){ dots++; }, fill(){}};
    overlay.drawSelectionOverlay({ctx, zoom:1, activeTool, lassoPoints:square});
    assert.ok(strokes > 0, activeTool);
    assert.equal(dots, activeTool.startsWith('poly') ? square.length : 0, activeTool);
  }
});
