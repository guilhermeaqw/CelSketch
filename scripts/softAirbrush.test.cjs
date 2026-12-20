const { test } = require('node:test');
const assert = require('node:assert/strict');
const { registerHooks } = require('node:module');
const hook = registerHooks({
  resolve(spec, context, next) {
    return next(spec.startsWith('.') && !spec.endsWith('.ts') ? spec + '.ts' : spec, context);
  }
});
const { paintSoftAirbrush, deferredAirbrush } = require('../src/utils/softAirbrush.ts');
const { createLiveDabState, dabSpacingFor } = require('../src/utils/dabSpacing.ts');
const { canRenderLiveIncremental } = require('../src/utils/dabEligibility.ts');
hook.deregister();

const stroke = { tool: 'brush', preset: 'air_soft', size: 50, minSizeRatio: 1 };
const point = (x, pressure = 1) => ({ x, y: 0, pressure });

function draw(points, split = false, eco = 1, options = {}, result = {}, brush = stroke) {
  const state = createLiveDabState();
  const marks = [];
  const ctx = {
    save(){}, restore(){}, getTransform(){return {}}, setTransform(){},
    ...options,
    drawImage(tip, x, y, width) {
      marks.push({ tip, width, x: x + width / 2, alpha: this.globalAlpha });
    }
  };
  const spacing = dabSpacingFor(stroke.preset, stroke.size, eco);
  const paint = (pts, final) =>
    paintSoftAirbrush(ctx, brush, pts, state, '#123456', .35, spacing, final);
  const previous = global.document;
  global.document = {
    createElement: () => ({
      getContext() {
        return {
          createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
          putImageData: image => { this.data = image.data; }
        };
      }
    })
  };
  try {
    const queue=[];
    if (split==="zoom") deferredAirbrush.set(ctx,queue);
    else if (split) for (let i = 1; i < points.length; i++) paint(points.slice(0, i), false);
    paint(points, true);
    deferredAirbrush.delete(ctx);
    if (split==="zoom") {
      assert.equal(marks.length,0);
      assert.equal(queue.length,1);
      for(let n=0;!queue[0]();n++) assert.ok(n<points.length);
    }
    Object.assign(result, { state, alpha: ctx.globalAlpha });
    return marks;
  } finally {
    if (previous === undefined) delete global.document;
    else global.document = previous;
  }
}

test('ponta radial reutilizada, sem degrau na borda', () => {
  const [{ tip }, next] = draw([point(0), point(12)]);
  assert.equal(tip, next.tip);
  const r = Math.floor(tip.width / 2);
  const alpha = (x, y) => tip.data[((r + y) * tip.width + r + x) * 4 + 3];
  assert.equal(alpha(0, 0), 255);
  for (let i = 1; i <= r; i++) {
    assert.equal(alpha(i, 0), alpha(0, -i));
    assert.ok(alpha(i, 0) <= alpha(i - 1, 0));
  }
  assert.ok(alpha(r / 2, 0) < 120);
  assert.equal(alpha(r - 1, 0), 0);
  assert.equal(alpha(r, r), 0);
});

test('pressão modula o fluxo mesmo com diâmetro fixo', () => {
  const tap = p => draw([point(0, p)])[0].alpha;
  assert.equal(draw([point(0, 0)]).length, 0);
  assert.ok(tap(.25) < tap(1) && tap(1) < .1);
  assert.equal(draw([point(0)], false, 1.55)[0].alpha, tap(1));
});

test('fluxo por distância independe dos eventos e pondera o trecho final', () => {
  assert.ok(canRenderLiveIncremental(stroke));
  const points = [0, 2, 2, 7, 11, 15].map(x => point(x));
  const marks = draw(points, true);
  assert.deepEqual(marks, draw([point(0), point(15)]));
  assert.deepEqual(marks.map(m => m.x), [0, 6, 12, 15]);
  const full = marks[1].alpha;
  const half = marks[3].alpha;
  assert.ok(Math.abs(1 - (1 - half) ** 2 - full) < 1e-12);
});

test('zoom replay preserves dab positions and flow across pressure and segment boundaries',()=>{
  for(const length of [1,2,11,12,13,24,25,200]){
    const pts=Array.from({length},(_,i)=>point((i%7)*129,(i%11)/10));
    assert.deepEqual(draw(pts,'zoom'),draw(pts));
  }
});

test('offscreen dabs retain spacing and alpha through re-entry and zoom replay', t => {
  const pts = Array.from({ length: 41 }, (_, i) => point(Math.abs(i - 20) * 100 - 1000, .2 + i / 50));
  const options = {
    canvas: { width: 100, height: 200 },
    globalCompositeOperation: 'source-over',
    getTransform: () => ({ a: 0, b: -2, c: 1, d: .5, e: 50, f: 100 })
  };
  for (const split of [false, true, 'zoom']) {
    const before = {}, after = {};
    const all = draw(pts, split, 1, {}, before);
    const kept = draw(pts, split, 1, options, after);
    // Half-height = 35 * (2 + .5), plus one device pixel.
    assert.deepEqual(kept, all.filter(mark => Math.abs(mark.x) <= 94.25));
    assert.deepEqual(after, before);
    if (!split) t.diagnostic('Discarded ' + (all.length - kept.length) + ' of ' + all.length);
  }
  for (const effect of [{ filter: 'blur(20px)' }, { shadowOffsetX: 100 }, { globalCompositeOperation: 'copy' }]) {
    const tap = [point(500)];
    assert.deepEqual(draw(tap, false, 1, { ...options, ...effect }), draw(tap));
  }
});

test('steady pressure preserves exact diameter and flow including procedural nodes', () => {
  const code = [{ kind: 'random', scale: 1, amount: .8, seed: 7 }];
  const points = [0, 6, 12, 18].map(x => point(x, .5));
  for (const nodes of [{}, { sizeCode: code }, { inkCode: code }, { sizeCode: code, inkCode: code }]) {
    const brush = { ...stroke, minSizeRatio: .2,
      pressureMapping: { size: [.1, .6], opacity: [.3, .9], ...nodes } };
    const render = pts => draw(pts, false, 1, {}, {}, brush);
    const taps = points.flatMap(pt => render([pt]));
    assert.deepEqual(render(points), taps);
    if (nodes.sizeCode) assert.ok(new Set(taps.map(m => m.width)).size > 1);
    if (nodes.inkCode) assert.ok(new Set(taps.map(m => m.alpha)).size > 1);
  }
});
