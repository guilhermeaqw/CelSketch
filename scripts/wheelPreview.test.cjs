const {test}=require('node:test');
const assert=require('node:assert/strict');
const {harness}=require('./deferredHarness.cjs');

test('large document wheel bursts commit once, flush before pen and cancel on tab switch',()=>{
  const h=harness(), handlers={};
  h.sandbox.addEventListener=(name,fn)=>handlers[name]=fn;
  h.sandbox.removeEventListener=name=>delete handlers[name];
  let notify, writes=0;
  let state={zoom:.1,panX:0,panY:0,canvasWidth:7335,canvasHeight:2606,symmetryMode:'none'};
  const store={getState:()=>state,subscribe(fn){notify=fn;return ()=>{}},
    setState(p){writes++;state={...state,...p};notify(state)}};
  const {wheelPreview,releaseWheelPreview}=h.load('../src/components/stage/wheelPreview.ts',{
    '../../store/useHarmonyStore':{useHarmonyStore:store}});
  const style={removeProperty(k){delete style[k]}};
  let computed='none';
  let center='400px 300px';
  h.sandbox.getComputedStyle=()=>({transform:computed,transformOrigin:center});
  const panel={addEventListener:h.sandbox.addEventListener,removeEventListener:h.sandbox.removeEventListener,
    getBoundingClientRect:()=>({left:0,top:0,width:800,height:600})};
  const canvas={style,offsetWidth:800,offsetHeight:600};
  const session=wheelPreview(canvas,panel);
  const step=()=>session.step({clientX:500,clientY:300},1.1);
  step();h.advance(80);step();h.advance(80);
  assert.equal(writes,0);
  assert.ok(style.transform);
  h.advance(60);
  assert.equal(writes,1);
  assert.ok(Math.abs(state.panX+21)<1e-6);
  assert.ok(style.transform);
  releaseWheelPreview(canvas,state);
  step();handlers.pointerdown();h.advance(200);
  assert.equal(writes,2);
  releaseWheelPreview(canvas,state);
  assert.equal(style.transform,undefined);
  step();store.setState({activeSceneId:'another'});h.advance(200);
  assert.equal(writes,3);
  computed='matrix(1,0,0,1,2,3)';
  assert.equal(step(),false);
  computed='none';
  center='0px 0px';
  assert.equal(step(),false);
  center='400px 300px';
  h.sandbox.__celsketchDrawing=true;
  assert.equal(step(),false);
  h.sandbox.__celsketchDrawing=false;
  const before=state.zoom;
  session.step({clientX:500,clientY:300},1/1.1);
  let prevented=0;
  const wheel={clientX:500,clientY:300,deltaY:1,preventDefault(){prevented++}};
  handlers.wheel({...wheel,target:{}});
  handlers.wheel({...wheel,target:panel});
  assert.equal(prevented,1);
  assert.equal(writes,3);
  handlers.pointermove({target:panel,buttons:0});
  assert.equal(writes,3);
  h.advance(200);
  assert.equal(writes,4);
  releaseWheelPreview(canvas,state);
  assert.ok(Math.abs(state.zoom-before/1.21)<1e-9);
  step();
  style.transform='rotate(5deg)';
  session.dispose();
  h.advance(200);
  assert.equal(style.transform,'rotate(5deg)');
  assert.equal(writes,4);
  assert.equal(Object.keys(handlers).length,0);
});

test('late zoom results never overwrite the next wheel gesture or pen-down',()=>{
  const h=harness(), handlers={}, pending=[];
  h.sandbox.addEventListener=(k,fn)=>handlers[k]=fn;
  h.sandbox.removeEventListener=k=>delete handlers[k];
  h.sandbox.getComputedStyle=()=>({transform:'none',transformOrigin:'400px 300px'});
  const state={zoom:.1,panX:0,panY:0,canvasWidth:7335,canvasHeight:2606,symmetryMode:'none'};
  const writes=[];
  const store={getState:()=>state,subscribe:()=>()=>{},setState:v=>writes.push(v)};
  const {wheelPreview,releaseWheelPreview}=h.load('../src/components/stage/wheelPreview.ts',{
    '../../store/useHarmonyStore':{useHarmonyStore:store}});
  const panel={addEventListener(){},removeEventListener(){},
    getBoundingClientRect:()=>({left:0,top:0,width:800,height:600})};
  const style={removeProperty(k){delete style[k]}};
  const canvas={style,offsetWidth:800,offsetHeight:600};
  const view=wheelPreview(canvas,panel,
    (target,finish,current)=>pending.push({target,finish,current}));
  const step=()=>{view.step({clientX:500,clientY:300},1.1);h.advance(70)};
  const cursor={clientX:617.25,clientY:109.75};
  Object.assign(state,{zoom:.137,panX:13.123,panY:-.456});
  for (const sign of [1,-1]) {
    for (let i=0;i<20;i++) view.step(cursor,1.1 ** sign);
    for (let i=0;i<20;i++) view.step(cursor,1.1 ** -sign);
    h.advance(70);
    assert.equal(pending.length,0);
    assert.equal(writes.length,0);
    assert.equal(style.transform,undefined);
  }
  view.step(cursor,1.1);
  view.step({...cursor,clientX:cursor.clientX+11},1/1.1);
  handlers.pointerdown();
  assert.ok(Math.abs(writes.pop().panX-state.panX-1)<1e-12);
  releaseWheelPreview(canvas);
  state.zoom=7.9;
  view.step(cursor,1.1);
  view.step(cursor,1/1.1);
  handlers.pointerdown();
  assert.equal(writes.pop().zoom,8/1.1);
  releaseWheelPreview(canvas);
  state.zoom=.137;
  step();step();
  assert.equal(pending[0].current(),false);
  pending[0].finish();
  assert.equal(writes.length,0);
  assert.ok(pending[1].current());
  handlers.pointerdown();
  assert.equal(pending[1].current(),false);
  pending[1].finish();
  assert.deepEqual(writes,[pending[1].target]);
  releaseWheelPreview(canvas,pending[1].target);
  assert.equal(style.transform,undefined);
  view.dispose();
});

test('1920 square with 14 layers coalesces six wheel events without preparing an unused viewport',()=>{
  const h=harness();
  h.sandbox.addEventListener=h.sandbox.removeEventListener=()=>{};
  h.sandbox.getComputedStyle=()=>({transform:'none',transformOrigin:'400px 300px'});
  const state={zoom:.3832,panX:0,panY:0,canvasWidth:1920,canvasHeight:1920,
    symmetryMode:'none',layers:Array(14)};
  let writes=0;
  const store={getState:()=>state,subscribe(){return ()=>{}},setState(p){writes++;Object.assign(state,p)}};
  const {wheelPreview,releaseWheelPreview}=h.load('../src/components/stage/wheelPreview.ts',{
    '../../store/useHarmonyStore':{useHarmonyStore:store}});
  const style={removeProperty(k){delete style[k]}};
  const panel={...h.sandbox,getBoundingClientRect:()=>({left:0,top:0,width:800,height:600})};
  const canvas={style,offsetWidth:800,offsetHeight:600};
  const session=wheelPreview(canvas,panel,()=>assert.fail('unused preparation'));
  for(let i=0;i<6;i++){
    assert.equal(session.step({clientX:400,clientY:300},1/1.1),true);
    h.advance(65);
  }
  assert.equal(writes,0);
  h.advance(110);
  assert.equal(writes,1);
  assert.ok(Math.abs(state.zoom-.3832/1.1**6)<1e-9);
  assert.ok(style.transform, 'old pixels remain projected after commit');
  releaseWheelPreview(canvas,{...state,zoom:.3832});
  assert.ok(style.transform,'stale frame must not reset preview');
  releaseWheelPreview(canvas,state);
  assert.equal(style.transform,undefined);
  session.dispose();
});
