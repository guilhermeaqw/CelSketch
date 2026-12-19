import { canRenderLiveIncremental } from '../utils/dabEligibility';
import { TileRuns } from './tileRuns';
import type { DrawingLayer, Stroke } from '../types/harmony';
import { canAppendRibbon, liveBounds } from './eligibility';
import { ribbonSegment, type DocRect, type SegmentFrame } from './ribbonSegment';

// Local blends, groups and clipping masks may depend on any layer below,
// but only on the same pixels. Spatial effects require a full repaint.
export function localStack(layers: DrawingLayer[], live = false) {
  return layers.every(l => (!l.adjustment || (l.adjustment === true && l.type === 'drawing' && (live || !l.postProcess?.enabled))) && !l.effects?.blur && !l.effects?.glow &&
    !l.effects?.dropShadow && !l.cameraEffects?.length &&
    (!l.keyframes || !Object.keys(l.keyframes).length));
}

type Cursor = { x:number; y:number } | null;
type Frame = {
  stroke:Stroke; runs:TileRuns; matrix:DOMMatrix; canvas:HTMLCanvasElement;
  view:string; segment?:SegmentFrame; cursor:Cursor;
  // Whole draft footprint in document space, grown segment by segment, so
  // the pen-up frame can clip to it instead of recomposing the full canvas.
  footprint?: DocRect; size:number; rawCount:number;
};

// Reuse the displayed framebuffer and recompose the entire stack only where
// this frame can differ from the last: the new dab segment, the new ribbon
// segment plus its old tail, or (for ribbon strokes the append painter
// cannot take) the union of old and new tiles. A refused clip paints one
// full frame but still records the frame, so the next segment clips again
// instead of rescanning and repainting the whole stroke forever. This
// object lives for one immutable view revision and one editing target.
export class StageTiles {
  dirty?: TileRuns;
  private previous?: Frame;

  begin(ctx: CanvasRenderingContext2D, stroke: Stroke | null, cursor: Cursor, view: string, seed?: DOMMatrix) {
    this.dirty = undefined;
    const last = this.previous;
    this.previous = undefined;
    if (!stroke || (stroke.minSizeRatio ?? 0) > 1 || (stroke.minSizeRatio ?? 0) < 0) return;
    const canvas = ctx.canvas;
    const prior = last && last.canvas === canvas && last.stroke === stroke && last.view === view ? last : undefined;
    const dabs = canRenderLiveIncremental(stroke) && !stroke.mirroredStampWidth &&
      !stroke.extraPolys?.length && !stroke.pressureMapping?.shapeCode;
    // These nibs use the same bounded ribbon geometry as G-Pen. Keep the
    // layer-cache eligibility separate from transient screen clipping.
    // Ribbon strokes the append painter takes clip to their changed segment
    // only; the rest keep the cumulative union. The first segment frame
    // still passes the full eligibility scan; later frames validate only
    // the appended points inside ribbonSegment.
    const segment = !dabs && canAppendRibbon(stroke);
    // Fallback brushes (csp_sketch, opacity pen, smudge/blur, plain stamp,
    // eraser with a dab preset) repaint the whole draft into the layer
    // buffer, but their ink outside the new segment is deterministic:
    // dab placement is anchored at the stroke start and smoothing only
    // reaches a few samples behind the tip, inside the tile pad. Clip the
    // screen recompose to the segment instead of the whole canvas.
    // Modulated stamps can offset dabs beyond the pad, so they stay out.
    const ribbonPreset = !stroke.preset || stroke.preset === 'sai_pen' ||
      stroke.preset === 'sai_inkpen' || stroke.preset === 'node_sumi' || stroke.preset === 'node_kuro';
    const fallback = !dabs && !segment && !ribbonPreset &&
      (stroke.tool === 'brush' || stroke.tool === 'pencil' || stroke.tool === 'eraser') &&
      !stroke.mirroredStampWidth && !stroke.extraPolys?.length &&
      !stroke.pressureMapping?.shapeCode &&
      !stroke.pressureMapping?.stamp?.modulation &&
      Number.isFinite(stroke.size) && stroke.size > 0 && !!stroke.points?.length;
    if (!dabs && !fallback && !(segment && prior?.segment)) {
      const ribbon = stroke.tool === 'brush' &&
        (!stroke.preset || stroke.preset === 'sai_inkpen' || stroke.preset === 'node_sumi');
      if (!liveBounds(ribbon ? {...stroke,preset:'sai_pen'} : stroke)) return;
    }
    const runs = prior && !!prior.segment === segment ? prior.runs : new TileRuns(dabs || segment || fallback);
    const seg = segment
      ? ribbonSegment(stroke, cursor, prior?.segment, prior?.cursor ?? null)
      : undefined;
    const matrix = prior?.matrix ?? seed;
    if (matrix) {
      if (matrix.b || matrix.c || !(matrix.a>0 && matrix.d>0)) return;
      const clipped = seg
        ? !!seg.rect && runs.includeRect(seg.rect, seg.padSize, matrix, canvas)
        : runs.include(stroke,cursor,matrix,canvas);
      if (clipped) {
        runs.clip(ctx);
        this.dirty = runs;
      }
    }
    return (matrix:DOMMatrix) => {
      if(matrix.b || matrix.c || !(matrix.a>0 && matrix.d>0))return;
      if (!this.dirty && !seg) runs.include(stroke,cursor,matrix,canvas);
      let footprint = prior?.footprint;
      const grow = (rect: DocRect | null | undefined) => {
        if (!rect) return;
        footprint = !footprint ? rect : {
          left: Math.min(footprint.left, rect.left), top: Math.min(footprint.top, rect.top),
          right: Math.max(footprint.right, rect.right), bottom: Math.max(footprint.bottom, rect.bottom)
        };
      };
      grow(seg?.rect);
      // Segment points (dab/fallback paths have no segment rect).
      let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
      for (let i = prior?.rawCount ?? 0; i < stroke.points.length; i++) {
        const point = stroke.points[i];
        if (point.x < left) left = point.x;
        if (point.y < top) top = point.y;
        if (point.x > right) right = point.x;
        if (point.y > bottom) bottom = point.y;
      }
      if (cursor) {
        left = Math.min(left, cursor.x); top = Math.min(top, cursor.y);
        right = Math.max(right, cursor.x); bottom = Math.max(bottom, cursor.y);
      }
      if (left <= right) grow({ left, top, right, bottom });
      this.previous = { canvas, stroke, runs, matrix, view, segment: seg?.frame, cursor,
        footprint, size: stroke.size, rawCount: stroke.points.length };
    };
  }

  clear() {
    this.dirty = undefined;
    this.previous = undefined;
  }

  // Pen-up frame: the framebuffer already shows base + draft, and the
  // committed stroke differs only inside the draft footprint (plus the
  // stabilizer tail, covered by the extra pad). Clip the recompose to it
  // instead of dropping to a full-canvas paint on release.
  beginPenUp(ctx: CanvasRenderingContext2D, view: string) {
    this.dirty = undefined;
    const last = this.previous;
    this.previous = undefined;
    if (!last?.footprint || last.canvas !== ctx.canvas || last.view !== view) return;
    const runs = new TileRuns(true);
    // +100 size units of pad cover the stabilizer tail (<=117 doc px).
    if (!runs.includeRect(last.footprint, last.size + 100, last.matrix, ctx.canvas)) return;
    runs.clip(ctx);
    this.dirty = runs;
    return () => { this.dirty = undefined; };
  }
}
