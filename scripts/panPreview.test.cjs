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
