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

const { summarize } = require('./qa-pen-latency86-stats.cjs');
const { schedule } = require('./measure-pen86.cjs');

test('alternates packages between scenarios without changing log destinations or CPU mode', () => {
  const builds = [{ root: 'base', log: 'pen-base.log' }, { root: 'current', log: 'pen.log' }];
  assert.deepEqual(schedule(builds).map(({ layers, root, log, cpu }) => [layers, root, log, !!cpu]), [
    [200, 'base', 'pen-base.log', false],
    [200, 'current', 'pen.log', false],
    [502, 'current', 'pen.log', true],
    [502, 'base', 'pen-base.log', true],
  ]);
});

test('queue uses every move including the first and retains worst sample coordinates', () => {
  const event = { dispatch: 1, raf2: 3, gap: 8 };
  const stroke = offset => ({
    pointerdown: event, pointerup: event, pointermove: Array(50).fill(event),
    queue: Array.from({ length: 50 }, (_, i) => offset + i),
  });
  const pairs = [0, 50].map(n => ({ brush: stroke(n), eraser: stroke(100 + n) }));
  const ms = summarize(pairs, 1, 50);
  const { count, p50, p95, p99, max, worst } = ms.brush.pointermove.queue;
  assert.deepEqual([count, p50, p95, p99, max], [100, 49, 94, 98, 99]);
  assert.deepEqual(worst[0], { ms: 99, round: 2, move: 50 });
  assert.equal(ms.eraser.pointermove.queue.p95, 194);
  assert.equal(ms.brush.pointermove.gap.count, 98);
  pairs[0].brush.queue[0] = -1;
  assert.throws(() => summarize(pairs, 1, 50));
  pairs[0].brush.queue.shift();
  assert.throws(() => summarize(pairs, 1, 50));
});

function queued(p95) {
  const row = JSON.parse(sample(200, 10));
  for (const tool of Object.values(row.ms)) {
    tool.pointermove.queue = { count: 72, p50: 0, p95, p99: 30, max: 40 };
  }
  return JSON.stringify(row);
}

test('queue p95 uses both existing thresholds and remains advisory', () => {
  const { releaseBlocker } = require('./compare-pen86.cjs');
  const base = parse(queued(10)), current = parse(queued(12));
  const { report, warnings, queueWarnings } = compare(current, base);
  assert.match(report, /⚠ brush pointermove queue p95 \| 10 \| 12 \| 2.00 \| 20.0%/);
  assert.equal(queueWarnings, 2);
  assert.equal(releaseBlocker(current, base, warnings), null);
  for (const [a, b] of [[1, 2], [20, 22]]) {
    assert.equal(compare(parse(queued(b)), parse(queued(a))).queueWarnings, 0);
  }
});

test('legacy logs remain readable but fresh measurements require complete queue data', () => {
  const legacy = sample(200, 10);
  const { report, queueWarnings } = compare(parse(queued(12)), parse(legacy));
  assert.doesNotMatch(report, /NaN|Infinity/);
  assert.equal(queueWarnings, 0);
  assert.throws(() => parse(legacy, { requireQueue: true }));
  const row = JSON.parse(queued(12));
  const move = row.ms.eraser.pointermove;
  const valid = move.queue;
  for (const change of [{ count: 69 }, { p95: null }, { p99: -1 }]) {
    move.queue = { ...valid, ...change };
    assert.throws(() => parse(JSON.stringify(row)));
  }
  delete move.queue;
  assert.throws(() => parse(JSON.stringify(row)));
});
