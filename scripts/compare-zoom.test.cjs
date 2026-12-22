'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { config, scenario } = require('./qa-zoom-latency.cjs');
const { parse, measure, compare, stats } = require('./compare-zoom.cjs');

function sample(before, after) {
  return { before, after, count: config.wheel.count, transformSettledMs: 10, twoFramesAfterMs: 50,
    burst: { frames: 6, stalls: 0, maxGapMs: 15 },
    final: { frames: 3, stalls: 0, maxGapMs: 20 } };
}

function run() {
  return { result: 'ZOOM_PASS', config, version: 'test', electron: 'test', gpu: 'disabled',
    samples: Array.from({ length: config.pairs }, () => ({ in: sample(25, 115), out: sample(115, 25) })) };
}

test('renderer alternates direction, excludes cold pair and rejects missing commits', async () => {
  let percent = 25;
  const directions = [];
  const document = { querySelector: () => ({ textContent: 'Zoom: ' + percent + '%' }) };
  const invoke = burst => vm.runInNewContext('(' + scenario + ')(burst, config)', { document, config, burst });
  const pairs = await invoke(({ deltaY }) => {
    directions.push(deltaY);
    percent = deltaY < 0 ? 115 : 25;
    return { twoFramesAfterMs: directions.length };
  });
  assert.equal(pairs.length, config.pairs);
  assert.equal(pairs[0].in.twoFramesAfterMs, 3);
  assert.deepEqual(directions, Array(config.pairs + 1).fill([-10, 10]).flat());
  await assert.rejects(invoke(() => ({ twoFramesAfterMs: null })), /timeout/);
  await assert.rejects(invoke(() => ({ twoFramesAfterMs: 3 })), /Unexpected zoom/);
});

test('one valid measurement required even with fixture and version logs', () => {
  const row = run();
  const log = JSON.stringify(row);
  assert.deepEqual(parse('{"layers":502}\r\nother\n' + log), row);
  assert.throws(() => parse(''));
  assert.throws(() => parse(log + '\n' + log));
  row.samples[0].out.final.maxGapMs = -1;
  assert.throws(() => parse(JSON.stringify(row)), /gap/);
  row.samples[0] = run().samples[0];
  row.samples[0].in.transformSettledMs = null;
  assert.throws(() => parse(JSON.stringify(row)), /timing/);
  row.samples.shift();
  assert.throws(() => parse(JSON.stringify(row)));
});

test('alternating builds, nearest rank and worst gap across both phases', () => {
  const order = [];
  const runs = measure({ base: 'A', current: 'B' }, root => {
    order.push(root);
    return JSON.stringify(run());
  });
  assert.equal(order.join(''), 'ABBAAB');
  assert.deepEqual(stats(Array.from({ length: 30 }, (_, i) => 30 - i)),
    { p50: 15, p95: 29, p99: 30, max: 30 });
  for (const row of runs.current) {
    for (const pair of row.samples) {
      pair.in.transformSettledMs = 12; // exactly 2 ms and 20%
      pair.out.twoFramesAfterMs = 59; // only 18%
    }
  }
  const pair = runs.current[0].samples[0];
  pair.in.final = { frames: 3, stalls: 1, maxGapMs: 110 };
  pair.in.twoFramesAfterMs = 150;
  pair.out.burst = { frames: 3, stalls: 1, maxGapMs: 80 };
  const { report, warnings } = compare(runs);
  assert.equal(warnings, 1);
  assert.match(report, /Maior pausa .*110\.00/);
  assert.match(report, /Maior pausa .*80\.00/);
  assert.match(report, /0 → 1/);
  runs.current[0].gpu = 'enabled';
  assert.throws(() => compare(runs));
});
