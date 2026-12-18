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
  const panel=await wait('.perf-monitor');
  toggle(true);
  await sleep(100);
  if(!panel.isConnected || panel.querySelector('progress,.editor-benchmark'))throw Error('Unexpected F9 behavior');
  await wait('.perf-monitor [role=status]');
  if(!panel.querySelector('.perf-summary')?.innerText.includes('Pausas') ||
     !panel.querySelector('.perf-scene')?.innerText.includes('camadas'))throw Error('Missing diagnostic summary');
  if(!panel.querySelector('[data-tiles]')?.textContent.includes('Tiles em cache'))throw Error('Missing tile counters');
  if(panel.querySelectorAll('output').length!==5)throw Error('Missing live metrics');
  toggle();
  await sleep(150);
  if(panel.isConnected)throw Error('F9 did not close monitor');
  return 'F9 open, repeat, metrics and close passed';

}
const qa=require('./qa-graphics83.cjs');
if(process.versions.electron)qa.electronMain(async(_,win)=>{
  require('electron').ipcMain.handle('monitor:sample',()=>({}));
  await win.loadFile(path.join(root,'dist/index.html'));
  win.show();
  console.log('Monitor',await win.webContents.executeJavaScript('('+exercise.toString()+')()'));
});
else qa.launch(__filename).catch(error=>{console.error(error);process.exitCode=1});
