import { isWarmup } from '../isWarmup';
import { guideId, selectSheetLayer, exercises, sheetId } from '../warmupSheets';
import { blankInsertion, toggleDisclosure } from '../layerPresentation';
import { pushHistory } from '../historyBudget';
import { layerBlock, layerTree } from '../layerMove';
import type { DrawingLayer, Stroke } from '../../types/harmony';
import type { HarmonyGet, HarmonySet, HarmonyState } from '../types';
import {
  createEmptyDrawing, cloneStrokesWithNewIds, makeSnapshot, sanitizeBucketReference
} from '../storeHelpers';
import { createCameraSlice } from './cameraSlice';
import { createLayerMergeSlice } from './layerMergeSlice';
import { insertAboveActiveLayer } from '../layerInsertion';
import { createLayerImportSlice } from './layerImportSlice';

function removeLayers(s: HarmonyState, ids: string[]): Partial<HarmonyState> {
  const removed = new Set(ids);
  if (isWarmup(s)) {
    removed.delete(guideId);
    exercises.forEach((_,i)=>removed.delete(sheetId(i+1)));
  }
  for (const l of s.layers) if (l.paintMask && s.layers.some(t=>removed.has(t.id) && t.maskLayerId===l.id)
      && !s.layers.some(t=>!removed.has(t.id) && t.maskLayerId===l.id)) removed.add(l.id);
  const layers = s.layers.filter(l => !removed.has(l.id)).map(l=>l.maskLayerId && removed.has(l.maskLayerId) ? {...l,maskLayerId:undefined} : l);
  if (layers.length === s.layers.length) return s;

  const parents = new Map(s.layers.map(l=>[l.id,l.parentId]));
  for (const [index, layer] of layers.entries()) {
    if (layer.parentId && removed.has(layer.parentId)) {
      let parentId = layer.parentId;
      const seen = new Set<string>();
      while (parentId && removed.has(parentId) && !seen.has(parentId)) {
        seen.add(parentId);
        parentId = parents.get(parentId) ?? '';
      }
      layers[index] = { ...layer, parentId: parentId && !seen.has(parentId) ? parentId : null };
    }
  }

  const drawing = layers.find(l => l.type === 'drawing' && !l.adjustment && !l.paintMask);
  const fallback = drawing ?? createEmptyDrawing(crypto.randomUUID(), 'Camada 1', s.currentFrame);
  if (!drawing) layers.push(fallback);
  const activeLayerId = !drawing || removed.has(s.activeLayerId) ? fallback.id : s.activeLayerId;
  return {
    undoStack: pushHistory(s.undoStack, makeSnapshot(s)),
    redoStack: [],
    layers,
    activeLayerId,
    selectedLayerIds: [activeLayerId],
    bucketReference: sanitizeBucketReference(layers, s.bucketReference),
    isDirty: true
  };
}

function pasteFolderBlock(s: HarmonyState, block: DrawingLayer[], target: string): Partial<HarmonyState> {
  const root = block[0];
  if (root?.type !== 'folder') return s;
  const index = s.layers.findIndex(layer => layer.id === target);
  const parent = s.layers[index]?.parentId ?? null;
  const members = block.filter(layer => layer.type !== 'camera');
  const ids = new Map<string,string>(members.map(layer => [layer.id, crypto.randomUUID()]));
  const existing = new Set(s.layers.map(layer => layer.id));
  const reference = (id?: string) => id ? ids.get(id) ?? (existing.has(id) ? id : undefined) : undefined;
  const copies = members.map(layer => {
    const frames: Record<number, Stroke[]> = {};
    for (const [key, strokes] of Object.entries(layer.frames ?? {}))
      frames[Number(key)] = cloneStrokesWithNewIds(strokes, 'st-dup');
    const copy: DrawingLayer = {
      ...layer, id: ids.get(layer.id)!, frames,
      name: layer === root ? root.name + ' · cópia' : layer.name,
      parentId: layer === root ? parent : ids.get(layer.parentId ?? '') ?? ids.get(root.id),
      maskLayerId: reference(layer.maskLayerId), fillSourceId: reference(layer.fillSourceId)
    };
    delete copy.background;
    return copy;
  });
  const layers = s.layers.slice();
  layers.splice(Math.max(0,index), 0, ...copies);
  const activeLayerId = copies[0].id;
  return { layers, activeLayerId, selectedLayerIds:[activeLayerId], isDirty:true,
    undoStack:pushHistory(s.undoStack, makeSnapshot(s)), redoStack:[] };
}

export const createLayerSlice = (set: HarmonySet, get: HarmonyGet) => ({
  addAdjustmentLayer: () => {
    const id=crypto.randomUUID();
    set(s=>{
      const layer:DrawingLayer={
        id,name:'Ajuste',type:'drawing',adjustment:true,visible:true,locked:false,solo:false,
        opacity:1,tagColor:'#9386fa',frames:{},nodeX:120,nodeY:110,
        effects:{blur:0,curveMid:128,glow:0,glowColor:'#38bdf8',dropShadow:false}
      };
      let index=s.layers.findIndex(l=>l.id===s.activeLayerId);
      while(index>0 && s.layers[index-1].clippingMask)index--;
      return {layers:insertAboveActiveLayer(s.layers,s.layers[index]?.id??s.activeLayerId,layer),
        activeLayerId:id,selectedLayerIds:[id],undoStack:pushHistory(s.undoStack, makeSnapshot(s)),redoStack:[],isDirty:true};
    });
    return id;
  },
  pasteLayer: (strokes,source) => set(s=>{
    if(!strokes.length&&!source)return s;
    const layer=createEmptyDrawing(crypto.randomUUID(),'Colagem',s.currentFrame);
    if(source){
      const frames:Record<number,Stroke[]>={};
      for(const [frame,content] of Object.entries(source.frames)){
        frames[Number(frame)]=cloneStrokesWithNewIds(content,'st-paste');
      }
      Object.assign(layer,source,{id:layer.id,name:source.name+' · cópia',parentId:null,frames});
      delete layer.background;
      if(!s.layers.includes(source))delete layer.maskLayerId;
    }else layer.frames[s.currentFrame]=cloneStrokesWithNewIds(strokes,'st-paste');
    return {
      undoStack:pushHistory(s.undoStack,makeSnapshot(s)),redoStack:[],
      layers:insertAboveActiveLayer(s.layers,s.activeLayerId,layer),
      activeLayerId:layer.id,selectedLayerIds:[layer.id],isDirty:true
    };
  }),

  addLayer: (name) =>
    set((s) => {
      const idx = s.layers.length + 1;
      const index = s.layers.findIndex(l => l.id === s.activeLayerId);
      const above = s.layers[index-1];
      const below = s.layers[index];
      const insideClip = above?.clippingMask && above.type === 'drawing' && below.type === 'drawing' &&
        (above.parentId ?? null) === (below.parentId ?? null);
      const colors = ['#4f9cf9', '#f59e0b', '#10b981', '#ec4899', '#8b5cf6', '#06b6d4'];
      const newLayer: DrawingLayer = {
        id: `layer-${Date.now()}`,
        name: name || `Drawing_${idx}`,
        ...(insideClip ? { clippingMask:true } : {}),
        type: 'drawing',
        visible: true,
        locked: false,
        solo: false,
        opacity: 1,
        tagColor: colors[idx % colors.length],
        frames: { [s.currentFrame]: [] },
        nodeX: 120 + (idx - 1) * 180,
        nodeY: 110
      };
      return {
        undoStack: pushHistory(s.undoStack, makeSnapshot(s)),
        redoStack: [],
        layers: blankInsertion(s.layers, insertAboveActiveLayer(s.layers, s.activeLayerId, newLayer), newLayer),
        activeLayerId: newLayer.id,
        selectedLayerIds: [newLayer.id],
        isDirty: true
      };
    }),

  prepareUnderpaint: () => set(s => {
    const active = s.layers.find(layer => layer.id === s.activeLayerId);
    if (!active || active.adjustment || active.type !== 'drawing') return s;
    const source = s.layers.find(layer => layer.id === active.fillSourceId) ?? active;
    const existing = s.layers.find(layer => layer.fillSourceId === source.id && layer.parentId === source.parentId);
    const target = existing ?? {
      id: crypto.randomUUID(), type: 'drawing' as const, name: source.name + ' · Cor',
      parentId: source.parentId, fillSourceId: source.id, visible: true, locked: false,
      solo: false, opacity: 1, tagColor: source.tagColor, frames: { [s.currentFrame]: [] },
      nodeX: source.nodeX, nodeY: source.nodeY + 80
    };
    const layers = s.layers.slice();
    if (!existing) layers.splice(layers.indexOf(source) + 1, 0, target);
    return {
      ...(!existing && { layers, isDirty: true, undoStack: pushHistory(s.undoStack, makeSnapshot(s)), redoStack: [] }),
      activeLayerId: target.id, selectedLayerIds: [target.id], bucketReference: source.id
    };
  }),

  addFolderLayer: (name) =>
    set((s) => {
      const folder: DrawingLayer = {
        id: `folder-${Date.now()}`,
        name: name || `Folder_${s.layers.length + 1}`,
        type: 'folder',
        visible: true,
        locked: false,
        solo: false,
        collapsed: false,
        opacity: 1,
        tagColor: '#eab308',
        frames: {},
        nodeX: 120,
        nodeY: 80
      };
      return {
        undoStack: pushHistory(s.undoStack, makeSnapshot(s)),
        redoStack: [],
        layers: insertAboveActiveLayer(s.layers, s.activeLayerId, folder),
        activeLayerId: folder.id,
        selectedLayerIds: [folder.id],
        isDirty: true
      };
    }),

  ...createCameraSlice(set),
  pasteFolder: block => set(s => pasteFolderBlock(s, block, s.activeLayerId)),
  duplicateLayer: (id) =>
    set((s) => {
      const idx = s.layers.findIndex((l) => l.id === id);
      if (idx === -1) return s;
      const orig = s.layers[idx];
      // Preserve single-camera invariant (only 1 2D camera layer per scene)
      if (orig.type === 'camera') return s;
      if (orig.type === 'folder') return pasteFolderBlock(s, layerBlock(s.layers, [id]).block, id);
      const cloned: DrawingLayer = { ...orig };
      delete cloned.background;
      const freshFrames: Record<number, Stroke[]> = {};
      for (const [fKey, sts] of Object.entries(cloned.frames || {})) {
        freshFrames[Number(fKey)] = cloneStrokesWithNewIds(sts || [], 'st-dup');
      }
      const copy: DrawingLayer = {
        ...cloned,
        frames: freshFrames,
        id: `layer-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        name: `${orig.name}_Copy`
      };
      const next = [...s.layers];
      next.splice(idx, 0, copy);
      return {
        undoStack: pushHistory(s.undoStack, makeSnapshot(s)),
        redoStack: [],
        layers: next,
        activeLayerId: copy.id,
        selectedLayerIds: [copy.id],
        isDirty: true
      };
    }),

  ...createLayerMergeSlice(set, get),
  ...createLayerImportSlice(set),
  deleteLayer: (id) => set(s => removeLayers(s, [id])),

  deleteSelectedLayers: () =>
    set(s => removeLayers(s, s.selectedLayerIds.length ? s.selectedLayerIds : [s.activeLayerId])),

  setActiveLayer: id => set(s=>selectSheetLayer(s,id)),
  toggleSelectLayer: (id, multi, range = false) =>
    set((s) => {
      if (range) {
        // Only include visible rows (skip children inside collapsed folders)
        const visibleLayers = layerTree(s.layers).filter(row=>!row.hidden).map(row=>row.layer);
        const anchorIdx = visibleLayers.findIndex((l) => l.id === s.activeLayerId);
        const targetIdx = visibleLayers.findIndex((l) => l.id === id);
        if (anchorIdx !== -1 && targetIdx !== -1) {
          const start = Math.min(anchorIdx, targetIdx);
          const end = Math.max(anchorIdx, targetIdx);
          const rangeIds = visibleLayers.slice(start, end + 1).map((l) => l.id);
          return { ...selectSheetLayer(s,id), selectedLayerIds: rangeIds };
        }
      }
      if (!multi) {
        if (s.activeLayerId === id && s.selectedLayerIds.length === 1 && s.selectedLayerIds[0] === id) return s;
        return selectSheetLayer(s,id);
      }
      const exists = s.selectedLayerIds.includes(id);
      if (exists) {
        if (s.selectedLayerIds.length <= 1) return s;
        const next = s.selectedLayerIds.filter((x) => x !== id);
        const nextActive = s.activeLayerId === id ? next[next.length - 1] : s.activeLayerId;
        return { ...selectSheetLayer(s,nextActive), selectedLayerIds: next };
      }
      return { ...selectSheetLayer(s,id), selectedLayerIds: [...s.selectedLayerIds, id] };
    }),
  setLayerBlendMode: (id, blendMode) =>
    set((s) => ({
      undoStack: pushHistory(s.undoStack, makeSnapshot(s)),
      redoStack: [],
      layers: s.layers.map((l) => (l.id === id ? { ...l, blendMode } : l)),
      isDirty: true
    })),
  toggleLayerVisibility: (id) =>
    set((s) => ({
      layers: s.layers.map((l) => (l.id === id ? { ...l, visible: !l.visible } : l)),
      isDirty: true
    })),
  toggleLayerLock: (id) =>
    set((s) => ({
      layers: s.layers.map((l) => (l.id === id ? { ...l, locked: !l.locked } : l)),
      isDirty: true
    })),
  toggleLayerSolo: (id) =>
    set((s) => ({
      layers: s.layers.map((l) => (l.id === id ? { ...l, solo: !l.solo } : l)),
      isDirty: true
    })),
  toggleFolderCollapse: (id) =>
    set((s) => ({
      layers: toggleDisclosure(s.layers, id)
    })),
  setLayerParent: (id, parentId) =>
    set((s) => ({
      undoStack: pushHistory(s.undoStack, makeSnapshot(s)),
      redoStack: [],
      layers: s.layers.map((l) => (l.id === id && l.id !== parentId ? { ...l, parentId } : l)),
      isDirty: true
    })),
} satisfies Partial<HarmonyState>);
