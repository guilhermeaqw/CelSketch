import type { DrawingLayer, Stroke } from '../types/harmony';
import { liveBounds } from './eligibility';

// Local blends, groups and clipping masks may depend on any layer below,
// but only on the same pixels. Spatial effects require a full repaint.
export function localStack(layers: DrawingLayer[]) {
  return layers.every(l => !l.adjustment && !l.effects?.blur && !l.effects?.glow &&
    !l.effects?.dropShadow && !l.cameraEffects?.length &&
    (!l.keyframes || !Object.keys(l.keyframes).length));
}

type Bounds = { left:number; top:number; right:number; bottom:number };
type Cursor = { x:number; y:number } | null;
type Frame = { stroke:Stroke; bounds:Bounds; matrix:DOMMatrix; canvas:HTMLCanvasElement; view:string };

function bounds(stroke: Stroke, cursor: Cursor): Bounds | undefined {
  if ((stroke.tool !== 'brush' && stroke.tool !== 'eraser') || (stroke.minSizeRatio ?? 0) > 1 || (stroke.minSizeRatio ?? 0) < 0) return;
  const r = liveBounds(stroke);
  if (!r) return;
  const pad = stroke.size + 4;
  return {
    left: Math.min(r.x, cursor?.x ?? Infinity) - pad,
    top: Math.min(r.y, cursor?.y ?? Infinity) - pad,
    right: Math.max(r.x+r.width, cursor?.x ?? -Infinity) + pad,
    bottom: Math.max(r.y+r.height, cursor?.y ?? -Infinity) + pad
  };
}

// Reuse the displayed framebuffer. Recompose the entire stack in the union
// of old and new tiles, including the old stabilizer tip and shrinking lines.
// This object lives for one immutable view revision and one editing target.
export class StageTiles {
  private previous?: Frame;

  begin(ctx: CanvasRenderingContext2D, stroke: Stroke | null, cursor: Cursor, view: string) {
    const last = this.previous;
    this.previous = undefined;
    const current = stroke && bounds(stroke, cursor);
    if (!stroke || !current) return;
    const canvas = ctx.canvas;
    if (last && last.canvas === canvas && last.stroke === stroke && last.view === view) {
      const { a,d,e,f,b,c } = last.matrix;
      if (!b && !c && a > 0 && d > 0) {
        const prior = last.bounds;
        const lo = (v:number) => Math.max(0, Math.floor((v-12)/64)*64);
        const hi = (v:number, limit:number) => Math.min(limit, Math.ceil((v+12)/64)*64);
        const x = lo(Math.min(current.left,prior.left)*a+e);
        const top = lo(Math.min(current.top,prior.top)*d+f);
        const w = hi(Math.max(current.right,prior.right)*a+e,canvas.width)-x;
        const bottom = hi(Math.max(current.bottom,prior.bottom)*d+f,canvas.height);
        const limit = canvas.width*canvas.height*0.7;
        // Software rasterization at fractional zoom can round differently
        // when skipping the first tile row. Include it within the same budget.
        const y = top === 64 && !Number.isInteger(d) && w*bottom < limit ? 0 : top;
        const h = bottom-y;
        if (w>0 && h>0 && w*h < limit) {
          ctx.resetTransform();
          const area = new Path2D();
          // A single rect lets Skia crop the textured quad before sampling.
          // At fractional zoom this can change interpolated colors by 1/255.
          // Two integer-aligned contours in one clip keep the same coverage
          // while leaving drawImage's sampling geometry intact.
          const split = Math.floor(h / 2);
          area.rect(x, y, w, split);
          area.rect(x, y + split, w, h - split);
          ctx.clip(area);
        }
      }
    }
    return (matrix:DOMMatrix) => {
      this.previous = { canvas, stroke, bounds: current, matrix, view };
    };
  }
}
