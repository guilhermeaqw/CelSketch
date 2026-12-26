import type {DrawingLayer,Stroke} from '../types/harmony';
import type {HarmonyState} from './types';
import {isLayerEffectivelyVisible} from '../utils/layerState.ts';

type Source=Pick<HarmonyState,'layers'|'activeLayerId'|'canvasWidth'|'canvasHeight'|'currentFrame'>;

export function attachMask(s:Source & Partial<Pick<HarmonyState,'activeSelectionPolys'|'activeSelectionInverted'>>,
  index:number,id:string,empty:boolean){
  const target=s.layers[index];
  const w=s.canvasWidth,h=s.canvasHeight;
  const selection=s.activeSelectionPolys?.filter(poly=>poly.length>=3);
  const full=[{x:0,y:0},{x:w,y:0},{x:w,y:h},{x:0,y:h}];
  const polygons=selection?.length ? (s.activeSelectionInverted ? [full,...selection] : selection) : [full];
  const fill:Stroke={
    id:'mask-'+id,tool:'fill',artLayer:'LA',swatchId:'mask',color:'#ffffff',
    size:1,smoothing:0,opacity:1,points:polygons[0],extraPolys:polygons.slice(1)
  };
  // The compositor reads the source alpha even when its own row is hidden.
  const mask:DrawingLayer={
    id,name:'Máscara · '+target.name,type:'drawing',paintMask:true,parentId:target.parentId,
    visible:false,locked:false,solo:false,opacity:1,tagColor:target.tagColor,
    holdFrames:true,frames:empty?{}:{1:[fill]},nodeX:target.nodeX-180,nodeY:target.nodeY
  };
  const layers=s.layers.slice();
  layers[index]={...target,maskLayerId:id};
  let at=index;
  while(at>0 && layers[at-1].clippingMask)at--;
  layers.splice(at,0,mask);
  return layers;
}

export function maskTool(tool?:string){
  return tool==='brush'||tool==='pencil'||tool==='eraser';
}

export function effectEditable(target:DrawingLayer,layers:DrawingLayer[],frame:number){
  const filter=target.effects?.filter;
  if(target.locked||!target.adjustment||!isLayerEffectivelyVisible(target,layers)||
    (filter?.frame!==undefined && filter.frame!==frame))return false;
  if(!target.maskLayerId)return true;
  const mask=layers.find(l=>l.id===target.maskLayerId);
  return !!mask?.paintMask&&!mask.locked&&!mask.visible&&!mask.alphaLock;
}

// Share the pending mask identity between live composition and pen-up.
// A fresh ID at commit would invalidate the renderer's dirty region.
const pending=new WeakMap<DrawingLayer[],{
  key:string; layers:DrawingLayer[]; activeLayerId:string;
}>();

// The stage previews an isolated mask. Only the completed gesture enters history.
export function effectTarget(s:Source,tool?:string,create=true){
  if(!maskTool(tool))return;
  const index=s.layers.findIndex(l=>l.id===s.activeLayerId);
  const target=s.layers[index];
  if(!target?.adjustment||(!create&&!target.maskLayerId)||!effectEditable(target,s.layers,s.currentFrame))return;
  if(target.maskLayerId)return {layers:s.layers,activeLayerId:target.maskLayerId};
  const key=[index,s.canvasWidth,s.canvasHeight,s.currentFrame,tool].join('/');
  const cached=pending.get(s.layers);
  if(cached?.key===key)return cached;
  const activeLayerId=crypto.randomUUID();
  const layers=attachMask({...s,activeSelectionPolys:undefined},index,activeLayerId,tool!=='eraser');
  const result={key,layers,activeLayerId};
  pending.set(s.layers,result);
  return result;
}
