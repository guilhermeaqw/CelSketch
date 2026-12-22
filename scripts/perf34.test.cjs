const {test}=require('node:test');
const assert=require('node:assert/strict');
const {harness}=require('./deferredHarness.cjs');

test('interactive previews keep the next frame and cancel superseded changes',()=>{
  const h=harness();
  const {scheduleSample}=h.load('../src/components/rightpanel/sampleQueue.ts');
  const calls=[];
  const cancel=scheduleSample(false,()=>calls.push(1));
  cancel();
  scheduleSample(false,()=>calls.push(2));
  assert.deepEqual(calls,[]);
  h.flushFrames();
  assert.deepEqual(calls,[2]);
});

test('the brush shelf yields to drawing and drops stale previews',()=>{
  const h=harness();
  const {scheduleSample}=h.load('../src/components/rightpanel/sampleQueue.ts');
  const calls=[];
  for(let i=0;i<6;i++)scheduleSample(true,()=>{calls.push(i);h.advance(2)});
  const cancel=scheduleSample(true,()=>assert.fail('cancelled sample'));
  h.sandbox.__celsketchDrawing=true;
  h.flushFrames();
  assert.equal(h.frames.size,0);
  cancel();
  h.sandbox.__celsketchDrawing=false;
  h.advance(100);
  h.flushFrames();
  assert.deepEqual(calls,[0,1]);
  h.flushFrames();h.flushFrames();
  assert.deepEqual(calls,[0,1,2,3,4,5]);
  assert.equal(h.frames.size,0);
});

test('outline reuse requires a matching, unchanged static source and frees both surfaces',()=>{
  const h=harness();
  let copies=0;
  const buffers=[];
  h.sandbox.document={createElement(){
    const ctx={drawImage(){copies++},fillRect(){},clearRect(){}};
    const canvas={addEventListener(){},getContext:()=>ctx};
    ctx.canvas=canvas;
    buffers.push(canvas);
    return canvas;
  }};
  const {outlined}=h.load('../src/utils/layerOutline.ts');
  const source={width:2000,height:2000};
  const outline={enabled:true,width:4,blur:2,color:'#000000'};
  const key={strokes:[],effects:{outline},tick:0};
  const out=outlined(source,outline,1,key);
  const first=copies;
  assert.ok(first>0);
  for(let i=0;i<60;i++)assert.equal(outlined(source,outline,1,{...key}),out);
  assert.equal(copies,first);
  outlined(source,outline,1,{...key,tick:1});
  outlined(source,outline,1,{...key,strokes:[]});
  outlined(source,outline,1);
  assert.equal(copies,first*4);
  h.advance(1600);
  assert.deepEqual(buffers.map(b=>b.width),[0,0]);
});
