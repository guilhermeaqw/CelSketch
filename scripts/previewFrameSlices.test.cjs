const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');

// Keep a trace of compositing operations, including dimensions at draw time.
// There is no browser or pixel rasterizer in this test.
class Canvas {
  canvas = this;
  width = 0;
  height = 0;
  stack = [];
  trace = [];
  globalCompositeOperation = 'source-over';
  getContext() { return this; }
  save() { this.stack.push(this.globalCompositeOperation); }
  restore() { this.globalCompositeOperation = this.stack.pop(); }
  clearRect() { this.trace = []; }
  fillRect() { this.trace.push(this.fillStyle); }
  translate(x, y) { this.trace.push(['translate', x, y]); }
  rotate(angle) { this.trace.push(['rotate', angle]); }
  scale(x, y) { this.trace.push(['scale', x, y]); }
  drawImage(source, x, y) {
    this.trace.push([this.globalCompositeOperation, source.width, source.height, x, y, ...source.trace]);
  }
  toBlob(done, type) {
    assert.equal(type,'image/webp');
    const value = JSON.stringify(this.trace);
    setImmediate(()=>done(value));
  }
}

const compiled = new Map();
function fixture(postProcess) {
  const created = [], painted = [], pauses = [];
  const document = { createElement() {
    const canvas = new Canvas();
    created.push(canvas);
    return canvas;
  }};
  let now = 0;
  const ready = { complete: true };
  const modules = {
    './brushSurfaces': { lineSutImg: ready, sketchSutImg: ready, sketchPaperImg: ready },
    './renderQuality': { globalEcoMode: false },
    './postProcessUtils': postProcess ?? { hasActivePostProcess: () => false },
    './strokePainter': { renderStroke(ctx, stroke) {
      painted.push(stroke.id);
      ctx.trace.push(stroke.id);
      now += 4;
    }}
  };
  function load(id) {
    const name = id.replace(/\.ts$/, '');
    if (modules[name]) return modules[name];
    if (!compiled.has(name)) {
      const source = fs.readFileSync(require.resolve('../src/utils/' + name + '.ts'), 'utf8');
      const { outputText } = ts.transpileModule(source, {
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }
      });
      compiled.set(name, new Function('require', 'exports', 'document', 'performance', 'setTimeout', 'FileReader', outputText));
    }
    const api = modules[name] = {};
    compiled.get(name)(load, api, document, { now: () => now }, resume => {
      pauses.push([...painted]);
      setImmediate(resume);
    }, class { readAsDataURL(value){ this.result=value; this.onload(); } });
    return api;
  }
  modules['./canvasRenderer'] = load('./layerResolver');
  return { ...load('./frameRenderer'), ...load('./previewCache'), created, painted, pauses };
}

function drawing(id, options = {}) {
  return {
    id, type: 'drawing', visible: true, opacity: 1,
    frames: { 1: [{ id, tool: 'brush' }] }, ...options
  };
}
const camera = { type: 'camera', visible: true, frames: {},
  cameraKeyframes: { 1: { x: 5, y: 2, zoom: 2, rotation: 0 } } };

test('default rendering stays synchronous, sliced frames keep clipping groups and camera', async () => {
  const api = fixture();
  const layers = [camera, drawing('top'), drawing('clip', { clippingMask: true }), drawing('base')];
  const expected = new Canvas();
  assert.equal(api.frameSlices(expected, layers, 1, 80, 40).next().done, true);
  api.painted.length = 0;
  const out = new Canvas();
  const job = api.renderPreviewFrame(out, layers, 1, 80, 40);
  assert.deepEqual(api.painted, ['base', 'clip']);
  await job;
  assert.deepEqual(api.pauses, [['base', 'clip']]);
  assert.deepEqual(out.trace, expected.trace);
  assert.equal(out.trace[0], '#ffffff');
  assert.ok(out.trace.some(entry => entry[0] === 'scale' && entry[1] === 2));
  assert.equal(out.stack.length, 0);
});

test('two previews and a synchronous render keep their own layer sizes and adjustment output', async () => {
  const api = fixture();
  const layers = [drawing('top'), drawing('adjust', { adjustment: true, effects: { blur: 1 } }),
    drawing('base', { maskLayerId: 'mask' }), drawing('mask', { visible: false })];
  const a = new Canvas(), b = new Canvas();
  const first = api.renderPreviewFrame(a, layers, 1, 90, 50);
  const second = api.renderPreviewFrame(b, layers, 1, 30, 20);
  api.renderFrameToCanvas(new Canvas(), [drawing('adjust', { adjustment: true }), drawing('other')], 1, 7, 8);
  await Promise.all([first, second]);
  for (const actual of [a, b]) {
    const expected = new Canvas();
    api.renderFrameToCanvas(expected, layers, 1, actual.width, actual.height);
    assert.deepEqual(actual.trace, expected.trace);
  }
});

test('preview leaves the capture raster available for incremental recording', async () => {
  const api = fixture();
  const capture = {}, canvas = new Canvas();
  const base = drawing('recorded');
  const record = layer => api.renderFrameToCanvas(canvas, [layer], 1, 64, 64, null, false, undefined, capture);
  record(base);
  await api.renderPreviewFrame(new Canvas(), [drawing('x'), drawing('y')], 1, 120, 90);
  record({ ...base, frames: { 1: [...base.frames[1], { id: 'added', tool: 'brush' }] } });
  assert.deepEqual(api.painted, ['recorded', 'y', 'x', 'added']);
});

test('cancellation between slices restores the camera and releases private surfaces', async () => {
  const api = fixture();
  const layers = [camera, drawing('adjust', { adjustment: true }), drawing('top'), drawing('base')];
  const result = await api.buildProjectPreviewFrames({ layers, width: 32, height: 24 }, {
    isCancelled: () => api.pauses.length > 0,
    onPartial: () => assert.fail('cancelled preview published')
  });
  assert.equal(result, null);
  assert.deepEqual(api.painted, ['base']);
  assert.equal(api.created[0].stack.length, 0);
  assert.equal(api.created.filter(canvas => canvas.width === 0).length, 2);
});

test('animated preview reuses the first poster and held frames, then renders changed cels', async () => {
  const api = fixture();
  const base = drawing('base', { celDurations: { 1: 3 } });
  const top = drawing('top', { holdFrames: true });
  top.frames[3] = [{ id: 'changed', tool: 'brush' }];
  const partial = [];
  const preview = await api.buildProjectPreviewFrames({ layers: [top, base], width: 64, height: 32 }, {
    onPartial: value => partial.push(value.frames.length)
  });
  assert.deepEqual(api.painted, ['base', 'top', 'base', 'changed']);
  assert.equal(preview.frames[0], preview.frames[1]);
  assert.notEqual(preview.frames[1], preview.frames[2]);
  assert.deepEqual(partial, [3]);
});

test('dense single layer yields between strokes without exposing partial pixels', async () => {
  const api = fixture();
  const strokes = Array.from({length: 60}, (_, i) => ({ id: String(i), tool: 'brush' }));
  const layers = [drawing('dense', { frames: {1: strokes} })];
  const expected = new Canvas(), out = new Canvas();
  api.frameSlices(expected, layers, 1, 90, 50).next();
  api.painted.length = 0;
  const job = api.renderPreviewFrame(out, layers, 1, 90, 50);
  assert.deepEqual(api.painted, ['0']);
  assert.deepEqual(out.trace, ['#ffffff']);
  await job;
  assert.deepEqual(out.trace, expected.trace);
  assert.equal(api.pauses.length, strokes.length - 1);
});

test('reduced preview scales pixel effects once, keeps folder boundaries and finishes with post', () => {
  const calls = [];
  const api = fixture({
    hasActivePostProcess: () => true,
    applyPostProcessToCanvas(canvas, settings) { calls.push(settings); }
  });
  const scene = [
    drawing('clip', { clippingMask:true }),
    { id:'folder', type:'folder', visible:true },
    drawing('adjust', { adjustment:true, effects:{blur:8} }),
    drawing('base', { effects:{blur:4,glow:12,glowColor:'red',dropShadow:true} })
  ];
  const post = Object.freeze({bloomRadius:16, motionBlur:12, chromaticAberration:4, vignette:40});
  const job=api.frameSlices(new Canvas(),scene,1,80,40,null,false,post,undefined,{
    scale:.25, painter:layer=>()=>calls.push(layer.id)
  });
  while (!job.next().done) {}
  assert.deepEqual(calls,['base',{bloomRadius:4,motionBlur:3,chromaticAberration:1,vignette:40}]);
  const filters=api.created.map(c=>c.filter).filter(Boolean);
  assert.deepEqual(filters,['blur(1px) drop-shadow(0 0 3px red) drop-shadow(1.5px 1.5px 2px rgba(0,0,0,0.45))','blur(2px)']);
});

test('recording borrows the exact ink for a mirrored batch and replays stale frames', () => {
  const api = fixture();
  const strokes = [{id:'ink',tool:'brush'},{id:'mirror',tool:'brush'}];
  const layer = drawing('cel',{frames:{1:strokes}});
  const base = new Canvas();
  base.width = 80;
  base.height = 40;
  base.trace = ['ink','mirror'];
  const source = (l,s) => l===layer && s===strokes ? base : undefined;
  for(const sliced of [true,false]) {
    const out = new Canvas();
    const draw = () => {
      const job = api.frameSlices(out,[layer],1,80,40,null,false,null,{source},undefined,sliced);
      while(!job.next().done) {}
    };
    api.painted.length = 0;
    draw();
    assert.deepEqual(api.painted,[]);
    assert.match(JSON.stringify(out.trace),/mirror/);
    layer.frames[1] = strokes.slice();
    draw();
    assert.deepEqual(api.painted,['ink','mirror']);
    layer.frames[1] = strokes;
  }
});

test('clipped ink yields inside a group and survives a concurrent export at another size',()=>{
  const api=fixture();
  const ink=(prefix,clippingMask)=>drawing(prefix,{clippingMask,frames:{1:Array.from({length:5},
    (_,i)=>({tool:'brush',id:prefix+i}))}});
  const stack=[ink('top',true),ink('middle',true),ink('bottom',false)];
  const expected=new Canvas(),actual=new Canvas();
  api.renderFrameToCanvas(expected,stack,1,70,50);
  api.painted.length=0;
  const job=api.frameSlices(actual,stack,1,70,50,'#ffffff',true,null,undefined,undefined,true);
  let yields=0;
  while(!job.next().done){
    yields++;
    api.renderFrameToCanvas(new Canvas(),[drawing('x',{clippingMask:true}),drawing('y')],1,11,14);
  }
  assert.ok(yields>=12);
  assert.deepEqual(actual.trace,expected.trace);
});

test('held previews and direct rendering agree on creative and global glitch seeds', async () => {
  const api = fixture({
    hasActivePostProcess: p => !!p?.enabled,
    applyPostProcessToCanvas(canvas, p) { canvas.trace.push(['seed', p.glitchSeed]); }
  });
  const postProcess = Object.freeze({enabled:true, glitchShift:8, glitchInterval:3, glitchSeed:9});
  const fx = Object.freeze({enabled:true, creativeStyle:2, glitchInterval:2, glitchSeed:12});
  const layers = [
    drawing('fx', {adjustment:true, postProcess:fx, frames:{}}),
    drawing('held', {holdFrames:true})
  ];
  const preview = await api.buildProjectPreviewFrames({layers, width:64, height:32, playEnd:6, postProcess});
  assert.equal(preview.frames.length, 6);
  const [a,b,c,d,e,f] = preview.frames;
  assert.equal(a,b);
  assert.notEqual(b,c);
  assert.notEqual(c,d);
  assert.notEqual(d,e);
  assert.equal(e,f);
  assert.equal(api.painted.length, 4);
  for (const frame of [5,1,4,3,6,2]) {
    const target = new Canvas();
    api.renderFrameToCanvas(target, layers, frame, 64, 32, '#ffffff', true, postProcess);
    // The thumbnail canvas records each drawImage, including preceding frames.
    const lastDraw = JSON.parse(preview.frames[frame-1]).at(-1);
    assert.deepEqual(target.trace, lastDraw.slice(5));
  }
});

test('launcher includes static global post-processing without animation', async () => {
  const api=fixture({
    hasActivePostProcess:p=>!!p?.enabled,
    applyPostProcessToCanvas(canvas,p){canvas.trace.push(['static',p.vignette]);}
  });
  const postProcess={enabled:true,vignette:32};
  const result=await api.buildProjectPreviewFrames({layers:[drawing('icon')],width:64,height:32,postProcess},{coverOnly:true});
  assert.equal(result.coverOnly,true);
  assert.match(result.poster,/static/);
});
