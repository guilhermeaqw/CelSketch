import type {DrawingLayer,Stroke} from '../types/harmony';
import type {HarmonyState} from './types';

export function shiftArtwork(layers:DrawingLayer[],offsetX:number,offsetY:number,cameraX=0,cameraY=0) {
  return layers.map((l) => {
    const updatedFrames: Record<number, Stroke[]> = {};
    for (const [fKey, strokes] of Object.entries(l.frames)) {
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
    }
    if(l.cameraKeyframes&&(cameraX||cameraY)){
      const cameraKeyframes=Object.fromEntries(Object.entries(l.cameraKeyframes).map(([f,k])=>[f,{...k,x:k.x+cameraX,y:k.y+cameraY}]));
      return {...l,cameraKeyframes,frames:updatedFrames};
    }
    return { ...l, frames: updatedFrames };
  });
}

const tools=new Set(['brush','pencil','line','rectangle','ellipse','arrow','polygon','star']);
// Expand equally on each side to preserve pan, camera and layer transform origins.
export function fitDrawing(s:HarmonyState,layers:DrawingLayer[],strokes:Stroke[]){
  if(!s.infiniteCanvas||s.activeSelectionPoly||s.activeSelectionPolys?.length)return {layers};
  let x=0,y=0;
  for(const st of strokes){
    if(!tools.has(st.tool)||st.clipPolys?.length||st.alphaLock)continue;
    const pad=Math.max(1,st.size*(st.pressureMapping?.stamp?1.5:.5));
    const points=st.points;
    if(st.tool==='arrow' && points.length>=2){
      const start=points[0], end=points[points.length-1];
      const angle=Math.atan2(end.y-start.y,end.x-start.x);
      const length=Math.min(Math.hypot(end.x-start.x,end.y-start.y)*.45,Math.max(14,st.size*3.2));
      for(const side of [-1,1]){
        const a=angle+side*Math.PI/6.5;
        include(end.x-length*Math.cos(a),end.y-length*Math.sin(a));
      }
    }
    for(const pt of points) include(pt.x,pt.y);
    function include(px:number,py:number){
      x=Math.max(x,pad-px,px+pad-s.canvasWidth);
      y=Math.max(y,pad-py,py+pad-s.canvasHeight);
    }
  }
  const grow=(delta:number,size:number)=>
    Number.isFinite(delta) ? Math.max(0, Math.min(Math.floor((8192-size)/2), Math.ceil(delta/256)*256)) : 0;
  const dx=grow(x,s.canvasWidth),dy=grow(y,s.canvasHeight);
  if(!dx&&!dy)return {layers};
  return {
    canvasWidth:s.canvasWidth+2*dx,canvasHeight:s.canvasHeight+2*dy,
    layers:shiftArtwork(layers,-dx,-dy),
    study:s.study?{...s.study,x:s.study.x+dx,y:s.study.y+dy}:s.study
  };
}
