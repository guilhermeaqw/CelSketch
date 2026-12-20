const { test } = require('node:test');
const assert = require('node:assert/strict');
const { indexCopies, linkCopy, pixelPrefix, samePixels } = require('../src/utils/celIdentity.ts');

test('single-image paths preserve strict prefixes across load and copy', () => {
  const image = (id, asset = 'a') => ({ id, imageDataUrl: '@asset:' + asset, points: [] });
  const base = [image(1)], duplicate = [image(2)], other = [image(3, 'b')];
  const pair = [image(4), image(5, 'b')];
  const longer = [...pair, image(6)];
  indexCopies([{ frames: { base, duplicate, other, pair, longer } }]);
  const copy = [image(7)];
  linkCopy(duplicate, copy);
  assert.ok(samePixels(base, copy));
  assert.equal(base[0].points, duplicate[0].points);
  assert.ok(!pixelPrefix(base, duplicate));
  assert.ok(!pixelPrefix(pair, base));
  assert.ok(!pixelPrefix(other, pair));
  assert.ok(pixelPrefix(copy, pair));
  assert.ok(pixelPrefix(pair, longer));
});
