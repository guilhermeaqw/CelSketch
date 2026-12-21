const {app,BrowserWindow}=require('electron');
const {buildSync}=require('esbuild');
app.setPath('userData',process.env.CELSKETCH_TEST_PROFILE);

function verify(api,extreme){
  const results=[];
  const assert=(ok,msg)=>{if(!ok)throw new Error(msg)};
  function surface(){
    const canvas=document.createElement('canvas');
    canvas.width=640;canvas.height=400;
    return canvas;
  }
  for(const tool of ['brush','eraser'])for(const preset of ['sai_pen','air_soft']){
    const cache=new Map(), ink=surface(), base=surface(), output=surface();
    const ctx=ink.getContext('2d'),target=output.getContext('2d');
    const scale=preset==='air_soft'?.4:.125;
    const viewport=new DOMMatrix().scale(scale);
    const worldWidth=640/scale, worldHeight=400/scale;
    const baseStrokes=[{id:'paper',points:[]}];
    const layer={id:'a',opacity:1,frames:{1:baseStrokes},visible:true,type:'drawing'};
    const scene={layers:[layer],activeLayerId:'a',currentFrame:1,symmetryMode:'none',isEcoMode:false};
    const flag={current:null};
    const surfaces={imageTick:1,layerBitmapCacheRef:{current:cache},layerBufferRef:{current:ink},
      liveAdoptionRef:{current:null},liveStrokeIdRef:{current:null},liveStrokeRenderedCountRef:{current:0},
      adoptLiveBuffer:canvas=>{surfaces.layerBufferRef.current=canvas;}};
    const state={scene,surfaces,gesture:{liquifySessionRef:{current:null},shiftLineAxisRef:flag},
      selection:{},transformState:{},bucket:{}};
    const points=[],stroke={tool,preset,id:'stroke',size:48,points,opacity:.8,color:'#141414',
      dabErase:preset==='air_soft',smoothing:40,smoothEdges:true,
      pressureMapping:{size:[.3,.7],opacity:[.3,.7]}};
    if(tool==='eraser')base.getContext('2d').fillRect(0,0,640,400);
    const view=api.viewportLayer(viewport,worldWidth,worldHeight,{x:0,y:0,rotation:0,scale:1});
    const key='a:1:base'+view.key;
    cache.set(key,{canvas:base,strokesRef:baseStrokes,width:640,height:400,imgTick:1});
    const draw=api.createLayerPainter(state,{viewport,worldWidth,worldHeight,canvasWidth:640,canvasHeight:400,
      layerBuffer:ink,lctx:ctx,draftStroke:stroke,ordered:[layer],getCachedLayerBitmap:()=>base});
    const add=i=>points.push({x:(310+226*Math.sin(i*.014))/scale,y:(190+130*Math.sin(i*.025))/scale,
      pressure:.72+.22*Math.sin(i*.014),elapsedMs:8*i});
    const count=extreme?7500:500;
    for(let i=0;i<count;i++){
      add(i);
      if(i>=19 && i%10===9)draw(target,layer,'source-over',false);
    }
    const pending=api.pendingLiveAdoption(cache);
    assert(pending && pending.key===key && !pending.ready,'incorrect viewport key '+preset);
    const sealer=api.createAdoptionSealer(surfaces,scene,flag,false);
    const before=ctx.getImageData(0,0,640,400).data;
    if(tool==='eraser'){add(count);add(count+1);}
    const committed={...stroke};
    const start=performance.now();
    sealer.finalizeAdoption(committed);
    assert(pending.ready,'seal refused '+preset);
    const strokes=[...baseStrokes,committed];
    const fail=()=>{throw new Error('unexpected full replay')};
    const image=api.cachedLayer(cache,key,strokes,640,400,1,3,true,fail);
    const elapsed=performance.now()-start;
    assert(image===ink && surfaces.layerBufferRef.current===base,'wrong owner');
    const after=ctx.getImageData(0,0,640,400).data;
    assert(after.some((v,i)=>i%4===3 && v!==(tool==='eraser'?255:0)),'empty result');
    let maxChange=0, changed=0,colorDiff=0;
    for(let i=0;i<after.length;i+=4){
      const diff=Math.abs(after[i+3]-before[i+3]);
      if(diff)changed++;
      for(let c=0;c<3;c++)colorDiff=Math.max(colorDiff,Math.abs(before[i+c]*before[i+3]-after[i+c]*after[i+3])/255);
      maxChange=Math.max(maxChange,diff);
    }
    if(preset==='sai_pen' && tool==='brush'){
      assert(maxChange===0 && colorDiff<=1,'pen-up altered ink');
    }
    const startReplay=performance.now();
    const full=surface().getContext('2d');
    full.drawImage(base,0,0);
    view.paintCommitted(full,committed);
    const replay=performance.now()-startReplay;
    const pixels=full.getImageData(0,0,640,400).data;
    let total=0,delta=0;
    for(let j=3;j<pixels.length;j+=4){
      total+=Math.abs(pixels[j]-(tool==='eraser'?255:0));
      delta+=Math.abs(pixels[j]-after[j]);
    }
    assert(total>0 && delta/total<.07,'projection mismatch '+preset+' '+delta/total);
    let replays=0;
    const native=api.cachedLayer(cache,'a:1:base',strokes,640,400,1,3,true,()=>replays++);
    assert(native!==image && replays===2,'screen pixels leaked into document cache');
    const zoom=api.viewportLayer(viewport.scale(1.1),worldWidth,worldHeight,{x:0,y:0,rotation:0,scale:1});
    const zoomed=api.cachedLayer(cache,'a:1:base'+zoom.key,strokes,640,400,1,3,true,()=>replays++);
    assert(zoomed!==image && replays===4,'old projection reused after zoom');
    results.push({tool,preset,count,elapsed,replay,maxChange,changed,colorDiff,relativeAlphaError:delta/total});
  }
  return results;
}

app.whenReady().then(async()=>{
  const source=buildSync({stdin:{resolveDir:process.cwd(),contents:
    "export {createLayerPainter} from './src/components/stage/createLayerPainter.ts';"+
    "export {createAdoptionSealer} from './src/components/stage/sealLiveAdoption.ts';"+
    "export {cachedLayer,pendingLiveAdoption} from './src/utils/layerHistoryCache.ts';"+
    "export {viewportLayer} from './src/components/canvas/infiniteView.ts';"},
    bundle:true,write:false,format:'iife',globalName:'api',define:{'import.meta.env.DEV':'false'}}).outputFiles[0].text;
  const win=new BrowserWindow({show:false});
  await win.loadURL('about:blank');
  const report=await win.webContents.executeJavaScript(source+'\ntry{('+verify+')(api,'+process.argv.includes('--long')+')}catch(e){String(e.stack)}');
  if(!Array.isArray(report))throw Error(report);
  console.log(JSON.stringify(report));
  app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});
