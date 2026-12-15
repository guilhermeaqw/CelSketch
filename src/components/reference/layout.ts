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

export function bounds(items: RefItem[], includeFrames = true) {
  if (!items.length) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const item of items) {
    const { x, y, w, h } = rotatedBox(item);
    const pad = includeFrames && item.groupId ? groupPadding : 0;
    minX = Math.min(minX, x - pad);
    minY = Math.min(minY, y - pad - (pad ? groupHeader : 0));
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

export function arrange(items: RefItem[], selected: string[], aspect: number) {
  const ids = new Set(selected);
  if (!Number.isFinite(aspect) || aspect <= 0) aspect = 1;
  const groups = new Map<string, RefItem[]>();
  for (const item of items) {
    const key = item.groupId ? 'group:' + item.groupId : 'item:' + item.id;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(item);
  }
  const targets: RefItem[][] = [];
  const fixed: ReturnType<typeof bounds>[] = [];
  for (const members of groups.values()) {
    if (ids.size <= 1 || members.some(item => ids.has(item.id))) targets.push(members);
    else fixed.push(bounds(members));
  }
  if (!targets.length) return items;
  const { minX, minY } = bounds(targets.flat());
  const blocks = targets.map(members => {
    const boxes = members.map(rotatedBox);
    const layout = pack(boxes, aspect);
    const pad = members[0].groupId ? groupPadding : 0;
    const top = pad ? pad + groupHeader : 0;
    return { members, boxes, layout, pad, top, w: layout.w + pad * 2, h: layout.h + pad + top };
  });
  const outer = pack(blocks, aspect);
  const anchor = avoidFixed(minX, minY, outer, fixed);
  const moved = new Map<string, RefItem>();
  blocks.forEach(({members, boxes, layout, pad, top}, i) => {
    const origin = outer.positions[i];
    members.forEach((item, j) => {
      const x = anchor.x + origin.x + pad + layout.positions[j].x + (boxes[j].w - item.w) / 2;
      const y = anchor.y + origin.y + top + layout.positions[j].y + (boxes[j].h - item.h) / 2;
      moved.set(item.id, { ...item, x, y });
    });
  });
  return items.map(item => moved.get(item.id) ?? item);
}
