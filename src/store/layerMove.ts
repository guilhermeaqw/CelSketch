import type { DrawingLayer } from '../types/harmony';

export type LayerDrop = { id: string; edge: 'before' | 'inside' | 'after' };

export function layerDestination(rows: DrawingLayer[], id: string, ratio: number, root: boolean): LayerDrop {
  const layer = rows.find(l => l.id === id)!;
  if (root && layer.parentId) {
    return { id: layer.parentId, edge: 'after' };
  }
  if (layer.type === 'folder' && ratio >= .25 && ratio <= .75) return { id, edge:'inside' };
  return { id, edge:ratio < .5 ? 'before' : 'after' };
}

// The preview and commit use the same plan. A folder is one block, even when collapsed.
export function planLayerMove(layers: DrawingLayer[], ids: string[], drop: LayerDrop) {
  const selected = new Set(ids);
  const roots = layers.filter(l => selected.has(l.id) && !(l.parentId && selected.has(l.parentId)));
  const target = layers.find(l => l.id === drop.id);
  if (!target || !roots.length || (drop.edge==='inside' && target.type!=='folder')) return null;
  const moving = new Set(roots.map(l=>l.id));
  for (const layer of layers) if (layer.parentId && moving.has(layer.parentId)) moving.add(layer.id);
  if (moving.has(target.id)) return null;
  const parentId = drop.edge==='inside' ? target.id : target.parentId ?? null;
  if (parentId && (moving.has(parentId) || roots.some(l=>l.type==='folder'))) return null;

  const next = layers.filter(l=>!moving.has(l.id));
  const index = next.indexOf(target);
  let at = index;
  let marker = drop;
  if (drop.edge==='inside') {
    next[index] = {...target,collapsed:false};
    at++;
  } else if (drop.edge==='after') {
    if (target.type==='folder') {
      for (let i=index+1;i<next.length;i++) if (next[i].parentId===target.id) at=i;
      if (!target.collapsed) marker={id:next[at].id,edge:'after'};
    }
    at++;
  }
  const block: DrawingLayer[] = [];
  for (const layer of roots) {
    block.push((layer.parentId??null)===parentId ? layer : {...layer,parentId});
    if (layer.type==='folder') block.push(...layers.filter(l=>l.parentId===layer.id));
  }
  next.splice(at,0,...block);
  if(next.every((layer,i)=>layers[i]===layer))return null;
  return {layers:next,marker,parentId,moving};
}
