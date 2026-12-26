const { test } = require('node:test');
const assert = require('node:assert/strict');
const { adjustmentsAtFrame, postAtFrame, claimExportFrame } = require('../src/utils/frameGlitch.ts');
const { createExportFrameCache } = require('../src/utils/exportFrameCache.ts');

const base = Object.freeze({ enabled: true, glitchSeed: 100, glitchInterval: 3, glitchShift: 20 });
const adjustment = postProcess => Object.freeze({
  type: 'drawing', id: 'fx', adjustment: true, visible: true, opacity: 1, frames: {}, postProcess
});

test('absolute timeline, holds, deterministic seeks and bounded seeds', () => {
  for (let n = 1; n <= 12; n++) {
    const settings = Object.freeze({ ...base, glitchInterval: n });
    const seed = f => postAtFrame(settings, f).glitchSeed;
    const sequence = Array.from({length: 100}, (_, i) => seed(1 + n*i));
    assert.equal(sequence[0], 100);
    assert.equal(new Set(sequence).size, 100);
    for (let i = 99; i >= 0; i--) {
      assert.ok(sequence[i] >= 1 && sequence[i] <= 100);
      assert.equal(seed((i+1)*n), sequence[i]);
      assert.equal(seed(i*n+1), sequence[i]);
    }
  }
});

test('creative styles 1..7 animate without displacement at default or positive amount', () => {
  for (let creativeStyle = 1; creativeStyle <= 7; creativeStyle++) {
    for (const creativeAmount of [undefined, 1, 100]) {
      const p = Object.freeze({ enabled: true, creativeStyle, creativeAmount, glitchInterval: 2 });
      const layers = Object.freeze([adjustment(p)]);
      const post = postAtFrame(p, 3);
      assert.equal(postAtFrame(p, 2).glitchSeed, 1);
      assert.notEqual(post.glitchSeed, 1);
      assert.deepEqual(adjustmentsAtFrame(layers, 3)[0].postProcess, post);
    }
  }
});

test('disabled, legacy and inactive settings preserve identities', () => {
  for (const patch of [{enabled:false}, {glitchInterval:undefined}, {glitchInterval:0},
    {glitchShift:0}, {glitchShift:0, creativeStyle:8}, {glitchShift:0, creativeStyle:1, creativeAmount:0}]) {
    const p = Object.freeze({...base, ...patch});
    const layers = Object.freeze([adjustment(p)]);
    assert.equal(postAtFrame(p, 20), p);
    assert.equal(adjustmentsAtFrame(layers, 20), layers);
  }
});

test('export cache separates global and adjustment intervals on a held cel', t => {
  const cache = createExportFrameCache(1024);
  t.after(() => cache.release());
  const canvas = {width: 64, height: 64};
  const layers = Object.freeze([
    adjustment(Object.freeze({enabled:true, creativeStyle:2, glitchInterval:2})),
    {type:'drawing', id:'ink', visible:true, opacity:1, frames:{1:[{tool:'brush'}]}, holdFrames:true}
  ]);
  const claim = f => claimExportFrame(cache, canvas, layers, f, 64, 64, '#fff', true, base);
  assert.deepEqual([1,2,3,4,5,6,2,1].map(claim), [false,true,false,false,false,true,false,true]);
});

test('creative pixels repeat on seeks and change across exposures without glitchShift', () => {
  const { applyCreative } = require('../src/utils/creativePost.ts');
  const width = 96, height = 48;
  const data = Uint8ClampedArray.from({length: width * height * 4},
    (_, i) => i % 4 === 3 ? 255 : (i * 37 + (i >>> 6)) % 256);
  for (let creativeStyle = 1; creativeStyle <= 7; creativeStyle++) {
    const settings = Object.freeze({enabled:true, creativeStyle, glitchInterval:2});
    function render(frame) {
      let output;
      const ctx = {
        canvas: {width,height},
        getImageData: () => ({data:data.slice()}),
        createImageData: () => ({data:new Uint8ClampedArray(data.length)}),
        putImageData: image => { output = image.data; }
      };
      applyCreative(ctx, postAtFrame(settings, frame), {x:0,y:0,width,height});
      return output;
    }
    const first = render(1);
    assert.ok(first);
    assert.ok([3,5,7,9].some(f => !Buffer.from(first).equals(Buffer.from(render(f)))), 'style ' + creativeStyle);
    assert.deepEqual(render(2), first);
    assert.deepEqual(render(1), first);
  }
});
