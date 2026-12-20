import type { Point } from '../../types/harmony';
import { traceSelectionPath } from '../../utils/selectionUtils';

export function paintClipboardSelection(ctx:CanvasRenderingContext2D, polygons:Point[][],
  inverted:boolean, width:number, height:number, x:number, y:number,
  background:boolean, paintInk:()=>void) {
  ctx.save();
  try {
    traceSelectionPath(ctx,polygons,inverted,width,height,x,y);
    ctx.clip('evenodd');
    ctx.save();
    try { paintInk(); } finally { ctx.restore(); }
    if (background) {
      // Composite after ink so erasers reveal the same paper as in the editor.
      ctx.globalCompositeOperation='destination-over';
      ctx.fillStyle='#fff';
      ctx.fillRect(-x,-y,width,height);
    }
  } finally { ctx.restore(); }
}
