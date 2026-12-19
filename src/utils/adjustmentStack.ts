import type {DrawingLayer, PostProcessSettings} from '../types/harmony';
import {applyPostProcessToCanvas, hasActivePostProcess} from './postProcessUtils';
import {getLayerEffectiveOpacity} from './layerState.ts';
import {applyTonalCurve} from './tonalCurve';
export {compositionOrder} from './drawnStack.ts';

// Shared between viewport and export. Compose in document coordinates so the
// camera, paper, grid and other overlays never become part of an adjustment.
let stack:HTMLCanvasElement|undefined;
let maskCanvas:HTMLCanvasElement|undefined;
let filtered:HTMLCanvasElement|undefined;
function prepare(canvas:HTMLCanvasElement,w:number,h:number, deferClear=false){
  if(canvas.width!==w)canvas.width=w;
  if(canvas.height!==h)canvas.height=h;
  const ctx=canvas.getContext('2d')!;
  if (!deferClear) ctx.clearRect(0,0,w,h);
  return ctx;
}
export function beginAdjustmentStack(target:CanvasRenderingContext2D,layers:DrawingLayer[],w:number,h:number, owner?:{current:HTMLCanvasElement|null}, deferClear=false){
  if(!layers.some(l=>l.adjustment&&l.visible&&!l.clippingMask))return target;
  if (owner) return prepare(owner.current ??= document.createElement('canvas'), w, h, deferClear);
  return prepare(stack??=document.createElement('canvas'),w,h,deferClear);
}

export function applyScaledPost(canvas: HTMLCanvasElement, pp?: PostProcessSettings | null, scale = 1) {
  if (!pp || !hasActivePostProcess(pp)) return;
  applyPostProcessToCanvas(canvas, scale === 1 ? pp : {
    ...pp,
    bloomRadius: (pp.bloomRadius || 14) * scale,
    motionBlur: Math.min(28, pp.motionBlur) * scale,
    chromaticAberration: Math.min(24, pp.chromaticAberration) * scale
  });
}

export function applyAdjustment(
  ctx: CanvasRenderingContext2D, layer: DrawingLayer, layers: DrawingLayer[], frame: number,
  drawMask: (ctx: CanvasRenderingContext2D, source: DrawingLayer, op: GlobalCompositeOperation, asMask: boolean) => unknown,
  scale = 1, paper?: string | null,
  // Changed document rectangle: mask/tonal work stays inside it. Spatial
  // post (bloom/motion/chromatic) and blur sample neighbours, so those
  // keep the full pass; vignette/grain are per-pixel and stay regional.
  region?: { x: number; y: number; width: number; height: number }
){
  const e=layer.effects;
  const opacity=getLayerEffectiveOpacity(layer,layers,frame);
  const post = layer.adjustment ? layer.postProcess : undefined;
  const tonal = e && (e.blur || (e.curveMid ?? 128) !== 128 || e.curvePoints?.length);
  if (!opacity || (!tonal && !hasActivePostProcess(post))) return;
  const source=ctx.canvas;
  // The legacy full-scene pass includes opaque paper. Leave transparent
  // output and clipped groups untouched so their alpha stays independent.
  if (paper && hasActivePostProcess(post) && !layer.clippingMask && !layer.maskLayerId) {
    ctx.save();
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = paper;
    ctx.fillRect(0, 0, source.width, source.height);
    ctx.restore();
  }
  // A full-strength vignette needs only the current pixel. Lower layers and
  // their masks are already composed, so no copy of the stack is needed.
  if (opacity === 1 && !layer.clippingMask && !layer.maskLayerId && !tonal &&
      post?.enabled && post.vignette > 0 && !post.motionBlur && !post.chromaticAberration &&
      !post.bloomIntensity && !post.filmGrain && ctx.globalAlpha === 1 &&
      ctx.filter === 'none' && ctx.getTransform().isIdentity) {
    applyScaledPost(source, post, scale);
    return;
  }
  const spatial = (e && e.blur > 0) ||
    (post?.enabled && (post.bloomIntensity > 0 || post.motionBlur > 0.5 || post.chromaticAberration > 0));
  const r = region && region.width > 0 && region.height > 0 && !spatial ? region : undefined;
  const result=prepare(filtered??=document.createElement('canvas'),source.width,source.height, !!r);
  if (r) result.clearRect(r.x, r.y, r.width, r.height);
  result.save();
  if (e && e.blur > 0) result.filter = 'blur(' + e.blur * scale + 'px)';
  const tonalSource = applyTonalCurve(source,e?.curveMid,e?.curvePoints, r);
  if (r) result.drawImage(tonalSource, r.x, r.y, r.width, r.height, r.x, r.y, r.width, r.height);
  else result.drawImage(tonalSource,0,0);
  result.restore();
  // Per-pixel post (vignette/grain) on a regional result would still scan
  // the full filtered canvas; only run it regionally via the dirty rect.
  if (r && hasActivePostProcess(post)) {
    applyPostProcessToCanvas(result.canvas, post, { revision: {}, dirty: r });
  } else {
    applyScaledPost(result.canvas, post, scale);
  }
  const sourceMask=layer.maskLayerId&&layers.find(l=>l.id===layer.maskLayerId&&l.type==='drawing'&&!l.adjustment);
  const mask=sourceMask?prepare(maskCanvas??=document.createElement('canvas'),source.width,source.height, !!r):null;
  if(mask&&sourceMask){
    if (r) {
      mask.clearRect(r.x, r.y, r.width, r.height);
      mask.save();
      mask.beginPath();
      mask.rect(r.x, r.y, r.width, r.height);
      mask.clip();
      drawMask(mask,sourceMask,'source-over',true);
      mask.restore();
    } else {
      drawMask(mask,sourceMask,'source-over',true);
    }
    result.save();
    result.globalCompositeOperation='destination-in';
    if (r) result.drawImage(mask.canvas, r.x, r.y, r.width, r.height, r.x, r.y, r.width, r.height);
    else result.drawImage(mask.canvas,0,0);
    result.restore();
  }
  ctx.save();
  if (r) {
    ctx.beginPath();
    ctx.rect(r.x, r.y, r.width, r.height);
    ctx.clip();
  }
  if(layer.clippingMask){
    ctx.globalCompositeOperation='source-atop';
  }else{
    // Interpolate premultiplied channels including alpha for partial opacity.
    ctx.globalCompositeOperation='destination-out';
    ctx.globalAlpha=opacity;
    ctx.fillStyle='#000';
    if(mask && r)ctx.drawImage(mask.canvas,r.x,r.y,r.width,r.height,r.x,r.y,r.width,r.height);
    else if(mask)ctx.drawImage(mask.canvas,0,0);
    else if(r)ctx.fillRect(r.x,r.y,r.width,r.height);
    else ctx.fillRect(0,0,source.width,source.height);
    ctx.globalCompositeOperation='lighter';
  }
  ctx.globalAlpha=opacity;
  if (r) ctx.drawImage(result.canvas,r.x,r.y,r.width,r.height,r.x,r.y,r.width,r.height);
  else ctx.drawImage(result.canvas,0,0);
  ctx.restore();
}
