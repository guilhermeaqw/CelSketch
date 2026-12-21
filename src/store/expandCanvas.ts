import type {DrawingLayer,Stroke} from '../types/harmony';

const shifts = new WeakMap<Stroke[], {source:WeakRef<Stroke[]>; x:number; y:number}>();

export function resizeOffset(before:Stroke[], after:Stroke[]) {
  if (before === after) return {x:0,y:0};
  const forward = shifts.get(after);
  if (forward?.source.deref() === before) return {x:-forward.x,y:-forward.y};
  const reverse = shifts.get(before);
  if (reverse?.source.deref() === after) return {x:reverse.x,y:reverse.y};
}

export function shiftArtwork(layers:DrawingLayer[],offsetX:number,offsetY:number,cameraX=0,cameraY=0) {
  return layers.map((l) => {
    if (!offsetX && !offsetY && (!l.cameraKeyframes || (!cameraX && !cameraY))) return l;
    const updatedFrames: Record<number, Stroke[]> = {};
    for (const [fKey, strokes] of Object.entries(l.frames)) {
      if (!strokes.length || (!offsetX && !offsetY)) {
        updatedFrames[Number(fKey)] = strokes;
        continue;
      }
      updatedFrames[Number(fKey)] = strokes.map((st) => {
        const shifted: Stroke = {
          ...st,
          ...(st.mirroredStampWidth?{mirroredStampWidth:st.mirroredStampWidth-2*offsetX}:{}),
          points: st.points.map((pt) => ({
            ...pt,
            x: pt.x - offsetX,
            y: pt.y - offsetY
          })),
          ...(st.clipPolys
            ? {
                clipPolys: st.clipPolys.map((poly) =>
                  poly.map((pt) => ({ ...pt, x: pt.x - offsetX, y: pt.y - offsetY }))
                )
              }
            : {}),
          ...(st.extraPolys
            ? {
                extraPolys: st.extraPolys.map((poly) =>
                  poly.map((pt) => ({ ...pt, x: pt.x - offsetX, y: pt.y - offsetY }))
                )
              }
            : {})
        };
        if (st.tool === 'image') {
          if (typeof st.imageX === 'number') shifted.imageX = st.imageX - offsetX;
          if (typeof st.imageY === 'number') shifted.imageY = st.imageY - offsetY;
          if (st.imageQuad) {
            shifted.imageQuad = {
              tl: { x: st.imageQuad.tl.x - offsetX, y: st.imageQuad.tl.y - offsetY },
              tr: { x: st.imageQuad.tr.x - offsetX, y: st.imageQuad.tr.y - offsetY },
              br: { x: st.imageQuad.br.x - offsetX, y: st.imageQuad.br.y - offsetY },
              bl: { x: st.imageQuad.bl.x - offsetX, y: st.imageQuad.bl.y - offsetY }
            };
          }
        }
        return shifted;
      });
      shifts.set(updatedFrames[Number(fKey)], {source:new WeakRef(strokes),x:offsetX,y:offsetY});
    }
    if(l.cameraKeyframes&&(cameraX||cameraY)){
      const cameraKeyframes=Object.fromEntries(Object.entries(l.cameraKeyframes).map(([f,k])=>[f,{...k,x:k.x+cameraX,y:k.y+cameraY}]));
      return {...l,cameraKeyframes,frames:updatedFrames};
    }
    return { ...l, frames: updatedFrames };
  });
}
