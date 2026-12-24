import { flattenFolder } from './flattenFolder';
import { artworkLayers } from '../layerPresentation';
import { pushHistory } from '../historyBudget';
import { ensureVisibleMerge, rasterMerge } from './rasterMerge';
import type { DrawingLayer, Stroke } from '../../types/harmony';
import type { HarmonyGet, HarmonySet, HarmonyState } from '../types';
import {
  cloneLayers,
  cloneStrokesWithNewIds,
  makeSnapshot,
  normalizeCelDurations,
  resolveEffectiveStrokes
} from '../storeHelpers';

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
      Boolean(top.effects && (top.effects.curvePoints?.length || (top.effects.curveMid??128)!==128 || top.effects.blur > 0 || top.effects.glow > 0 || top.effects.dropShadow || top.effects.outline?.enabled)) ||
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

  commitMerge(set, s, { ...bottom, frames: mergedFrames, celDurations: normalizeCelDurations(mergedFrames, mergedDur) }, upperIds);
}

function commitMerge(set: HarmonySet, s: HarmonyState, bottom: DrawingLayer, upperIds: Set<string>) {
  set(current => {
    // Decoding can overlap an edit, undo, selection change or scene switch.
    if (artworkLayers(current.layers) !== artworkLayers(s.layers) || current.activeSceneId !== s.activeSceneId ||
        current.totalFrames !== s.totalFrames || current.currentFrame !== s.currentFrame ||
        current.canvasWidth !== s.canvasWidth || current.canvasHeight !== s.canvasHeight ||
        current.activeLayerId !== s.activeLayerId || current.selectedLayerIds !== s.selectedLayerIds ||
        current.undoStack !== s.undoStack || current.redoStack !== s.redoStack) return current;
    const next = current.layers
      .map((l) => (l.id === bottom.id ? bottom : l))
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

export const createLayerMergeSlice = (set: HarmonySet, get: HarmonyGet) => ({
  mergeLayerDown: (id) => {
    const s = get();
    const idx = s.layers.findIndex(layer => layer.id === id);
    if (s.layers[idx]?.type === 'folder') return flattenFolder(s, s.layers[idx], commitMerge.bind(null, set, s));
    if (idx < 0 || idx + 1 >= s.layers.length) return;
    const pair = s.layers.slice(idx, idx + 2);
    const [adjustment, base] = pair;
    if (adjustment.adjustment) {
      if (!adjustment.visible || adjustment.locked || base.locked || base.adjustment || base.paintMask ||
          base.clippingMask || (base.type !== 'drawing' && base.type !== 'folder')) return;
      // Render a temporary isolated subtree. Keep the real document intact until decode succeeds.
      const root: DrawingLayer = {
        id: crypto.randomUUID(), name: base.name, type: 'folder', frames: {},
        tagColor: base.tagColor, nodeX: base.nodeX, nodeY: base.nodeY,
        visible: true, locked: false, solo: false, opacity: 1
      };
      const masks: DrawingLayer[] = [];
      const layers = s.layers.map((layer): DrawingLayer => {
        if (!pair.includes(layer)) return layer;
        const child = {...layer, parentId: root.id};
        if (layer === base) {child.visible = true; child.blendMode = 'source-over'}
        const mask = s.layers.find(l => l.id === layer.maskLayerId);
        if (mask) {
          child.maskLayerId = crypto.randomUUID();
          masks.push({...mask, id: child.maskLayerId, parentId: root.id, visible: false, locked: false});
        }
        return child;
      });
      return flattenFolder({...s, layers: [root,...masks,...layers]}, root, (merged, removed) => {
        removed.delete(base.id);
        for (const layer of pair) {
          const source = s.layers.find(l=>l.id===layer.maskLayerId);
          if (source?.paintMask && !s.layers.some(l=>!pair.includes(l) && l.maskLayerId===source.id)) removed.add(source.id);
        }
        commitMerge(set,s,{...merged,id:base.id,parentId:base.parentId,visible:base.visible,blendMode:base.blendMode},removed);
      });
    }
    if (pair.some(l => l.type === 'folder' || l.type === 'camera' || l.adjustment || l.locked)) return;
    return mergeLayers(set, s, pair, true);
  },

  mergeSelectedLayers: () => {
    const s = get();
    const active = s.layers.find(l => l.id === s.activeLayerId);
    if (active?.type === 'folder') return flattenFolder(s, active, commitMerge.bind(null, set, s));
    const ids = new Set(s.selectedLayerIds.length ? s.selectedLayerIds : [s.activeLayerId]);
    if(ids.size===2){
      const first=s.layers.findIndex(l=>ids.has(l.id));
      if(s.layers[first]?.adjustment && ids.has(s.layers[first+1]?.id))
        return s.mergeLayerDown(s.layers[first].id);
    }
    const chosen = s.layers.filter(l => ids.has(l.id) && l.type === 'drawing' && !l.locked);
    if (chosen.length < 2 || chosen.some(l => l.adjustment)) return;
    return mergeLayers(set, s, chosen);
  },
} satisfies Partial<HarmonyState>);
