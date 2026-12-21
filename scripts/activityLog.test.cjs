const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{EventEmitter}=require('node:events')
const assert=require('node:assert/strict'),{test}=require('node:test')
test('activity logs distinguish windows, rotate and only reveal the diagnostics file',async t=>{
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'cs-logs-'))
  t.after(()=>fs.rmSync(folder,{recursive:true,force:true}))
  const file=path.join(folder,'atividade.txt')
  const app=Object.assign(new EventEmitter(),{getPath:()=>folder,getVersion:()=>'test'})
  const ipcMain=new EventEmitter()
  let open,revealed
  ipcMain.handle=(name,fn)=>{if(name==='log:open')open=fn}
  const shell={openPath:async p=>{revealed=p;return ''}}
  const code=require('esbuild').buildSync({entryPoints:['electron/activityLog.ts'],bundle:true,external:['electron'],platform:'node',write:false,format:'cjs'}).outputFiles[0].text
  const mod={exports:{}}
  new Function('module','require','setInterval',code)(mod,id=>id==='electron'?{app,ipcMain,shell}:require(id),()=>({unref(){}}))
  mod.exports.installActivityLog()
  const sender={isDestroyed:()=>false,getURL:()=>''}
  for(const mode of ['launcher','reference','editor']){
    sender.getURL=()=>'file:///secret?mode='+mode
    ipcMain.emit('log:event',{sender},'renderer:longTask',123)
  }
  ipcMain.emit('log:stroke',{sender},'start',[7,2,14,.8],'brush','pen')
  ipcMain.emit('log:stroke',{sender},'end',[7,2,30,4,5,16,850])
  ipcMain.emit('log:diagnostic',{sender},'sample',[7680,4320,0,.14,1,13,2,1,70,0,120,16,0,2,11,4,12,1,5,1,0,0,0,1,0,5,1])
  ipcMain.emit('log:diagnostic',{sender},'save',[4,1,100,30,1048576,3,1])
  ipcMain.emit('log:diagnostic',{sender},'fault',[1,'secret',0,0,0])
  fs.writeFileSync(path.join(folder,'incidentes.txt'),'[test] CelSketch test | GPU | Encerramento inesperado | crashed')
  assert.equal(await open({sender}),true)
  assert.equal(revealed,path.join(folder,'CelSketch - Registro.txt'))
  const report=fs.readFileSync(revealed,'utf8')
  assert.match(report,/Traço #7 · Pincel com caneta · 14 px · opacidade 80%/)
  assert.match(report,/30 movimentos/)
  assert.match(report,/MAIORES TEMPOS DA SESSÃO/)
  assert.match(report,/Salvamento automático #4 · recuperação/)
  assert.match(report,/7680 × 4320 · zoom 14%/)
  assert.match(report,/GPU \| Encerramento inesperado/)
  assert.match(report,/\d\d:\d\d:\d\d,\d{3}/)
  assert.ok(!report.includes('secret'))
  assert.match(report,/Avisos de lentidão +3/)
  assert.match(report,/\[LENTIDÃO\] Tarefa longa/)
  assert.ok(report.indexOf('RESUMO') < report.indexOf('HISTÓRICO'))
  const log=fs.readFileSync(file,'utf8')
  for(const area of ['Launcher','Editor','Referências'])assert.ok(log.includes(area))
  assert.match(log,/Tarefa longa . 123 ms/);
  assert.ok(!log.includes('secret'))
  fs.truncateSync(file,2097152)
  assert.equal(await open({sender}),true)
  assert.ok(fs.existsSync(path.join(folder,'atividade-anterior.txt')))
})
