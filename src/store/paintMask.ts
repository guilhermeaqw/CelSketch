import type { DrawingLayer, Stroke } from '../types/harmony';
import type { HarmonyState } from './types';
import { hexToRgbTuple } from '../utils/brushColor';
import { isDabPreset } from '../utils/dabEligibility';
import { makeSnapshot } from './storeHelpers';
import { pushHistory } from './historyBudget';
import { useHarmonyStore } from './useHarmonyStore';

export function addPaintMask() {
  useHarmonyStore.setState(s => createMask(s, crypto.randomUUID()));
}

export function createMask(s:HarmonyState, id:string):Partial<HarmonyState> {
  const index=s.layers.findIndex(l=>l.id===s.activeLayerId);
  const target=s.layers[index];
  if (!target || target.type!=='drawing' || target.locked || target.adjustment || target.paintMask ||
      s.selectedLayerIds.length>1 || s.layers.some(l=>l.id===target.maskLayerId)) return s;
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
    holdFrames:true,frames:{1:[fill]},nodeX:target.nodeX-180,nodeY:target.nodeY
  };
  const layers=s.layers.slice();
  layers[index]={...target,maskLayerId:id};
  let at=index;
  while(at>0 && layers[at-1].clippingMask)at--;
  layers.splice(at,0,mask);
  return {layers,activeLayerId:id,selectedLayerIds:[id],isDirty:true,
    undoStack:pushHistory(s.undoStack,makeSnapshot(s)),redoStack:[]};
}

export function maskInk(stroke:Stroke) {
  if(stroke.tool!=='brush' && stroke.tool!=='pencil')return;
  const [r,g,b]=hexToRgbTuple(stroke.color);
  if(.2126*r+.7152*g+.0722*b<128){
    stroke.tool='eraser';
    stroke.dabErase=isDabPreset(stroke.preset);
  }
  stroke.color='#ffffff';
}
