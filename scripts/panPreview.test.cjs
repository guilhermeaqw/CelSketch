const {test} = require('node:test');
const assert = require('node:assert/strict');
const {fullPage,rememberPage,shiftPage} = require('../src/components/stage/panPreview.ts');
const rect = {width:1500,height:900};
const view = {symmetryMode:'none',panX:0,panY:0,canvasWidth:2184,canvasHeight:1920,zoom:.4215};

test('pan keeps subpixel phase when the page fits but its edge has left the window',()=>{
  const clipped={...view,panY:-83.2};
  const origin=fullPage(clipped,rect,1.25);
  assert.ok(Math.abs(origin.panY)<1);
  assert.equal((origin.panY-clipped.panY)*1.25,104);
  for(const change of [{zoom:1},{rotation:45},{infiniteCanvas:true},{symmetryMode:'cross'},
      {showCameraFrame:true},{blurPreview:{}}]) assert.equal(fullPage({...view,...change},rect,1),undefined);
});

test('reversing pan never samples the shifted result, and edits discard the copy',()=>{
  const copies=[], offsets=[];
  const canvas={...rect};
  const ctx={canvas,save(){},restore(){},resetTransform(){},fillRect(){},drawImage(_,x,y){offsets.push([x,y]);}};
  const copy={getContext:()=>({drawImage(c){copies.push(c);}}),addEventListener(){}};
  const old=global.document;
  global.document={createElement:()=>copy};
  try {
    const key={};
    rememberPage(canvas,key,view,rect,1);
    for(const x of [40,-100,0])assert.ok(shiftPage(ctx,key,{...view,panX:x},rect,1,x!==0,true));
    assert.deepEqual(copies,[canvas]);
    assert.deepEqual(offsets,[[40,0],[-100,0],[0,0]]);
    assert.equal(shiftPage(ctx,{},view,rect,1,true,true),false);
    assert.equal(copy.width,0);
    assert.equal(shiftPage(ctx,key,view,rect,1,true,true),false);
  } finally { global.document=old; }
});

test('visibility reuse is limited to the same eye with identical ink and view',()=>{
  const {reuseVisibility,visibilityChange}=require('../src/components/stage/visibilityPreview.ts');
  const layers=Array.from({length:12},(_,i)=>({visible:true,id:i,frames:{}}));
  const hide=layers.map((l,i)=>i===2?{...l,visible:false}:l);
  assert.equal(visibilityChange(layers,hide),2);
  assert.equal(visibilityChange(layers,hide.map((l,i)=>i===2?{...l,frames:{}}:l)),-1);
  const old=global.document;
  const calls=[];
  global.document={createElement:()=>({getContext:()=>({drawImage(){}}),addEventListener(){}})};
  try{
    const ctx={canvas:rect,save(){},restore(){},resetTransform(){},drawImage(c){calls.push(c)}};
    const key={};
    const paint=(stack,k=key)=>reuseVisibility(ctx,k,{...view,layers:stack},rect,1,true);
    assert.equal(paint(layers),false);
    assert.equal(paint(hide),false);
    assert.equal(paint(layers),true);
    assert.equal(paint(hide),true);
    assert.equal(paint(layers,{}),false);
    assert.equal(calls.length,2);
    assert.ok(calls.every(c=>!c.width));
  }finally{global.document=old}
});

test('Navigator reuses the matching miniature after a visibility round trip only',()=>{
  const {reuseVisibility}=require('../src/components/stage/visibilityPreview.ts');
  const {navigatorVisibility}=require('../src/components/canvas/navigatorVisibility.ts');
  const projection=navigatorVisibility(), key={};
  const layers=Array.from({length:12},(_,i)=>({visible:true,id:i,frames:{}}));
  const old=global.document;
  global.document={createElement:()=>({getContext:()=>({drawImage(){}}),addEventListener(){}})};
  try{
    const ctx={canvas:{...rect},save(){},restore(){},resetTransform(){},drawImage(){}};
    const scene={...view,currentFrame:1,layers};
    const toggle=visible=>({...scene,layers:layers.map((l,i)=>i===2?{...l,visible}:l)});
    const paint=s=>reuseVisibility(ctx,key,s,rect,1,true);
    paint(scene);
    const initial=projection(scene,120,130,{});
    const off=toggle(false);
    paint(off);
    const hidden=projection(off,120,130,{});
    const on=toggle(true);
    assert.equal(projection(on,120,130),undefined);
    assert.equal(paint(on),true);
    assert.equal(projection(on,120,130),initial);
    assert.notEqual(initial,hidden);
    assert.equal(projection(on,150,130),undefined);
    assert.equal(projection({...on,currentFrame:2},120,130),undefined);
    assert.equal(projection({...on,performanceMode:'eco'},120,130),undefined);
    const edit=toggle(true);
    edit.layers[2].frames={};
    assert.equal(paint(edit),false);
    assert.equal(projection(edit,120,130),undefined);
  }finally{global.document=old}
});
