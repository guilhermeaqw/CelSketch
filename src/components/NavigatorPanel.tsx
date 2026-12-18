import { usePostComparison } from './canvas/postComparison';
import { originalLayers } from './ComparePost';
import { hasActivePostProcess } from '../utils/postProcessUtils';
import { artworkLayers } from '../store/layerPresentation';
import { borrowPost } from './stage/postProjection';
import { drawSharedBand } from '../utils/sharedBands';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Minus, Plus, Scan } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useHarmonyStore as store } from '../store/useHarmonyStore';
import { renderStroke, getEffectiveFrameStrokes, getInterpolatedLayerTransform } from '../utils/canvasRenderer';
import { getActiveCameraLayer, getInterpolatedCamera } from '../utils/cameraUtils';
import { exportImages, getCachedImage } from '../utils/layerResolver';
import { orderedPaper } from '../utils/orderedPaper';
import { paperColor, hasTransparentPaper } from '../utils/canvasPaper';
import { viewportLayer } from './canvas/infiniteView';
import { navigatorCelBounds } from './canvas/navigatorBounds';
import { frameSlices } from '../utils/frameRenderer';
import './NavigatorPanel.css';

type Box = { x:number; y:number; w:number; h:number };
function* bounds(s: ReturnType<typeof store.getState>) {
  const w=s.canvasWidth, h=s.canvasHeight;
  if (!s.infiniteCanvas) return {x:0,y:0,w,h};
  let x=0,y=0,right=w,bottom=h;
  let deadline=performance.now()+4;
  const expired=()=>performance.now()>=deadline;
  const reset=()=>{deadline=performance.now()+4};
  for(const layer of s.layers){
    if(expired()){yield;reset()}
    if(layer.type!=='drawing')continue;
    const strokes=getEffectiveFrameStrokes(layer,s.currentFrame);
    if(!strokes.length)continue;
    const k=getInterpolatedLayerTransform(layer,s.currentFrame);
    const m=new DOMMatrix().translate(w/2+k.x,h/2+k.y).rotate(k.rotation).scale(k.scale).translate(-w/2,-h/2);
    const b=yield* navigatorCelBounds(strokes,m,k.scale,expired,reset);
    x=Math.min(x,b.left);y=Math.min(y,b.top);
    right=Math.max(right,b.right);bottom=Math.max(bottom,b.bottom);
  }
  return {x,y,w:right-x,h:bottom-y};
}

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
  const {zoom,rotation,flipX,panX,panY}=store(useShallow(s=>({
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
    const buffer=document.createElement('canvas');
    let retry=false;
    let loading:ReturnType<typeof exportImages>|undefined;
    function runPreview(step:()=>void, continuation=false){
      const current=store.getState();
      if(current.isPlaying || completedScene!==current.activeSceneId || !window.requestIdleCallback){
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
      timer=0;
      waitingForEdit=false;
      if(drawing()){timer=window.setTimeout(begin,editDelay);return}
      runPreview(paint);
    }
    function paint(){
      if (drawing()) { timer=window.setTimeout(begin,editDelay); return; }
      dirty=false; queuedSince=0;
      const currentScene=store.getState(), source=artworkLayers(currentScene.layers);
      const comparing=usePostComparison.getState().owner !== null;
      const s={...currentScene, layers:comparing ? originalLayers(source) : source};
      let missing=false;
      let partial:(()=>void)|undefined;
      const job=compose();
      function* compose(){
        const area=yield* bounds(s);
        const fitScale=Math.min(640/area.w,480/area.h,w*devicePixelRatio/area.w,h*devicePixelRatio/area.h);
        const width=Math.max(1,Math.round(area.w*fitScale)), height=Math.max(1,Math.round(area.h*fitScale));
        // Compose before reduction, with a bounded intermediate for large pages.
        const scale=s.infiniteCanvas ? fitScale : Math.min(1,Math.sqrt(1920*1080/(area.w*area.h)),8192/Math.max(area.w,area.h));
        const native=!s.infiniteCanvas && scale===1;
        const post=!comparing && hasActivePostProcess(s.postProcess) ? s.postProcess : null;
        const paper=paperColor(s);
        const inStack=!!paper && !!orderedPaper(s.layers);
        const separatePaper=post && !inStack && hasTransparentPaper(s);
        let view=new DOMMatrix().scale(scale).translate(-area.x,-area.y);
        const camera=s.cameraViewMode && getActiveCameraLayer(s.layers);
        if(camera && !native){
          const cam=getInterpolatedCamera(camera,s.currentFrame);
          view=view.translate(s.canvasWidth/2,s.canvasHeight/2)
            .scale(Math.min(8,Math.max(.2,cam.zoom||1))).rotate(-cam.rotation)
            .translate(-s.canvasWidth/2-cam.x,-s.canvasHeight/2-cam.y);
        }
        const processed = !comparing && !s.infiniteCanvas && !s.isPlaying && !s.cameraViewMode &&
          !s.lightTable && !s.hsvPreview && !s.levelsPreview && !s.blurPreview &&
          !(window as Window & {__disableSharedProjection?:boolean}).__disableSharedProjection && borrowPost(s);
        if (processed) {
          present(processed);
          return;
        }
        const slices=frameSlices(buffer,s.layers,s.currentFrame,Math.max(1,Math.round(area.w*scale)),Math.max(1,Math.round(area.h*scale)),
          separatePaper?null:paper,native && !!camera,post,undefined,{scale,native,
            share:camera || s.infiniteCanvas || s.isPlaying ? undefined : (ctx,stack,i,paper)=>
              drawSharedBand(ctx,stack,i,s.layers,s.currentFrame,s.canvasWidth,s.canvasHeight,scale,paper),
            painter:layer=>{
            const paint=native ? renderStroke : viewportLayer(view,s.canvasWidth,s.canvasHeight,
              getInterpolatedLayerTransform(layer,s.currentFrame)).paintCommitted;
            return (ctx,stroke)=>{
              if(stroke.imageDataUrl){
                const image=getCachedImage(stroke.imageDataUrl);
                if(!image.complete){missing=true;return}
              }
              paint(ctx,stroke);
            };
          }});
        let lastPreview = performance.now();
        function present(source=buffer) {
          if(el.width!==width)el.width=width;
          if(el.height!==height)el.height=height;
          const ctx=el.getContext('2d')!;
          ctx.clearRect(0,0,width,height);
          if((separatePaper || (source!==buffer && !post)) && paper && !inStack){ctx.fillStyle=paper;ctx.fillRect(0,0,width,height)}
          ctx.imageSmoothingQuality='high';
          ctx.drawImage(source,0,0,width,height);
          setBox(previous =>
            previous.x === area.x && previous.y === area.y &&
            previous.w === area.w && previous.h === area.h ? previous : area
          );
        }
        if(!post && completedScene!==s.activeSceneId) partial=()=>{
          if(performance.now()-lastPreview>100){present();lastPreview=performance.now()}
        };
        yield* slices;
        present();
      }
      function advance() {
        raf=timer=0;
        const current=store.getState();
        const superseded = !skippedRefresh && dirty && !current.isPlaying && completedScene === s.activeSceneId &&
          artworkLayers(current.layers) !== source;
        const changedComparison = comparing !== (usePostComparison.getState().owner !== null);
        if (changedComparison || current.activeSceneId !== s.activeSceneId || superseded) {
          job.return();
          skippedRefresh = current.activeSceneId === s.activeSceneId;
          schedule(changedComparison);
          return;
        }
        if (drawing()) {
          timer = window.setTimeout(()=>{
            timer=0;
            if(drawing()) advance();
            else runPreview(advance);
          }, editDelay);
          return;
        }
        if (!job.next().done) {
          partial?.();
          runPreview(advance,true);
          return;
        }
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
      advance();
    }
    function drawing(){return (window as Window & {__celsketchDrawing?:boolean}).__celsketchDrawing}
    function schedule(compare = false){
      dirty=true;
      const current=store.getState();
      // Coalesce rapid edits even without post effects. Keep the first
      // preview and playback responsive, and bound the delay during bursts.
      const defer=!current.isPlaying && completedScene===current.activeSceneId;
      // Never cancel the resume timer of a suspended frame.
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
    const stopComparison=usePostComparison.subscribe(() => schedule(true));
    const unsub=store.subscribe((s,p)=>{
      if(s.isPlaying!==p.isPlaying||artworkLayers(s.layers)!==artworkLayers(p.layers)||s.currentFrame!==p.currentFrame||s.activeSceneId!==p.activeSceneId||
        s.infiniteCanvas!==p.infiniteCanvas||s.postProcess!==p.postProcess||s.cameraViewMode!==p.cameraViewMode||
        s.canvasWidth!==p.canvasWidth||s.canvasHeight!==p.canvasHeight){
          if (s.activeSceneId!==p.activeSceneId) setLoadingPreview(true);
          retry=false;
          loading?.release();
          loading=undefined;
          schedule();
        }
    });
    raf=requestAnimationFrame(()=>{raf=0;begin()});
    return ()=>{
      if(idle!==undefined)window.cancelIdleCallback(idle);
      cancelAnimationFrame(raf);clearTimeout(timer);unsub();stopComparison();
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
  function magnify(factor:number){
    const s=store.getState();
    s.setZoom(zoom*factor);
    const actual=store.getState().zoom/zoom;
    s.setPan(panX*actual,panY*actual);
  }
  function fit(){
    const s=store.getState();
    const a=rotation*Math.PI/180,c=Math.abs(Math.cos(a)),d=Math.abs(Math.sin(a));
    s.setZoom(.94*Math.min(vw/(box.w*c+box.h*d),vh/(box.h*c+box.w*d)));
    const p=viewMatrix().transformPoint({x:box.x+box.w/2,y:box.y+box.h/2});
    s.setPan(panX-p.x,panY-p.y);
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
      <button title="Enquadrar cena" onClick={fit}><Scan size={15}/></button>
    </footer>
  </div>;
}
