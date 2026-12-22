'use strict';
const assert = require('node:assert/strict');

function stats(samples, key) {
  const values = samples.map(({ event, round, move }) => ({ ms: event[key], round, move }));
  assert.ok(values.length && values.every(v => Number.isFinite(v.ms) && v.ms >= 0), key);
  const rounded = ms => +ms.toFixed(2);
  const first = rounded(values[0].ms);
  values.sort((a, b) => a.ms - b.ms);
  const quantile = p => rounded(values[Math.ceil(values.length * p) - 1].ms);
  const worst = values.slice(-3).reverse().map(v => ({ ...v, ms: rounded(v.ms) }));
  return { count: values.length, first, p50: quantile(.5), p95: quantile(.95), p99: quantile(.99), max: quantile(1), worst };
}

function summarize(pairs, startRound, moves) {
  const ms = {};
  for (const tool of ['brush', 'eraser']) {
    const events = ms[tool] = {};
    for (const type of ['pointerdown', 'pointermove', 'pointerup']) {
      const moving = type === 'pointermove';
      const samples = pairs.flatMap((pair, index) => {
        const data = pair[tool][type];
        if (moving) assert.equal(pair[tool].queue.length, moves, 'Expected one queue delay per move');
        const list = moving ? data : [data];
        assert.equal(list.length, moving ? moves : 1);
        return list.map((event, i) => ({ event: moving ? {...event, queue:pair[tool].queue[i]} : event,
          round: startRound + index, move: moving ? i + 1 : undefined }));
      });
      events[type] = { dispatch: stats(samples, 'dispatch'), raf2: stats(samples, 'raf2') };
      if (moving) {
        // Down waits two frames, so exclude down-to-first from inter-move gaps.
        events[type].gap = stats(samples.filter(s => s.move > 1), 'gap');
        events[type].queue = stats(samples, 'queue');
      }
    }
  }
  return ms;
}

module.exports = { summarize };
