const {app,BrowserWindow}=require('electron');
const {buildSync}=require('esbuild');
const path=require('node:path');
const os=require('node:os');
const fs=require('node:fs');
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'cel-pixels-')));
const source=buildSync({entryPoints:[path.resolve(__dirname,'../src/utils/canvasRenderer.ts')],
  bundle:true,format:'iife',globalName:'renderer',write:false}).outputFiles[0].text;
function compare(width){
  const canvas=()=>document.createElement('canvas');
  const a=canvas(),b=canvas(),cache={},small=canvas();
  small.width=960;small.height=540;
  const ctx=small.getContext('2d',{willReadFrequently:true});
  const stats={width,frames:0,max:0,changed:0};
  const mid=canvas();mid.width=1920;mid.height=1080;
  const pixels=c=>{
    if(c.width>1920){mid.getContext('2d').drawImage(c,0,0,1920,1080);c=mid;}
    ctx.drawImage(c,0,0,960,540);
    return ctx.getImageData(0,0,960,540).data;
  };
  let strokes=[];
  for(let i=0;i<34;i++){
    const w=i===28?1280:width,h=w*9/16;
    if(i===14)strokes=strokes.slice(0,-4);
    if(i===19)strokes=[{...strokes[0],color:'#cc0080'},...strokes.slice(1)];
    const points=Array.from({length:50},(_,j)=>({x:w*(.1+j/66),y:h*(.5+.35*Math.sin((j+i)/7)),pressure:.6}));
    strokes=[...strokes,{tool:i%7===6?'eraser':i%5?'brush':'pencil',id:String(i),size:12+i%4,
      artLayer:'line',color:i%2?'#244577':'#a04018',opacity:.75,smoothing:0,points}];
    const layer={id:'layer',visible:true,type:'drawing',opacity:1,frames:{1:strokes}};
    const layers=i===24?[layer,{...layer,id:'other',opacity:.5,frames:{1:strokes.slice(2,6)}}]:[layer];
    fast.renderFrameToCanvas(a,layers,1,w,h,'#fff',true,null,cache);
    full.renderFrameToCanvas(b,layers,1,w,h,'#fff');
    if(i===5&&!cache.strokes)throw Error('Cache not exercised');
    const x=pixels(a),y=pixels(b);
    for(let j=0;j<x.length;j++){
      if(i===0&&x[j]<220)stats.changed++;
      if(x[j]!==y[j])stats.max=Math.max(stats.max,Math.abs(x[j]-y[j]));
    }
    stats.frames++;
  }
  return stats;
}
app.whenReady().then(async()=>{
 const w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});
 await w.loadURL('about:blank');
 const js=s=>w.webContents.executeJavaScript(s);
 for(const key of ['fast','full'])await js('(()=>{'+source+'\nwindow.'+key+'=renderer;})()');
 await new Promise(resolve=>setTimeout(resolve,600));
 for(const width of [1920,3840]){
   const report=await js('('+compare.toString()+')('+width+')');
   console.log(report);
   if(!report.changed||report.max>2)process.exitCode=1;
 }
 app.exit(process.exitCode||0);
}).catch(err=>{console.error(err);app.exit(1)});
