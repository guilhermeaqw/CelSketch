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
  const {wheelPreview}=h.load('../src/components/stage/wheelPreview.ts',{
    '../../store/useHarmonyStore':{useHarmonyStore:store}});
  const style={removeProperty(k){delete style[k]}};
  const session=wheelPreview({style},{getBoundingClientRect:()=>({left:0,top:0,width:800,height:600})});
  const step=()=>session.step({clientX:500,clientY:300},1.1);
  step();h.advance(80);step();h.advance(80);
  assert.equal(writes,0);
  assert.ok(style.transform);
  h.advance(60);
  assert.equal(writes,1);
  assert.ok(Math.abs(state.panX+21)<1e-6);
  step();handlers.pointerdown();h.advance(200);
  assert.equal(writes,2);
  assert.equal(style.transform,undefined);
  step();store.setState({activeSceneId:'another'});h.advance(200);
  assert.equal(writes,3);
  session.dispose();
  assert.equal(Object.keys(handlers).length,0);
});
