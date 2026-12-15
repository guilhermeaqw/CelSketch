import type { Point, Stroke } from '../types/harmony';

export interface ShapePaths {
  outlines: Point[][];
  fill?: Point[];
}

// Exact corners for brush tips. Closed outlines repeat their starting point.
export function shapePaths(stroke: Stroke): ShapePaths {
  const { points, tool, filled } = stroke;
  const a = points[0], b = points[points.length - 1];
  const start = { x: a.x, y: a.y }, end = { x: b.x, y: b.y };
  const dx = b.x - a.x, dy = b.y - a.y;
  if (tool === 'line') return { outlines: [[start, end]] };
  if (tool === 'arrow') {
    const length = Math.hypot(dx, dy);
    if (length <= 1) return { outlines: [] };
    const angle = Math.atan2(dy, dx);
    const head = Math.min(length * 0.45, Math.max(14, stroke.size * 3.2));
    const back = (offset: number, ratio = 1) => ({
      x: b.x - head * ratio * Math.cos(angle + offset),
      y: b.y - head * ratio * Math.sin(angle + offset)
    });
    const tip = [back(-Math.PI / 6.5), end, back(Math.PI / 6.5)];
    return filled
      ? { outlines: [[start, back(0, 0.72)]], fill: tip }
      : { outlines: [[start, end], tip] };
  }
  const vertices: Point[] = [];
  if (tool === 'rectangle') {
    vertices.push(start, { x: b.x, y: a.y }, end, { x: a.x, y: b.y });
  } else {
    const rx = Math.abs(dx) / 2, ry = Math.abs(dy) / 2;
    const radius = Math.max(rx, ry);
    if (tool !== 'ellipse' && radius <= 0.5) return { outlines: [] };
    const star = tool === 'star';
    const sides = Math.min(16, Math.max(star ? 4 : 3, Math.round(stroke.polygonSides || (star ? 5 : 6))));
    // Bound ellipse chord error to about 0.25 px, including the four extrema.
    const count = tool === 'ellipse'
      ? Math.max(16, Math.min(1024, 4 * Math.ceil(Math.PI * Math.sqrt(radius / 8))))
      : star ? sides * 2 : sides;
    for (let i = 0; i < count; i++) {
      const angle = -Math.PI / 2 + i * Math.PI * 2 / count;
      const scale = star && i % 2 ? 0.42 : 1;
      vertices.push({
        x: a.x + dx / 2 + rx * scale * Math.cos(angle),
        y: a.y + dy / 2 + ry * scale * Math.sin(angle)
      });
    }
  }
  return filled ? { outlines: [], fill: vertices } : { outlines: [[...vertices, vertices[0]]] };
}
