'use strict';
const assert = require('node:assert/strict');

function distribution(samples) {
  assert(samples.length && samples.every(x => Number.isFinite(x) && x >= 0), 'Invalid timing data');
  const sorted = [...samples].sort((a,b) => a-b);
  const p = q => sorted[Math.ceil(sorted.length*q)-1];
  return { median:p(.5), p95:p(.95), peak:sorted.at(-1) };
}

// Measure callback jitter on the same desktop. Never normalize away a missed frame.
function denseBudget(idle, visual, gaps, dispatch, delays) {
  const baseline = distribution(idle);
  const frame = distribution(visual);
  const input = distribution(gaps);
  const queue = distribution(delays);
  const handler = distribution(dispatch);
  const limit = Math.min(20, Math.max(18, baseline.p95 + 1.5));
  const pass = queue.p95 <= limit && queue.peak < 50 && frame.median <= 17.5 && frame.p95 <= limit + 0.001 &&
    input.p95 <= limit + 0.001 && handler.p95 <= 4.001 &&
    Math.max(frame.peak,input.peak,handler.peak) < 50;
  return {baseline, limit, frame, input, handler, queue, pass};
}
module.exports = denseBudget;
