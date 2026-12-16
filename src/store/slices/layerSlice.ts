import { pushHistory } from '../historyBudget';
import { layerTree } from '../layerMove';
import { ensureVisibleMerge, rasterMerge } from './rasterMerge';
import { CAMERA_EFFECT_PRESETS, getInterpolatedCamera } from '../../utils/cameraUtils';
import type { CameraEffect, CameraKeyframe, DrawingLayer, KeyframeEasing, Stroke } from '../../types/harmony';
import type { HarmonyGet, HarmonySet, HarmonyState } from '../types';
import {
  cloneLayers,
  createEmptyDrawing,
  cloneStrokesWithNewIds,
  makeSnapshot,
  normalizeCelDurations,
  resolveEffectiveStrokes,
  sanitizeBucketReference
} from '../storeHelpers';

function removeLayers(s: HarmonyState, ids: string[]): Partial<HarmonyState> {
  const removed = new Set(ids);
  const layers = s.layers.filter(l => !removed.has(l.id));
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

  const drawing = layers.find(l => l.type === 'drawing' && !l.adjustment);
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

function insertAboveActiveLayer(
  layers: DrawingLayer[],
  activeLayerId: string,
  newLayer: DrawingLayer
): DrawingLayer[] {
  const activeIdx = layers.findIndex((l) => l.id === activeLayerId);
  if (activeIdx === -1) {
    return [newLayer, ...layers];
  }
  const activeLayer = layers[activeIdx];
  const itemToInsert: DrawingLayer =
    activeLayer.parentId && !newLayer.parentId
      ? { ...newLayer, parentId: activeLayer.parentId }
      : newLayer;
  const next = [...layers];
  next.splice(activeIdx, 0, itemToInsert);
  return next;
}

async function mergeLayers(set: HarmonySet, s: HarmonyState, chosen: DrawingLayer[], down = false) {
  const bottom = chosen[chosen.length - 1];
  const span = s.layers.slice(s.layers.indexOf(chosen[0]), s.layers.indexOf(bottom));
  if (span.some(layer => layer.adjustment)) return;
  const upperLayers = chosen.slice(0, -1);
  const upperIds = new Set(upperLayers.map((l) => l.id));

  const needsRaster = upperLayers.some(
    (top) =>
      Boolean(top.clippingMask) ||
      top.opacity < 0.999 ||
      Boolean(top.blendMode && top.blendMode !== 'source-over') ||
      Boolean(top.effects && (top.effects.curvePoints?.length || (top.effects.curveMid??128)!==128 || top.effects.blur > 0 || top.effects.glow > 0 || top.effects.dropShadow)) ||
      Boolean(top.keyframes && Object.keys(top.keyframes).length > 0) ||
      Object.values(top.frames).some((sts) =>
        sts.some((st) => st.tool === 'eraser' || st.tool === 'erase_poly' || st.alphaLock)
      )
  );

  const frameSet = new Set<number>();
  for (const l of chosen) {
    for (const k of Object.keys(l.frames)) frameSet.add(Number(k));
  }
  const sortedFrames = Array.from(frameSet).sort((a, b) => a - b);

  const mergedDur: Record<number, number> = { ...(bottom.celDurations || {}) };
  for (const top of upperLayers) {
    for (const [k, d] of Object.entries(top.celDurations || {})) {
      const f = Number(k);
      mergedDur[f] = Math.max(mergedDur[f] || 1, d);
    }
  }

  let mergedFrames: Record<number, Stroke[]> = {};
  if (needsRaster) {
    try {
      mergedFrames = await rasterMerge(chosen, sortedFrames, s.canvasWidth, s.canvasHeight);
      await ensureVisibleMerge({ ...bottom, frames: mergedFrames, celDurations: mergedDur }, s.currentFrame);
    } catch (error) {
      console.warn('Layer merge cancelled', error);
      return;
    }
  } else if (down) {
    const top = chosen[0];
    mergedFrames = cloneLayers([bottom])[0].frames;
    for (const [fKey, strokes] of Object.entries(top.frames)) {
      const f = Number(fKey);
      const botBase =
        mergedFrames[f] !== undefined
          ? mergedFrames[f]
          : cloneStrokesWithNewIds(resolveEffectiveStrokes(bottom, f), 'st-mrg-b');
      const clonedTop = cloneStrokesWithNewIds(strokes, 'st-mrg');
      mergedFrames[f] = [...botBase, ...clonedTop];
    }
  } else {
    // Vector-preserving bottom-to-top concatenation across all selected drawing layers
    const bottomToTop = [...chosen].reverse();
    for (const f of sortedFrames) {
      const combined: Stroke[] = [];
      for (const l of bottomToTop) {
        const eff = resolveEffectiveStrokes(l, f);
        if (eff.length > 0) {
          combined.push(...cloneStrokesWithNewIds(eff, 'st-mrgs'));
        }
      }
      mergedFrames[f] = combined;
    }
  }

  set(current => {
    // Decoding can overlap an edit, undo, selection change or scene switch.
    if (current.layers !== s.layers || current.activeSceneId !== s.activeSceneId ||
        current.currentFrame !== s.currentFrame ||
        current.canvasWidth !== s.canvasWidth || current.canvasHeight !== s.canvasHeight ||
        current.activeLayerId !== s.activeLayerId || current.selectedLayerIds !== s.selectedLayerIds ||
        current.undoStack !== s.undoStack || current.redoStack !== s.redoStack) return current;
    const cleanMergedDur = normalizeCelDurations(mergedFrames, mergedDur);
    const next = s.layers
      .map((l) => (l.id === bottom.id ? { ...l, frames: mergedFrames, celDurations: cleanMergedDur } : l))
      .filter((l) => !upperIds.has(l.id));
    const nextBucketRef = upperIds.has(current.bucketReference) ? bottom.id : current.bucketReference;

    return {
      undoStack: pushHistory(s.undoStack, makeSnapshot(current)),
      redoStack: [],
      layers: next,
      activeLayerId: bottom.id,
      selectedLayerIds: [bottom.id],
      bucketReference: nextBucketRef,
      isDirty: true
    };
  });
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
      const colors = ['#4f9cf9', '#f59e0b', '#10b981', '#ec4899', '#8b5cf6', '#06b6d4'];
      const newLayer: DrawingLayer = {
        id: `layer-${Date.now()}`,
        name: name || `Drawing_${idx}`,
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
        layers: insertAboveActiveLayer(s.layers, s.activeLayerId, newLayer),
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

  addCameraLayer: (name) =>
    set((s) => {
      const existing = s.layers.find((l) => l.type === 'camera');
      if (existing) {
        return {
          activeLayerId: existing.id,
          selectedLayerIds: [existing.id],
          rightTab: 'properties',
          showCameraFrame: true
        };
      }
      const cam: DrawingLayer = {
        id: `camera-${Date.now()}`,
        name: name || 'Camera_2D',
        type: 'camera',
        visible: true,
        locked: false,
        solo: false,
        opacity: 1,
        tagColor: '#38bdf8',
        frames: {},
        cameraKeyframes: {
          1: { x: 0, y: 0, zoom: 1, rotation: 0, easing: 'ease-in-out' }
        },
        nodeX: 120,
        nodeY: 40
      };
      return {
        undoStack: pushHistory(s.undoStack, makeSnapshot(s)),
        redoStack: [],
        layers: [cam, ...s.layers],
        activeLayerId: cam.id,
        selectedLayerIds: [cam.id],
        rightTab: 'properties',
        showCameraFrame: true,
        isDirty: true
      };
    }),

  setCameraKeyframe: (id, frame, kf, pushUndo = true) =>
    set((s) => {
      const target = s.layers.find((l) => l.id === id && l.type === 'camera');
      if (!target || target.locked) return s;
      const safeFrame = Math.max(1, Math.round(frame));
      const cur = getInterpolatedCamera(target, safeFrame, false);
      const nextKf: CameraKeyframe = {
        x: Math.round((kf.x ?? cur.x) * 10) / 10,
        y: Math.round((kf.y ?? cur.y) * 10) / 10,
        zoom: Math.max(0.2, Math.min(8, Math.round((kf.zoom ?? cur.zoom) * 1000) / 1000)),
        rotation: Math.max(-360, Math.min(360, Math.round((kf.rotation ?? cur.rotation) * 10) / 10)),
        easing: (kf.easing ?? cur.easing ?? 'ease-in-out') as KeyframeEasing
      };
      const layers = s.layers.map((l) =>
        l.id === id
          ? {
              ...l,
              cameraKeyframes: {
                ...(l.cameraKeyframes || {}),
                [safeFrame]: nextKf
              }
            }
          : l
      );
      return {
        ...(pushUndo ? { undoStack: pushHistory(s.undoStack, makeSnapshot(s)), redoStack: [] } : {}),
        layers,
        isDirty: true
      };
    }),

  deleteCameraKeyframe: (id, frame) =>
    set((s) => {
      const target = s.layers.find((l) => l.id === id && l.type === 'camera');
      if (!target || target.locked || !target.cameraKeyframes?.[frame]) return s;
      const nextKfs = { ...target.cameraKeyframes };
      delete nextKfs[frame];
      return {
        undoStack: pushHistory(s.undoStack, makeSnapshot(s)),
        redoStack: [],
        layers: s.layers.map((l) => (l.id === id ? { ...l, cameraKeyframes: nextKfs } : l)),
        isDirty: true
      };
    }),

  moveCameraKeyframe: (id, fromFrame, toFrame) =>
    set((s) => {
      if (fromFrame === toFrame || toFrame < 1 || toFrame > s.totalFrames) return s;
      const target = s.layers.find((l) => l.id === id && l.type === 'camera');
      if (!target || target.locked || !target.cameraKeyframes?.[fromFrame]) return s;
      const nextKfs = { ...target.cameraKeyframes };
      const data = nextKfs[fromFrame];
      delete nextKfs[fromFrame];
      nextKfs[toFrame] = data;
      return {
        undoStack: pushHistory(s.undoStack, makeSnapshot(s)),
        redoStack: [],
        layers: s.layers.map((l) => (l.id === id ? { ...l, cameraKeyframes: nextKfs } : l)),
        isDirty: true
      };
    }),

  applyCameraShake: (id, startFrame, durationFrames, intensityPx) =>
    set((s) => {
      const target = s.layers.find((l) => l.id === id && l.type === 'camera');
      if (!target || target.locked) return s;
      const dur = Math.max(2, Math.min(48, Math.round(durationFrames)));
      const amp = Math.max(2, Math.min(200, intensityPx));
      const base = getInterpolatedCamera(target, startFrame, false);
      const nextKfs = { ...(target.cameraKeyframes || {}) };
      // Deterministic damped impact shake returning cleanly to exact baseline!
      for (let i = 0; i <= dur; i++) {
        const f = startFrame + i;
        if (f > s.totalFrames) break;
        if (i === dur) {
          nextKfs[f] = {
            x: Math.round(base.x * 10) / 10,
            y: Math.round(base.y * 10) / 10,
            zoom: base.zoom,
            rotation: base.rotation,
            easing: 'ease-out'
          };
        } else {
          const decay = Math.pow(1 - i / dur, 1.45);
          const signX = i % 2 === 0 ? 1 : -1;
          const signY = (i + 1) % 3 === 0 ? -1 : 1;
          const jitterX = Math.sin(i * 2.7 + 0.5) * 0.45 + 0.55;
          const jitterY = Math.cos(i * 3.1 + 1.1) * 0.5 + 0.5;
          nextKfs[f] = {
            x: Math.round((base.x + signX * amp * decay * jitterX) * 10) / 10,
            y: Math.round((base.y + signY * amp * 0.72 * decay * jitterY) * 10) / 10,
            zoom: base.zoom,
            rotation: Math.round((base.rotation + signX * Math.min(3.5, amp * 0.04) * decay) * 10) / 10,
            easing: 'linear'
          };
        }
      }
      return {
        undoStack: pushHistory(s.undoStack, makeSnapshot(s)),
        redoStack: [],
        layers: s.layers.map((l) => (l.id === id ? { ...l, cameraKeyframes: nextKfs } : l)),
        isDirty: true
      };
    }),

  addCameraEffect: (layerId, type, startFrame) =>
    set((s) => {
      const target = s.layers.find((l) => l.id === layerId && l.type === 'camera');
      if (!target || target.locked) return s;
      const meta = CAMERA_EFFECT_PRESETS.find((p) => p.type === type) || CAMERA_EFFECT_PRESETS[0];
      const fx: CameraEffect = {
        id: `camfx-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        type: meta.type,
        name: meta.label,
        enabled: true,
        startFrame: Math.max(1, Math.min(s.totalFrames, startFrame ?? s.currentFrame)),
        duration: meta.defaultDuration,
        wholeScene: meta.defaultWholeScene,
        intensity: meta.defaultIntensity,
        speed: meta.defaultSpeed,
        seed: Math.floor(Math.random() * 1000) + 1
      };
      return {
        undoStack: pushHistory(s.undoStack, makeSnapshot(s)),
        redoStack: [],
        layers: s.layers.map((l) =>
          l.id === layerId ? { ...l, cameraEffects: [...(l.cameraEffects || []), fx] } : l
        ),
        isDirty: true
      };
    }),

  updateCameraEffect: (layerId, effectId, patch, pushUndo = false) =>
    set((s) => {
      const target = s.layers.find((l) => l.id === layerId && l.type === 'camera');
      if (!target || target.locked) return s;
      const safePatch = {
        ...patch,
        ...(typeof patch.startFrame === 'number' ? { startFrame: Math.max(1, Math.round(patch.startFrame)) } : {}),
        ...(typeof patch.duration === 'number' ? { duration: Math.max(1, Math.round(patch.duration)) } : {})
      };
      return {
        ...(pushUndo ? { undoStack: pushHistory(s.undoStack, makeSnapshot(s)), redoStack: [] } : {}),
        layers: s.layers.map((l) =>
          l.id === layerId
            ? {
                ...l,
                cameraEffects: (l.cameraEffects || []).map((fx) =>
                  fx.id === effectId ? { ...fx, ...safePatch } : fx
                )
              }
            : l
        ),
        isDirty: true
      };
    }),

  removeCameraEffect: (layerId, effectId) =>
    set((s) => {
      const target = s.layers.find((l) => l.id === layerId && l.type === 'camera');
      if (!target || target.locked) return s;
      return {
        undoStack: pushHistory(s.undoStack, makeSnapshot(s)),
        redoStack: [],
        layers: s.layers.map((l) =>
          l.id === layerId
            ? { ...l, cameraEffects: (l.cameraEffects || []).filter((fx) => fx.id !== effectId) }
            : l
        ),
        isDirty: true
      };
    }),

  toggleCameraEffect: (layerId, effectId) =>
    set((s) => {
      const target = s.layers.find((l) => l.id === layerId && l.type === 'camera');
      if (!target || target.locked) return s;
      return {
        undoStack: pushHistory(s.undoStack, makeSnapshot(s)),
        redoStack: [],
        layers: s.layers.map((l) =>
          l.id === layerId
            ? {
                ...l,
                cameraEffects: (l.cameraEffects || []).map((fx) =>
                  fx.id === effectId ? { ...fx, enabled: !fx.enabled } : fx
                )
              }
            : l
        ),
        isDirty: true
      };
    }),

  duplicateLayer: (id) =>
    set((s) => {
      const idx = s.layers.findIndex((l) => l.id === id);
      if (idx === -1) return s;
      const orig = s.layers[idx];
      // Preserve single-camera invariant (only 1 2D camera layer per scene)
      if (orig.type === 'camera') return s;
      const cloned: DrawingLayer = JSON.parse(JSON.stringify(orig));
      delete cloned.background;
      const freshFrames: Record<number, Stroke[]> = {};
      for (const [fKey, sts] of Object.entries(cloned.frames || {})) {
        freshFrames[Number(fKey)] = cloneStrokesWithNewIds(sts || [], 'st-dup');
      }
      const copy: DrawingLayer = {
        ...cloned,
        frames: freshFrames,
        id: `${orig.type === 'folder' ? 'folder' : 'layer'}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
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

  mergeLayerDown: (id) => {
    const s = get();
    const idx = s.layers.findIndex(layer => layer.id === id);
    if (idx < 0 || idx + 1 >= s.layers.length) return;
    const pair = s.layers.slice(idx, idx + 2);
    if (pair.some(l => l.type === 'folder' || l.type === 'camera' || l.adjustment || l.locked)) return;
    return mergeLayers(set, s, pair, true);
  },

  mergeSelectedLayers: () => {
    const s = get();
    const ids = new Set(s.selectedLayerIds.length ? s.selectedLayerIds : [s.activeLayerId]);
    const chosen = s.layers.filter(l => ids.has(l.id) && l.type === 'drawing' && !l.locked);
    if (chosen.length < 2 || chosen.some(l => l.adjustment)) return;
    return mergeLayers(set, s, chosen);
  },

  importImageLayer: (name, dataUrl, x, y, w, h, opacity = 1) =>
    set((s) => {
      const idx = s.layers.length + 1;
      const colors = ['#4f9cf9', '#f59e0b', '#10b981', '#ec4899', '#8b5cf6', '#06b6d4'];
      const imgStroke: Stroke = {
        id: `st-img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        tool: 'image',
        artLayer: 'LA',
        swatchId: 'sw-black',
        color: '#ffffff',
        size: 1,
        opacity: 1,
        smoothing: 0,
        points: [{ x, y }],
        imageDataUrl: dataUrl,
        imageX: x,
        imageY: y,
        imageW: w,
        imageH: h
      };
      const newLayer: DrawingLayer = {
        id: `layer-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        name: name || `Imported_${idx}`,
        type: 'drawing',
        visible: true,
        locked: false,
        solo: false,
        holdFrames: true,
        opacity,
        tagColor: colors[idx % colors.length],
        frames: { [s.currentFrame]: [imgStroke] },
        nodeX: 120 + (idx - 1) * 160,
        nodeY: 110
      };
      return {
        undoStack: pushHistory(s.undoStack, makeSnapshot(s)),
        redoStack: [],
        layers: insertAboveActiveLayer(s.layers, s.activeLayerId, newLayer),
        activeLayerId: newLayer.id,
        selectedLayerIds: [newLayer.id],
        isDirty: true
      };
    }),

  importArtworkLayersBatch: (items) =>
    set((s) => {
      if (!items || items.length === 0) return s;
      const colors = ['#4f9cf9', '#f59e0b', '#10b981', '#ec4899', '#8b5cf6', '#06b6d4'];
      const now = Date.now();
      const created: DrawingLayer[] = [];
      const folderIdByKey = new Map<string, string>();
      const folderIdByName = new Map<string, string>();
      items.forEach((item, i) => {
        const lid = `${item.type === 'folder' ? 'folder' : 'layer'}-${now}-${i}-${Math.random().toString(36).slice(2, 5)}`;
        const resolvedParentId = item.parentKey
          ? folderIdByKey.get(item.parentKey) || null
          : item.parentName
            ? folderIdByName.get(item.parentName) || null
            : null;
        if (item.type === 'folder') {
          if (item.folderKey) folderIdByKey.set(item.folderKey, lid);
          folderIdByName.set(item.name, lid);
          created.push({
            id: lid,
            name: item.name || `Group_${i + 1}`,
            type: 'folder',
            parentId: resolvedParentId,
            visible: item.visible ?? true,
            locked: false,
            solo: false,
            collapsed: false,
            opacity: item.opacity ?? 1,
            tagColor: '#eab308',
            frames: {},
            nodeX: 120,
            nodeY: 80
          });
        } else if (item.dataUrl) {
          const x = item.x ?? 0;
          const y = item.y ?? 0;
          const w = item.w ?? s.canvasWidth;
          const h = item.h ?? s.canvasHeight;
          const imgStroke: Stroke = {
            id: `st-img-${now}-${i}-${Math.random().toString(36).slice(2, 6)}`,
            tool: 'image',
            artLayer: 'LA',
            swatchId: 'sw-black',
            color: '#ffffff',
            size: 1,
            opacity: 1,
            smoothing: 0,
            points: [{ x, y }],
            imageDataUrl: item.dataUrl,
            imageX: x,
            imageY: y,
            imageW: w,
            imageH: h
          };
          created.push({
            id: lid,
            name: item.name || `Imported_${i + 1}`,
            type: 'drawing',
            parentId: resolvedParentId,
            visible: item.visible ?? true,
            locked: false,
            solo: false,
            holdFrames: true,
            opacity: item.opacity ?? 1,
            blendMode: item.blendMode,
            tagColor: colors[(s.layers.length + i) % colors.length],
            frames: { [s.currentFrame]: [imgStroke] },
            nodeX: 120 + i * 140,
            nodeY: 110
          });
        }
      });
      if (created.length === 0) return s;
      const firstDrawing = created.find((l) => l.type !== 'folder') || created[0];
      return {
        undoStack: pushHistory(s.undoStack, makeSnapshot(s)),
        redoStack: [],
        layers: [...created, ...s.layers],
        activeLayerId: firstDrawing.id,
        selectedLayerIds: [firstDrawing.id],
        isDirty: true
      };
    }),

  deleteLayer: (id) => set(s => removeLayers(s, [id])),

  deleteSelectedLayers: () =>
    set(s => removeLayers(s, s.selectedLayerIds.length ? s.selectedLayerIds : [s.activeLayerId])),

  setActiveLayer: (activeLayerId) => set({ activeLayerId, selectedLayerIds: [activeLayerId] }),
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
          return { activeLayerId: id, selectedLayerIds: rangeIds };
        }
      }
      if (!multi) {
        return { activeLayerId: id, selectedLayerIds: [id] };
      }
      const exists = s.selectedLayerIds.includes(id);
      if (exists) {
        if (s.selectedLayerIds.length <= 1) return s;
        const next = s.selectedLayerIds.filter((x) => x !== id);
        const nextActive = s.activeLayerId === id ? next[next.length - 1] : s.activeLayerId;
        return { activeLayerId: nextActive, selectedLayerIds: next };
      }
      return { activeLayerId: id, selectedLayerIds: [...s.selectedLayerIds, id] };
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
      layers: s.layers.map((l) => (l.id === id ? { ...l, collapsed: !l.collapsed } : l))
    })),
  setLayerParent: (id, parentId) =>
    set((s) => ({
      undoStack: pushHistory(s.undoStack, makeSnapshot(s)),
      redoStack: [],
      layers: s.layers.map((l) => (l.id === id && l.id !== parentId ? { ...l, parentId } : l)),
      isDirty: true
    })),
} satisfies Partial<HarmonyState>);
