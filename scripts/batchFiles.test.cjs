const {test}=require('node:test');
const assert=require('node:assert/strict');
const {mkdtemp,readFile,rm,readdir}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {writeBatch}=require('../dist-electron/batchFiles.js');
const file=name=>({name,bytes:Buffer.from(name)});
test('batch saves separate files, rejects collisions before writing and blocks traversal',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'cs-batch-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const batch=await writeBatch(dir,['Sol','Lua'].map(file));
 assert.equal(batch.paths.length,2);
 for(const names of [['Outro','lua'],['../bad'],['A','a'],['CON'],['A/B']]){
   const result=await writeBatch(dir,names.map(file));
   assert.ok(result.error);
   assert.equal(result.paths.length,0);
 }
 assert.equal(await readFile(batch.paths[1],'utf8'),'Lua');
 assert.equal((await readdir(dir)).length,2);
});
