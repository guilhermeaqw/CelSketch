// Run with electron scripts/qa-jagged.cjs against the existing dist.
const {app, BrowserWindow, ipcMain}=require('electron');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const version=require('../package.json').version;
const pause=ms=>new Promise(r=>setTimeout(r,ms));
for(const [key,value] of Object.entries({
  'file:getLaunchFile':null,'file:listRecoveries':[],'file:checkRecovery':{exists:false},
  'app:getInfo':{version,installMode:'installed',platform:process.platform,editorOpen:false},
  'launcher:takeAction':null,'launcher:getPrefs':{autoLaunchIfUpToDate:false},
  'updater:check':{updateAvailable:false,currentVersion:version,latestVersion:version},
  'updater:getLastCheck':null,'window:setDirty':null,'system:listFonts':['Segoe UI','Arial'],
  'ref:setBoardState':{ok:true},'ref:getBoardState':null,'file:autoSave':{ok:true}
})) ipcMain.handle(key,()=>value);
app.commandLine.appendSwitch('force-device-scale-factor','1');
setTimeout(()=>app.exit(2),20000);
const width=512;
app.whenReady().then(async()=>{
  const w=new BrowserWindow({width:1024,height:680,show:false,webPreferences:{
    partition:"qa-jagged",backgroundThrottling:false,preload:path.join(root,'dist-electron/preload.js'),
    contextIsolation:true,nodeIntegration:false,sandbox:true}});
  const wc=w.webContents, js=q=>wc.executeJavaScript(q).catch(err=>{console.error(q);throw err});
  const load=()=>w.loadFile(path.join(root,process.env.CELSKETCH_BENCH_DIR||'dist','index.html'));
  await load(); await pause(900);
  await js("document.querySelector('[data-welcome-new]').click()"); await pause(200);
  for(const [axis,n] of [['width',width],['height',width*9/16]]) {
    await js("(()=>{const el=document.querySelector('[data-new-project-"+axis+"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'"+n+"');el.dispatchEvent(new Event('input',{bubbles:true}))})()");
  }
  await pause(100);
  await js("document.querySelector('[data-new-project-create]').click()"); await pause(600);
  if(!await js("document.querySelector('.scene-title').innerText.includes('"+width+"')"))throw Error('Wrong project size');
  const [x,y]=await js(`(()=>{
    const canvas=Array.from(document.querySelectorAll('canvas')).find(c=>c.width>=500);
    const box=canvas.getBoundingClientRect();
    const x=Math.round(box.width/2)-180, y=Math.round(box.height/2)-60;
    const ctx=canvas.getContext('2d');
    window.readInk=()=>ctx.getImageData(x+60,y-20,240,160).data;
    window.blank=readInk();
    return [Math.round(box.left)+x,Math.round(box.top)+y];
  })()`);
  const mouse=(type,i)=>wc.sendInputEvent({type,x:x+3*i,y:y+i,button:'left',
    clickCount:1,modifiers:type==='mouseUp'?[]:['leftButtonDown']});
  mouse('mouseDown',0);
  for(let i=1;i<=120;i++){
    mouse('mouseMove',i);
    if(i%10===0) await pause(16);
  }
  mouse('mouseUp',120);
  await pause(500);
  const result=await js('('+measure+')()');
  console.log(JSON.stringify(result));
  // 240 columns at slope 1/3: expect ~80 single-pixel steps and at least one midtone per column on average.
  app.exit(result.gaps || result.maxStep>1 || result.partial<240 || Math.abs(result.steps-80)>3 ? 1 : 0);
}).catch(e=>{console.error(e);app.exit(2)});

// Measure the displayed stroke at 1:1 CSS pixels. Ignore 60 px at each end.
function measure(){
  const pixels=readInk();
  let ink=0,partial=0,gaps=0,steps=0,maxStep=0,previous;
  for(let x=0;x<240;x++){
    let weight=0,sum=0,peak=0;
    const column=[];
    for(let y=0;y<160;y++){
      const i=4*(y*240+x);
      const delta=Math.abs(blank[i]-pixels[i]);
      if(delta<4) continue;
      ink++;
      peak=Math.max(peak,delta);
      column.push(delta);
      weight+=delta;
      sum+=delta*y;
    }
    if(!weight){gaps++;continue;}
    partial+=column.filter(d=>d>peak*0.05 && d<peak*0.95).length;
    const center=Math.round(sum/weight);
    if(previous!==undefined){
      const jump=Math.abs(center-previous);
      if(jump) steps++;
      maxStep=Math.max(maxStep,jump);
    }
    previous=center;
  }
  return {ink,partial,gaps,steps,maxStep};
}
