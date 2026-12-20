const {test} = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const frameIndex = require('../src/utils/frameIndex.ts');
const source = require('node:fs').readFileSync('src/components/stage/useStageSampling.ts','utf8');
const {outputText} = ts.transpileModule(source, {compilerOptions:{
  module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022
}});

// One alpha value represents a 7x7 sample. Exercise the real pick order with
// deterministic readbacks, including uncached layers between resident images.
function pick(alphas, uncached = [], currentFrame = 1) {
  const cache = new Map();
  const layers = alphas.map((alpha, i) => {
    const strokes = [{alpha}];
    if (!uncached.includes(i)) cache.set(i+':1:base', {
      strokesRef:strokes, width:64, height:64, imgTick:0, canvas:{alpha,getContext:()=>({})}
    });
    const frames = {1:strokes};
    if (currentFrame > 1) {
      // Count probes of the missing frame without adding it to the frame index.
      let probes = 0;
      Object.defineProperty(frames, currentFrame, {
        get() { assert.equal(++probes, 1, 'duplicate source lookup'); return undefined; }
      });
    }
    return {id:String(i),frames,holdFrames:true};
  });
  let selected, reads=0;
  const document = {createElement() {
    const samples = [];
    const ctx = {
      clearRect(){samples.length=0;}, save(){}, restore(){}, beginPath(){}, clip(){}, rect(){},
      getTransform(){return {};}, translate(){}, rotate(){}, scale(){}, transform(){},
      drawImage(canvas){ samples.push(canvas.alpha); },
      getImageData(x,y,w,h) {
        if (this.batch) reads++;
        const data = new Uint8ClampedArray(w*h*4);
        samples.forEach((value,i) => {data[i*196+3]=value;});
        return {data};
      }
    };
    return {getContext(type, options){ctx.batch=this.width===128; if(ctx.batch) assert.equal(options?.willReadFrequently,false);return ctx;}};
  }};
  const identity = x=>x;
  const mocks = {
    artworkLayers:identity, strokesAtProbe:identity, expandPickedPath:identity,
    useHarmonyStore:{getState:()=>({layers})}, requestLayerReveal(){},
    useOutputCurve:()=>({}),useCallback:identity, isLayerEffectivelyVisible:()=>true,
    ...frameIndex,
    getInterpolatedLayerTransform:()=>({x:0,y:0,rotation:0,scale:1}),
    renderStroke:(ctx,s)=>ctx.drawImage(s)
  };
  const api={};
  new Function('exports','require','document','window',outputText)(api,()=>mocks,document,{setTimeout(){}});
  api.useStageSampling({
    scene:{layers,canvasWidth:64,canvasHeight:64,currentFrame,setActiveLayer:id=>selected=Number(id)},
    ruler:{},surfaces:{imageTick:0,layerBitmapCacheRef:{current:cache},containerRef:{}},
    feedback:{setPickedLayerToast(){},pickedToastTimerRef:{}}
  }).pickLayerAtCanvasPoint({x:32,y:32},32,32);
  return {selected,reads};
}

test('held cels reuse the source frame for strokes and the bitmap cache',()=>{
  assert.deepEqual(pick([0,255],[],8), {selected:1,reads:1});
});
test('empty local probes do not split GPU batches or skip foreground pixels',()=>{
  assert.deepEqual(pick([0,0,16,0,255],[1,3]), {selected:2,reads:1});
  assert.deepEqual(pick([15,16,255],[1]), {selected:1,reads:1});
  assert.deepEqual(pick([16,255],[1]), {selected:0,reads:1});
  assert.deepEqual(pick([0,0,0],[1]), {selected:undefined,reads:1});
});
test('31, 32 and 33 layer picks preserve order across the readback boundary',()=>{
  for(const count of [31,32,33]) {
    const layers=Array(count).fill(0);
    layers[count-1]=255;
    assert.deepEqual(pick(layers),{selected:count-1,reads:Math.ceil(count/32)});
  }
});
