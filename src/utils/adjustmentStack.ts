import {outlined} from './layerOutline';
import {filterPass} from './liveFilterPass';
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
    ...(pp.creativeStyle ? {creativeSize:(pp.creativeSize??24)*scale} : {}),
    ...(pp.glitchShift ? {glitchShift:pp.glitchShift*scale, glitchSize:(pp.glitchSize??32)*scale} : {}),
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
  const live=e?.filter;
  if(live?.frame!==undefined && live.frame!==frame)return;
  const external=!!(e?.glow||e?.dropShadow||e?.outline?.enabled);
  const tonal = e && (external || live || e.blur || (e.curveMid ?? 128) !== 128 || e.curvePoints?.length);
  if (!opacity || (!tonal && !hasActivePostProcess(post))) return;
  const source=ctx.canvas;
  const blurHalo = e?.blur ? Math.ceil(3 * Math.abs(e.blur)) + 2 : 0;
  const postReach = postHalo(post);
  const r = region && scale === 1 && region.width > 0 && region.height > 0 &&
    region.width * region.height < source.width * source.height &&
    !external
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
  // Full-strength bloom already owns the isolated composition. Its regional CPU
  // pass writes only r, reading the halo from the surrounding valid pixels.
  if(post?.enabled && (post.bloomIntensity>0 || post.glitchShift || post.creativeStyle) && !post.motionBlur && !post.focusBlur &&
      opacity===1 && !layer.clippingMask && !layer.maskLayerId && !tonal &&
      ctx.globalAlpha===1 && ctx.filter==='none' && ctx.getTransform().isIdentity){
    if(r){
      if(softwarePostActive() || !applyPostProcessWebGL(source,post,{revision:{},write:r,isolated:true}))
        applyPostProcessToCanvas(source,post,{revision:{},write:r,cpuOnly:true});
    }
    else applyScaledPost(source,post,scale);
    return;
  }
  // A full-strength vignette needs only the current pixel. Lower layers and
  // their masks are already composed, so no copy of the stack is needed.
  if (opacity === 1 && !layer.clippingMask && !layer.maskLayerId && !tonal &&
      post?.enabled && post.vignette > 0 && !post.creativeStyle && !post.glitchShift && !post.focusBlur && !post.motionBlur && !post.chromaticAberration &&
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
  // At full strength the transformed pixels already include source alpha.
  // Skip the second full-size scratch buffer and two blend passes.
  if (opacity === 1 && !layer.clippingMask && !layer.maskLayerId && !external && !e?.blur &&
      !hasActivePostProcess(post) && !live && e && ctx.filter==='none' && ctx.getTransform().isIdentity) {
    const pixels=applyTonalCurve(source,e.curveMid,e.curvePoints,r);
    if(pixels===source)return;
    ctx.save();
    ctx.globalAlpha=1;
    ctx.globalCompositeOperation='copy';
    if(r){
      ctx.beginPath();
      ctx.rect(r.x,r.y,r.width,r.height);
      ctx.clip();
      ctx.drawImage(pixels,r.x,r.y,r.width,r.height,r.x,r.y,r.width,r.height);
    }else ctx.drawImage(pixels,0,0);
    ctx.restore();
    return;
  }
  // Filtered pixels must be valid where the post pass samples them:
  // the output rect grown by the post reach. Blur/tonal in turn sample
  // the source ring beyond that.
  const filteredRect = r ? expandRect(r, postReach, source.width, source.height) : undefined;
  const result=prepare(filtered??=document.createElement('canvas'),source.width,source.height, !!r);
  if (filteredRect) result.clearRect(filteredRect.x, filteredRect.y, filteredRect.width, filteredRect.height);
  if(live)filterPass(source,result,live,scale,r);
  else {
  result.save();
  if (filteredRect) {
    result.beginPath();
    result.rect(filteredRect.x, filteredRect.y, filteredRect.width, filteredRect.height);
    result.clip();
  }
  if (e && e.blur > 0) result.filter = 'blur(' + e.blur * scale + 'px)';
  if(external && e){
    const passes=[];
    if(e.blur)passes.push('blur('+e.blur*scale+'px)');
    if(e.glow)passes.push('drop-shadow(0 0 '+e.glow*scale+'px '+e.glowColor+')');
    if(e.dropShadow)passes.push('drop-shadow('+6*scale+'px '+6*scale+'px '+8*scale+'px rgba(0,0,0,0.45))');
    result.filter=passes.join(' ')||'none';
  }
  const tonalSource = outlined(applyTonalCurve(source,e?.curveMid,e?.curvePoints, sourceRect),e?.outline,scale);
  if (sourceRect) result.drawImage(tonalSource, sourceRect.x, sourceRect.y, sourceRect.width, sourceRect.height,
    sourceRect.x, sourceRect.y, sourceRect.width, sourceRect.height);
  else result.drawImage(tonalSource,0,0);
  result.restore();
  }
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
    if(r){
      result.beginPath();
      result.rect(r.x,r.y,r.width,r.height);
      result.clip();
    }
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
  // Spatial filters on an isolated group must replace its alpha too.
  // Source-atop preserves the original hard silhouette on flat ink.
  if(layer.clippingMask && !external && live?.kind!=='blur' && !e?.blur){
    ctx.globalCompositeOperation='source-atop';
  }else if(opacity===1&&!mask){
    ctx.globalCompositeOperation='copy';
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
