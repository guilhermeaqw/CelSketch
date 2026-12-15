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

// Try several row widths around the board aspect ratio, retaining the original order.
function pack(boxes: { w: number; h: number }[], aspect: number) {
  const area = boxes.reduce((sum, b) => sum + (b.w + gap) * (b.h + gap), 0);
  const target = Math.sqrt(area * aspect);
  function rows(limit: number) {
    let x = 0, y = 0, height = 0, w = 0;
    const positions = boxes.map(box => {
      if (x && x + box.w > limit) {
        y += height + gap;
        x = height = 0;
      }
      const point = { x, y };
      w = Math.max(w, x + box.w);
      height = Math.max(height, box.h);
      x += box.w + gap;
      return point;
    });
    const h = y + height;
    return { positions, w, h, score: Math.max(w / aspect, h) };
  }
  return [1, .75, 1.25, 1.5, 2].map(f => rows(target * f))
    .reduce((a, b) => a.score <= b.score ? a : b);
}

export function arrange(items: RefItem[], selected: string[], aspect: number) {
  const ids = new Set(selected);
  const targets = ids.size > 1 ? items.filter(item => ids.has(item.id)) : items;
  if (!targets.length) return items;
  const { minX, minY } = bounds(targets);
  const groups = new Map<string, RefItem[]>();
  for (const item of targets) {
    const key = item.groupId ? 'group:' + item.groupId : 'item:' + item.id;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(item);
  }
  const blocks = Array.from(groups.values(), members => {
    const boxes = members.map(rotatedBox);
    const layout = pack(boxes, aspect);
    const pad = members[0].groupId ? groupPadding : 0;
    const top = pad ? pad + groupHeader : 0;
    return { members, boxes, layout, pad, top, w: layout.w + pad * 2, h: layout.h + pad + top };
  });
  const outer = pack(blocks, aspect);
  const moved = new Map<string, RefItem>();
  blocks.forEach(({members, boxes, layout, pad, top}, i) => {
    const origin = outer.positions[i];
    members.forEach((item, j) => {
      const x = minX + origin.x + pad + layout.positions[j].x + (boxes[j].w - item.w) / 2;
      const y = minY + origin.y + top + layout.positions[j].y + (boxes[j].h - item.h) / 2;
      moved.set(item.id, { ...item, x, y });
    });
  });
  return items.map(item => moved.get(item.id) ?? item);
}
