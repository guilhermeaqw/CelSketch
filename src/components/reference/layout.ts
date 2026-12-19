import type { RefItem } from './types';

export const groupPadding = 12;
export const groupHeader = 22;
const gap = 16;

function rotatedBox(item: RefItem) {
  const radians = (item.rotation || 0) * Math.PI / 180;
  const c = Math.abs(Math.cos(radians));
  const s = Math.abs(Math.sin(radians));
  const w = item.w * c + item.h * s;
  const h = item.w * s + item.h * c;
  return { x: item.x + (item.w - w) / 2, y: item.y + (item.h - h) / 2, w, h };
}

export type LayoutGroup = { id: string; parentId?: string };

function groupPaths(groups: readonly LayoutGroup[]) {
  const parents = new Map(groups.map(g => [g.id, g.parentId] as const));
  const paths = new Map<string, string[]>();
  return (item: RefItem): string[] => {
    if (!item.groupId) return [];
    const cached = paths.get(item.groupId);
    if (cached) return cached;
    const path: string[] = [];
    let id: string | undefined = item.groupId;
    while (id) {
      const cycle = path.indexOf(id);
      if (cycle >= 0) {
        // Break malformed cycles at the same root for every member.
        const root = path.slice(cycle).sort()[0];
        path.length = path.indexOf(root) + 1;
        break;
      }
      path.push(id);
      const parent: string | undefined = parents.get(id);
      id = parent && parents.has(parent) ? parent : undefined;
    }
    paths.set(item.groupId, path.reverse());
    return path;
  };
}

export function bounds(items: RefItem[], includeFrames = true, groups: readonly LayoutGroup[] = []) {
  return measure(items, groupPaths(groups), includeFrames);
}

function measure(items: RefItem[], pathOf: ReturnType<typeof groupPaths>, includeFrames = true) {
  if (!items.length) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const item of items) {
    const { x, y, w, h } = rotatedBox(item);
    const depth = includeFrames ? pathOf(item).length : 0;
    const pad = depth * groupPadding;
    minX = Math.min(minX, x - pad);
    minY = Math.min(minY, y - pad - depth * groupHeader);
    maxX = Math.max(maxX, x + w + pad);
    maxY = Math.max(maxY, y + h + pad);
  }
  return { minX, minY, maxX, maxY };
}

type Size = { w: number; h: number };
type Position = { x: number; y: number };

// Compare rows and columns. Sorting by shelf height keeps short cards together
// instead of leaving a tall gap under every short card beside a portrait.
function pack(boxes: Size[], aspect: number) {
  if (boxes.length === 1) return { positions: [{x:0, y:0}], w: boxes[0].w, h: boxes[0].h };
  const area = boxes.reduce((sum, b) => sum + (b.w + gap) * (b.h + gap), 0);
  const indices = boxes.map((_, i) => i);
  function shelves(order: number[], limit: number, vertical: boolean) {
    let x = 0, y = 0, height = 0, w = 0;
    const positions = new Array<Position>(boxes.length);
    for (const i of order) {
      const width = vertical ? boxes[i].h : boxes[i].w;
      const depth = vertical ? boxes[i].w : boxes[i].h;
      if (x && x + width > limit) {
        y += height + gap;
        x = height = 0;
      }
      positions[i] = vertical ? { x: y, y: x } : { x, y };
      w = Math.max(w, x + width);
      height = Math.max(height, depth);
      x += width + gap;
    }
    const h = y + height;
    return vertical ? { positions, w: h, h: w } : { positions, w, h };
  }
  const score = (layout: Size) => Math.max(layout.w / aspect, layout.h);
  let best = shelves(indices, Math.sqrt(area * aspect), false);
  for (const vertical of [false, true]) {
    const target = Math.sqrt(area * (vertical ? 1 / aspect : aspect));
    const depth = vertical ? 'w' : 'h';
    const sorted = indices.slice().sort((a, b) => boxes[b][depth] - boxes[a][depth]);
    for (const order of [indices, sorted]) {
      for (const factor of [1, .75, 1.25, 1.5, 2]) {
        if (!vertical && order === indices && factor === 1) continue;
        const candidate = shelves(order, target * factor, vertical);
        if (score(candidate) < score(best) ||
            (score(candidate) === score(best) && candidate.w * candidate.h < best.w * best.h)) {
          best = candidate;
        }
      }
    }
  }
  return best;
}

// Translate the packed selection as a unit. Each fixed frame forbids an open
// interval along each axis. Merge intervals containing zero so escaping one
// frame cannot land the selection inside the next one.
function avoidFixed(x: number, y: number, size: Size, fixed: ReturnType<typeof bounds>[]) {
  type Interval = [number, number];
  const horizontal: Interval[] = [], vertical: Interval[] = [];
  for (const box of fixed) {
    const left = box.minX - gap - size.w - x, right = box.maxX + gap - x;
    const top = box.minY - gap - size.h - y, bottom = box.maxY + gap - y;
    if (top < 0 && bottom > 0) horizontal.push([left, right]);
    if (left < 0 && right > 0) vertical.push([top, bottom]);
  }
  function nearest(intervals: Interval[]) {
    intervals.sort((a, b) => a[0] - b[0]);
    let start = -Infinity, end = -Infinity;
    for (const [lo, hi] of intervals) {
      if (lo >= end) {
        if (start < 0 && end > 0) break;
        start = lo;
      }
      end = Math.max(end, hi);
    }
    return start < 0 && end > 0 ? (-start < end ? start : end) : 0;
  }
  const dx = nearest(horizontal), dy = nearest(vertical);
  return Math.abs(dx) <= Math.abs(dy) ? { x: x + dx, y } : { x, y: y + dy };
}

type Block = Size & { place: (x: number, y: number) => void };

export function arrange(items: RefItem[], selected: string[], aspect: number, groups: readonly LayoutGroup[] = []) {
  const ids = new Set(selected);
  if (!Number.isFinite(aspect) || aspect <= 0) aspect = 1;
  const pathOf = groupPaths(groups);
  const moved = new Map<string, RefItem>();

  // Each level packs direct items and complete child frames as siblings.
  function partition(members: RefItem[], depth: number) {
    const buckets = new Map<string, RefItem[]>();
    for (const item of members) {
      const group = pathOf(item)[depth];
      const key = group ? 'group:' + group : 'item:' + item.id;
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key)!.push(item);
    }
    return Array.from(buckets.values());
  }

  function buildBlock(members: RefItem[], depth: number): Block {
    const item = members[0];
    if (!pathOf(item)[depth]) {
      const { w, h } = rotatedBox(item);
      return {
        w, h,
        place(x, y) {
          moved.set(item.id, { ...item, x: x + (w - item.w) / 2, y: y + (h - item.h) / 2 });
        }
      };
    }
    const children = partition(members, depth + 1).map(bucket => buildBlock(bucket, depth + 1));
    const layout = pack(children, aspect);
    return {
      w: layout.w + 2 * groupPadding,
      h: layout.h + 2 * groupPadding + groupHeader,
      place(x, y) {
        children.forEach((child, i) => child.place(
          x + groupPadding + layout.positions[i].x,
          y + groupPadding + groupHeader + layout.positions[i].y
        ));
      }
    };
  }

  const targets: RefItem[][] = [];
  const fixed: ReturnType<typeof bounds>[] = [];
  for (const members of partition(items, 0)) {
    if (ids.size <= 1 || members.some(item => ids.has(item.id))) targets.push(members);
    else fixed.push(measure(members, pathOf));
  }
  if (!targets.length) return items;
  const { minX, minY } = measure(targets.flat(), pathOf);
  const blocks = targets.map(members => buildBlock(members, 0));
  const outer = pack(blocks, aspect);
  const anchor = avoidFixed(minX, minY, outer, fixed);
  blocks.forEach((block, i) => {
    block.place(anchor.x + outer.positions[i].x, anchor.y + outer.positions[i].y);
  });
  return items.map(item => moved.get(item.id) ?? item);
}
