import type { Stroke } from '../../types/harmony';
import { renderStroke } from '../../utils/canvasRenderer';
import { symmetryCopies } from '../../utils/symmetry';
import type { viewportLayer } from '../canvas/infiniteView';
import type { useStageScene } from './useStageScene';
import { previewRoundEraser } from '../canvas/strokePreview';

const buffers = new WeakMap<Stroke, HTMLCanvasElement>();

// The remaining alpha is identical for every layer using the same projection.
// Rasterize once per view, then apply to isolated copies of the cached cels.
export function groupEraserPreview(stroke: Stroke, scene: ReturnType<typeof useStageScene>,
  width: number, height: number, worldWidth: number, worldHeight: number) {
  let mask = buffers.get(stroke);
  if (!mask) {
    mask = document.createElement('canvas');
    buffers.set(stroke, mask);
  }
  if (mask.width !== width) mask.width = width;
  if (mask.height !== height) mask.height = height;
  const canvas = mask;
  const ctx = canvas.getContext('2d')!;
  let last: string | undefined;
  const copies = scene.symmetryMode === 'none' ? [] :
    symmetryCopies(stroke, scene.symmetrySettings, worldWidth, worldHeight);
  return (target: CanvasRenderingContext2D, base: HTMLCanvasElement, view?: ReturnType<typeof viewportLayer>) => {
    const key = view?.key ?? 'native';
    if (last !== key) {
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, width, height);
      if (view) view.paintLive(ctx, stroke);
      else if (!previewRoundEraser(ctx, stroke)) renderStroke(ctx, stroke, undefined, 1, true);
      for (const copy of copies) (view?.paint ?? renderStroke)(ctx, copy);
      last = key;
    }
    target.save();
    target.globalCompositeOperation = 'copy';
    target.drawImage(base, 0, 0);
    target.globalCompositeOperation = 'destination-in';
    target.drawImage(canvas, 0, 0);
    target.restore();
  };
}
