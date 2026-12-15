const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'), path=require('node:path'), os=require('node:os');
const {consumeResume}=require('../electron/updateResume.ts');

test('resume only the saved project on the first matching launch',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cs-resume-'));
  const marker=path.join(dir,'resume.json'),file=path.join(dir,'Ação 01.celsketch');
  t.after(()=>{for(const f of [file,marker])fs.rmSync(f,{force:true});fs.rmdirSync(dir)});
  const write=(props={})=>fs.writeFileSync(marker,JSON.stringify({file,version:'2.0.0',created:Date.now(),...props}));
  fs.writeFileSync(file,'saved');
  write();
  assert.equal(consumeResume(marker,'2.0.0',null),file);
  assert.equal(consumeResume(marker,'2.0.0',null),null);
  write();
  assert.equal(consumeResume(marker,'2.0.0','other.celsketch'),'other.celsketch');
  assert.equal(consumeResume(marker,'2.0.0',null),null);
  write();
  assert.equal(consumeResume(marker,'1.0.0',null),null);
  assert.equal(consumeResume(marker,'2.0.0',null),null);
  for(const props of [{created:0},{file:'relative.celsketch'},{file:__filename},{file:path.join(dir,'missing.celsketch')}]){
    write(props);
    assert.equal(consumeResume(marker,'2.0.0',null),null);
  }
  fs.writeFileSync(marker,'{');
  assert.equal(consumeResume(marker,'2.0.0',null),null);
  assert.equal(fs.readFileSync(file,'utf8'),'saved');
});
