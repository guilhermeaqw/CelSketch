import type { DrawingLayer } from '../types/harmony';
import type { HarmonyState } from './types';
import { isWarmup } from './isWarmup';

export const exercises = ['Visão geral', 'Linhas retas', 'Pontos', 'Elipses', 'Curvas em S'];
export const guideId = 'layer-warmup-guide';
export const sheetId = (sheet:number) => 'layer-warmup-draw' + (sheet===1 ? '' : '-'+sheet);

export function sheetLayer(layers:DrawingLayer[], sheet:number) {
  const layer = layers.find(l => l.id === sheetId(sheet));
  // Older warmups kept all exercises as separate frames on one drawing layer.
  return layer ?? layers.find(l=>l.id===sheetId(1) && l.frames[sheet]!==undefined);
}

export function changeSheet(s:HarmonyState, frame:number):Partial<HarmonyState> {
  if (!Number.isFinite(frame)) return s;
  const currentFrame = Math.max(1,Math.min(exercises.length,s.totalFrames,Math.round(frame)));
  const activeLayerId = sheetLayer(s.layers,currentFrame)?.id ?? s.activeLayerId;
  if (currentFrame===s.currentFrame && activeLayerId===s.activeLayerId) return s;
  return { currentFrame, activeLayerId, selectedLayerIds:[activeLayerId],
    activeSelectionPoly:null, activeSelectionPolys:null, activeSelectionInverted:false };
}

export function selectSheetLayer(s:HarmonyState, id:string):Partial<HarmonyState> {
  const selected = {activeLayerId:id,selectedLayerIds:[id]};
  if (!id.startsWith('layer-warmup-draw') || !isWarmup(s)) return selected;
  const frame = exercises.findIndex((_,index)=>sheetId(index+1)===id)+1;
  if (!frame || (frame===1 && !s.layers.some(layer=>layer.id===sheetId(2)))) return selected;
  return {...changeSheet(s,frame),...selected};
}
