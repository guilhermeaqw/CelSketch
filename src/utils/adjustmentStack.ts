import type {DrawingLayer, PostProcessSettings} from '../types/harmony';
import {applyPostProcessToCanvas, hasActivePostProcess} from './postProcessUtils';
import {getLayerEffectiveOpacity} from './layerState.ts';
import {applyTonalCurve} from './tonalCurve';
import {expandRect, postHalo} from '../tiles/postHalo';
import {applyPostProcessWebGL, softwarePostActive} from './webglPostProcess';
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
    ...(pp.focusBlur ? {focusBlur:pp.focusBlur*scale} : {}),
    motionBlur: Math.min(28, pp.motionBlur) * scale,
    chromaticAberration: Math.min(24, pp.chromaticAberration) * scale
  });
}

export function applyAdjustment(
  ctx: CanvasRenderingContext2D, layer: DrawingLayer, layers: DrawingLayer[], frame: number,
  drawMask: (ctx: CanvasRenderingContext2D, source: DrawingLayer, op: GlobalCompositeOperation, asMask: boolean) => unknown,
  scale = 1, paper?: string | null,
  // Output document rectangle: only it is written. The source must be
  // valid one halo (blur + post reach) beyond it; spatial passes sample
  // that ring instead of scanning the full canvas. Callers that only
  // have the rectangle itself valid must pass it only for per-pixel
  // adjustments, exactly as before.
  region?: { x: number; y: number; width: number; height: number }
){
  const e=layer.effects;
  const opacity=getLayerEffectiveOpacity(layer,layers,frame);
  const post = layer.adjustment ? layer.postProcess : undefined;
  const tonal = e && (e.blur || (e.curveMid ?? 128) !== 128 || e.curvePoints?.length);
  if (!opacity || (!tonal && !hasActivePostProcess(post))) return;
  const source=ctx.canvas;
  const blurHalo = e?.blur ? Math.ceil(3 * Math.abs(e.blur)) + 2 : 0;
  const postReach = postHalo(post);
  const r = region && scale === 1 && region.width > 0 && region.height > 0 &&
    region.width * region.height < source.width * source.height &&
    !e?.glow && !e?.dropShadow
    ? expandRect(region, 0, source.width, source.height) : undefined;
  const sourceRect = r ? expandRect(r, blurHalo + postReach, source.width, source.height) : undefined;
  // The legacy full-scene pass includes opaque paper. Leave transparent
  // output and clipped groups untouched so their alpha stays independent.
  if (paper && hasActivePostProcess(post) && !layer.clippingMask && !layer.maskLayerId) {
    ctx.save();
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = paper;
    if (sourceRect) ctx.fillRect(sourceRect.x, sourceRect.y, sourceRect.width, sourceRect.height);
    else ctx.fillRect(0, 0, source.width, source.height);
    ctx.restore();
  }
  // A full-strength vignette needs only the current pixel. Lower layers and
  // their masks are already composed, so no copy of the stack is needed.
  if (opacity === 1 && !layer.clippingMask && !layer.maskLayerId && !tonal &&
      post?.enabled && post.vignette > 0 && !post.focusBlur && !post.motionBlur && !post.chromaticAberration &&
      !post.bloomIntensity && !post.filmGrain && ctx.globalAlpha === 1 &&
      ctx.filter === 'none' && ctx.getTransform().isIdentity) {
    if (r && post) {
      // Regional vignette: software clip keeps the exact draft pixels;
      // the CPU pass is the fallback and writes only the output rect.
      if (!(softwarePostActive() && applyPostProcessWebGL(source, post, { revision: {}, write: r }))) {
        applyPostProcessToCanvas(source, post, { revision: {}, write: r, cpuOnly: true });
      }
    } else applyScaledPost(source, post, scale);
    return;
  }
  // Filtered pixels must be valid where the post pass samples them:
  // the output rect grown by the post reach. Blur/tonal in turn sample
  // the source ring beyond that.
  const filteredRect = r ? expandRect(r, postReach, source.width, source.height) : undefined;
  const result=prepare(filtered??=document.createElement('canvas'),source.width,source.height, !!r);
  if (filteredRect) result.clearRect(filteredRect.x, filteredRect.y, filteredRect.width, filteredRect.height);
  result.save();
  if (filteredRect) {
    result.beginPath();
    result.rect(filteredRect.x, filteredRect.y, filteredRect.width, filteredRect.height);
    result.clip();
  }
  if (e && e.blur > 0) result.filter = 'blur(' + e.blur * scale + 'px)';
  const tonalSource = applyTonalCurve(source,e?.curveMid,e?.curvePoints, sourceRect);
  if (sourceRect) result.drawImage(tonalSource, sourceRect.x, sourceRect.y, sourceRect.width, sourceRect.height,
    sourceRect.x, sourceRect.y, sourceRect.width, sourceRect.height);
  else result.drawImage(tonalSource,0,0);
  result.restore();
  if (r && hasActivePostProcess(post)) {
    // The filtered canvas has no GPU revision chain, so the regional
    // pass runs on CPU over the output rect plus its halo ring.
    applyPostProcessToCanvas(result.canvas, post, { revision: {}, write: r, cpuOnly: true });
  } else if (!r) {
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
