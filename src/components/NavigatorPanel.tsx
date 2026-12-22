import { traceNavigator } from './canvas/navigatorTrace';
import { magnify, fit } from './canvas/navigatorControls';
import { usePostComparison } from './canvas/postComparison';
import { originalLayers } from './ComparePost';
import { hasActivePostProcess } from '../utils/postProcessUtils';
import { artworkLayers, pixelRevision } from '../store/layerPresentation';
import { navigatorVisibility } from './canvas/navigatorVisibility';
import { borrowPost } from './stage/postProjection';
import { drawSharedBand } from '../utils/sharedBands';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Minus, Plus, Scan } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useHarmonyStore as store } from '../store/useHarmonyStore';
import { getEffectiveFrameStrokes } from '../utils/canvasRenderer';
import { getActiveCameraLayer, getInterpolatedCamera } from '../utils/cameraUtils';
import { exportImages } from '../utils/layerResolver';
import { orderedPaper } from '../utils/orderedPaper';
import { paperColor, hasTransparentPaper } from '../utils/canvasPaper';
import { NavigatorFilters, navigatorPainter } from './canvas/navigatorFilters';
import { bounds } from './canvas/navigatorDocumentBounds';
import { frameSlices } from '../utils/frameRenderer';
import './NavigatorPanel.css';
type Box = { x:number; y:number; w:number; h:number };
function viewMatrix(){
  const {canvasWidth:w,canvasHeight:h,rotation,zoom,panX,panY,flipX}=store.getState();
  return new DOMMatrix().translate(panX,panY).rotate(rotation).scale(flipX?-zoom:zoom,zoom).translate(-w/2,-h/2);
}
export default function NavigatorPanel(){
  const canvas=useRef<HTMLCanvasElement>(null);
  const [loadingPreview,setLoadingPreview]=useState(true);
  const [box,setBox]=useState<Box>(()=>({x:0,y:0,w:store.getState().canvasWidth,h:store.getState().canvasHeight}));
  const [size,setSize]=useState({w:0,h:0,vw:0,vh:0});
  const {w,h,vw,vh}=size;
  const {zoom,flipX}=store(useShallow(s=>({
    zoom:s.zoom,rotation:s.rotation,flipX:s.flipX,panX:s.panX,panY:s.panY
  })));
  useEffect(()=>{
    const host=canvas.current!.parentElement!.parentElement!;
    const stage=document.querySelector('canvas[data-drawing-canvas]');
    const resize=()=>{
      const rect=stage?.getBoundingClientRect();
      setSize({w:host.clientWidth,h:host.clientHeight,vw:rect?.width||0,vh:rect?.height||0});
    };
    const observer=new ResizeObserver(resize);
    observer.observe(host);
    if(stage)observer.observe(stage);
    resize();
    return ()=>observer.disconnect();
  },[]);
  useEffect(()=>{
    if(!w||!h)return;
    const el=canvas.current!;
    let timer=0, raf=0, idle:number | undefined;
    let dirty=false, waitingForEdit=false, queuedSince=0;
    const editDelay = 120;
    let skippedRefresh = false;
    let completedScene:string | undefined;
    const buffer=document.createElement('canvas'), projection=navigatorVisibility();
    let retry=false, live=false, pendingLive=false, droppedLive=false;
    let cancelJob:(()=>void)|undefined, filters:NavigatorFilters|undefined;
    let loading:ReturnType<typeof exportImages>|undefined;
    function runPreview(step:()=>void, continuation=false){
      const current=store.getState();
      if(live || current.isPlaying || completedScene!==current.activeSceneId || !window.requestIdleCallback){
        if(continuation) raf=requestAnimationFrame(step);
        else step();
        return;
      }
      const limit=performance.now()+100;
      function resume(deadline:IdleDeadline){
        idle=undefined;
        const remaining=limit-performance.now();
        if(!deadline.didTimeout && remaining>0 && deadline.timeRemaining()<4 && !drawing()){
          idle=window.requestIdleCallback(resume,{timeout:Math.ceil(remaining)});
          return;
        }
        step();
      }
      idle=window.requestIdleCallback(resume,{timeout:100});
    }
    function begin(){
      timer=0; waitingForEdit=false;
      if(drawing()){timer=window.setTimeout(begin,editDelay);return}
      runPreview(paint);
    }
    function paint(){
      if (drawing()) { timer=window.setTimeout(begin,editDelay); return; }
      dirty=false; queuedSince=0;
      const currentScene=store.getState(), source=artworkLayers(currentScene.layers);
      const comparing=usePostComparison.getState().owner !== null;
      const preview=usePostComparison.getState().preview;
      const s={...currentScene, layers:comparing ? originalLayers(source) : preview?.(source) ?? source};
      let missing=false;
      let partial:(()=>void)|undefined;
      const job=compose();
      cancelJob=()=>job.return();
      const adjusting=!!(preview || s.hsvPreview || s.levelsPreview || s.blurPreview);
      const trace=traceNavigator(job,el,completedScene!==s.activeSceneId?0:adjusting?2:s.isPlaying?3:1);
      if(!adjusting){filters?.release();filters=undefined}
      function* compose(){
        const area=yield* bounds(s);
        const fitScale=Math.min(640/area.w,480/area.h,w*devicePixelRatio/area.w,h*devicePixelRatio/area.h);
        const width=Math.max(1,Math.round(area.w*fitScale)), height=Math.max(1,Math.round(area.h*fitScale));
        const quality=adjusting ? Math.min(1,512/area.w,384/area.h,1.5*fitScale) :
          Math.min(1,Math.sqrt(1920*1080/(area.w*area.h)),8192/Math.max(area.w,area.h),
            Math.max(2*width/area.w,Math.min(1,1024/area.w)),Math.max(2*height/area.h,Math.min(1,1024/area.h)));
        const scale=s.infiniteCanvas ? (adjusting ? Math.min(fitScale,quality) : fitScale) : quality;
        const native=!s.infiniteCanvas && scale===1;
        const post=!comparing && hasActivePostProcess(s.postProcess) ? s.postProcess : null;
        const paper=paperColor(s);
        const inStack=!!paper && !!orderedPaper(s.layers);
        const separatePaper=post && !inStack && hasTransparentPaper(s);
        const shareable = !comparing && !s.infiniteCanvas && !s.isPlaying && !s.cameraViewMode &&
          !s.lightTable && !adjusting && !(window as Window & {__disableSharedProjection?:boolean}).__disableSharedProjection;
        const cached=shareable && projection(s,width,height);
        if(cached){ present(cached,true); return; }
        const processed=shareable && borrowPost(s);
        if(processed){ present(processed); projection(s,width,height,el); return; }
        const camera=s.cameraViewMode && getActiveCameraLayer(s.layers);
        let view=native ? null : new DOMMatrix().scale(scale).translate(-area.x,-area.y);
        if(camera && view){
          const cam=getInterpolatedCamera(camera,s.currentFrame);
          view=view.translate(s.canvasWidth/2,s.canvasHeight/2)
            .scale(Math.min(8,Math.max(.2,cam.zoom||1))).rotate(-cam.rotation)
            .translate(-s.canvasWidth/2-cam.x,-s.canvasHeight/2-cam.y);
        }
        const painter=(layer:typeof s.layers[number])=>navigatorPainter(layer,s,view,()=>{missing=true},adjusting || post ? 1 : Math.min(1,2*fitScale/scale));
        const stack=adjusting ? (filters??=new NavigatorFilters()).prepare(s,view,scale,painter) : {layers:s.layers,painter};
        const slices=frameSlices(buffer,stack.layers,s.currentFrame,Math.max(1,Math.round(area.w*scale)),Math.max(1,Math.round(area.h*scale)),
          separatePaper?null:paper,native && !!camera,post,undefined,{scale,native,
            share:adjusting || camera || s.infiniteCanvas || s.isPlaying ? undefined : (ctx,stack,i,paper)=>
              drawSharedBand(ctx,stack,i,s.layers,s.currentFrame,s.canvasWidth,s.canvasHeight,scale,paper,post || s.performanceMode==='eco' ? undefined : s.activeLayerId),
            painter:stack.painter});
        let lastPreview = performance.now();
        function present(source=buffer, restored=false) {
          if(el.width!==width)el.width=width;
          if(el.height!==height)el.height=height;
          const ctx=el.getContext('2d')!;
          ctx.clearRect(0,0,width,height);
          if(!restored && (separatePaper || (source!==buffer && !post)) && paper && !inStack){ctx.fillStyle=paper;ctx.fillRect(0,0,width,height)}
          ctx.imageSmoothingQuality='high';
          ctx.drawImage(source,0,0,width,height);
          setBox(b=>b.x===area.x && b.y===area.y && b.w===area.w && b.h===area.h ? b : area);
        }
        if(!live && !adjusting && !post && completedScene!==s.activeSceneId) partial=()=>{
          if(performance.now()-lastPreview>100){present();lastPreview=performance.now()}
        };
        yield* slices;
        if(pendingLive && !droppedLive) droppedLive=true;
        else { present(); if(shareable && !missing) projection(s,width,height,el); droppedLive=false; }
      }
      function advance() {
        raf=timer=0;
        if (drawing()) {
          trace.pause(); timer=window.setTimeout(resumeStrokePreview,editDelay);
          return;
        }
        const current=store.getState();
        const superseded = !skippedRefresh && dirty && !current.isPlaying && current.activeSceneId === s.activeSceneId &&
          artworkLayers(current.layers) !== source;
        const changedComparison = comparing !== (usePostComparison.getState().owner !== null);
        if (changedComparison || current.activeSceneId !== s.activeSceneId || superseded) {
          job.return(); cancelJob=undefined;
          skippedRefresh = current.activeSceneId === s.activeSceneId;
          schedule(changedComparison);
          return;
        }
        if (!trace.done()) {
          partial?.();
          runPreview(advance,true);
          return;
        }
        cancelJob=undefined;
        if(pendingLive){ refreshLive(); return; }
        live=droppedLive=false;
        skippedRefresh = false;
        completedScene=s.activeSceneId;
        setLoadingPreview(false);
        if(dirty) { schedule(); return; }
        loading?.release();
        loading=undefined;
        if(missing && !retry && !s.isPlaying){
          const held=loading=exportImages();
          const frame=s.currentFrame;
          const visible=s.layers.map(l=>({...l,frames:{[frame]:getEffectiveFrameStrokes(l,frame)}}));
          void held.preload(visible,frame,frame).then(()=>{
            if(held!==loading)return;
            retry=true;
            schedule();
          });
        }
      }
      function resumeStrokePreview(){
        if(drawing()){timer=window.setTimeout(resumeStrokePreview,editDelay);return}
        timer=0;
        runPreview(advance);
      }
      advance();
    }
    function drawing(){return (window as Window & {__celsketchDrawing?:boolean}).__celsketchDrawing}
    function schedule(compare = false){
      dirty=true;
      if (raf || idle!==undefined || (timer && (!waitingForEdit || drawing()))) return;
      const current=store.getState();
      const defer=!current.isPlaying && completedScene===current.activeSceneId;
      if (timer && waitingForEdit && (defer || compare)) {
        if (!compare && performance.now()-queuedSince>=750) return;
        clearTimeout(timer);
        timer=0;
      }
      if (!raf && !timer && idle===undefined) {
        waitingForEdit=true;
        const now=performance.now();
        queuedSince ||= now;
        const quietPeriod=current.postProcess?.enabled ? 250 : editDelay;
        const delay=compare ? 0 : defer ? Math.min(quietPeriod,Math.max(0,750-(now-queuedSince))) : current.isPlaying?250:editDelay;
        timer=window.setTimeout(begin,delay);
      }
    }
    function interrupt(){
      if(idle!==undefined)window.cancelIdleCallback(idle);
      idle=undefined;
      cancelAnimationFrame(raf);clearTimeout(timer);
      timer=raf=0;
      cancelJob?.();cancelJob=undefined;
    }
    function refreshLive(){
      interrupt();
      pendingLive=false; live=true;
      raf=requestAnimationFrame(()=>{raf=0;begin()});
    }
    const stopComparison=usePostComparison.subscribe((s,p) => {
      if (s?.preview===p?.preview) schedule(true);
      else if(s.preview && p.preview && live && cancelJob) pendingLive=true;
      else refreshLive();
    });
    const unsub=store.subscribe((s,p)=>{
      const pixelsChanged=s.layers!==p.layers && pixelRevision(s.layers)!==pixelRevision(p.layers);
      const targetChanged=s.activeLayerId!==p.activeLayerId || s.selectedLayerIds!==p.selectedLayerIds ||
        s.activeSelectionPolys!==p.activeSelectionPolys || s.activeSelectionInverted!==p.activeSelectionInverted;
      const preview=s.hsvPreview!==p.hsvPreview || s.levelsPreview!==p.levelsPreview || s.blurPreview!==p.blurPreview ||
        (targetChanged && (s.hsvPreview || s.levelsPreview || s.blurPreview));
      const effects=pixelsChanged && s.layers.some((l,i)=>l!==p.layers[i] &&
        (l.postProcess || p.layers[i]?.postProcess || l.effects!==p.layers[i]?.effects));
      if(preview || s.isPlaying!==p.isPlaying||pixelsChanged||s.currentFrame!==p.currentFrame||s.activeSceneId!==p.activeSceneId||
        s.infiniteCanvas!==p.infiniteCanvas||s.postProcess!==p.postProcess||s.cameraViewMode!==p.cameraViewMode||
        s.canvasWidth!==p.canvasWidth||s.canvasHeight!==p.canvasHeight){
          if (s.activeSceneId!==p.activeSceneId) setLoadingPreview(true);
          retry=false; loading?.release(); loading=undefined;
          if(preview || (!s.isPlaying && (effects || (s.postProcess!==p.postProcess && !pixelsChanged)))){
            const drag=preview ? (s.hsvPreview && p.hsvPreview) || (s.levelsPreview && p.levelsPreview) ||
              (s.blurPreview && p.blurPreview) : true;
            if(live && cancelJob && drag && s.activeSceneId===p.activeSceneId && s.currentFrame===p.currentFrame &&
              (!preview || (!targetChanged && !pixelsChanged))) pendingLive=true;
            else refreshLive();
          } else schedule();
        }
    });
    raf=requestAnimationFrame(()=>{raf=0;begin()});
    return ()=>{
      interrupt();filters?.release();unsub();stopComparison();
      buffer.width=buffer.height=0;loading?.release();loading=undefined;
    };
  },[w,h]);
  const ratio=Math.min(w/box.w,h/box.h);
  const inverse=viewMatrix().inverse();
  const polygon=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([x,y])=>{
    const p=inverse.transformPoint({x:x*vw/2,y:y*vh/2});
    return [(p.x-box.x)*ratio,(p.y-box.y)*ratio].join(',');
  }).join(' ');
  function move(e:PointerEvent<HTMLCanvasElement>){
    const r=e.currentTarget.getBoundingClientRect();
    const p=viewMatrix().transformPoint({x:box.x+(e.clientX-r.left)*box.w/r.width,y:box.y+(e.clientY-r.top)*box.h/r.height});
    const s=store.getState();
    s.setPan(s.panX-p.x,s.panY-p.y);
  }
  return <div className="panel-navigator" data-flipped={flipX}>
    <div className="navigator-area">
      <div style={{position:'relative',width:box.w*ratio,height:box.h*ratio}}>
        {loadingPreview && <span role="status" style={{position:'absolute',left:4,top:4,pointerEvents:'none',zIndex:1,padding:'3px 6px',borderRadius:4,background:'var(--bg-panel)',color:'var(--text-muted)',fontSize:11}}>Gerando prévia…</span>}
        <canvas aria-busy={loadingPreview} ref={canvas} aria-label="Visão geral da cena" title="Arraste para navegar · Roda para aproximar ou afastar"
          onPointerDown={e=>{if(e.button===0){e.currentTarget.setPointerCapture(e.pointerId);move(e)}}}
          onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))move(e)}}
          onWheel={e=>{e.stopPropagation();magnify(e.deltaY<0?1.15:1/1.15)}}/>
        <svg width="100%" height="100%" aria-hidden="true">
          <polygon points={polygon} fill="none" stroke="#15172c99" strokeWidth="3"/>
          <polygon points={polygon} fill="none" stroke="var(--signal)" strokeWidth="1.5"/>
        </svg>
      </div>
    </div>
    <footer>
      <button title="Afastar" onClick={()=>magnify(.8)}><Minus size={14}/></button>
      <button title="Zoom de 100%" onClick={()=>magnify(1/zoom)}>{Number((zoom*100).toPrecision(4))}%</button>
      <button title="Aproximar" onClick={()=>magnify(1.25)}><Plus size={14}/></button>
      <button title="Enquadrar cena" onClick={()=>fit(box,vw,vh,viewMatrix)}><Scan size={15}/></button>
    </footer>
  </div>;
}
