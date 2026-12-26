import type {DrawingLayer,PostProcessSettings} from '../../types/harmony';
import {canShade} from '../../utils/creativeShader';
import {postChain} from '../../utils/webglPostProcess';
import {expandRect,postHalo,type Rect} from '../../tiles/postHalo';

// Only opaque, unmasked, consecutive document passes can bypass the
// intermediate Canvas2D alpha conversion. Fall back before writing on failure.
export function paintPostChain(ctx:CanvasRenderingContext2D, stack:DrawingLayer[], start:number,
  end:number, region:(layer:DrawingLayer)=>Rect|undefined){
  if(start+1>=end||!stack[start+1].postProcess||ctx.globalAlpha!==1||ctx.filter!=='none'||
     !ctx.getTransform().isIdentity)return start;
  const passes:{post:PostProcessSettings;write?:Rect}[]=[];
  for(let i=start;i<end;i++){
    const l=stack[i],e=l.effects,p=l.postProcess;
    if(!l.adjustment||!l.visible||l.parentId||l.clippingMask||l.maskLayerId||l.opacity!==1||
      l.keyframes&&Object.keys(l.keyframes).length||!p?.enabled||(p.creativeStyle?!canShade(p):!p.bloomIntensity&&!p.glitchShift)||p.focusBlur||p.motionBlur||
      e?.filter||e?.blur||e?.dropShadow||e?.glow||e?.outline?.enabled||
      (e?.curveMid??128)!==128||e?.curvePoints?.length)break;
    passes.push({post:p,write:region(l)});
  }
  if(passes.length<2)return start;
  const {width,height}=ctx.canvas;
  const first=passes[0];
  const rect=first.write?expandRect(first.write,postHalo(first.post),width,height):{x:0,y:0,width,height};
  ctx.save();
  ctx.globalCompositeOperation='destination-over';
  ctx.fillStyle='#fff';
  ctx.fillRect(rect.x,rect.y,rect.width,rect.height);
  ctx.restore();
  return postChain(ctx.canvas,passes)?start+passes.length:start;
}
