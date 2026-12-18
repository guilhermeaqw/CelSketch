const {test}=require('node:test');
const assert=require('node:assert/strict');
const code=require('esbuild').buildSync({entryPoints:['src/tiles/paintStats.ts'],bundle:true,write:false,format:'cjs'}).outputFiles[0].text;
const mod={exports:{}};
new Function('module',code)(mod);
const {startPaint,finishPaint,markClip,liveTiles:t}=mod.exports;
test('Count distinct screen tiles, reset per stroke and separate full frames',()=>{
  const canvas={width:321,height:128};
  function frame(id,x){
    startPaint();
    if(x!==undefined)markClip(new Map([[1,{left:x,right:x+2}]]),2);
    finishPaint(canvas,id,'scene');
  }
  frame('A');
  frame('A',0);
  frame('A',1);
  frame('A',1);
  assert.deepEqual([t.count,t.total,t.unique,t.frames,t.full],[2,12,3,4,1]);
  frame('A');
  assert.deepEqual([t.count,t.unique,t.frames,t.full],[0,3,5,2]);
  frame('B',4);
  assert.deepEqual([t.unique,t.frames,t.full],[2,1,0]);
});
