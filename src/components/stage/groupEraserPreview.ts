import { nativeInk } from '../../utils/roundPreview';
import type { Stroke } from '../../types/harmony';
import { eraserFootprint, liveBounds } from '../../tiles/eligibility';
import { renderStroke } from '../../utils/canvasRenderer';
import { symmetryCopies } from '../../utils/symmetry';
import type { viewportLayer } from '../canvas/infiniteView';
import type { useStageScene } from './useStageScene';
import { previewRoundEraser } from '../canvas/strokePreview';

import { invalidateRibbonAppend, paintRibbonAppend } from '../../utils/ribbonAppend';
import type { Rect } from '../../tiles/postHalo';

// Committed strokes can stay in undo history. Own just one mask per stage buffer.
const buffers = new WeakMap<HTMLCanvasElement, HTMLCanvasElement>();

// The remaining alpha is identical for every layer using the same projection.
// Rasterize once per view, then apply to isolated copies of the cached cels.
export function groupEraserPreview(stroke: Stroke, scene: ReturnType<typeof useStageScene>,
  buffer: HTMLCanvasElement, worldWidth: number, worldHeight: number, region?: Rect) {
  const {width,height} = buffer;
  const {x,y,width:w,height:h} = region ?? {x:0,y:0,width,height};
  let mask = buffers.get(buffer);
  if (!mask) {
    mask = document.createElement('canvas');
    mask.addEventListener('contextrestored', () => invalidateRibbonAppend(canvas));
    buffers.set(buffer, mask);
  }
  const canvas = mask;
  if (canvas.width !== width || canvas.height !== height) {
    invalidateRibbonAppend(canvas);
    canvas.width = width;
    canvas.height = height;
  }
  const ctx = canvas.getContext('2d')!;
  let last: string | undefined;
  const copies = scene.symmetryMode === 'none' ? [] :
    symmetryCopies(stroke, scene.symmetrySettings, worldWidth, worldHeight);
  function clip(c: CanvasRenderingContext2D) {
    c.beginPath();
    c.rect(x,y,w,h);
    c.clip();
  }
  return (target: CanvasRenderingContext2D, base: HTMLCanvasElement | null, view?: ReturnType<typeof viewportLayer>) => {
    const key = view?.key ?? 'native';
    if (last !== key) {
      if (view || copies.length || !paintRibbonAppend(ctx, stroke, () => 'opaque', 'group-mask')) {
        invalidateRibbonAppend(canvas);
        ctx.save();
        if (region) clip(ctx);
        ctx.fillStyle = '#fff';
        ctx.fillRect(x,y,w,h);
        if (view) view.paintLive(ctx, stroke);
        else if (!previewRoundEraser(ctx, stroke)) renderStroke(ctx, stroke, undefined, 1, true);
        for (const copy of copies) (view?.paint ?? renderStroke)(ctx, copy);
        ctx.restore();
      }
      last = key;
    }
    target.save();
    if (region) clip(target);
    if (base) {
      target.globalCompositeOperation = 'copy';
      target.drawImage(base,x,y,w,h,x,y,w,h);
    }
    target.globalCompositeOperation = 'destination-in';
    target.drawImage(canvas,x,y,w,h,x,y,w,h);
    target.restore();
  };
}

const boxes = new WeakMap<Stroke, Rect | null>();
// Only replay independent marks. Smudge, gradients and unknown brushes can
// read pixels outside this region, so leave those layers to the full cache.
export function paintColdRegion(ctx:CanvasRenderingContext2D, strokes:Stroke[], r:Rect) {
  for (const s of strokes) {
    if (s.tool === 'image' && !s.imageQuad) continue;
    if (!boxes.has(s)) boxes.set(s,liveBounds(eraserFootprint(s)));
    if (!boxes.get(s)) return false;
  }
  ctx.save();
  try {
    ctx.beginPath();
    ctx.rect(r.x,r.y,r.width,r.height);
    ctx.clip();
    ctx.clearRect(r.x,r.y,r.width,r.height);
    for (const s of strokes) {
      const b = boxes.get(s);
      if (b && (b.x >= r.x+r.width || b.y >= r.y+r.height ||
          b.x+b.width <= r.x || b.y+b.height <= r.y)) continue;
      nativeInk(ctx,s,renderStroke);
    }
  } finally {
    ctx.restore();
  }
  return true;
}
