const {test} = require('node:test');
const assert = require('node:assert/strict');
const {LiveComposition} = require('../src/components/canvas/liveComposition.ts');

function fixture(t, width=1920, height=1080) {
  const old = global.document;
  t.after(()=>{global.document=old});
  const surfaces=[];
  let peak=0;
  function track(){
    peak=Math.max(peak,surfaces.reduce((sum,c)=>sum+c.width*c.height*4,0));
  }
  function create(){
    let w=0,h=0;
    const canvas={keys:[],addEventListener(_,fn){this.restore=fn},
      get width(){return w},set width(v){w=v;this.keys=[];track()},
      get height(){return h},set height(v){h=v;this.keys=[];track()}};
    const ctx={canvas,save(){},restore(){},resetTransform(){},setTransform(){},
      getTransform(){return {a:1,d:1}},clearRect(){canvas.keys=[]},
      drawImage(other){canvas.keys.push(...other.keys)}};
    canvas.getContext=()=>ctx;
    return canvas;
  }
  const target=create().getContext();
  target.canvas.width=width;
  target.canvas.height=height;
  global.document={createElement(){const c=create();surfaces.push(c);return c}};
  const comp=new LiveComposition();
  let stack=Array.from({length:533},(_,i)=>({type:'drawing',id:String(i),visible:true,opacity:1}));
  function draw(active,epoch=1){
    let calls=0;
    target.clearRect();
    comp.draw(target,stack,String(active),true,false,[epoch],(ctx,start,end)=>{
      calls+=end-start;
      ctx.canvas.keys.push(...stack.slice(start,end));
    });
    assert.deepEqual(target.canvas.keys,stack);
    return calls;
  }
  function edit(i,props){stack=stack.map((l,j)=>j===i?{...l,...props}:l)}
  return {draw,edit,surfaces,comp,target,get peak(){return peak}};
}

test('533 layers: an edit on one side leaves the opposite band intact',t=>{
  const f=fixture(t);
  assert.equal(f.draw(500),533);
  assert.equal(f.draw(500),1);
  f.edit(520,{opacity:.5});
  assert.equal(f.draw(500),33);
  f.edit(24,{opacity:.25});
  assert.equal(f.draw(500),501);
  assert.equal(f.draw(500,2),533);
  f.surfaces[0].restore();
  assert.equal(f.draw(500,2),501);
});

test('solo, parent dependencies and masks invalidate both sides',t=>{
  const f=fixture(t);
  f.draw(500);
  f.edit(520,{solo:true});
  assert.equal(f.draw(500),533);
  f.edit(520,{solo:false});
  assert.equal(f.draw(500),533);
  f.edit(24,{parentId:'520'});
  f.draw(500);
  f.edit(520,{opacity:.2});
  assert.equal(f.draw(500),533);
  f.edit(24,{parentId:null,maskLayerId:'520'});
  f.draw(500);
  f.edit(520,{opacity:.7});
  assert.equal(f.draw(500),533);
});

test('single-slot switch never holds two full-sized surfaces',t=>{
  const f=fixture(t,4096,2560);
  f.draw(5);
  f.draw(527);
  assert.equal(f.draw(527),6);
  assert.equal(f.draw(5),533);
  assert.equal(f.draw(5),6);
  assert.equal(f.peak,4096*2560*4);
  assert.equal(f.surfaces.length,1);
  f.comp.clear();
  assert.equal(f.surfaces[0].width,0);
});

test('portrait to landscape does not allocate an intermediate square',t=>{
  const f=fixture(t,2560,4096);
  f.draw(532);
  f.target.canvas.width=4096;
  f.target.canvas.height=2560;
  f.draw(532);
  assert.equal(f.peak,4096*2560*4);
});

test('two bands shrink to one before allocation, then fall back above budget',t=>{
  const f=fixture(t,4096,2048);
  f.draw(400);
  assert.equal(f.draw(400),1);
  f.target.canvas.height=2560;
  assert.equal(f.draw(400),533);
  assert.equal(f.draw(400),133);
  assert.equal(f.peak,64*1024*1024);
  f.target.canvas.height=4200;
  assert.equal(f.draw(400),533);
  assert.ok(f.surfaces.every(c=>c.width===0 && c.height===0));
});
test('4K eco caches a single dense adjustment prefix and invalidates it on edits',t=>{
  const f=fixture(t,3840,2160);
  const layers=Array.from({length:502},(_,i)=>({type:'drawing',id:String(i),adjustment:i===501}));
  layers[30].maskLayerId='31';
  function draw(stack) {
    let calls=0;
    f.target.clearRect();
    f.comp.draw(f.target,stack,'500',true,true,[1],(ctx,start,end)=>{
      calls+=end-start;
      ctx.canvas.keys.push(...stack.slice(start,end));
    },true);
    assert.deepEqual(f.target.canvas.keys,stack);
    return calls;
  }
  assert.equal(draw(layers),502);
  assert.equal(draw(layers),2);
  const edit=layers.slice();
  edit[500]={...edit[500],opacity:.5};
  assert.equal(draw(edit),2);
  const changed=edit.slice();
  changed[31]={...changed[31],opacity:.5};
  assert.equal(draw(changed),502);
  assert.equal(f.peak,3840*2160*4);
  f.target.canvas.width=8192;
  assert.equal(draw(changed),502);
  assert.equal(draw(changed),502);
  assert.ok(f.surfaces.every(c=>!c.width));
});

test('4K eco reuses a dense upper stack when drawing below masks', t => {
  const f = fixture(t,3840,2160);
  const layers = Array.from({length:502},(_,i)=>({type:'drawing',id:String(i),adjustment:i===501}));
  layers[31].maskLayerId='30';
  function draw(stack) {
    let calls=0;
    f.target.clearRect();
    f.comp.draw(f.target,stack,'0',true,true,[1],(ctx,start,end)=>{
      calls+=end-start;
      ctx.canvas.keys.push(...stack.slice(start,end));
    },true);
    assert.deepEqual(f.target.canvas.keys,stack);
    return calls;
  }
  assert.equal(draw(layers),502);
  assert.equal(draw(layers),2);
  const edit=layers.slice();
  edit[0]={...edit[0],opacity:.5};
  assert.equal(draw(edit),2);
  const changed=edit.slice();
  changed[30]={...edit[30],opacity:.5};
  // Immutable revisions must invalidate a changed mask.
  assert.equal(draw(changed),502);
  assert.equal(f.peak,3840*2160*4);
});
