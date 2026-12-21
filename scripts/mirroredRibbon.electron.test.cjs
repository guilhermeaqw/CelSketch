const { app, WebContentsView } = require('electron');
const { buildSync } = require('esbuild');
const { mkdtempSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
app.setPath('userData', mkdtempSync(join(tmpdir(), 'cs-mirror-')));

function verify({ paintRibbonAppend, paintMirroredRibbon, symmetryCopies, createAdoptionSealer, offerLiveAdoption, renderStroke }) {
  const size = 1920;
  function make() {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    return canvas.getContext('2d', {willReadFrequently:true});
  }
  const ctx = make(), bg = make(), expected = make(), buffer = {current:null};
  const results = [];
  for (const [mode, tool] of [['vertical','brush'],['cross','eraser'],['horizontal','brush']]) {
    const settings = {mode, sectors:5, x:null, y:null};
    const stroke = {id:mode, tool, preset:'sai_pen', opacity: mode === 'vertical'?1:.54,
      smoothEdges:true, size:60, color:'#8743ca', points:[]};
    if(mode === 'horizontal') stroke.pressureMapping = {size:[.2,.8],opacity:[.1,.9]};
    bg.clearRect(0,0,size,size);
    if (tool === 'eraser') bg.fillRect(0,0,size,size);
    const base = () => bg.canvas;
    const single = make();
    const times = [];
    function append(i) {
      stroke.points.push({x:960+642*Math.sin(i*.022), y:960+505*Math.cos(i*.037),
        pressure:mode === 'vertical'?1:.6+.38*Math.cos(i/24),elapsedMs:i*11});
    }
    for (let i=0;i<1029;i++) {
      append(i);
      if (i%5 && i!==1028) continue;
      const start=performance.now();
      if (!paintMirroredRibbon(ctx, stroke, base, mode, settings, buffer)) throw Error('fallback');
      times.push(performance.now()-start);
    }
    const cache = new Map([[mode,{canvas:bg.canvas}]]);
    const candidate = {kind:'ribbon',strokeId:mode,cacheKey:mode,baseCount:1,adoptableTarget:true,
      ribbonBaseKey:mode,eco:false,width:size,height:size,symmetrySettings:settings,symmetryMode:'vertical'};
    const pending = {key:mode,strokeId:mode,baseCount:1,imgTick:0,canvas:ctx.canvas,ready:false};
    offerLiveAdoption(cache,pending);
    const seal = createAdoptionSealer({layerBitmapCacheRef:{current:cache},layerBufferRef:{current:ctx.canvas},
      liveAdoptionRef:{current:candidate},liveStrokeCanvasRef:buffer,imageTick:0},
      {symmetryMode:'vertical',symmetrySettings:settings,canvasWidth:size,canvasHeight:size},{current:null},false);
    append(1029);
    const t=performance.now();
    seal.finalizeAdoption(stroke);
    const copies = symmetryCopies(stroke,settings,size,size);
    seal.extendOfferToCopies(stroke,copies);
    const release=performance.now()-t;
    if(!pending.ready || pending.strokeId!==copies.at(-1).id) throw Error('batch replay');
    expected.clearRect(0,0,size,size);
    expected.drawImage(bg.canvas,0,0);
    const startReplay = performance.now();
    for (const item of [stroke,...copies]) renderStroke(expected,item);
    const replay = performance.now()-startReplay;
    const a=ctx.getImageData(0,0,size,size).data,b=expected.getImageData(0,0,size,size).data;
    let error=0,large=0;
    for(let i=3;i<a.length;i+=4){
      const diff=Math.abs(a[i]-b[i]);
      error+=diff;
      if(diff>32)large++;
    }
    const samples=stroke.points, points=[];
    const original={...stroke, points,opacity:1,tool:'brush',color:tool==='eraser'?'#000000':stroke.color};
    for (let i=0;i<samples.length;i++){
      points.push(samples[i]);
      if (i%5 && i<1028) continue;
      if (!paintRibbonAppend(single,original,()=>null,'single')) throw Error('single fallback');
    }
    expected.resetTransform();
    expected.clearRect(0,0,size,size);
    expected.drawImage(bg.canvas,0,0);
    expected.save();
    expected.globalCompositeOperation=tool==='eraser'?'destination-out':'source-over';
    expected.globalAlpha=stroke.opacity;
    expected.drawImage(single.canvas,0,0);
    if(mode!=='horizontal'){expected.setTransform(-1,0,0,1,size,0);expected.drawImage(single.canvas,0,0);}
    if(mode!=='vertical'){expected.setTransform(1,0,0,-1,0,size);expected.drawImage(single.canvas,0,0);}
    if(mode==='cross'){expected.setTransform(-1,0,0,-1,size,size);expected.drawImage(single.canvas,0,0);}
    expected.restore();
    const mirrored=expected.getImageData(0,0,size,size).data;
    const mismatch=a.findIndex((v,i)=>v!==mirrored[i]);
    if(!stroke.pressureMapping && mismatch!==-1)throw Error(JSON.stringify({mode,mismatch,actual:a[mismatch],expected:mirrored[mismatch]}));
    if(large>size*size*.001 || error>size*size*.25) throw Error(JSON.stringify({mode,error,large}));
    const avg = list => list.reduce((a,b)=>a+b,0)/list.length;
    results.push({mode,first:avg(times.slice(0,40)),last:avg(times.slice(-40)),peak:Math.max(...times),peakAt:times.indexOf(Math.max(...times)),replay,release:pending.ready?release:null,large,error});
    if (paintMirroredRibbon(ctx,stroke,base,mode,{...settings,mode:'radial'},buffer)) throw Error('radial');
    if (paintMirroredRibbon(ctx,stroke,base,mode,{...settings,x:1,y:1},buffer)) throw Error('off center');
  }
  return results;
}
app.whenReady().then(async()=>{
  const code = buildSync({stdin:{contents:`
    export { paintRibbonAppend } from './src/utils/ribbonAppend';
    export { paintMirroredRibbon } from './src/utils/mirroredRibbon';
    export { symmetryCopies } from './src/utils/symmetry';
    export { renderStroke } from './src/utils/strokePainter';
    export { createAdoptionSealer } from './src/components/stage/sealLiveAdoption';
    export { offerLiveAdoption } from './src/utils/layerHistoryCache';
  `,resolveDir:process.cwd()},bundle:true,write:false,format:'iife',globalName:'paint'}).outputFiles[0].text;
  const view = new WebContentsView();
  view.webContents.on('console-message', (_,level,message)=>{ if (level===3) console.error(message); });
  await view.webContents.loadURL('about:blank');
  console.log(JSON.stringify(await view.webContents.executeJavaScript(code+'\n('+verify+')(paint)')));
  app.exit(0);
}).catch(error=>{console.error(error);app.exit(1);});
