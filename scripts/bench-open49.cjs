// electron scripts/bench-open49.cjs [path to app.asar or compiled project]
const {app, BrowserWindow, ipcMain}=require('electron');
const fs=require('node:fs'), path=require('node:path'), os=require('node:os');
const root=path.resolve(__dirname,'..');
const target=path.resolve(process.argv.slice(2).find(arg=>!arg.startsWith('--')) || path.join(root,'release-celsketch/win-unpacked/resources/app.asar'));
const version=JSON.parse(fs.readFileSync(path.join(target,'package.json'),'utf8')).version;
if(process.argv.includes('--software-only')) app.disableHardwareAcceleration();
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'celsketch-perf-'));
app.setPath('userData',profile);
const pause=ms=>new Promise(r=>setTimeout(r,ms));
for(const [key,value] of Object.entries({
  'file:listRecoveries':[],'file:checkRecovery':{exists:false},
  'app:getInfo':{version,installMode:'installed',platform:process.platform,editorOpen:false},
  'launcher:takeAction':null,'launcher:getPrefs':{autoLaunchIfUpToDate:false},
  'updater:check':{updateAvailable:false,currentVersion:version,latestVersion:version},
  'updater:getLastCheck':null,'window:setDirty':null,'system:listFonts':['Segoe UI','Arial'],
  'ref:setBoardState':{ok:true},'ref:getBoardState':null,'file:autoSave':{ok:true}
})) ipcMain.handle(key,()=>value);

const JSZip=require('jszip');
const {nativeImage}=require('electron');
const assert=require('node:assert/strict');
const count=24,width=960,height=540;
const filePath=path.join(profile,'open.celsketch');
app.whenReady().then(async()=>{
  const zip=new JSZip(),layers=[];
  for(let i=0;i<count;i++){
    const rgba=Buffer.alloc(width*height*4);
    // Deterministic textured region, leaving a clean strip to sample every layer.
    let seed=i+1;
    for(let j=0;j<width*215;j++){
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      rgba.writeUInt32LE(0xff000000+(seed>>>8),4*j);
    }
    for(let y=0;y<height;y++)for(let x=40*i;x<40*i+40;x++)rgba.writeUInt32LE(0xff000000+(i+1)*256,(y*width+x)*4);
    const name=i+'.png';
    zip.file(name,nativeImage.createFromBitmap(rgba,{width,height}).toPNG());
    const image={id:'img'+i,tool:'image',imageDataUrl:'@asset:'+name,imageW:width,imageH:height,imageX:0,imageY:0,opacity:1,size:1,smoothing:0,points:[{x:0,y:0}]};
    layers.push({name,id:name,type:'drawing',visible:true,opacity:1,holdFrames:true,frames:{1:[image]}});
  }
  zip.file('scene.json',JSON.stringify({version:'2.0',name:'Open',width,height,layers,fps:24,playStart:2,totalFrames:5,layerPaper:true}));
  const bytes=await zip.generateAsync({type:'uint8array'});
  fs.writeFileSync(filePath,bytes);
  const fail=process.argv.includes('--fail');
  let start;
  ipcMain.handle('file:getLaunchFile',async()=>{await pause(300);return filePath});
  ipcMain.handle('file:openProjectByPath',()=>{start=performance.now();return fail?{error:'failed'}:{filePath,bytes:fs.readFileSync(filePath)}});
  const win=new BrowserWindow({width:1280,height:820,show:false,webPreferences:{preload:path.join(target,'dist-electron/preload.js'),backgroundThrottling:false}});
  const wc=win.webContents;
  win.showInactive();
  for(let run=0;run<3;run++){
    await win.loadFile(path.join(target,'dist/index.html'));
    if(fail){
      await wc.executeJavaScript("window.alert=()=>{window.failed=true};void 0");
      await pause(800);
      assert.ok(await wc.executeJavaScript("window.failed&&!!document.querySelector('[data-welcome-new]')"));
      console.log('PASS failed project opens library');break;
    }
    const frames=await wc.executeJavaScript(`new Promise(resolve=>{
      const frames=[];
      let attempts=0;
      function tick(){
        if(document.querySelector('[data-welcome-new]')&&frames.at(-1)!==-1)frames.push(-1);
        const c=document.querySelector('[data-drawing-canvas]');
        if(c&&c.width&&c.height){
          const p=c.getContext('2d').getImageData((c.width>>1)-253,c.height>>1,507,1).data;
          let n=0;
          for(let i=0;i<24;i++)if(p[88*i+3]===255&&p[88*i]<40&&p[88*i+1]===i+1)n++;
          if(frames.at(-1)!==n)frames.push(n);
          if(n===24)return resolve(frames);
        }
        if(++attempts>400)return resolve(frames);
        requestAnimationFrame(tick);
      }
      tick();
    })`);
    console.log(version,Math.round(performance.now()-start),frames);
    assert.equal(frames.at(-1),count);
    if(process.argv.includes('--verify'))assert.deepEqual(frames,[count]);
  }
  app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});
