const {test} = require('node:test');
const assert = require('node:assert/strict');
const {createPlaybackCache} = require('../src/components/canvas/playbackCache.ts');
const {createLivePaint} = require('../src/components/canvas/livePaint.ts');

test('live paint coalesces samples and cancels even request zero', () => {
  const pending = new Map();
  let id = 0;
  const paint = createLivePaint({
    requestAnimationFrame(fn) { pending.set(id, fn); return id++; },
    cancelAnimationFrame(token) { pending.delete(token); }
  });
  paint.scheduleLivePaint();
  paint.cancelLivePaint();
  assert.equal(pending.size, 0);
  paint.scheduleLivePaint();
  paint.scheduleLivePaint();
  assert.equal(pending.size, 1);
  let calls = 0;
  paint.drawStageRef.current = () => { calls++; paint.scheduleLivePaint(); };
  pending.get(1)();
  assert.equal(calls, 1);
  assert.ok(pending.has(2));
});

test('playback invalidates warm frames only when the rendered scene changes', () => {
  const cache = createPlaybackCache();
  const key = { layersRef: [], postProcessRef: {}, width: 128, height: 64,
    activeLayerId: 'a', lightTable: false, imageTick: 1, cameraViewMode: false };
  cache.prepare(key);
  const frame = { width: 128, height: 64 };
  cache.storeWarm(1, frame, 1);
  assert.equal(cache.canWarm(2, 1), false);
  cache.prepare({...key, activeLayerId: 'b'});
  assert.equal(cache.get(1), frame);
  cache.prepare({...key, lightTable: true});
  assert.equal(frame.width, 0);
  assert.equal(cache.get(1), undefined);
  cache.storeWarm(1, { width: 128, height: 64 }, 1);
  cache.prepare({...key, activeLayerId: 'b', lightTable: true});
  assert.equal(cache.get(1), undefined);
});
