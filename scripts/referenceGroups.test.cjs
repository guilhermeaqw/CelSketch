const {test}=require('node:test');
const assert=require('node:assert/strict');
const {groupFrames,usedGroups,dropTargets,groupAt}=require('../src/components/reference/groupTree.ts');
const {cloneBoard}=require('../src/components/reference/importBoard.ts');
const groups=[{id:'outer',color:'#ff0000',name:'A'},{id:'inner',parentId:'outer',color:'#444444',name:'B'}];
const items=[{id:'a',kind:'text',groupId:'inner',x:0,y:0,w:45,h:60}];

test('nested drops choose the deepest target, never descendants of the dragged frame',()=>{
  const [a,b]=groupFrames(groups,items);
  assert.ok(a.box.minY<b.box.minY);
  assert.deepEqual(a.members,items);
  assert.equal(groupAt(dropTargets(groups,items),12,15),'inner');
  assert.equal(groupAt(dropTargets(groups,items,'inner'),12,15),'outer');
  assert.equal(groupAt(dropTargets(groups,items,'outer'),12,15),undefined);
  assert.deepEqual(usedGroups(groups,items),groups);
  assert.deepEqual(usedGroups(groups,[]),[]);
});

test('merging retains ancestor colors and rewrites all nested IDs',()=>{
  const board=cloneBoard({items,groups});
  assert.equal(board.groups[1].parentId,board.groups[0].id);
  assert.notEqual(board.groups[0].id,'outer');
  assert.equal(board.groups[0].color,'#ff0000');
  assert.equal(board.items[0].groupId,board.groups[1].id);
});

test('recent boards skip current and empty files, load linked assets only on demand',async t=>{
  const fs=require('node:fs/promises'), path=require('node:path');
  const dir=await fs.mkdtemp(path.join(require('node:os').tmpdir(),'cs-refs-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  // Installed builds ship dist-electron without the development node_modules.
  const isolated=path.join(dir,'recentReferenceProjects.js');
  await fs.copyFile(require.resolve('../dist-electron/recentReferenceProjects.js'),isolated);
  const {listRecentProjects,loadRecentProject}=require(isolated);
  const {packProjectToZip}=require('../src/utils/projectCodec.ts');
  const src='data:image/png;base64,AQID';
  const bytes=await packProjectToZip({layers:[],referenceBoard:{groups,items:[{...items[0],kind:'image',src,marks:[[[12,20],[30,40]]]}]}});
  const files=['active','empty','a','b','c','d'].map(n=>path.join(dir,n+'.celsketch'));
  for(const f of files) await fs.writeFile(f,f===files[1]?'{"layers":[]}':new Uint8Array(bytes));
  const owner={executeJavaScriptInIsolatedWorld:async()=>JSON.stringify(files)};
  const entries=await listRecentProjects(owner,files[0]);
  assert.deepEqual(entries.map(e=>e.name),['a','b','c']);
  assert.equal(entries[0].cover,src);
  const more=await listRecentProjects(owner,files[0],entries[2].id);
  assert.deepEqual(more.map(e=>e.name),['d']);
  assert.deepEqual(await listRecentProjects(owner,files[0],more[0].id),[]);
  assert.equal(await loadRecentProject(owner,files[2]),null);
  const board=await loadRecentProject(owner,entries[0].id);
  assert.equal(board.items[0].src,src);
  assert.deepEqual(board.items[0].marks,[[[12,20],[30,40]]]);
  assert.equal(board.groups[1].parentId,'outer');
});
