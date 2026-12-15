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

// Keep sibling order even for imported layers that are not contiguous.
export function layerTree(layers: DrawingLayer[]) {
  const children = new Map<string | null, DrawingLayer[]>();
  const folders = new Set(layers.filter(l=>l.type==='folder').map(l=>l.id));
  for (const layer of layers) {
    const parent = layer.parentId && folders.has(layer.parentId) ? layer.parentId : null;
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent)!.push(layer);
  }
  const rows: {layer: DrawingLayer; depth: number; hidden: boolean}[] = [];
  const seen = new Set<string>();
  function visit(layer: DrawingLayer, depth: number, hidden: boolean) {
    if (seen.has(layer.id)) return;
    seen.add(layer.id);
    rows.push({layer, depth, hidden});
    for (const child of children.get(layer.id) ?? []) visit(child, depth+1, hidden || !!layer.collapsed);
  }
  for (const root of children.get(null) ?? []) visit(root, 0, false);
  // Keep malformed cyclic imports accessible.
  for (const layer of layers) if (!seen.has(layer.id)) visit(layer, 0, false);
  return rows;
}

export function layerBlock(layers: DrawingLayer[], ids: string[]) {
  const selected = new Set(ids);
  const moving = new Set<string>();
  const roots: DrawingLayer[] = [];
  const block: DrawingLayer[] = [];
  const rest: DrawingLayer[] = [];
  const rows = layerTree(layers);
  for (const {layer} of rows) {
    const child = layer.parentId && moving.has(layer.parentId);
    if (!child && !selected.has(layer.id)) {
      rest.push(layer);
      continue;
    }
    if (!child) roots.push(layer);
    moving.add(layer.id);
    block.push(layer);
  }
  return {rows, moving, roots, block, rest};
}

function reparent(block: DrawingLayer[], roots: DrawingLayer[], parentId: string | null) {
  const top = new Set(roots);
  return block.map(l=>top.has(l) && (l.parentId ?? null)!==parentId ? {...l,parentId} : l);
}

export function groupLayers(layers: DrawingLayer[], ids: string[], id: string) {
  const {rows,roots,block,rest} = layerBlock(layers,ids);
  if (!roots.length || roots.some(l=>l.type!=='drawing' && l.type!=='folder')) return null;
  // Insert at the first selected branch under the nearest common folder.
  const paths = new Map<string, DrawingLayer[]>();
  for (const {layer} of rows) {
    paths.set(layer.id, [...(paths.get(layer.parentId ?? '') ?? []),layer]);
  }
  const first = paths.get(roots[0].id)!;
  let depth = 0;
  while (depth < first.length-1 && roots.every(l=>paths.get(l.id)?.[depth]===first[depth])) depth++;
  const folder: DrawingLayer = {
    id, type:'folder', name:'Grupo '+(1+layers.filter(l=>l.type==='folder').length),
    parentId:first[depth-1]?.id ?? null, opacity:1, frames:{}, visible:true, locked:false,
    solo:false, tagColor:'#eab308', nodeX:120, nodeY:80
  };
  const at = rows.findIndex(r=>r.layer===first[depth]);
  rest.splice(at,0,folder,...reparent(block,roots,id));
  return rest;
}

export function planLayerMove(layers: DrawingLayer[], ids: string[], drop: LayerDrop) {
  const {moving,roots,block,rest:next} = layerBlock(layers,ids);
  const index = next.findIndex(l=>l.id===drop.id);
  const target = next[index];
  if (!target || !roots.length || (drop.edge==='inside' && target.type!=='folder')) return null;
  const parentId = drop.edge==='inside' ? target.id : target.parentId ?? null;
  if (parentId && moving.has(parentId)) return null;
  let at = index;
  let marker = drop;
  if (drop.edge==='inside') {
    next[index] = {...target,collapsed:false};
    at++;
  } else if (drop.edge==='after') {
    const rows = layerTree(next);
    while (rows[at+1]?.depth > rows[index].depth) {
      at++;
      if (!rows[at].hidden) marker={id:next[at].id,edge:'after'};
    }
    at++;
  }
  next.splice(at,0,...reparent(block,roots,parentId));
  if(next.every((layer,i)=>layers[i]===layer))return null;
  return {layers:next,marker,parentId,moving};
}
