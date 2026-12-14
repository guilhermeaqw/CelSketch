const {test}=require('node:test');
const assert=require('node:assert/strict');
const {planLayerMove,layerDestination}=require('../src/store/layerMove.ts');
const row=(id,parentId=null)=>({id,parentId,type:'drawing'});
const layers=[row('a'),{id:'f',type:'folder'},row('x','f'),row('y','f'),row('b'),row('c')];
const move=(ids,id,edge)=>planLayerMove(layers,ids,{id,edge});
const order=result=>result.layers.map(l=>l.id).join('');
test('pointer selects the side regardless of movement direction',()=>{
  assert.equal(order(move(['a'],'b','before')),'fxyabc');
  assert.equal(order(move(['a'],'b','after')),'fxybac');
  assert.equal(order(move(['c'],'a','before')),'cafxyb');
  assert.equal(move(['c'],'b','after'),null);
});
test('drop on folder top, center or bottom',()=>{
  assert.deepEqual([.1,.5,.9].map(y=>layerDestination(layers,'f',y,false).edge),['before','inside','after']);
  assert.equal(order(move(['c'],'f','after')),'afxycb');
  const result=move(['c'],'f','inside');
  assert.equal(order(result),'afcxyb');
  assert.equal(result.layers[2].parentId,'f');
});
test('children leave a folder via its gutter',()=>{
  const dest=layerDestination(layers,'y',.4,true);
  const result=planLayerMove(layers,['x'],dest);
  assert.equal(order(result),'afyxbc');
  assert.equal(result.layers[3].parentId,null);
  assert.equal(result.marker.id,'y');
});
test('folder moves as a block and cannot nest inside its children',()=>{
  assert.equal(order(move(['f','x'],'c','after')),'abcfxy');
  assert.equal(move(['f'],'x','after'),null);
  assert.equal(move(['f'],'f','inside'),null);
});
test('multi-selection preserves order and previous objects',()=>{
  const result=move(['c','a'],'x','after');
  assert.equal(order(result),'fxacyb');
  assert.equal(result.layers[2].parentId,'f');
  assert.equal(result.layers[3].parentId,'f');
  assert.equal(layers[0].parentId,null);
});
test('closed folder accepts a drop and opens without mutating history',()=>{
  const closed=layers.map(l=>l.id==='f'?{...l,collapsed:true}:l);
  const result=planLayerMove(closed,['a'],{id:'f',edge:'inside'});
  assert.equal(result.layers[0].collapsed,false);
  assert.equal(closed[1].collapsed,true);
});
