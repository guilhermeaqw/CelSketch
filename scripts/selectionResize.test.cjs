const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { resizeMask, MAX_SELECTION_RESIZE_PIXELS } = require('../src/utils/layerSelectionMask.ts');

// The pre-dialog behaviour: one 4-neighbour step per click.
function step(mask, w, h, expand) {
  const result = new Uint8Array(mask.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (expand) {
      result[i] = mask[i] || (x && mask[i - 1]) || (x + 1 < w && mask[i + 1]) ||
        (y && mask[i - w]) || (y + 1 < h && mask[i + w]) || 0;
    } else if (x && y && x + 1 < w && y + 1 < h) {
      result[i] = mask[i] & mask[i - 1] & mask[i + 1] & mask[i - w] & mask[i + w];
    }
  }
  return result;
}
function repeated(mask, w, h, expand, pixels) {
  let current = mask;
  for (let n = 0; n < pixels; n++) current = step(current, w, h, expand);
  return current;
}

test('expand/contract by N px in one pass matches N single steps', () => {
  let seed = 123456789;
  const random = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (const [w, h] of [[1, 1], [3, 2], [17, 11], [40, 30]]) {
    for (let trial = 0; trial < 12; trial++) {
      const mask = Uint8Array.from({ length: w * h }, () => Number(random() < 0.45));
      for (const expand of [true, false]) {
        for (const pixels of [1, 2, 3, 5, 9]) {
          assert.deepEqual(
            [...resizeMask(mask, w, h, expand, pixels)],
            [...repeated(mask, w, h, expand, pixels)],
            `${expand ? 'expand' : 'contract'} ${pixels}px on ${w}x${h}`);
        }
      }
    }
  }
});

test('default is 1 px, 0 is a no-op copy, huge counts are capped', () => {
  const mask = new Uint8Array(25);
  mask[12] = 1;
  assert.deepEqual([...resizeMask(mask, 5, 5, true)], [...repeated(mask, 5, 5, true, 1)]);
  const copy = resizeMask(mask, 5, 5, true, 0);
  assert.deepEqual([...copy], [...mask]);
  assert.notEqual(copy, mask);
  assert.ok(resizeMask(mask, 5, 5, true, MAX_SELECTION_RESIZE_PIXELS + 5000).every(v => v === 1));
  assert.ok(resizeMask(new Uint8Array(25).fill(1), 5, 5, false, 3).every(v => v === 0));
});

test('selection menus open fully: content width, sideways columns, no scroll', () => {
  const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const flyout = read('src/components/ToolsBar.css');
  assert.match(flyout, /\.tools-flyout \{[^}]*width: max-content/);
  assert.match(flyout, /\.tools-flyout \{[^}]*overflow: visible/);
  assert.doesNotMatch(flyout, /\.tools-flyout \{[^}]*overflow[^;}]*\b(auto|scroll)\b/);
  const bar = read('src/components/canvas/SelectionBar.css');
  assert.match(bar, /width: max-content/);
  assert.doesNotMatch(bar, /overflow[^;}]*\b(auto|scroll)\b/);
  // Background must cover every button: centre with both insets + auto
  // margins. left: 50% capped the pill at half the stage and the last
  // buttons (shrink, X) spilled outside the background.
  assert.match(bar, /\.selection-bar \{[^}]*inset-inline: 0/);
  assert.match(bar, /\.selection-bar \{[^}]*margin-inline: auto/);
  assert.doesNotMatch(bar, /\.selection-bar \{[^}]*left: 50%/);
  const bounds = read('src/components/useMenuBounds.ts');
  assert.doesNotMatch(bounds, /overflow\w* = 'auto'|overflowY/);
  assert.match(bounds, /gridAutoFlow = 'column'/);
});

test('expand/contract ask for pixels and OK applies once', () => {
  const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const dialog = read('src/components/SelectionResizeDialog.tsx');
  assert.match(dialog, /Quantos pixels\?/);
  assert.match(dialog, />OK</);
  assert.equal(dialog.match(/selectPixels\(\{ expand, pixels \}\)/g).length, 1);
  for (const file of ['src/components/canvas/SelectionBar.tsx', 'src/components/IllustrationShelf.tsx']) {
    const source = read(file);
    assert.match(source, /SelectionResizeDialog/);
    assert.doesNotMatch(source, /selectPixels\(\{ ?expand: (true|false) ?\}\)/);
    assert.doesNotMatch(source, /em 1 px/);
  }
});
