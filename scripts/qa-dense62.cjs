// Run from CelSketch: node_modules/.bin/electron scripts/qa-dense62.cjs
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'qa-dense62-'));
for(const key of ['userData','sessionData','crashDumps']) app.setPath(key,dir);
app.disableHardwareAcceleration();
for(const flag of ['disable-gpu','disable-accelerated-2d-canvas','disable-gpu-compositing'])
  app.commandLine.appendSwitch(flag);

function check(){
  const W=3840,H=2160;
  function surface(){
    const c=document.createElement('canvas');
    c.width=W;c.height=H;
    return c.getContext('2d',{willReadFrequently:true});
  }
  const actual=surface(),ref=surface();
  function rect(id,color,[x,y,w,h],props={}){
    const points=[[x,y],[x+w,y],[x+w,y+h],[x,y+h]].map(([x,y])=>({x,y,pressure:1}));
    return {id,name:id,type:'drawing',visible:true,locked:false,solo:false,opacity:1,
      frames:{2:[{id,tool:'fill',color,opacity:1,size:1,points}]},...props};
  }
  // Overlapping panels. Every layer contributes a visible band.
  const panels=Array.from({length:40},(_,i)=>{
    const box=[96*i,0,W-96*i,H];
    const color='#'+[45+i*31%165,55+i*17%150,60+i*23%160]
      .map(v=>v.toString(16).padStart(2,'0')).join('');
    return {box,color,layer:rect('panel'+i,color,box)};
  });
  function fill(box,color,op='source-over',alpha=1){
    ref.globalCompositeOperation=op;ref.globalAlpha=alpha;
    ref.fillStyle=color;ref.fillRect(...box);
  }
  const rows=[];
  function run(name,front,expected){
    const layers=[...front,...panels.map(p=>p.layer).reverse()];
    const start=performance.now();
    qa.renderFrameToCanvas(actual.canvas,layers,2,W,H,null,false);
    const draw=performance.now();
    const a=actual.getImageData(0,0,W,H).data;
    const end=performance.now();
    for(const p of panels)fill(p.box,p.color);
    expected();
    const b=ref.getImageData(0,0,W,H).data;
    let maxDelta=0,badPixels=0,first;
    for(let i=0;i<a.length;i+=4){
      const d=Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),
        Math.abs(a[i+2]-b[i+2]),Math.abs(a[i+3]-b[i+3]));
      if(d>maxDelta)maxDelta=d;
      if(d>2){
        badPixels++;
        if(!first)first={x:i/4%W,y:Math.floor(i/4/W),got:[...a.slice(i,i+4)],want:[...b.slice(i,i+4)]};
      }
    }
    rows.push({name,layers:layers.length,drawMs:+(draw-start).toFixed(1),
      readMs:+(end-draw).toFixed(1),maxDelta,badPixels,first});
  }
  const key=(x,y,rotation=0,scale=1)=>({x,y,rotation,scale,opacity:1});
  // Frame 2 midpoint: (200,-100), 90 degrees, 0.5x about canvas center.
  const red='#d65072',blue='#4785de';
  const shape=rect('shape',red,[1120,680,1600,800],{
    keyframes:{1:key(100,-200,0,.25),3:key(300,0,180,.75)}});
  const box=[1920,580,400,800];
  run('transform',[shape],()=>fill(box,red));
  function masked(op,x){
    const mask=rect('mask','#ffffff',[1800,800,300,720],
      {visible:false,keyframes:{2:key(x,0)}});
    const left=Math.max(1920,1800+x),right=Math.min(2320,2100+x);
    run(op+' mask '+x,[{...shape,maskLayerId:'mask',blendMode:op},mask],
      ()=>fill([left,800,right-left,580],red,op));
  }
  masked('multiply',0);
  masked('screen',320);
  masked('overlay',160);
  const child=rect('clip',blue,[2000,400,1100,600],{clippingMask:true,blendMode:'multiply'});
  run('clip multiply',[child,shape],()=>{
    fill(box,red);fill([2000,580,320,420],blue,'multiply');
  });
  masked('multiply',0);
  run('clear',[],()=>{});
  return {width:W,height:H,tolerance:2,rows};
}

const fail=e=>{console.error(e);app.exit(1)};
setTimeout(()=>fail('QA timeout'),90000);
app.whenReady().then(async()=>{
  const source=require('esbuild').buildSync({
    stdin:{resolveDir:path.resolve(__dirname,'..'),contents:"export {renderFrameToCanvas} from './src/utils/canvasRenderer'"},
    bundle:true,write:false,platform:'browser',format:'iife',globalName:'qa'
  }).outputFiles[0].text;
  const win=new BrowserWindow({show:false,webPreferences:{partition:'dense62',sandbox:true,contextIsolation:true,nodeIntegration:false}});
  const wc=win.webContents;
  wc.on('render-process-gone',(_,d)=>fail(d.reason));
  await win.loadURL('about:blank');
  const gpu=app.getGPUFeatureStatus();
  const acceleration={canvas:gpu.canvas??gpu['2d_canvas'],compositing:gpu.gpu_compositing};
  console.log(acceleration);
  if(!Object.values(acceleration).every(s=>/disabled|software|unavailable/.test(s)))
    throw Error('Software rendering not confirmed');
  const result=await wc.executeJavaScript(source+'\n('+check+')()');
  console.log(JSON.stringify(result,null,2));
  app.exit(result.rows.some(r=>r.badPixels)?1:0);
}).catch(fail);