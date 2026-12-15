import type { Stroke } from '../../types/harmony';
import { renderStroke } from '../../utils/canvasRenderer';

type Transform = { x:number; y:number; rotation:number; scale:number };

// Rasterize each stroke once in viewport coordinates, before alpha masks,
// clipping groups and layer effects are combined in screen space.
export function viewportLayer(view:DOMMatrix,width:number,height:number,k:Transform) {
  const matrix = view.translate(width/2+k.x,height/2+k.y)
    .rotate(k.rotation).scale(k.scale).translate(-width/2,-height/2);
  const key = ':'+[matrix.a,matrix.b,matrix.c,matrix.d,matrix.e,matrix.f].join(',');
  function paint(ctx:CanvasRenderingContext2D, stroke:Stroke, tint?:string) {
    ctx.save();
    try {
      ctx.setTransform(matrix);
      renderStroke(ctx,stroke,tint,1);
    } finally {
      ctx.restore();
    }
  }
  return { matrix, key, paint };
}
