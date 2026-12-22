import { onlyMixesTransparency } from '../../utils/strokeAssets';
import { previewTargets } from '../../utils/variableRibbon';
import type { useHarmonyStore } from '../../store/useHarmonyStore';
import type { DrawingLayer, Stroke } from '../../types/harmony';
import { filterTargetIds } from '../../store/filterTargets';
import { drawPreviewBitmap } from '../../utils/layerBitmapGovernor';
import { getEffectiveCelSourceFrame, renderStroke, getInterpolatedLayerTransform, getEffectiveFrameStrokes } from '../../utils/canvasRenderer';
import { bandAssetsReady, getCachedImage } from '../../utils/layerResolver';
import { applyHslToCanvas, isNoopHsv } from '../../utils/hsvUtils';
import { applyLevelsToCanvas, isNoopLevels } from '../../utils/levelsUtils';
import { applyBlurToCanvas, isNoopBlur } from '../../utils/blurUtils';
import { applyTonalCurve } from '../../utils/tonalCurve';
import { traceSelectionPath } from '../../utils/selectionUtils';
import { viewportLayer } from './infiniteView';

type Scene = ReturnType<typeof useHarmonyStore.getState>;
type Context = CanvasRenderingContext2D;
type Paint = (ctx:Context, stroke:Stroke)=>void;

export function navigatorPainter(layer:DrawingLayer, s:Scene, view:DOMMatrix|null, missing:()=>void, minimumRatio=1):Paint {
  if (onlyMixesTransparency(getEffectiveFrameStrokes(layer,s.currentFrame))) return ()=>{};
  const projected = view && viewportLayer(view,s.canvasWidth,s.canvasHeight,
    getInterpolatedLayerTransform(layer,s.currentFrame));
  const paint = projected?.paintCommitted ?? renderStroke;
  let borrowed: boolean | undefined;
  return (ctx,stroke)=>{
    // Each painter owns one complete cel. Masks, curves, blending and
    // preview filters still run once on the uncomposited pixels.
    if (projected && borrowed === undefined && !s.infiniteCanvas && !s.cameraViewMode && !s.isPlaying) {
      borrowed = drawPreviewBitmap(ctx,layer.id,getEffectiveCelSourceFrame(layer,s.currentFrame) || s.currentFrame,
        getEffectiveFrameStrokes(layer,s.currentFrame),projected.matrix,minimumRatio);
    }
    if (borrowed) return;
    if(stroke.imageDataUrl && !getCachedImage(stroke.imageDataUrl).complete){
      missing();
      return;
    }
    previewTargets.add(ctx);
    try { paint(ctx,stroke); } finally { previewTargets.delete(ctx); }
  };
}

// Keep only reduced, unfiltered pixels. Never retain the renderer's scratch
// across a yield. Layer identity alone is insufficient for camera and cel changes.
export class NavigatorFilters {
  private raw = new Map<DrawingLayer,HTMLCanvasElement>();
  private output = document.createElement('canvas');
  private key = '';
  private bytes = 0;

  release(){
    for(const canvas of this.raw.values()) canvas.width=canvas.height=0;
    this.raw.clear();
    this.bytes=0;
    this.output.width=this.output.height=0;
  }

  prepare(s:Scene, view:DOMMatrix|null, scale:number, painter:(layer:DrawingLayer)=>Paint){
    const key=[s.activeSceneId,s.currentFrame,s.canvasWidth,s.canvasHeight,scale,view?.toString()].join('/');
    if(this.key!==key){ this.release(); this.key=key; }
    const hsv=s.hsvPreview && !isNoopHsv(s.hsvPreview) ? s.hsvPreview : null;
    const levels=s.levelsPreview && !isNoopLevels(s.levelsPreview) ? s.levelsPreview : null;
    const blur=s.blurPreview && !isNoopBlur(s.blurPreview) ? s.blurPreview : null;
    const targets=filterTargetIds(s.layers,s.activeLayerId,s.selectedLayerIds);
    const originals=new Map<DrawingLayer,DrawingLayer>();
    const layers=s.layers.map(layer=>{
      if(!((hsv || levels) && targets.has(layer.id)) && !(blur && layer.id===s.activeLayerId)) return layer;
      // Stage applies the curve before the interactive adjustment. Suppress
      // the second curve in frameSlices without touching the document.
      const effects=layer.effects;
      const proxy=effects ? {...layer,effects:{...effects,curveMid:128,curvePoints:undefined}} : layer;
      originals.set(proxy,layer);
      return proxy;
    });

    const filter=(ctx:Context, layer:DrawingLayer)=>{
      const color=targets.has(layer.id) && (hsv || levels);
      const adjustment=color || blur;
      if(!adjustment) return;
      const src=applyTonalCurve(ctx.canvas,layer.effects?.curveMid,layer.effects?.curvePoints);
      const dst=this.output;
      if(color && hsv) applyHslToCanvas(src,dst,hsv);
      else if(color && levels) applyLevelsToCanvas(src,dst,levels);
      else if(blur){
        // viewportLayer already baked the camera and layer transform into
        // the ink. Map distances and direction, but keep radial strength.
        const k=getInterpolatedLayerTransform(layer,s.currentFrame);
        const x=s.canvasWidth/2,y=s.canvasHeight/2;
        const matrix=view?.translate(x+k.x,y+k.y).rotate(k.rotation).scale(k.scale).translate(-x,-y);
        if(!matrix) applyBlurToCanvas(src,dst,blur);
        else if(blur.mode==='radial'){
          const center=matrix.transformPoint({x:blur.centerX*s.canvasWidth,y:blur.centerY*s.canvasHeight});
          applyBlurToCanvas(src,dst,{...blur,centerX:center.x/src.width,centerY:center.y/src.height});
        } else {
          applyBlurToCanvas(src,dst,{...blur,radius:blur.radius*Math.hypot(matrix.a,matrix.b),
            angle:blur.angle+Math.atan2(matrix.b,matrix.a)*180/Math.PI});
        }
      }
      const polys=s.activeSelectionPolys;
      ctx.save();
      if(!adjustment.allFrames && polys?.length && (!color || targets.size<=1)){
        if(src!==ctx.canvas){
          ctx.clearRect(0,0,src.width,src.height);
          ctx.drawImage(src,0,0);
        }
        ctx.save();
        if(view) ctx.setTransform(view);
        else {
          const k=getInterpolatedLayerTransform(layer,s.currentFrame);
          const x=s.canvasWidth/2,y=s.canvasHeight/2;
          ctx.translate(x,y);
          ctx.scale(1/k.scale,1/k.scale);
          ctx.rotate(-k.rotation*Math.PI/180);
          ctx.translate(-x-k.x,-y-k.y);
        }
        traceSelectionPath(ctx,polys,s.activeSelectionInverted,s.canvasWidth,s.canvasHeight);
        ctx.restore();
        ctx.clip('evenodd');
      }
      ctx.clearRect(0,0,dst.width,dst.height);
      ctx.drawImage(dst,0,0);
      ctx.restore();
    };

    return {layers,painter:(proxy:DrawingLayer):Paint=>{
      const layer=originals.get(proxy) ?? proxy;
      const strokes=getEffectiveFrameStrokes(layer,s.currentFrame);
      const cached=this.raw.get(layer);
      const paint=cached ? undefined : painter(layer);
      let count=0;
      // Both incremental and mask paths call the painter once per stroke
      // in cel order. Finish the layer before opacity, clipping and blending.
      return (ctx,stroke)=>{
        paint?.(ctx,stroke);
        if(++count!==strokes.length) return;
        if(cached) ctx.drawImage(cached,0,0);
        else {
          const {width,height}=ctx.canvas;
          const bytes=width*height*4;
          if(this.bytes+bytes<=12*1024*1024 && bandAssetsReady(layer,s.currentFrame)){
            const copy=document.createElement('canvas');
            copy.width=width;
            copy.height=height;
            copy.getContext('2d')!.drawImage(ctx.canvas,0,0);
            this.raw.set(layer,copy);
            this.bytes+=bytes;
          }
        }
        const original=originals.get(proxy);
        if(original) filter(ctx,original);
      };
    }};
  }
}
