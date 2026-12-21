const { app, BrowserWindow } = require('electron');
// A closed runner must not leave an Electron error dialog on the desktop.
for (const stream of [process.stdout,process.stderr]) stream?.on('error', error=>{
  if (error.code==='EPIPE') process.exit(1);
  else throw error;
});
const { buildSync } = require('esbuild');
const { mkdtempSync } = require('node:fs');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.setPath('userData', mkdtempSync(require('node:path').join(app.getPath('temp'), 'round-ink-')));

async function verify({renderStroke,nativeInk}) {
 const ctx=document.createElement('canvas').getContext('2d',{willReadFrequently:true});
 ctx.canvas.width=512;ctx.canvas.height=512;
 const out=[];
 for(const size of [2,12,60,220])for(const variable of [false,true]){
   const s={tool:'brush', preset:'sai_pen',smoothEdges:true,size,opacity:1,color:'#ff0000',
    points:Array.from({length:270},(_,i)=>({x:256+150*Math.cos(i*.035),y:256+125*Math.sin(i*.07),pressure:variable ? .25+.5*i/270 : .75}))};
   const paint=fast=>{
     ctx.clearRect(0,0,512,512);
     if(fast)nativeInk(ctx,s,renderStroke);else renderStroke(ctx,s);
     return ctx.getImageData(0,0,512,512).data;
   };
   const a=paint(false),b=paint(true);
   let max=0,diff=0,total=0,solid=0;
   for(let i=3;i<a.length;i+=4){
    const d=Math.abs(a[i]-b[i]);max=Math.max(d,max);total+=d;if(d)diff++;
    if(d===255)solid++;
   }
   if(solid || (variable && diff) || total/512/512>.1) throw Error(JSON.stringify({size,variable,max,diff,total,solid}));
   out.push({size,variable,max,diff,mean:total/512/512,solid});
 }
 return JSON.stringify(out);
}
app.whenReady().then(async()=>{
  const source = buildSync({
    stdin:{resolveDir:process.cwd(),contents:`
      export {nativeInk} from './src/utils/roundPreview';
      export {renderStroke} from './src/utils/canvasRenderer';
    `},loader:{'.css':'empty'},jsx:'automatic',bundle:true,write:false,format:'iife',globalName:'testApi',define:{'import.meta.url':'location.href','import.meta.env.DEV':'false'}
  }).outputFiles[0].text;
  const win = new BrowserWindow({width:512,height:512,show:false,webPreferences:{backgroundThrottling:false,offscreen:true}});
  win.webContents.on('console-message',(_,level,msg)=>{if(msg.includes('Maximum update depth')){console.error('update loop');app.exit(1)} else if(level>=3 || msg.startsWith('{'))console.log(msg)});
  win.webContents.setFrameRate(120);
  setTimeout(()=>app.exit(2),35000);
  await win.loadFile(require('node:path').join(__dirname,'../package.json'));
  console.log(await win.webContents.executeJavaScript(source+'\n('+verify+')(testApi)'));
  app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});
