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

test('middle edits reuse only the independent prefix and leave upper blending to the renderer', t=>{
  const {layers,share}=fixture(t);
  layers.push({...layers[0],id:'overlay',blendMode:'multiply'});
  share(3);
  layers[3]={...layers[3],frames:{1:[{tool:'eraser'}]}};
  layers[4]={...layers[4],opacity:.4};
  assert.equal(share(0),3);
  for(const flag of ['solo','background','adjustment']){
    layers[4]={...layers[4],[flag]:true};
    assert.equal(share(0),0);
    layers[4]={...layers[4],[flag]:false};
  }
  [layers[1],layers[2]]=[layers[2],layers[1]];
  assert.equal(share(0),0);
});

test('masks and folder ancestors above the active base prevent snapshot publication', t=>{
  const {layers,share}=fixture(t);
  layers.push({...layers[0],id:'upper'});
  layers[2]={...layers[2],maskLayerId:'upper'};
  share(3);
  assert.equal(share(0),0);
  layers[4]={id:'upper',type:'folder'};
  layers[1]={id:'mask',type:'folder',parentId:'upper'};
  layers[2]={...layers[2],maskLayerId:undefined,parentId:'mask'};
  share(3);
  assert.equal(share(0),0);
});
