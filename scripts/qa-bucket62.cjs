// node scripts/qa-bucket62.cjs — isolated real CanvasStage, synthetic 4K project.
const fs=require('node:fs'), path=require('node:path');
async function launch(){
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'bucket62-'));
  const root=path.resolve(__dirname,'..');
  try{
    await require('esbuild').build({
      stdin:{contents:`
        import {createRoot} from 'react-dom/client';
        import {createElement} from 'react';
        import {CanvasStage} from './src/components/CanvasStage';
        import {useHarmonyStore} from './src/store/useHarmonyStore';
        window.run=()=> (${measure.toString()})(useHarmonyStore,()=>createRoot(document.body.firstElementChild).render(createElement(CanvasStage,{onOpenWheel:()=>{}})));
      `,resolveDir:root},bundle:true,jsx:'automatic',outfile:path.join(dir,'qa.js'),
      define:{'process.env.NODE_ENV':'"production"'},
      plugins:[{name:'measure-fill',setup(build){
        build.onLoad({filter:/[\\/]floodFill\.ts$/},({path:file})=>{
          const source=fs.readFileSync(file,'utf8');
          return {loader:'ts',contents:source.replace('export function performFloodFill(', 'function originalFill(')+`
            export function performFloodFill(...args){
              const start=performance.now(), result=originalFill(...args);
              window.fills.push(performance.now()-start);
              return result;
            }`};
        });
      }}]
    });
    fs.writeFileSync(path.join(dir,'index.html'),'<meta charset="utf-8"><body style="margin:0"><div style="display:flex;height:100vh"></div><script src="qa.js"></script>');
    const child=require('node:child_process').spawnSync(require('electron'),[__filename,dir],{stdio:'inherit',windowsHide:true,timeout:65000});
    if(child.error)throw child.error;
    process.exitCode=child.status??1;
  }finally{fs.rmSync(dir,{recursive:true,force:true,maxRetries:5})}
}
async function measure(store,mount){
  const now=()=>performance.now();
  const fills=window.fills=[], pngs=[];
  const encode=HTMLCanvasElement.prototype.toDataURL;
  HTMLCanvasElement.prototype.toDataURL=function(...args){
    const start=now(), url=encode.apply(this,args), ms=now()-start;
    if(url.startsWith('data:image/png'))pngs.push({url,ms});
    return url;
  };
  const rect=(x,y,w,h)=>[{x,y},{x:x+w,y},{x:x+w,y:y+h},{x,y:y+h}];
  const layers=Array.from({length:12},(_,i)=>({
    id:'layer'+i,type:'drawing',visible:true,locked:false,opacity:1,solo:false,name:'QA'+i,
    frames:{1:Array.from({length:40},(_,j)=>({id:i+'-'+j,tool:'fill',color:'#222222',size:1,opacity:1,artLayer:'LA',
      points:rect(10+j*95,10+i*12,80,9)}))}
  }));
  const setup={layers,activeLayerId:'layer0',canvasWidth:3840,canvasHeight:2160,zoom:.25,panX:0,panY:0,
    activeTool:'paint',activeColor:'#1070ed',brushOpacity:1,bucketReference:'all',bucketTolerance:32,
    bucketExpand:1,bucketCloseGap:10,bucketBehind:false,bucketProbe:null,currentFrame:1,autoSaveEnabled:false};
  store.setState(setup);
  mount();
  const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  await sleep(350);
  const canvas=document.querySelector('[data-drawing-canvas]');
  if(!canvas)throw Error('CanvasStage did not mount');
  const pixel=()=>Array.from(canvas.getContext('2d').getImageData(canvas.width>>1,canvas.height>>1,1,1).data);
  const fire=type=>canvas.dispatchEvent(new PointerEvent(type,{pointerId:1,pointerType:'mouse',isPrimary:true,
    bubbles:true,clientX:innerWidth/2,clientY:innerHeight/2,buttons:type==='pointerdown'?1:0,button:0}));
  async function painted(start,check,label){
    let rgb;
    do{
      await sleep(8);
      rgb=pixel();
      if(check(rgb))return now()-start;
    }while(now()-start<5000);
    throw Error(JSON.stringify({label,rgb,fills,pngs:pngs.length,tool:store.getState().activeTool}));
  }
  const rows=[];
  for(let i=0;i<8;i++){
    const red=16+i;
    store.setState({...setup,activeColor:'#'+red.toString(16)+'70ed',layers:layers.slice()});
    await sleep(120);
    await sleep(8);
    const base=pixel();
    if(base[2]-base[0]>50)throw Error('stale paint');
    const hover=i%2===0;
    fills.length=pngs.length=0;
    const start=now();
    let preview=null;
    if(hover){
      fire('pointermove');
      preview=await painted(start,([r,g,b])=>b-r>60 && b-r<180,'preview');
      if(fills.length!==1)throw Error('missing preview fill');
    }
    const click=now();
    fire('pointerdown');fire('pointerup');
    const applied=await painted(click,([r,g,b])=>Math.abs(r-red)<=1 && Math.abs(g-112)<=2 && Math.abs(b-237)<=2,'commit');
    const bucket=store.getState().layers[0].frames[1].filter(s=>s.id.startsWith('st-bucket-'));
    const png=pngs.find(p=>p.url===bucket[0]?.imageDataUrl);
    if(bucket.length!==1 || !png || fills.length!==1)throw Error('invalid commit or unexpected recalculation '+fills.length);
    const row={hover, warmup:i<2,preview,fill:fills[0],png:png.ms,clickToPaint:applied,total:now()-start,
      bounds:[bucket[0].imageW,bucket[0].imageH],pngBytes:atob(png.url.split(',')[1]).length};
    rows.push(row);
  }
  // Keep this regression outside the timing samples. Only the first hover
  // moves the pointer. The preview uses 45% of the selected brush opacity.
  store.setState({...setup,layers:layers.slice()});
  await painted(now(),([r,,b])=>Math.abs(b-r)<10,'stationary: reset');
  const base=pixel();
  fills.length=pngs.length=0;
  fire('pointermove');
  await painted(now(),([r,,b])=>b-r>60 && b-r<180,'stationary: initial preview');
  const full=pixel();
  const matches=(expected)=>rgba=>rgba.every((v,i)=>Math.abs(v-expected[i])<=3);
  const blend=(color,opacity)=>base.map((v,i)=>v+(color[i]-v)*opacity);
  store.getState().setBrushOpacity(.2);
  await painted(now(),matches(blend(full,.2)),'stationary: preview at 20%');
  const reduced=pixel();
  if(fills.length!==1 || store.getState().layers[0].frames[1].length!==40)
    throw Error('Changing opacity recomputed the mask or committed a stroke');
  fire('pointerdown');fire('pointerup');
  await painted(now(),matches(blend([16,112,237,255],.2)),'stationary: commit at 20%');
  const committed=store.getState().layers[0].frames[1].filter(s=>s.id.startsWith('st-bucket-'));
  if(committed.length!==1 || committed[0].opacity!==.2 || fills.length!==1)
    throw Error('Stationary commit must reuse the hover mask and current opacity');
  return {rows,stationary:{base,full,reduced,applied:pixel(),fills:fills.length}};
}
if(!process.versions.electron)launch().catch(e=>{console.error(e);process.exitCode=1});
else{
  const {app,BrowserWindow}=require('electron'),dir=process.argv[2];
  for(const key of ['userData','sessionData'])app.setPath(key,dir);
  for(const flag of ['disable-renderer-backgrounding','disable-background-timer-throttling','disable-backgrounding-occluded-windows'])app.commandLine.appendSwitch(flag);
  app.commandLine.appendSwitch('force-device-scale-factor','1');
  app.whenReady().then(async()=>{
    const win=new BrowserWindow({width:1000,height:600,useContentSize:true,show:false,webPreferences:{offscreen:true,backgroundThrottling:false,sandbox:true}});
    win.webContents.on('console-message',(_,level,msg)=>{if(level>=3)console.error(msg)});
    await win.loadFile(path.join(dir,'index.html'));
    const {rows,stationary}=await win.webContents.executeJavaScript('window.run()');
    console.log('Stationary bucket opacity 100% -> 20%',JSON.stringify(stationary));
    console.log('Electron',process.versions.electron,'offscreen, pixel polling 8ms');
    console.log(JSON.stringify(rows));
    for(const hover of [true,false]){
      const sample=rows.filter(r=>!r.warmup && r.hover===hover);
      console.log(hover?'hover':'direct','median ms',Object.fromEntries(['preview','fill','png','clickToPaint','total'].map(k=>[k,sample.map(r=>r[k]).sort((a,b)=>a-b)[1]])));
    }
    app.exit(0);
  }).catch(e=>{console.error(e);app.exit(1)});
}

// 2026-12-16 Electron 33.4.11 offscreen, 1000x600 viewport, 3840x2160,
// 12 layers x 40 marks, 8ms center-pixel polling. One warmup per path.
// Measured ms (3 trials each), columns preview / fill / PNG / click to pixel / total.
// hover   965.6 710.8 126.3 231.0 1196.7
// hover   888.2 656.6 111.9 214.8 1103.2
// hover   946.0 696.9 135.5 247.7 1193.7
// direct      - 726.1 151.9 990.6  990.7
// direct      - 735.8 140.0 1005.7 1005.8
// direct      - 754.1 142.2 996.2  996.2
// PNG is included in click time. Fill is included in preview or direct click.
