const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { registerHooks } = require('node:module');
const hook = registerHooks({
  resolve(spec, context, next) {
    return next(spec.startsWith('.') && !spec.endsWith('.ts') ? spec + '.ts' : spec, context);
  }
});
const { createViewCoalescer } = require('../src/components/stage/viewFrame.ts');
hook.deregister();

// Fake animation-frame host: frames only run when pumped.
function fakeHost() {
  let nextId = 1;
  const frames = new Map();
  const flushers = new Set();
  return {
    frames,
    host: {
      request(cb) { const id = nextId++; frames.set(id, cb); return id; },
      cancel(id) { frames.delete(id); },
      onFlush(flush) { flushers.add(flush); return () => flushers.delete(flush); }
    },
    pump() {
      const due = [...frames.values()];
      frames.clear();
      for (const cb of due) cb();
    },
    fireFlush() { for (const flush of [...flushers]) flush(); },
    get listening() { return flushers.size; }
  };
}

test('burst of 240 pan writes in one frame applies leading + latest trailing only', () => {
  const fake = fakeHost();
  const view = createViewCoalescer(fake.host);
  const applied = [];
  for (let i = 0; i < 240; i++) view.queue('pan', () => applied.push(i));
  // Leading edge is synchronous: no added latency for the first write.
  assert.deepEqual(applied, [0]);
  fake.pump();
  assert.deepEqual(applied, [0, 239]);
  // Window reset after the frame: next write leads again.
  view.queue('pan', () => applied.push(240));
  assert.deepEqual(applied, [0, 239, 240]);
  fake.pump();
  assert.deepEqual(applied, [0, 239, 240]);
});

test('distinct keys keep one trailing apply each, in order', () => {
  const fake = fakeHost();
  const view = createViewCoalescer(fake.host);
  const applied = [];
  view.queue('wheel-zoom', () => applied.push('zoom-1'));
  view.queue('pan', () => applied.push('pan-1'));
  view.queue('wheel-zoom', () => applied.push('zoom-2'));
  view.queue('pan', () => applied.push('pan-2'));
  assert.deepEqual(applied, ['zoom-1']);
  fake.pump();
  assert.deepEqual(applied, ['zoom-1', 'pan-2', 'zoom-2']);
});

test('flush trigger applies the trailing write synchronously and unregisters', () => {
  const fake = fakeHost();
  const view = createViewCoalescer(fake.host);
  const applied = [];
  view.queue('pan', () => applied.push(1));
  view.queue('pan', () => applied.push(2));
  assert.equal(fake.listening, 1);
  fake.fireFlush(); // pointerup/pointerdown/keydown
  assert.deepEqual(applied, [1, 2]);
  assert.equal(fake.listening, 0);
  assert.equal(fake.frames.size, 0);
  // Final position is exact and the next gesture leads immediately.
  view.queue('pan', () => applied.push(3));
  assert.deepEqual(applied, [1, 2, 3]);
});

test('wheel factor accumulation preserves the total zoom across leading + trailing', () => {
  const fake = fakeHost();
  const view = createViewCoalescer(fake.host);
  let pending = null;
  const appliedFactors = [];
  const wheel = (factor, x) => {
    if (pending) { pending.factor *= factor; pending.x = x; }
    else pending = { factor, x };
    view.queue('wheel-zoom', () => {
      const next = pending;
      pending = null;
      if (next) appliedFactors.push(next);
    });
  };
  let expected = 1;
  for (let i = 0; i < 50; i++) { wheel(1.1, i); expected *= 1.1; }
  fake.pump();
  assert.equal(appliedFactors.length, 2);
  const total = appliedFactors.reduce((product, entry) => product * entry.factor, 1);
  assert.ok(Math.abs(total - expected) / expected < 1e-12);
  assert.equal(appliedFactors[1].x, 49); // anchored at the final cursor
});

test('without a frame host every write applies immediately (old behavior)', () => {
  const view = createViewCoalescer(null);
  const applied = [];
  view.queue('pan', () => applied.push(1));
  view.queue('pan', () => applied.push(2));
  view.flush();
  assert.deepEqual(applied, [1, 2]);
});

test('stage pan/rotate/wheel writers route through the coalescer', () => {
  const motion = readFileSync('src/components/stage/usePointerMotion.tsx', 'utf8');
  assert.match(motion, /stageViewFrame\.queue\('pan'/);
  assert.match(motion, /stageViewFrame\.queue\('rotate'/);
  assert.doesNotMatch(motion, /^\s+setPan\(/m);
  const navigation = readFileSync('src/components/stage/useStageNavigation.ts', 'utf8');
  assert.match(navigation, /stageViewFrame\.queue\('wheel-zoom'/);
  assert.doesNotMatch(navigation, /zoomAtCursor\(e\.clientX/);
});
