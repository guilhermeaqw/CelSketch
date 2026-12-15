const { test } = require('node:test');
const assert = require('node:assert/strict');
const { arrange, bounds, groupPadding, groupHeader } = require('../src/components/reference/layout.ts');

function card(id, w, h, rotation = 0, groupId = null, x = 0, y = 0) {
  return Object.freeze({ id, kind: 'image', w, h, rotation, groupId, x, y, flipX: true });
}

// Calculate extents from the four corners independently of the layout code.
function extent(items, frame) {
  const xs = [], ys = [];
  for (const item of items) {
    const angle = item.rotation * Math.PI / 180;
    const c = Math.cos(angle), s = Math.sin(angle);
    for (const dx of [-item.w/2, item.w/2]) for (const dy of [-item.h/2, item.h/2]) {
      xs.push(item.x + item.w/2 + dx*c - dy*s);
      ys.push(item.y + item.h/2 + dx*s + dy*c);
    }
  }
  const pad = frame ? groupPadding : 0;
  return {
    left: Math.min(...xs) - pad, right: Math.max(...xs) + pad,
    top: Math.min(...ys) - pad - (frame ? groupHeader : 0), bottom: Math.max(...ys) + pad
  };
}

function separated(boxes) {
  for (let i = 0; i < boxes.length; i++) for (let j = 0; j < i; j++) {
    const a = boxes[i], b = boxes[j];
    assert.ok(Math.max(a.left-b.right, b.left-a.right, a.top-b.bottom, b.top-a.bottom) >= 16-1e-8,
      'insufficient clearance ' + JSON.stringify([a,b]));
  }
}

function check(items, selection, aspect) {
  const result = arrange(items, selection, aspect);
  assert.equal(result.length, items.length);
  const groups = new Map();
  result.forEach((item, i) => {
    assert.ok(Number.isFinite(item.x) && Number.isFinite(item.y));
    assert.deepEqual(item, {...items[i], x: item.x, y: item.y});
    const key = item.groupId ?? item;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  });
  separated(Array.from(groups.values(), members => {
    separated(members.map(item => extent([item], false)));
    return extent(members, !!members[0].groupId);
  }));
  const again = arrange(result, selection, aspect);
  result.forEach((item, i) => {
    assert.ok(Math.hypot(again[i].x-item.x, again[i].y-item.y) < 1e-8, 'repeated organize moved an item');
  });
  return result;
}

test('mixed orientations fit compactly without changing stacking order', () => {
  const items = Array.from({length:8}, (_, i) => card(String(i), 70, 200, i%2 ? 90 : 0));
  const box = bounds(check(items, [], 1));
  assert.ok(Math.max(box.maxX-box.minX, box.maxY-box.minY) < 420);
});

test('partial selection keeps group together and clears fixed frames and their headers', () => {
  const items = [
    card('a', 130, 42, 53, 'moving'), card('b', 45, 160, -20, 'moving'),
    card('c', 80, 63, 0), card('d', 80, 120, 30, 'fixed', -40, -50),
    card('e', 48, 73, 90, 'fixed', 160, -30), card('f', 75, 130, 0, null, 290, 0)
  ];
  const result = check(items, ['a','c'], 1.5);
  for (const i of [3,4,5]) assert.equal(result[i], items[i]);
});

test('a fixed card beyond the first obstacle also blocks translation', () => {
  const items = [card('a',40,40), card('b',40,40), card('c',100,500,0,null,0,-200),
    card('d',100,500,0,null,120,-200)];
  const result = check(items, ['a','b'], 3);
  assert.ok(bounds(result.slice(0,2)).maxX <= -16);
});

test('mixed sizes, off-axis rotations, nested packing and unusual board ratios', () => {
  const items = Array.from({length:75}, (_, i) => card(String(i), 27+i*71%410, 19+i*43%350,
    i*47.25-390, i%4 ? 'group'+i%7 : null, -490+i, -130+i));
  for (const aspect of [.3, 1, 16/9, 4, 0, NaN, Infinity]) check(items, ['1'], aspect);
});

test('empty input and stale multiple selections leave the board untouched', () => {
  assert.deepEqual(arrange([], [], 1), []);
  const items = [card('a', 40, 50)];
  assert.equal(arrange(items, ['missing','removed'], 1), items);
});
