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
  document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'5',code:'Digit5',bubbles:true,cancelable:true}));
  await sleep(100);
  const toggle=(repeat=false)=>document.body.dispatchEvent(new KeyboardEvent('keydown',{
    key:'F9',code:'F9',bubbles:true,cancelable:true,repeat
  }));
  toggle();
  const panel=await wait('.perf-monitor');
  toggle(true);
  await sleep(100);
  if(!panel.isConnected || panel.querySelector('progress,.editor-benchmark'))throw Error('Unexpected F9 behavior');
  panel.querySelector('button[aria-expanded]')?.click();
  await wait('.perf-monitor [role=status]');
  if(!panel.querySelector('.perf-summary')?.innerText.includes('Pausas') ||
     !panel.querySelector('.perf-scene')?.innerText.includes('camadas'))throw Error('Missing diagnostic summary');
  if(panel.querySelector('[data-tiles]'))throw Error('Technical counters should start collapsed');
  panel.querySelector('.perf-tools button[aria-expanded]').click();
  await wait('.perf-monitor [data-tiles]');
  if(!panel.querySelector('[data-tiles]')?.textContent.includes('Tiles em cache'))throw Error('Missing tile counters');
  const canvas=await wait('[data-drawing-canvas]');
  const box=canvas.getBoundingClientRect();
  const send=(type,i)=>canvas.dispatchEvent(new PointerEvent(type,{
    pointerId:91,isPrimary:true,pointerType:'pen',bubbles:true,cancelable:true,
    clientX:box.left+box.width*(.37+.36*i/60),clientY:box.top+box.height*.55,
    button:type==='pointermove'?-1:0,buttons:type==='pointerup'?0:1,pressure:.8
  }));
  send('pointerdown',0);
  await sleep(120);
  for(let i=1;i<=60;i++){send('pointermove',i);await sleep(15);}
  await sleep(220);
  const read=selector=>Number(panel.querySelector(selector)?.textContent);
  const tiles=read('[data-live-tiles]'),unique=read('[data-unique-tiles]'),frames=read('[data-stroke-frames]');
  send('pointerup',60);
  window.tileSample={tiles,unique,frames};
  if(!(tiles>1 && unique>=tiles && frames>1))throw Error('Missing live stroke coverage '+panel.innerText);
  if(panel.querySelectorAll('output').length!==5)throw Error('Missing live metrics');
  toggle();
  await sleep(150);
  if(panel.isConnected)throw Error('F9 did not close monitor');
  return window.tileSample;

}
const qa=require('./qa-graphics83.cjs');
if(process.versions.electron)qa.electronMain(async(_,win)=>{
  await win.loadFile(path.join(root,'dist/index.html'));
  win.show();
  console.log('Monitor',await win.webContents.executeJavaScript('('+exercise.toString()+')()'));
});
else qa.launch(__filename).catch(error=>{console.error(error);process.exitCode=1});
