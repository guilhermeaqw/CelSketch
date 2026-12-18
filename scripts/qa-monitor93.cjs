const path=require('node:path');
const root=path.resolve(process.env.QA_APP_ROOT || '.');
async function exercise(){
  const sleep=ms=>new Promise(r=>setTimeout(r,ms));
  async function wait(selector){
    for(let i=0;i<300;i++){
      const node=document.querySelector(selector);
      if(node)return node;
      await sleep(50);
    }
    throw Error(selector);
  }
  await wait('.layer-entry');
  const toggle=(repeat=false)=>document.body.dispatchEvent(new KeyboardEvent('keydown',{
    key:'F9',code:'F9',bubbles:true,cancelable:true,repeat
  }));
  toggle();
  const rows=[];
  const button=await wait('.editor-benchmark button');
  toggle(true);
  await sleep(80);
  if(!button.isConnected) throw Error('F9 repeat closed monitor');
  button.click();
  await wait('.editor-benchmark progress');
  button.click();
  await sleep(100);
  if(document.querySelector('.editor-benchmark progress'))throw Error('Cancel failed');
  for(let i=0;i<2;i++){
    button.click();
    await wait('.editor-benchmark progress');
    const table=await wait('.editor-benchmark table,.editor-benchmark [role=alert]');
    if(table.querySelectorAll('tbody tr').length!==3)throw Error(table.textContent);
    rows.push(table.innerText);
  }
  button.click();
  toggle();
  await sleep(200);
  if(document.querySelector('.editor-benchmark'))throw Error('Close failed');
  return rows;
}
const qa=require('./qa-graphics83.cjs');
if(process.versions.electron)qa.electronMain(async(_,win)=>{
  require('electron').ipcMain.handle('monitor:sample',()=>({}));
  await win.loadFile(path.join(root,'dist/index.html'));
  win.show();
  console.log('Benchmark',await win.webContents.executeJavaScript('('+exercise.toString()+')()'));
});
else qa.launch(__filename).catch(error=>{console.error(error);process.exitCode=1});
