'use strict';
const assert = require('node:assert/strict');

function stats(values) {
  const sorted = [...values].sort((a,b) => a-b);
  const count = sorted.length;
  const rank = p => sorted[Math.ceil(count*p)-1] ?? null;
  return { count, p50: rank(.5), p95: rank(.95), p99: rank(.99), max: rank(1),
    pauses50: values.filter(t => t >= 50).length, pauses100: values.filter(t => t >= 100).length };
}

function gaps(times) {
  return times.map((t,i) => t - (times[i-1] ?? 0));
}

function summarize({ seconds, hz }, { moves, frames, calls, up, downMs, upMs, after }) {
  assert.equal(moves.length, seconds * 120);
  assert(after.length >= 2 && after.at(-1) >= 1000);
  const end = seconds * 1000;
  const segment = () => ({ queue: [], lag: [], dispatch: [], jitter: [], intervals: [],
    coalesced: 0, batchesRead: 0, readPixels: 0, canvasMs: {}, canvasCalls: {} });
  const bins = Array.from({ length: seconds / 5 }, segment);
  const drain = segment(), release = segment(), post = segment();
  const atTime = t => t >= up ? (t < up + after[0] ? release : post)
    : t >= end ? drain : bins[Math.floor(t / 5000)];
  // Input belongs to its scheduled slot even when delivered after the deadline.
  moves.forEach(({ sent, received, ms, consumed }, i) => {
    const b = bins[Math.floor(i / 600)];
    const due = (i+1)*1000/120;
    b.dispatch.push(ms);
    b.jitter.push(Math.max(0, sent-due));
    if (consumed) b.batchesRead++;
    b.coalesced += hz/120 - 1;
    for (let k=0; k<hz/120; k++) {
      b.queue.push(Math.max(0, received-sent));
      b.lag.push(Math.max(0, received-due+k*1000/hz));
    }
  });
  for (const { at, name, ms, pixels } of calls) {
    const b = atTime(at);
    b.readPixels += pixels;
    b.canvasMs[name] = (b.canvasMs[name] || 0) + ms;
    b.canvasCalls[name] = (b.canvasCalls[name] || 0) + 1;
  }
  const intervals = gaps(frames);
  frames.forEach((t,i) => atTime(t).intervals.push(intervals[i]));
  post.intervals = gaps(after).slice(1);
  const summarizeBin = ({queue, lag, dispatch, jitter, intervals, ...rest}) => ({
    ...rest, samples: lag.length, queueMs: stats(queue), scheduledLagMs: stats(lag),
    cumulativeLagMs: lag.reduce((a,b) => a+b,0), producerDelayMs: stats(jitter),
    dispatchMs: stats(dispatch), frameMs: stats(intervals),
    missed60Hz: intervals.reduce((n,t) => n + Math.max(0, Math.round(t*60/1000)-1),0)
  });
  const segments = bins.map((b,i) => ({ startSecond: i*5, ...summarizeBin(b) }));
  const first = segments[0].frameMs.p95, last = segments.at(-1).frameMs.p95;
  const crossing = up - (frames.at(-1) ?? 0) + after[0];
  return { downMs, segments, activeFrameMs: stats(intervals),
    deltaP95Ms: first === null || last === null ? null : last-first,
    drain: { durationMs: Math.max(0,up-end), ...summarizeBin(drain) },
    release: { dispatchMs: upMs, firstRafMs: after[0], secondRafMs: after[1],
      crossingFrameMs: crossing, pause50: crossing >= 50, canvasMs: release.canvasMs,
      readPixels: release.readPixels, canvasCalls: release.canvasCalls },
    nextSecond: summarizeBin(post) };
}
module.exports = { stats, summarize };
