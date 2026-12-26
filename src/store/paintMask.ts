import {attachMask} from './effectMask';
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
  if (!target || target.type!=='drawing' || target.locked || target.paintMask ||
      s.selectedLayerIds.length>1 || s.layers.some(l=>l.id===target.maskLayerId)) return s;
  const layers=attachMask(s,index,id,false);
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
