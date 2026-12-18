import { canRenderLiveIncremental } from '../utils/dabEligibility';
import { TileRuns } from './tileRuns';
import type { DrawingLayer, Stroke } from '../types/harmony';
import { liveBounds } from './eligibility';

// Local blends, groups and clipping masks may depend on any layer below,
// but only on the same pixels. Spatial effects require a full repaint.
export function localStack(layers: DrawingLayer[], live = false) {
  return layers.every(l => (!l.adjustment || (l.adjustment === true && l.type === 'drawing' && (live || !l.postProcess?.enabled))) && !l.effects?.blur && !l.effects?.glow &&
    !l.effects?.dropShadow && !l.cameraEffects?.length &&
    (!l.keyframes || !Object.keys(l.keyframes).length));
}

type Cursor = { x:number; y:number } | null;
type Frame = { stroke:Stroke; runs:TileRuns; matrix:DOMMatrix; canvas:HTMLCanvasElement; view:string };

// Reuse the displayed framebuffer. Recompose the entire stack in the union
// of old and new tiles, including the old stabilizer tip and shrinking lines.
// This object lives for one immutable view revision and one editing target.
export class StageTiles {
  dirty?: TileRuns;
  private previous?: Frame;

  begin(ctx: CanvasRenderingContext2D, stroke: Stroke | null, cursor: Cursor, view: string, seed?: DOMMatrix) {
    this.dirty = undefined;
    const last = this.previous;
    this.previous = undefined;
    if (!stroke || (stroke.minSizeRatio ?? 0) > 1 || (stroke.minSizeRatio ?? 0) < 0) return;
    const dabs = canRenderLiveIncremental(stroke) && !stroke.mirroredStampWidth &&
      !stroke.extraPolys?.length && !stroke.pressureMapping?.shapeCode;
    // These nibs use the same bounded ribbon geometry as G-Pen. Keep the
    // layer-cache eligibility separate from transient screen clipping.
    if (!dabs) {
      const ribbon = stroke.tool === 'brush' &&
        (!stroke.preset || stroke.preset === 'sai_inkpen' || stroke.preset === 'node_sumi');
      if (!liveBounds(ribbon ? {...stroke,preset:'sai_pen'} : stroke)) return;
    }
    const canvas = ctx.canvas;
    const prior = last && last.canvas === canvas && last.stroke === stroke && last.view === view ? last : undefined;
    const runs = prior?.runs ?? new TileRuns(dabs);
    const matrix = prior?.matrix ?? seed;
    if (matrix) {
      if (matrix.b || matrix.c || !(matrix.a>0 && matrix.d>0)) return;
      if (!runs.include(stroke,cursor,matrix,canvas)) return;
      runs.clip(ctx);
      this.dirty = runs;
    }
    return (matrix:DOMMatrix) => {
      if(matrix.b || matrix.c || !(matrix.a>0 && matrix.d>0))return;
      if (!this.dirty && !runs.include(stroke,cursor,matrix,canvas)) return;
      this.previous = { canvas, stroke, runs, matrix, view };
    };
  }
}
