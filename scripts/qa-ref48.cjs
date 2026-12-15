const {app,BrowserWindow,ipcMain}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'cel-ref48-'));
app.setPath('userData',temp);
const wait=ms=>new Promise(r=>setTimeout(r,ms));
let data=JSON.stringify({items:[90,390].map((x,i)=>({id:'note'+i,kind:'text',x,y:90,w:140,h:100,text:'Item '+i})),groups:[]});
ipcMain.handle('ref:getBoardState',()=>data);
ipcMain.handle('ref:setBoardState',(_,json)=>{data=json;return {ok:true}});
app.whenReady().then(async()=>{
  const win=new BrowserWindow({show:false,width:720,height:580,webPreferences:{backgroundThrottling:false,preload:path.resolve(__dirname,'../dist-electron/preload.js')}});
  win.showInactive();
  const wc=win.webContents,js=q=>wc.executeJavaScript(q);
  const load=async()=>{
    await win.loadFile(path.resolve(__dirname,'../dist/index.html'),{query:{mode:'reference'}});
    for(let k=0;k<60;k++){
      if(await js("!!document.querySelector('[data-ref-item]')"))return;
      await wait(50);
    }
    throw Error('Board not ready');
  };
  const mouse=(type,x,y)=>wc.sendInputEvent({type,x,y,button:'left',clickCount:1,modifiers:type==='mouseUp'?[]:['leftButtonDown']});
  const click=async(x,y)=>{mouse('mouseDown',x,y);mouse('mouseUp',x,y);await wait(70)};
  const tool=async name=>{await js("document.querySelector('[title=\""+name+"\"]').click()");await wait(80)};
  await load();
  wc.sendInputEvent({type:'mouseMove',x:5,y:130});
  await wait(350);
  const opacity=()=>js("getComputedStyle(document.querySelector('.ref-rail-scroll')).opacity");
  assert.equal(await opacity(),'1');
  wc.sendInputEvent({type:'mouseMove',x:300,y:160});
  await wait(300);
  assert.equal(await opacity(),'0');
  await js("document.querySelector('[aria-label=\"Lista de tarefas\"]').click()");
  await wait(100);
  await js("document.querySelector('.ref-checklist input').click()");
  await tool('Conectar');
  await click(120,145);await click(470,145);
  await tool('Desenhar');
  mouse('mouseDown',120,345);mouse('mouseMove',185,370);mouse('mouseUp',280,410);
  await wait(450);
  console.log(data.slice(0,600));
  const {items}=JSON.parse(data);
  assert.ok(items.find(i=>i.kind==='checklist')?.tasks[0].done);
  assert.ok(items.find(i=>i.kind==='drawing')?.ink);
  assert.deepEqual(items[0].links,['note1']);
  await load();
  assert.ok(await js("!!document.querySelector('line[marker-end]')&&document.querySelector('.ref-checklist input').checked"));
  console.log('PASS checklist, arrow, freehand and board reload');app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});
