import { maskLookup } from '../../utils/maskLookup.ts';
import type { DrawingLayer } from '../../types/harmony';

// A complete source-over clip group is independent of the backdrop.
// Never cache half a group, including when editing one of its children.
export function longestBand(layers: DrawingLayer[], native: boolean, start: number, end: number, activeId?: string) {
  let from = start, length = 0, run = 0;
  for (let i = start; i < end;) {
    const base = layers[i];
    let next=i+1;
    while(next<end && layers[next].clippingMask)next++;
    let safe=!base.clippingMask && !layers[next]?.clippingMask &&
      (!base.blendMode || base.blendMode==='source-over');
    for(let k=i;safe && k<next;k++){
      const layer=layers[k];
      if(layer.adjustment || (layer.maskLayerId && (!activeId || layer.maskLayerId === activeId)))safe=false;
      // Screen-space filters and animated transforms must keep their own sampling.
      if(native && (layer.effects?.blur || layer.effects?.dropShadow || layer.effects?.outline?.enabled || layer.effects?.glow ||
        (layer.keyframes && Object.keys(layer.keyframes).length)))safe=false;
    }
    run=safe?run+next-i:0;
    if(run>length){length=run;from=next-run}
    i=next;
  }
  return { from, length };
}

// Only a flat stack has no cross-band visibility, mask or clipping dependencies.
export function independent(layer: DrawingLayer) {
  return layer.type === 'drawing' && !layer.parentId && !layer.solo && !layer.adjustment &&
    !layer.maskLayerId && !layer.clippingMask;
}

// With immutable order and frame, only the active group changes its preview.
// Masks and adjustments can read pixels outside their own group.
export function canReuseNativeBands(layers: DrawingLayer[]) {
  return layers.every(layer => !layer.maskLayerId && !layer.adjustment);
}

// An isolated stack starts transparent, so even blends can be cached from
// zero. Stop before the whole group that reads live ink or changes on pen-up.
export function lowerBand(layers: DrawingLayer[], native: boolean, index: number,
  activeId: string, isolated: boolean) {
  if (!isolated) return longestBand(layers, native, 0, index, activeId);
  let prefix = 0;
  for (let i = 0; i < index; i++) {
    const layer = layers[i];
    if (layer.maskLayerId === activeId || (layer.adjustment && layer.postProcess)) break;
    if (!layers[i + 1].clippingMask) prefix = i + 1;
  }
  if (prefix < index - prefix) {
    const run = longestBand(layers, native, 0, index, activeId);
    if (run.length > prefix) return run;
  }
  return { from: 0, length: prefix };
}

// Both ranges exclude the active cel. The caller checks its clipping boundary,
// solo state and view signature before reusing the previous range decisions.
export function sameStaticLayers(previous: DrawingLayer[], layers: DrawingLayer[], index: number) {
  if (previous.length !== layers.length) return false;
  for (let i = 0; i < index; i++) if (previous[i] !== layers[i]) return false;
  for (let i = index + 1; i < layers.length; i++) if (previous[i] !== layers[i]) return false;
  return true;
}

// Range selection already excludes partial groups and readers of live ink.
// Across edits, preserve only identical members with unchanged external inputs.
export function stableBand(previous: DrawingLayer[], layers: DrawingLayer[], start: number, end: number) {
  if (previous === layers) return !layers.some(layer => layer.adjustment);
  if (previous.length !== layers.length) return false;
  const changed = new Set<string>();
  for (let i = 0; i < layers.length; i++) {
    const layer = layers[i], old = previous[i];
    if (layer.adjustment || old.adjustment) return false;
    if (layer === old) continue;
    if ((i >= start && i < end) || layer.id !== old.id || layer.type !== 'drawing' ||
        old.type !== 'drawing' || layer.solo !== old.solo) return false;
    changed.add(layer.id);
  }
  for (const layer of layers) {
    if (layer.parentId && changed.has(layer.parentId)) return false;
  }
  for (let i = start; i < end; i++) {
    const mask = layers[i].maskLayerId;
    if (mask && changed.has(mask)) return false;
  }
  return true;
}

// Mask pixels come from the raw source even when hidden or outside the band.
export function bandReady(layers: DrawingLayer[], start: number, end: number,
  share: import('./bandSurfaces.ts').Share) {
  const sourceOf = maskLookup(layers);
  for (let i = start; i < end; i++) {
    const layer = layers[i];
    if (!share.ready(layer, share.frame)) return false;
    const source = sourceOf(layer);
    if (source && !share.ready(source, share.frame)) return false;
  }
  return true;
}

// In an isolated stack the pixels below an unrelated folder survive a
// visibility edit, even when a post layer above the stack reads the result.
// Reject edits to the band, its ancestors and any external mask dependencies.
export function stableFolderPrefix(previous: DrawingLayer[], layers: DrawingLayer[], end: number) {
  if (!end || previous.length !== layers.length || previous === layers) return false;
  let changed: string | undefined;
  for (let i = 0; i < layers.length; i++) {
    const old = previous[i], next = layers[i];
    if (old === next) continue;
    if (i < end || changed || next.type !== 'folder' || old.type !== 'folder' ||
        !next.id || next.id !== old.id || next.visible === old.visible ||
        next.solo !== old.solo || next.clippingMask !== old.clippingMask) return false;
    changed = next.id;
  }
  if (!changed) return false;
  const byId = new Map(layers.map(layer => [layer.id, layer]));
  if (byId.size !== layers.length) return false;
  const verified = new Set<string>();
  for (let i = 0; i < end; i++) {
    let node = layers[i];
    if (node.maskLayerId || node.adjustment) return false;
    while (node.parentId && !verified.has(node.id)) {
      if (node.parentId === changed) return false;
      verified.add(node.id);
      const parent = byId.get(node.parentId);
      if (!parent) return false;
      node = parent;
    }
  }
  return true;
}

// An isolated adjustment stack starts transparent. Snapshot the exact
// bottom-up composition after a closed root folder, before the active group.
// Anything outside the prefix that can affect its pixels disqualifies it.
export function folderCheckpoint(layers: DrawingLayer[], end: number) {
  if (end < 8) return 0;
  let split = end - 1;
  while (split >= 6) {
    const root = layers[split-1];
    if (root.type === 'folder' && !root.parentId && !layers[split].clippingMask) break;
    split--;
  }
  if (split < 6) return 0;
  const ids = new Set<string>();
  for (let i = 0; i < layers.length; i++) {
    const layer = layers[i];
    if (!layer.id || layer.solo || ids.has(layer.id)) return 0;
    if (i < split) {
      if (layer.maskLayerId || layer.adjustment) return 0;
      ids.add(layer.id);
    }
  }
  for (let i = 0; i < split; i++) {
    const parent = layers[i].parentId;
    if (parent && !ids.has(parent)) return 0;
  }
  return split;
}
