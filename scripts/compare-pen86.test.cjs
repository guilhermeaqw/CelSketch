const test = require('node:test');
const assert = require('node:assert/strict');
const { parse, compare } = require('./compare-pen86.cjs');

function sample(layers, p95) {
  const stats = count => ({ count, p50: 0, p95, max: 100 });
  const edge = { dispatch: stats(3), raf2: stats(3) };
  const pointermove = { dispatch: stats(72), raf2: stats(72), gap: stats(69) };
  const tool = { pointerdown: edge, pointermove, pointerup: edge };
  const config = { moves: 24, rounds: 3, post: false, navigator: false };
  return JSON.stringify({ result: 'PASS', layers, rounds: 3, config,
    firstPair: {}, ms: { brush: tool, eraser: tool } });
}

test('matches reordered scenarios and ignores warmup and noise', () => {
  const base = parse([sample(200, 10), sample(502, 20)].join('\n'));
  const current = parse(['Electron', '{"round":0}', sample(502, 19), sample(200, 12)].join('\r\n'));
  const { report, warnings } = compare(current, base);
  assert.equal(warnings, 14);
  assert.match(report, /eraser pointermove gap p95 \| 10 \| 12 \| 2.00 \| 20.0%/);
  assert.match(report, /-1.00 \| -5.0%/);
  assert.doesNotMatch(report, /NaN|Infinity/);
});

test('requires both thresholds', () => {
  for (const [a, b] of [[1, 2], [20, 22]]) {
    assert.equal(compare(parse(sample(200, b)), parse(sample(200, a))).warnings, 0);
  }
});

test('bootstrap and incompatible scenarios', () => {
  const current = parse(sample(200, 10));
  assert.match(compare(current).report, /No baseline/);
  const { report, warnings } = compare(current, parse(sample(502, 1)));
  assert.match(report, /New scenario/);
  assert.match(report, /Missing current scenario/);
  assert.equal(warnings, 0);
});

test('rejects malformed, incomplete and duplicate results', () => {
  const row = sample(200, 10);
  for (const log of ['', '{', sample(200, null), row + '\n' + row, row.replace('"count":3', '"count":1')]) {
    assert.throws(() => parse(log));
  }
});

test('release requires a complete matching baseline with no latency warnings', () => {
  const { releaseBlocker } = require('./compare-pen86.cjs');
  const base = parse(sample(200, 10));
  const block = (current, previous) => releaseBlocker(current, previous, compare(current, previous).warnings);
  assert.ok(block(base));
  assert.ok(block(parse(sample(502, 10)), base));
  assert.ok(block(parse(sample(200, 12)), base));
  assert.equal(block(parse(sample(200, 11)), base), null);
});
