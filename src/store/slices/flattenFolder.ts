import type { DrawingLayer } from '../../types/harmony';
import type { HarmonyState } from '../types';
import { ensureVisibleMerge, rasterMerge } from './rasterMerge';

function exposureChanges(layers: DrawingLayer[], total: number) {
  const changes = new Set<number>();
  for (const layer of layers) {
    const frame=layer.effects?.filter?.frame;
    if(frame){changes.add(frame);if(frame<total)changes.add(frame+1)}
    for (const start of Object.keys(layer.frames).map(Number)) {
      changes.add(start);
      if (!layer.holdFrames) changes.add(start + (layer.celDurations?.[start] || 1));
    }
    // Interpolated transforms can change a held drawing between cel starts.
    const keys = Object.keys(layer.keyframes ?? {}).map(Number).sort((a, b) => a - b);
    for (let f = keys[0]; f <= Math.min(total, keys[keys.length - 1]); f++) changes.add(f);
  }
  return [...changes].sort((a, b) => a - b);
}

export async function flattenFolder(
  s: HarmonyState, root: DrawingLayer, commit: (layer: DrawingLayer, removed: Set<string>) => void
) {
  const children = new Map<string, string[]>();
  for (const layer of s.layers) {
    if (!layer.parentId) continue;
    if (!children.has(layer.parentId)) children.set(layer.parentId, []);
    children.get(layer.parentId)!.push(layer.id);
  }
  const ids = new Set([root.id]);
  for (const id of ids) for (const child of children.get(id) ?? []) ids.add(child);
  const group = s.layers.filter(l => ids.has(l.id));
  if (!group.some(l => l.type === 'drawing') || group.some(l => l.locked || l.type === 'camera')) return;
  if (root.parentId && ids.has(root.parentId)) return;
  // A mask crossing the boundary cannot be reconstructed from the group alone.
  if (s.layers.some(l => l.maskLayerId && ids.has(l.id) !== ids.has(l.maskLayerId))) return;
  // Leave the folder's visibility switch and outer hierarchy on the new drawing.
  // A single drawing can retain folder opacity without quantizing it twice
  // when an outer folder also has partial opacity.
  const single = group.filter(l => l.type === 'drawing').length === 1;
  const stack = group.map(l => l === root ? { ...l, visible: true, parentId: null, opacity: single ? 1 : root.opacity } : l);
  try {
    const frames = await rasterMerge(stack, exposureChanges(stack, s.totalFrames), s.canvasWidth, s.canvasHeight, true);
    const output: DrawingLayer = {
      id: root.id, name: root.name, type: 'drawing', parentId: root.parentId,
      tagColor: root.tagColor, nodeX: root.nodeX, nodeY: root.nodeY,
      visible: root.visible, locked: false, solo: group.some(l => l.type === 'drawing' && l.solo),
      opacity: single ? root.opacity : 1, holdFrames: true, frames
    };
    await ensureVisibleMerge(output, s.currentFrame);
    ids.delete(root.id);
    commit(output, ids);
  } catch (error) {
    console.warn('Folder merge cancelled', error);
  }
}
