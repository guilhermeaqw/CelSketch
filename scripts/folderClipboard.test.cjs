const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const path = require('node:path');

test('folder clipboard keeps the subtree at copy time and remaps references on every paste',async()=>{
  const code = require('esbuild').buildSync({
    stdin:{resolveDir:path.resolve(__dirname,'..'),contents:`
      export {useHarmonyStore as store} from './src/store/useHarmonyStore';
      export * from './src/components/editorClipboard';
    `}, bundle:true, write:false, format:'iife', globalName:'editor',
    define:{'process.env.NODE_ENV':'"production"'}
  }).outputFiles[0].text;
  const sandbox = {Image:class {},crypto:require('node:crypto'),console,
    localStorage:{getItem:()=>null,setItem(){}},
    window:{addEventListener(){},removeEventListener(){},setTimeout(){},clearTimeout(){}}};
  vm.runInNewContext(code,sandbox);
  const {store,copyLayer,pasteLayer,watchCopies}=sandbox.editor;
  const state=store.getState;
  state().createNewScene('Clipboard',640,480,24);
  const stop=watchCopies();
  const row=(id,parentId,type='folder')=>({id,parentId,name:id,type,visible:true,frames:{}});
  const stroke={id:'s',tool:'brush',points:[{x:1,y:4}]};
  const layers=[row('outer'),{...row('group','outer'),collapsed:true},row('sub','group'),
    {...row('ink','sub','drawing'),frames:{1:[stroke],3:[stroke]},maskLayerId:'mask',clippingMask:true},
    {...row('mask','sub','drawing'),visible:false},row('outside',null,'drawing')];
  store.setState({layers,activeLayerId:'group',selectedLayerIds:['group']});
  copyLayer();
  store.setState({layers:layers.map(l=>l.id==='ink'?{...l,name:'Changed'}:l)});
  await pasteLayer();
  const [group,sub,ink,mask]=state().layers.slice(1,5);
  assert.equal(state().layers.length,10);
  assert.equal(state().activeLayerId,group.id);
  assert.equal(group.parentId,'outer');
  assert.equal(sub.parentId,group.id);
  assert.equal(ink.parentId,sub.id);
  assert.equal(ink.name,'ink');
  assert.equal(ink.clippingMask,true);
  assert.equal(ink.maskLayerId,mask.id);
  assert.equal(mask.visible,false);
  assert.notEqual(ink.frames[3][0].id,'s');
  assert.equal(state().layers[7].maskLayerId,'mask');
  state().undo();
  assert.equal(state().layers.length,6);
  state().redo();
  assert.equal(state().layers.length,10);
  await pasteLayer();
  assert.equal(new Set(state().layers.map(l=>l.id)).size,14);
  state().duplicateLayer('group');
  assert.equal(state().layers.length,18);
  state().setActiveLayer('outside');
  copyLayer();
  await pasteLayer();
  assert.equal(state().layers.length,19);
  stop();
});
