const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { transformSync } = require('esbuild');

const original = require.extensions['.ts'];
require.extensions['.ts'] = (mod, file) => {
  const source = readFileSync(file, 'utf8');
  mod._compile(transformSync(source, { loader: 'ts', format: 'cjs' }).code, file);
};
const { StrokeChain } = require('../src/tiles/strokeChain.ts');
if (original) require.extensions['.ts'] = original;
else delete require.extensions['.ts'];

const point = i => ({ x: i * 2, y: Math.sin(i / 5) * 40, pressure: (i % 7) / 7 });

test('chain appends in links, seals behind the mutable tail, bounds stay exact', () => {
  const chain = new StrokeChain(64, 16);
  const points = [];
  let sealed = 0;
  for (let frame = 0; frame < 100; frame++) {
    for (let i = 0; i < 4; i++) points.push(point(points.length));
    const result = chain.sync(points);
    assert.equal(result.appended, 4);
    assert.equal(result.rebuilt, false);
    sealed += result.sealedLinks.length;
  }
  assert.equal(chain.pointCount, 400);
  assert.equal(chain.linkCount, 7);
  assert.ok(sealed >= 5, `expected sealed links, got ${sealed}`);
  const bounds = chain.strokeBounds();
  assert.equal(bounds.x, 0);
  assert.equal(bounds.width, 399 * 2);
  assert.ok(bounds.height <= 80);
  assert.deepEqual(chain.readFrom(396), points.slice(396));
});

test('dirty rect covers only the new segment, tile aligned', () => {
  const chain = new StrokeChain(64, 16);
  const points = Array.from({ length: 1000 }, (_, i) => point(i));
  chain.sync(points);
  chain.takeDirty(10, 64);
  for (let i = 0; i < 4; i++) points.push(point(points.length));
  chain.sync(points);
  const dirty = chain.takeDirty(10, 64);
  assert.ok(dirty.width <= 128, `dirty width ${dirty.width} should stay local`);
  assert.equal(chain.takeDirty(10, 64), null);
});

test('in-place edit inside the mutable window is detected and repaired', () => {
  const chain = new StrokeChain(64, 16);
  const points = Array.from({ length: 200 }, (_, i) => point(i));
  chain.sync(points);
  chain.takeDirty();
  points[195] = { ...points[195], x: points[195].x + 500 };
  points.push(point(200));
  const result = chain.sync(points);
  assert.equal(result.rebuilt, false);
  assert.equal(chain.pointCount, 201);
  assert.equal(chain.readFrom(195)[0].x, points[195].x);
  assert.ok(chain.strokeBounds().width >= points[195].x);
});

test('truncation or replacement rebuilds instead of trusting stale links', () => {
  const chain = new StrokeChain(64, 16);
  const points = Array.from({ length: 200 }, (_, i) => point(i));
  chain.sync(points);
  const shorter = points.slice(0, 50);
  assert.equal(chain.sync(shorter).rebuilt, true);
  assert.equal(chain.pointCount, 50);
  const replaced = Array.from({ length: 60 }, (_, i) => ({ x: i, y: i, pressure: 1 }));
  assert.equal(chain.sync(replaced).rebuilt, true);
  assert.deepEqual(chain.readFrom(58), replaced.slice(58));
});

test('evicting sealed payloads keeps summaries and bounds, readFrom reports the gap', () => {
  const chain = new StrokeChain(64, 16);
  const points = Array.from({ length: 20000 }, (_, i) => point(i));
  chain.sync(points);
  const before = chain.stats();
  assert.equal(before.points, 20000);
  const evicted = chain.evictSealed(64 * 1024);
  const after = chain.stats();
  assert.ok(evicted > 0);
  assert.ok(after.payloadBytes <= 64 * 1024 + 64 * 3 * 8, `payload ${after.payloadBytes}`);
  assert.equal(chain.strokeBounds().width, 19999 * 2);
  assert.equal(chain.readFrom(0), null);
  assert.deepEqual(chain.readFrom(19996), points.slice(19996));
});
