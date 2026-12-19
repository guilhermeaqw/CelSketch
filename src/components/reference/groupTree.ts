import type { RefGroup, RefItem } from './types';
import { bounds, groupHeader, groupPadding } from './layout.ts';

type Box = ReturnType<typeof bounds>;
type Frame = { group: RefGroup; members: RefItem[]; box: Box; depth: number };

export function ancestors(id: string | null | undefined, lookup: Map<string,RefGroup>) {
  const seen = new Set<string>();
  while (id && lookup.has(id) && !seen.has(id)) {
    seen.add(id);
    id = lookup.get(id)?.parentId;
  }
  return seen;
}

export function usedGroups(groups: RefGroup[], items: RefItem[]) {
  const lookup = new Map(groups.map(g => [g.id,g]));
  const used = new Set<string>();
  for (const item of items) {
    if (item.groupId && !used.has(item.groupId)) {
      for (const id of ancestors(item.groupId,lookup)) used.add(id);
    }
  }
  return groups.filter(g => used.has(g.id));
}

// Each ancestor needs space for the nested title bars as well as the artwork.
export function groupFrames(groups: RefGroup[], items: RefItem[]) {
  const lookup = new Map(groups.map(g => [g.id,g]));
  const frames = new Map<string,Frame>();
  for (const item of items) {
    if (!item.groupId) continue;
    const chain = ancestors(item.groupId,lookup);
    const rect = bounds([item],false);
    let depth = chain.size;
    for (const id of chain) {
      depth--;
      rect.minX -= groupPadding;
      rect.minY -= groupPadding + groupHeader;
      rect.maxX += groupPadding;
      rect.maxY += groupPadding;
      const frame = frames.get(id);
      if (!frame) {
        frames.set(id,{group:lookup.get(id)!, members:[item], box:{...rect}, depth});
        continue;
      }
      frame.members.push(item);
      const b = frame.box;
      b.minX = Math.min(b.minX,rect.minX);
      b.minY = Math.min(b.minY,rect.minY);
      b.maxX = Math.max(b.maxX,rect.maxX);
      b.maxY = Math.max(b.maxY,rect.maxY);
    }
  }
  return [...frames.values()].sort((a,b) => a.depth-b.depth);
}

export function dropTargets(groups:RefGroup[],items:RefItem[],moving?:string) {
  const lookup = new Map(groups.map(g => [g.id,g]));
  return groupFrames(groups,items).reverse().filter(({group}) =>
    !moving || !ancestors(group.id,lookup).has(moving));
}

export function groupAt(frames: Frame[], x:number, y:number) {
  return frames.find(({box:b})=>x>=b.minX && x<=b.maxX && y>=b.minY && y<=b.maxY)?.group.id;
}

export function remapParents(groups:RefGroup[], ids:Map<string,string>) {
  return groups.map(group => {
    if (!group.parentId) return group;
    return {...group,parentId:ids.get(group.parentId)};
  });
}
