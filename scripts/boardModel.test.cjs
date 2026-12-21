const test=require('node:test');
const assert=require('node:assert/strict');
const {organize}=require('../src/components/boardModel.ts');
const folders=new Map([['root',{}],['child',{parentId:'root'}]]);
const a={id:'a',folder:'root',lists:[{tasks:[{done:true}]}]};
const b={id:'b',folder:'root',project:'foo',lists:[{tasks:[{done:true},{done:false}]},{tasks:[{done:true}]}]};
test('boards aggregate tasks once across projects and nested folders',()=>{
  const {groups,progress}=organize([a,b,b],folders,{foo:'child'});
  assert.deepEqual(groups.get('child'),[b]);
  assert.deepEqual(progress.get('root'),{done:3,total:4});
  assert.deepEqual(progress.get('child'),{done:2,total:3});
});
test('boards follow project moves and remain accessible without a folder',()=>{
  const empty={id:'c',lists:[],folder:'missing'};
  const {groups,progress}=organize([b,empty],folders,{foo:'root'});
  assert.deepEqual(groups.get(''),[empty]);
  assert.equal(progress.size,1);
  assert.deepEqual(progress.get('root'),{done:2,total:3});
  assert.equal(organize([empty],folders,{}).progress.size,0);
});
