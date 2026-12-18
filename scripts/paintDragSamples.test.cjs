const { test } = require('node:test');
const assert = require('node:assert/strict');
const { registerHooks } = require('node:module');
const { readFileSync } = require('node:fs');

// Load the handler without a renderer. Keep the real sampling, refinement,
// pressure and stabilization paths, excluding camera and canvas dependencies.
const hook = registerHooks({
  resolve(spec, context, next) {
    if (spec === '../../utils/cameraUtils') {
      return next('data:text/javascript,export const getActiveCameraLayer=null,getInterpolatedCamera=null,cameraViewToArtwork=null', context);
    }
    if (spec === '../../utils/liquifyUtils') return next('../../utils/liquifyBrush.ts',context);
    if (['../canvas/pointerInput','../canvas/penPressure','./penPressure','./refineSample'].includes(spec)) {
      return next(spec+'.ts', context);
    }
    return next(spec, context);
  },
  load(url, context, next) {
    if (url.endsWith('/createPaintDrag.tsx')) {
      return {format:'module-typescript',source:readFileSync(new URL(url),'utf8'),shortCircuit:true};
    }
    return next(url,context);
  }
});
const {createPaintDrag} = require('../src/components/stage/createPaintDrag.tsx');
hook.deregister();

const ref = (current=null) => ({current});
const point = (x,y=0,pressure=.5) => ({x,y,pressure,timeStamp:100+x});
function session(tool='brush', smoothing=0, zoom=1, preset='default') {
  const first = {x:0,y:0,pressure:.5,elapsedMs:0};
  const gesture = {
    isDrawing:true, draftStrokeRef:ref({tool,preset,smoothing,points:[first]}),
    timedStart:ref(100), stabilizerCursorRef:ref(), stabilizerTipRef:ref(first),
    shiftLineOriginRef:ref(first), shiftLineAxisRef:ref()
  };
  const ruler = {connecting:ref(false),ellipseRuler:{append:ref()}};
  const hud = {style:{}};
  let paints=0;
  const drag = createPaintDrag({
    scene:{activeTool:tool,brushSmoothing:smoothing,usePressure:true,zoom},
    selection:{},gesture,ruler,
    surfaces:{scheduleLivePaint(){paints++;}},
    feedback:{penHudTimerRef:ref(-Infinity),penHudSpanRef:ref(hud)},
    input:{getPointFromEvent:({x,y,pressure})=>({x,y,pressure})}
  });
  function move(p,shiftKey=false,coalesced=[]) {
    drag({pointerType:'pen',shiftKey,nativeEvent:{...p,getCoalescedEvents:()=>coalesced}},p);
  }
  return {move,gesture,ruler,hud,get paints(){return paints;},get draft(){return gesture.draftStrokeRef.current;}};
}

test('subthreshold input updates the HUD without scheduling redundant paints',()=>{
  for (const tool of ['brush','pencil','eraser']) {
    const s=session(tool);
    for(let i=0;i<100;i++) s.move(point(i/200,0,.8));
    assert.equal(s.paints,0);
    assert.equal(s.hud.textContent,'Pen: 80%');
    assert.equal(s.draft.points.length,1);
    s.move(point(1));
    assert.equal(s.paints,1);
    assert.equal(s.draft.points.length,2);
  }
});

test('zoom and binary presets keep their distinct emission thresholds',()=>{
  const regular=session('brush',0,4);
  const binary=session('brush',0,4,'sai_binary');
  for(const s of [regular,binary]) s.move(point(.2));
  assert.equal(regular.paints,1);
  assert.equal(binary.paints,0);
});

test('one paint for a coalesced excursion returning to the start, with pressure and time',()=>{
  const s=session();
  s.move(point(0),false,[point(3,0,.9),{...point(0),timeStamp:108}]);
  assert.equal(s.paints,1);
  assert.deepEqual(s.draft.points.slice(1),[
    {x:3,y:0,pressure:.9,elapsedMs:3},{x:0,y:0,pressure:.5,elapsedMs:8}
  ]);
});

test('guide moves below threshold and stationary cursor lets the tip catch up',()=>{
  const s=session('brush',90);
  s.move(point(1));
  s.move(point(2));
  assert.equal(s.draft.points.length,1);
  assert.equal(s.paints,2);
  const tip=s.gesture.stabilizerTipRef.current;
  s.move(point(2,0,.9));
  assert.equal(s.paints,2);
  assert.ok(s.gesture.stabilizerTipRef.current.x>tip.x);
  assert.equal(s.gesture.stabilizerCursorRef.current.pressure,.9);
  for(let i=0;i<20 && s.draft.points.length===1;i++) s.move(point(2));
  assert.equal(s.draft.points.length,2);
  assert.equal(s.paints,3);
});

test('releasing Shift restores smoothing and repaints even without a new point',()=>{
  const s=session('brush',50);
  s.move(point(5),true);
  assert.equal(s.draft.points.length,25);
  assert.deepEqual(s.gesture.stabilizerTipRef.current,s.draft.points.at(-1));
  s.move(point(5));
  assert.equal(s.draft.points.length,25);
  assert.equal(s.draft.smoothing,50);
  assert.equal(s.gesture.shiftLineAxisRef.current,null);
  assert.equal(s.paints,2);
});

test('shape, connecting and ellipse ruler previews bypass freehand suppression',()=>{
  for(const tool of ['line','rectangle','ellipse','polygon','star','arrow','gradient']) {
    const s=session(tool);
    s.move(point(.1,.1),true);
    assert.equal(s.draft.points.length,2);
    assert.equal(s.paints,1);
  }
  const s=session();
  s.ruler.connecting.current=true;
  s.move(point(.1));
  assert.equal(s.paints,1);
  s.ruler.connecting.current=false;
  let received;
  s.ruler.ellipseRuler.append.current=points=>{received=points;};
  s.move(point(.2));
  assert.equal(received[0].x,.2);
  assert.equal(s.paints,2);
});

test('Shift edits only the current segment and reanchors after freehand movement',()=>{
  for(const tool of ['brush','pencil','eraser']){
    const s=session(tool);
    s.move(point(5,7,.3));
    s.move(point(10,4,.8));
    const prefix=structuredClone(s.draft.points);
    s.move(point(16,5),true);
    s.move(point(20,30),true);
    assert.deepEqual(s.draft.points.slice(0,prefix.length),prefix);
    assert.equal(s.draft.points.length,prefix.length+24);
    assert.ok(s.draft.points.slice(prefix.length).every(p=>p.y===4 && p.elapsedMs>=10));
    assert.equal(s.draft.points.at(-1).x,20);
    s.move(point(24,8));
    const before=structuredClone(s.draft.points);
    s.move(point(25,22),true);
    assert.deepEqual(s.draft.points.slice(0,before.length),before);
    assert.equal(s.draft.points.at(-1).x,before.at(-1).x);
    assert.equal(s.draft.points.at(-1).y,22);
  }
});

test('short Shift preview restores smoothing before the axis threshold',()=>{
  const s=session('brush',70);
  s.move(point(2,1),true);
  assert.equal(s.gesture.stabilizerCursorRef.current,null);
  s.move(point(2));
  assert.equal(s.draft.smoothing,70);
  assert.equal(s.draft.points.at(-1).x,2);
});

test('the provisional Shift direction can change before locking',()=>{
  const s=session('pencil');
  s.move(point(2,1),true);
  s.move(point(2,6),true);
  s.move(point(14,8),true);
  assert.equal(s.draft.points.length,25);
  assert.ok(s.draft.points.every(p=>p.x===0));
  assert.equal(s.draft.points.at(-1).y,8);
});
