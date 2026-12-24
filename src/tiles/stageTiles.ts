import { canRenderLiveIncremental } from '../utils/dabEligibility';
import { TileRuns } from './tileRuns';
import { SparseDirty, PEN_UP_MAX_COVERAGE } from './sparseDirty';
import type { DrawingLayer, Stroke } from '../types/harmony';
import { canAppendRibbon, eraserFootprint, liveBounds } from './eligibility';
import { ribbonSegment, type DocRect, type SegmentFrame } from './ribbonSegment';

// Local blends, groups and clipping masks may depend on any layer below,
// but only on the same pixels. Spatial effects require a full repaint.
export function localStack(layers: DrawingLayer[], live = false, activeId?: string) {
  // Spatial effects and adjustments only veto when they sit on/above the
  // active layer: below it their output is already-computed pixels that
  // recompose exactly under the segment clip, and keyframed layers other
  // than the active one are static during the stroke. Camera effects
  // transform the whole scene and always veto. Without an active id the
  // strict whole-stack rule applies (pen-up/post callers).
  const active = activeId ? layers.findIndex(l => l.id === activeId) : -1;
  return layers.every((l, i) => {
    if (l.cameraEffects?.length) return false;
    const reaches = active < 0 || i >= active;
    if (!reaches) return true;
    return (!l.adjustment || (l.adjustment === true && l.type === 'drawing' && (live || !l.postProcess?.enabled))) &&
      l.effects?.filter?.kind!=='blur' && !l.effects?.blur && !l.effects?.glow && !l.effects?.dropShadow && !l.effects?.outline?.enabled &&
      (i !== active || !l.keyframes || !Object.keys(l.keyframes).length) &&
      (active >= 0 || !l.keyframes || !Object.keys(l.keyframes).length);
  });
}

// Explicit pen-up pad, in stroke-size units added to the nib size before
// the tile pad formula: covers the stabilizer tail (<=117 doc px) plus
// antialiasing, so the release recompose never clips ink the draft
// preview showed. A spatial post/adjustment stack adds its halo on top
// (beginPenUp), it does not replace this pad.
export const PEN_UP_PAD = 100;

type Cursor = { x:number; y:number } | null;
type Frame = {
  stroke:Stroke; runs:TileRuns; matrix:DOMMatrix; canvas:HTMLCanvasElement;
  view:string; segment?:SegmentFrame; cursor:Cursor;
  // Whole draft footprint in document space, grown segment by segment, so
  // the pen-up frame can clip to it instead of recomposing the full canvas.
  footprint?: DocRect; size:number; rawCount:number;
  // Sparse tile union of the same footprint (screen tiles, pen-up pad):
  // a diagonal or L-shaped stroke clips to its staircase at pen-up
  // instead of its bounding box, which is the full canvas. Saturated
  // unions fall back to the footprint rectangle, then to a full paint.
  sparse?: SparseDirty;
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
  // Why the last beginPenUp refused the local clip ('' when it clipped).
  // Instrumentation only; the clip decision itself is unchanged.
  penUpRefusal = '';
  private previous?: Frame;

  begin(ctx: CanvasRenderingContext2D, stroke: Stroke | null, cursor: Cursor, view: string, seed?: DOMMatrix, halo = 0, keepViewport = false) {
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
    const footprintStroke = eraserFootprint(stroke);
    const segment = !dabs && canAppendRibbon(footprintStroke);
    // Fallback brushes (csp_sketch, opacity pen, smudge/blur, plain stamp,
    // eraser with a dab preset) repaint the whole draft into the layer
    // buffer, but their ink outside the new segment is deterministic:
    // dab placement is anchored at the stroke start and smoothing only
    // reaches a few samples behind the tip, inside the tile pad. Clip the
    // screen recompose to the segment instead of the whole canvas.
    // Modulated stamps can offset dabs beyond the pad, so they stay out.
    const ribbonPreset = !stroke.preset || stroke.preset === 'sai_pen' ||
      stroke.preset === 'sai_inkpen' || stroke.preset === 'node_sumi' || stroke.preset === 'fio_ink' || stroke.preset === 'node_kuro';
    const fallback = !dabs && !segment && !ribbonPreset &&
      (stroke.tool === 'brush' || stroke.tool === 'pencil' || stroke.tool === 'eraser') &&
      !stroke.mirroredStampWidth && !stroke.extraPolys?.length &&
      !stroke.pressureMapping?.shapeCode &&
      !stroke.pressureMapping?.stamp?.modulation &&
      Number.isFinite(stroke.size) && stroke.size > 0 && !!stroke.points?.length;
    if (!dabs && !fallback && !(segment && prior?.segment)) {
      const ribbon = stroke.tool === 'brush' &&
        (!stroke.preset || stroke.preset === 'sai_inkpen' || stroke.preset === 'node_sumi');
      if (!liveBounds(ribbon ? {...stroke,preset:'sai_pen'} : footprintStroke)) return;
    }
    const runs = prior && !!prior.segment === segment ? prior.runs : new TileRuns(dabs || segment || fallback);
    const seg = segment
      ? ribbonSegment(stroke, cursor, prior?.segment, prior?.cursor ?? null)
      : undefined;
    const matrix = prior?.matrix ?? seed;
    if (matrix) {
      if (![matrix.a,matrix.b,matrix.c,matrix.d,matrix.e,matrix.f].every(Number.isFinite) || !(matrix.a*matrix.d-matrix.b*matrix.c)) return;
      const clipped = seg
        ? !!seg.rect && runs.includeRect(seg.rect, seg.padSize + halo/2, matrix, canvas, keepViewport ? Infinity : undefined)
        : runs.include(stroke,cursor,matrix,canvas,halo);
      if (clipped) {
        runs.clip(ctx);
        this.dirty = runs;
      }
    }
    return (matrix:DOMMatrix) => {
      if(![matrix.a,matrix.b,matrix.c,matrix.d,matrix.e,matrix.f].every(Number.isFinite) || !(matrix.a*matrix.d-matrix.b*matrix.c))return;
      if (!this.dirty && !seg) runs.include(stroke,cursor,matrix,canvas,halo);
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
      // Sparse union with the exact pen-up pad (size + PEN_UP_PAD, as
      // in beginPenUp): every pixel the bounding-box clip could repaint
      // near ink stays covered; only the empty corners drop out. Rows
      // are screen tiles, so a matrix change mid-stroke invalidates the
      // union and pen-up falls back to the document-space footprint.
      let sparse = prior?.sparse;
      if (sparse && prior && (prior.matrix.a !== matrix.a || prior.matrix.d !== matrix.d ||
          prior.matrix.e !== matrix.e || prior.matrix.f !== matrix.f)) sparse.invalidate();
      if (!sparse) sparse = new SparseDirty();
      if (!sparse.saturated) {
        sparse.accumulateStroke({ ...stroke, size: stroke.size + PEN_UP_PAD }, cursor, matrix, canvas);
        if (seg?.rect) sparse.accumulateRect(seg.rect, stroke.size + PEN_UP_PAD, matrix, canvas);
      }
      this.previous = { canvas, stroke, runs, matrix, view, segment: seg?.frame, cursor,
        footprint, size: stroke.size, rawCount: stroke.points.length, sparse };
    };
  }

  clear() {
    this.dirty = undefined;
    this.previous = undefined;
  }

  // Pen-up frame: the framebuffer already shows base + draft, and the
  // committed stroke differs only inside the draft footprint (plus the
  // stabilizer tail, covered by PEN_UP_PAD). Clip the recompose to it
  // instead of dropping to a full-canvas paint on release. `halo` is
  // the document-space reach of the deferred spatial passes (global
  // post + adjustments): their output can change that far beyond the
  // ink, so the clip grows by it instead of vetoing the local frame.
  beginPenUp(ctx: CanvasRenderingContext2D, view: string, halo = 0, keepViewport = false) {
    this.dirty = undefined;
    this.penUpRefusal = '';
    const last = this.previous;
    this.previous = undefined;
    if (!last?.footprint) { this.penUpRefusal = 'sem-footprint'; return; }
    if (last.canvas !== ctx.canvas) { this.penUpRefusal = 'canvas-trocado'; return; }
    if (last.view !== view) { this.penUpRefusal = 'view-mudou'; return; }
    // A normal selection bounds every erased pixel, even on a long stroke.
    // Include both ends of the last stabilizer guide, drawn outside the clip.
    const {stroke, segment, cursor} = last;
    if (segment && stroke.tool==='eraser' && !stroke.clipInverted && stroke.clipPolys?.length) {
      const box = {left:Infinity,top:Infinity,right:-Infinity,bottom:-Infinity};
      const grow = ({x,y}: {x:number;y:number}) => {
        box.left=Math.min(box.left,x); box.top=Math.min(box.top,y);
        box.right=Math.max(box.right,x); box.bottom=Math.max(box.bottom,y);
      };
      for (const poly of stroke.clipPolys) for (const point of poly) grow(point);
      if (cursor) {
        grow(cursor);
        if (segment.tailPoint) grow(segment.tailPoint);
      }
      const pad = last.size + PEN_UP_PAD;
      const narrow = new TileRuns(true);
      if (box.right-box.left <= last.footprint.right-last.footprint.left+2*pad &&
          box.bottom-box.top <= last.footprint.bottom-last.footprint.top+2*pad &&
          narrow.includeRect(box, halo, last.matrix, ctx.canvas, PEN_UP_MAX_COVERAGE)) {
        narrow.clip(ctx);
        this.dirty = narrow;
        return () => { this.dirty = undefined; };
      }
    }
    // Sparse union first: same pad as the bounding rectangle below, but
    // only the tiles near ink, dilated by the halo when a spatial pass
    // repaints around it. Saturated/empty unions fall through.
    const sparse = last.sparse;
    if (sparse && (!halo || sparse.dilateTiles(
        Math.ceil(halo * Math.max(last.matrix.a, last.matrix.d) / 64), ctx.canvas)) &&
        sparse.clipSparse(ctx, ctx.canvas)) {
      this.dirty = sparse;
      return () => { this.dirty = undefined; };
    }
    const runs = new TileRuns(true);
    // The size term enters the pad formula doubled, so +halo here grows
    // the document pad by 2*halo: the regional output rect (dirty+halo,
    // itself tile-rounded past the ink) stays inside the clip.
    if (!runs.includeRect(last.footprint, last.size + PEN_UP_PAD + halo,
        last.matrix, ctx.canvas, keepViewport ? Infinity : PEN_UP_MAX_COVERAGE)) {
      this.penUpRefusal = 'clip-recusado';
      return;
    }
    runs.clip(ctx);
    this.dirty = runs;
    return () => { this.dirty = undefined; };
  }
}
