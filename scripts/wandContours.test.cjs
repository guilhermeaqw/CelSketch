const { test } = require('node:test');
const assert = require('node:assert/strict');
const { traceWandContour } = require('../src/utils/magicWandContour.ts');

test('wand preserves every selected pixel including islands, holes and diagonal contacts', () => {
  for (let bits = 0; bits < 512; bits++) {
    const mask = Uint8Array.from({ length: 9 }, (_, i) => (bits >> i) & 1);
    const result = traceWandContour(mask, 3, 3, 0, 0, 2, 2);
    if (!bits) { assert.equal(result, null); continue; }
    for (let i = 0; i < 9; i++) {
      const x = i % 3 + .5, y = Math.floor(i / 3) + .5;
      let hit = result.inverted;
      for (const loop of result.polys) {
        for (let k = 0; k < loop.length; k++) {
          const a = loop[k], b = loop[(k + 1) % loop.length];
          assert.ok(a.x === b.x || a.y === b.y);
          if ((a.y > y) !== (b.y > y) && a.x > x) hit = !hit;
        }
      }
      assert.equal(Number(hit), mask[i], 'mask ' + bits + ' at ' + i);
    }
  }
});
