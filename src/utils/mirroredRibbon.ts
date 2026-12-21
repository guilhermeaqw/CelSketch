import type { Stroke, SymmetrySettings } from '../types/harmony';
import { canAppendRibbon } from '../tiles/eligibility';
import { symmetryCenter } from './symmetry';
import { invalidateRibbonAppend, paintRibbonAppend, ribbonSurface } from './ribbonAppend';
import { makeRibbonRadius } from './paintBrush';
import { ribbonInk } from './pressureInk';
import { strokeCurve } from './strokeCurve';
import { fillTwoCircleCapsule, forEachRibbonCapsule } from './variableRibbon';

// Only axis reflections that map the pixel grid onto itself can use one
// bounded ink surface. Off-centre reflections may bring off-page ink back.
export function paintMirroredRibbon(
  ctx: CanvasRenderingContext2D, stroke: Stroke, base: () => HTMLCanvasElement | null,
  key: string, settings: SymmetrySettings, buffer: {current: HTMLCanvasElement | null}, finalize = false
) {
  const { width, height } = ctx.canvas;
  const { mode } = settings;
  if (mode === 'radial' || !canAppendRibbon(stroke) || stroke.dabErase ||
      width * height > 4096 * 4096) return false;
  const flipX = mode !== 'horizontal', flipY = mode !== 'vertical';
  const {x, y} = symmetryCenter(settings, width, height);
  if ((flipX && x * 2 !== width) || (flipY && y * 2 !== height)) return false;
  const p = stroke.pressureMapping;
  if (p && [p.sizeCode,p.inkCode,p.shapeCode].some(code =>
    code?.some(n => n.kind === 'noise' || n.kind === 'random'))) return false;

  const ink = buffer.current ??= document.createElement('canvas');
  if (ink.width !== width || ink.height !== height) {
    ink.width = width;
    ink.height = height;
    invalidateRibbonAppend(ink);
  }
  const target = ink.getContext('2d');
  if (!target || target.isContextLost?.()) return false;
  const erase = stroke.tool === 'eraser';
  const mask: Stroke = { ...stroke, opacity: 1, alphaLock: false,
    ...(erase ? { tool: 'brush', color: '#000000' } : {}) };
  let valid = true;
  const painted = paintRibbonAppend(target, mask, () => null, ['mirror',key,mode,stroke.tool,stroke.opacity,stroke.alphaLock].join(':'), (rect, reset) => {
    if (finalize && mask.pressureMapping) {
      valid = sealInk(ctx, target, mask, stroke, base, flipX, flipY);
      return;
    }
    if (!rect && !reset) return;
    ctx.save();
    try {
      ctx.resetTransform();
      // Merge overlaps along each axis. These integer rectangles are disjoint,
      // so crossings receive opacity once per pass without a complex GPU clip.
      const xs = !reset && rect ? spans(rect.x,rect.width,width,flipX) : [[0,width]];
      const ys = !reset && rect ? spans(rect.y,rect.height,height,flipY) : [[0,height]];
      const bg = base();
      for (const [x,w] of xs) for (const [y,h] of ys) {
        ctx.clearRect(x,y,w,h);
        if (bg) ctx.drawImage(bg,x,y,w,h,x,y,w,h);
      }
      ctx.globalAlpha = stroke.opacity;
      ctx.globalCompositeOperation = erase ? 'destination-out' : stroke.alphaLock ? 'source-atop' : 'source-over';
      // The union is invariant under either reflection.
      const draw = () => {
        for (const [x,w] of xs) for (const [y,h] of ys) ctx.drawImage(ink,x,y,w,h,x,y,w,h);
      };
      draw();
      if (flipX) { ctx.setTransform(-1,0,0,1,width,0); draw(); }
      if (flipY) { ctx.setTransform(1,0,0,-1,0,height); draw(); }
      if (flipX && flipY) { ctx.setTransform(-1,0,0,-1,width,height); draw(); }
    } finally {
      ctx.restore();
    }
  });
  return painted && valid;
}

// The live opacity field uses a reduced sampling rate. At release keep
// the sealed coverage, add only the tip, then apply final ink per sector.
function sealInk(out: CanvasRenderingContext2D, ctx: CanvasRenderingContext2D, stroke: Stroke,
  original: Stroke, base: () => HTMLCanvasElement | null, flipX: boolean, flipY: boolean) {
  const owned = ribbonSurface(ctx.canvas);
  const sealed = owned?.surface.session?.sealed;
  if (!owned || !sealed || !stroke.pressureMapping) return false;
  const curve = strokeCurve(stroke.points, stroke.smoothing ?? 35);
  if (sealed >= curve.length) return false;
  const tip = new Path2D();
  forEachRibbonCapsule(curve, sealed, makeRibbonRadius(stroke,curve), (x,y,r,u,v,s) =>
    fillTwoCircleCapsule(tip,x,y,r,u,v,s,true));
  const mapping = stroke.pressureMapping;
  const {width,height} = ctx.canvas;
  const mask = owned.scratch;
  const sector = (mx: boolean, my: boolean) => {
    ctx.save();
    try {
      ctx.clearRect(0,0,width,height);
      ctx.setTransform(mx?-1:1,0,0,my?-1:1,mx?width:0,my?height:0);
      ctx.drawImage(mask,0,0);
      ctx.resetTransform();
      ctx.globalCompositeOperation = 'source-in';
      ctx.fillStyle = stroke.color;
      // Ink sampling is anchored to each sector's fractional bounds.
      const path = !mx && !my ? curve : curve.map(p => ({
        ...p,x:mx?width-p.x:p.x,y:my?height-p.y:p.y
      }));
      ribbonInk(ctx,path,stroke.size,stroke.color,mapping);
      ctx.fillRect(0,0,width,height);
      out.drawImage(ctx.canvas,0,0);
    } finally { ctx.restore(); }
  };
  out.save();
  try {
    owned.sctx.fill(tip);
    out.resetTransform();
    out.clearRect(0,0,width,height);
    const bg = base();
    if (bg) out.drawImage(bg,0,0);
    out.globalAlpha = original.opacity;
    out.globalCompositeOperation = original.tool === 'eraser' ? 'destination-out'
      : original.alphaLock ? 'source-atop' : 'source-over';
    sector(false,false);
    if (flipX) sector(true,false);
    if (flipY) sector(false,true);
    if (flipX && flipY) sector(true,true);
    return true;
  } finally {
    out.restore();
    invalidateRibbonAppend(ctx.canvas);
  }
}

function spans(start: number, length: number, extent: number, reflected: boolean) {
  if (!reflected) return [[start,length]];
  const other = extent-start-length;
  const left = Math.min(start,other), right = Math.max(start,other);
  return right <= left+length ? [[left,right+length-left]] : [[left,length],[right,length]];
}
