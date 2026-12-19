import type { DrawingLayer, LayerTransformKeyframe } from '../types/harmony';

export function getInterpolatedLayerTransform(
  layer: DrawingLayer,
  frame: number
): LayerTransformKeyframe {
  const base: LayerTransformKeyframe = {
    x: 0,
    y: 0,
    scale: 1,
    rotation: 0,
    opacity: layer.opacity
  };
  if (!layer.keyframes) return base;
  const keys = Object.keys(layer.keyframes)
    .map(Number)
    .sort((a, b) => a - b);
  if (keys.length === 0) return base;
  if (layer.keyframes[frame]) return layer.keyframes[frame];
  if (frame <= keys[0]) return layer.keyframes[keys[0]];
  if (frame >= keys[keys.length - 1]) return layer.keyframes[keys[keys.length - 1]];

  // Smooth ease-in-out interpolation between surrounding keyframes
  let prevF = keys[0];
  let nextF = keys[keys.length - 1];
  for (let i = 0; i < keys.length - 1; i++) {
    if (keys[i] <= frame && keys[i + 1] >= frame) {
      prevF = keys[i];
      nextF = keys[i + 1];
      break;
    }
  }
  const tRaw = (frame - prevF) / Math.max(1, nextF - prevF);
  const t = tRaw * tRaw * (3 - 2 * tRaw); // smoothstep ease
  const a = layer.keyframes[prevF];
  const b = layer.keyframes[nextF];
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    scale: a.scale + (b.scale - a.scale) * t,
    rotation: a.rotation + (b.rotation - a.rotation) * t,
    opacity: a.opacity + (b.opacity - a.opacity) * t
  };
}

// O cache de imagens decodificadas (teto em bytes + governador de memória)
// vive em imageCache.ts; os nomes públicos continuam exportados daqui.
export { bandAssetsReady, exportImages, getCachedImage, imageCacheStats, pendingCrop, preloadFrameImages, retainSceneImages } from './imageCache.ts';

function parentIndex(layers: DrawingLayer[], id: string): number {
  for (let i = 0; i < layers.length; i++) {
    if (layers[i].id === id) return i;
  }
  return -1;
}

// Only nested groups need cycle tracking. For deep imports, stop scanning
// the stack at every level. Both collections live only for this traversal.
function* outerAncestors(layer: DrawingLayer, parent: DrawingLayer, layers: DrawingLayer[]) {
  const seen = new Set([layer.id, parent.id]);
  let id = parent.parentId;
  let byId: Map<string, DrawingLayer> | undefined;
  // A deep chain near the front is cheap to scan. Build an index only
  // after doing the equivalent of eight full scans.
  let scanBudget = 8 * layers.length;
  while (id && !seen.has(id)) {
    if (!byId && scanBudget <= 0) {
      byId = new Map();
      // Match the first occurrence, as parentIndex does for duplicate IDs.
      for (let i = layers.length - 1; i >= 0; i--) byId.set(layers[i].id, layers[i]);
    }
    let next: DrawingLayer | undefined;
    if (byId) {
      next = byId.get(id);
    } else {
      const index = parentIndex(layers, id);
      if (index < 0) return;
      scanBudget -= index + 1;
      next = layers[index];
    }
    if (!next) return;
    seen.add(id);
    yield next;
    id = next.parentId;
  }
}

export function isLayerEffectivelyVisible(layer: DrawingLayer, allLayers: DrawingLayer[], soloActive?: boolean): boolean {
  if (layer.type === 'folder' || !layer.visible) return false;
  const id = layer.parentId;
  let parent: DrawingLayer | undefined;
  if (!id || id === layer.id) {
    return !!layer.solo || !(soloActive ?? allLayers.some(candidate => candidate.solo && candidate.type !== 'folder'));
  }
  if (soloActive && !layer.solo) return false;
  if (layer.solo || soloActive === false) {
    parent = allLayers[parentIndex(allLayers, id)];
  } else {
    // Look for the immediate parent during the mandatory solo scan.
    for (let i = 0; i < allLayers.length; i++) {
      const candidate = allLayers[i];
      if (candidate.solo && candidate.type !== 'folder') return false;
      if (!parent && candidate.id === id) {
        if (!candidate.visible) return false;
        parent = candidate;
      }
    }
  }
  if (!parent) return true;
  if (!parent.visible) return false;
  if (parent.parentId) {
    for (const ancestor of outerAncestors(layer, parent, allLayers)) {
      if (!ancestor.visible) return false;
    }
  }
  return true;
}

export function getLayerEffectiveOpacity(layer: DrawingLayer, allLayers: DrawingLayer[], frame: number,
  baseOpacity = getInterpolatedLayerTransform(layer, frame).opacity): number {
  let opacity = baseOpacity;
  const id = layer.parentId;
  const parent = id && id !== layer.id ? allLayers[parentIndex(allLayers, id)] : undefined;
  if (parent) {
    opacity *= parent.opacity;
    if (parent.parentId) {
      for (const ancestor of outerAncestors(layer, parent, allLayers)) {
        opacity *= ancestor.opacity;
      }
    }
  }
  return Math.max(0, Math.min(1, opacity));
}

export { getEffectiveCelSourceFrame, getEffectiveFrameStrokes } from './frameIndex.ts';

/**
 * Zero-phase bidirectional Gaussian smoothing (Clip Studio / SAI style — eliminates hand tremor & digitizer waves
 * while preserving exact start/end points and zero lag/skew!)
 */
