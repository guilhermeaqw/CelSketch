const test=require('node:test');
const assert=require('node:assert/strict');
const {navigatorBackdrop}=require('../src/utils/navigatorBackdrop.ts');

function fixture(t){
  const old=global.document;
  t.after(()=>{global.document=old;});
  const buffer={drawImage(){}, isContextLost:()=>false};
  const canvas={getContext:()=>buffer,addEventListener:(_,fn)=>{canvas.lose=fn;}};
  buffer.canvas=canvas;
  global.document={createElement:()=>canvas};
  const output={canvas:{width:1024,height:576},save(){},restore(){},drawImage(src){assert.equal(src,canvas);}};
  const layer=id=>({id,type:'drawing',frames:{1:[{tool:'brush'}]}});
  const layers=['paper','mask','ink','paint'].map(layer);
  layers[2].maskLayerId='mask';
  const share=(i,frame=1,paper=null)=>navigatorBackdrop(output,layers,i,frame,.15,paper,'paint');
  return {layers,canvas,share,output};
}

test('a fresh top stroke shares only the fully composed lower layers',t=>{
  const {layers,canvas,share}=fixture(t);
  assert.equal(share(0),0);
  assert.equal(share(3),0);
  layers[3]={...layers[3],frames:{1:[{tool:'eraser'}]}};
  assert.equal(share(0),3);
  assert.equal(share(0,2),0);
  assert.equal(share(0,1,'#fff'),0);
  layers[1]={...layers[1],opacity:.3};
  assert.equal(share(0),0);
  share(3);
  assert.equal(share(0),3);
  canvas.lose();
  assert.equal(share(0),0);
});

test('dependent masks, decoding assets, solo and clipping never reuse the backdrop',t=>{
  const {layers,share}=fixture(t);
  layers[2].maskLayerId='paint';
  share(3);
  assert.equal(share(0),0);
  layers[2]={...layers[2],maskLayerId:'mask',frames:{1:[{tool:'image'}]}};
  share(3);
  assert.equal(share(0),0);
  layers[2]={...layers[2],frames:{1:[{tool:'brush'}]}};
  share(3);
  assert.equal(share(0),3);
  layers[3]={...layers[3],solo:true};
  assert.equal(share(0),0);
  layers[3]={...layers[3],solo:false,clippingMask:true};
  assert.equal(share(0),0);
});
