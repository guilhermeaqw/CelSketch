const {test}=require('node:test');
const assert=require('node:assert/strict');
const {diagnosticLine,sessionPeaks}=require('../electron/diagnosticLines.ts');
const {traceNavigator}=require('../src/components/canvas/navigatorTrace.ts');
const {saveTrace}=require('../src/utils/saveTrace.ts');
const {observeRendererDiagnostics}=require('../src/utils/rendererDiagnostics.ts');
const {noteViewChange}=require('../src/utils/viewTrace.ts');
const trace=require('../src/components/stage/strokeTrace.ts');

function setup(t){
  let now=10,id=0;
  const packets=[],frames=new Map(),timers=new Map(),handlers={};
  const put=(key,value)=>{
    const descriptor=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{value,configurable:true,writable:true});
    t.after(()=>descriptor?Object.defineProperty(globalThis,key,descriptor):delete globalThis[key]);
  };
  put('performance',{now:()=>now});
  put('document',{hidden:false,hasFocus:()=>true});
  put('window',{harmonyAPI:{logDiagnostic:(key,arr)=>{
    assert.ok(diagnosticLine(key,arr),key);packets.push([key,arr]);
  }},addEventListener:(name,fn)=>handlers[name]=fn,removeEventListener:name=>delete handlers[name],
    setTimeout:fn=>{timers.set(++id,fn);return id},clearTimeout:k=>timers.delete(k)});
  put('requestAnimationFrame',fn=>{frames.set(++id,fn);return id;});
  put('cancelAnimationFrame',k=>frames.delete(k));
  return {handlers,packets,frames,timers,put,step:n=>now+=n,frame(n){
    now+=n;
    for(const [k,fn] of [...frames]){frames.delete(k);fn(now);}
  }};
}

test('long stroke logs bounded progress and separates the release frame',t=>{
  const c=setup(t);
  const canvas={isConnected:true},draft={current:null},e={currentTarget:canvas,pointerType:'pen',timeStamp:5};
  trace.startTrace(e,()=>draft.current={points:[{}],tool:'eraser',preset:'sai_pen'},draft);
  trace.moveTrace(e,()=>c.step(1),true);
  for(let i=0;i<2000;i++)c.frame(i===1100?5903:10);
  c.step(2);
  trace.finishTrace(canvas,'end',2,2500);
  c.frame(16);
  const [kind,v]=c.packets.at(-1);
  assert.equal(kind,'stroke');
  assert.deepEqual(v.slice(1,7),[2500,2000,11,10,1,1]);
  assert.deepEqual(v.slice(8,11),[11,5,18]);
  assert.ok(c.packets.length<=6);
  assert.equal(c.frames.size+c.timers.size,0);
  assert.ok(diagnosticLine(kind,v).message.includes('2500 pontos'));
});

test('navigator separates time spent yielding, painting and waiting for the pen',t=>{
  const c=setup(t);
  function* job(){c.step(13);yield;c.step(85);}
  const log=traceNavigator(job(),{width:264,height:149},0);
  log.done();c.step(10);log.pause();c.step(3000);log.done();
  const [name,values]=c.packets.at(-1);
  assert.equal(name,'navigator');
  assert.deepEqual(values.slice(1),[3108,98,85,2,264,149,3000,0]);
  assert.equal(c.packets[0][1][0],values[0]);
});

test('autosave reports worker fallback, write failure and no file data',async t=>{
  const c=setup(t),s=saveTrace(true);
  s.begin(true);s.fallback();c.step(354);s.ready(1024);
  await assert.rejects(s.write(async()=>{c.step(10);throw Error('private')}));
  s.finish();
  const [name,v]=c.packets.at(-1);
  assert.deepEqual(v.slice(1),[1,354,10,1024,0,2]);
  assert.ok(diagnosticLine(name,v).error);
  window.harmonyAPI.logDiagnostic=()=>{throw Error('bridge closed')};
  assert.doesNotThrow(()=>s.finish());
});

test('zoom burst includes a stall after the final input and stops scheduling frames',t=>{
  const c=setup(t);
  noteViewChange(.5,.55);c.frame(16);
  noteViewChange(.55,.6);c.frame(16);c.frame(387);c.frame(110);
  assert.deepEqual(c.packets,[['view',[1,.5,.6,2,16,387]]]);
  assert.equal(c.frames.size,0);
});

test('switching windows ends the view sample before the renderer is throttled',t=>{
  const c=setup(t);
  noteViewChange(.5,.55);c.frame(16);
  c.handlers.blur();c.frame(3277);
  assert.equal(c.frames.size,0);
  noteViewChange(.55,.6);for(let i=0;i<32;i++)c.frame(16);
  assert.deepEqual(c.packets,[['view',[1,.55,.6,1,0,16]]]);
});

test('frame and exception logs exclude URLs, message text and stacks',t=>{
  const c=setup(t);
  let on;
  c.put('PerformanceObserver',class {
    static supportedEntryTypes=['long-animation-frame'];
    constructor(fn){on=fn}
    observe(){}
  });
  observeRendererDiagnostics();
  c.handlers.error({error:TypeError('private'),filename:'file:///private',lineno:32,colno:5});
  const list={getEntries:()=>[{duration:640,startTime:20,renderStart:600,blockingDuration:80,
    scripts:[{duration:12,sourceURL:'private'}]}]};
  on(list);on(list);
  assert.equal(c.packets.length,2);
  assert.equal(JSON.stringify(c.packets).includes('private'),false);
  assert.deepEqual(c.packets[1][1],[640,80,12,60,1,0]);
});

test('numeric packets are validated before formatting and session highlights keep peaks',()=>{
  for(const bad of [[2],['private',0],[NaN,1],[1,Infinity],[1,-4],Array(2)]){
    assert.equal(diagnosticLine('begin',bad),undefined);
  }
  assert.equal(diagnosticLine('unknown',[1,0]),undefined);
  const scene=diagnosticLine('sample',[7680,4320,0,.14,1,13,2,1,70,0,6,5903,0,2,18,4,12,1,5,1,0,0,0,1,0,5,1]);
  assert.match(scene.message,/7680 × 4320.*14%.*13 camadas/);
  assert.ok(scene.slow);
  const peaks=sessionPeaks();
  peaks.add('Traço',5903,'peak');peaks.add('Traço',17,'last');
  assert.deepEqual(peaks.lines(),['Traço · 5903,0 ms\r\n    peak']);
});

test('step trail and opt-in gesture samples stay bounded and exclude project text', t=>{
  const {packets}=setup(t);
  const {traceChange,gestureSamples,sampleGestures}=require('../src/utils/actionTrace.ts');
  const state={activeTool:'brush',activeLayerId:'a',layers:[{id:'a',name:'secret'}],selectedLayerIds:['a'],
    zoom:.6789,currentFrame:1,canvasWidth:2184,canvasHeight:1920,redoStack:[],undoStack:[]};
  traceChange(state,{...state,activeLayerId:'b'});
  const line=diagnosticLine(...packets[0]).message;
  assert.match(line,/Selecionar.*Pincel.*camada 1.*2184 × 1920/);
  assert.ok(!line.includes('secret'));
  assert.equal(gestureSamples(1,0,null),undefined);
  sampleGestures(true);
  t.after(()=>sampleGestures(false));
  const path=gestureSamples(3,0,{getBoundingClientRect:()=>({left:20,top:40,width:100,height:200})});
  for(let i=0;i<1000;i++)path.point(70,90,.7,i);
  path.flush();
  assert.equal(packets.length,3);
  assert.deepEqual(packets[1][1].slice(0,5),[3,0,500,250,700]);
  assert.equal(diagnosticLine('path',[3,0,500,250,1001]),undefined);
  assert.equal(diagnosticLine('path',Array(45).fill(1)),undefined);
});
