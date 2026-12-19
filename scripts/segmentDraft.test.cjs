const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildSync } = require('esbuild');
const { runInNewContext } = require('node:vm');

const code = buildSync({
  entryPoints: [require.resolve('../src/tiles/draftRestore.ts')],
  bundle: true, platform: 'node', write: false
}).outputFiles[0].text;
const sandbox = { module: { exports: {} } };
runInNewContext(code, sandbox);
const { restoreDraft, segmentDraft } = sandbox.module.exports;

function stage() {
  const calls = [];
  const canvas = { width: 1920, height: 1080 };
  const ctx = {
    canvas,
    clearRect(x, y, w, h) { calls.push(['clear', x, y, w, h]); },
    drawImage(...args) { calls.push(['draw', ...args.slice(1)]); }
  };
  const baseCanvas = { width: 1920, height: 1080 };
  return { ctx, calls, base: () => baseCanvas };
}

test('fallback segment restore touches only the new segment rectangle', () => {
  const { ctx, calls, base } = stage();
  const marks = [{ id: 'committed', points: [{ x: 10, y: 10 }] }];
  const stroke = {
    tool: 'brush', preset: 'csp_sketch', size: 12, smoothing: 35,
    points: [{ x: 1700, y: 900 }, { x: 1720, y: 910 }]
  };
  restoreDraft(ctx, stroke, marks, 1, base, true);
  calls.length = 0;
  stroke.points.push({ x: 1740, y: 920 });
  const rect = segmentDraft(ctx, stroke, marks, 1, base);
  assert.ok(rect, 'append should segment-restore');
  assert.ok(rect.x > 960 && rect.y > 540, `rect local: ${JSON.stringify(rect)}`);
  assert.ok(rect.width * rect.height < 1920 * 1080 / 8);
  assert.deepEqual(calls.map(c => c[0]), ['clear', 'draw']);
  assert.deepEqual(calls[0].slice(1), [rect.x, rect.y, rect.width, rect.height]);

  // Truncation / tail replacement refuses: caller does the full restore.
  stroke.points.length = 1;
  stroke.points.push({ x: 100, y: 100 });
  assert.equal(segmentDraft(ctx, stroke, marks, 1, base), undefined);
  // Smoothing change (leaving shift-line) also refuses.
  const again = { ...stroke, smoothing: 0, points: stroke.points };
  restoreDraft(ctx, again, marks, 1, base, true);
  again.smoothing = 35;
  again.points.push({ x: 120, y: 110 });
  assert.equal(segmentDraft(ctx, again, marks, 1, base), undefined);
});
