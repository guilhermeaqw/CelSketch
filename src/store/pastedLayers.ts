import type { DrawingLayer, Stroke } from '../types/harmony';
import type { HarmonyState } from './types';
import { getEffectiveFrameStrokes } from '../utils/frameIndex';
import { createEmptyDrawing, cloneStrokesWithNewIds } from './storeHelpers';
import { insertAboveActiveLayer } from './layerInsertion';
import { shiftArtwork } from './expandCanvas';

type Copy = Parameters<HarmonyState['pasteLayer']>[2];

function duplicate(source:DrawingLayer, frame:number, copy:Copy) {
  const frames:DrawingLayer['frames']={};
  for(const [key,content] of Object.entries(source.frames)){
    frames[Number(key)]=cloneStrokesWithNewIds(content,'st-paste');
  }
  // Keep the animation intact, but expose the copied cel in a blank destination frame.
  if(copy?.cross && !getEffectiveFrameStrokes(source,frame).length){
    const strokes=getEffectiveFrameStrokes(source,copy.frame);
    if(strokes.length)frames[frame]=cloneStrokesWithNewIds(strokes,'st-paste');
  }
  const layer={...source,id:crypto.randomUUID(),frames};
  delete layer.background;
  if(copy?.cross){
    delete layer.maskLayerId;
    delete layer.fillSourceId;
  }
  return layer;
}

// Keep document coordinates unless the entire drawing would land outside the canvas.
function place(block:DrawingLayer[],s:HarmonyState){
  const layer=block[0];
  if(s.infiniteCanvas||layer.keyframes||layer.adjustment)return block;
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
  const include=(x:number,y:number)=>{
    left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x);bottom=Math.max(bottom,y);
  };
  for(const stroke of getEffectiveFrameStrokes(layer,s.currentFrame)){
    if(stroke.tool==='eraser')continue;
    if(stroke.imageQuad){
      for(const p of Object.values(stroke.imageQuad))include(p.x,p.y);
    }else if(stroke.imageX!==undefined&&stroke.imageY!==undefined){
      include(stroke.imageX,stroke.imageY);
      include(stroke.imageX+(stroke.imageW??0),stroke.imageY+(stroke.imageH??0));
    }else for(const p of stroke.points)include(p.x,p.y);
  }
  if(!Number.isFinite(left)|| (right>=0&&bottom>=0&&left<s.canvasWidth&&top<s.canvasHeight))return block;
  return shiftArtwork(block,Math.round((left+right-s.canvasWidth)/2),Math.round((top+bottom-s.canvasHeight)/2));
}

export function pastedLayers(s:HarmonyState,strokes:Stroke[],source?:DrawingLayer,copy?:Copy){
  const layer=source?duplicate(source,s.currentFrame,copy):createEmptyDrawing(crypto.randomUUID(),'Colagem',s.currentFrame);
  if(!source)layer.frames[s.currentFrame]=cloneStrokesWithNewIds(strokes,'st-paste');
  else {
    layer.name=source.name+' · cópia';
    if(!s.layers.includes(source))delete layer.maskLayerId;
  }
  layer.parentId=null;
  let block=[layer];
  if(copy?.mask && (copy.cross || copy.mask.paintMask)){
    const mask=duplicate(copy.mask,s.currentFrame,copy);
    mask.visible=false;
    mask.parentId=null;
    layer.maskLayerId=mask.id;
    block.push(mask);
  }
  if(copy?.cross)block=place(block,s);
  const layers=insertAboveActiveLayer(s.layers,s.activeLayerId,block[0]);
  if(block[1]){
    let i=layers.findIndex(l=>l.id===layer.id);
    const parentId=layers[i].parentId;
    while(i>0&&layers[i-1].clippingMask)i--;
    layers.splice(i,0,{...block[1],parentId});
  }
  return {layers,activeLayerId:layer.id};
}
