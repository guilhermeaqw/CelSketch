import type { Point } from '../../types/harmony';

// Dense freehand/magic-wand contours can hold thousands of vertices: a dot
// per vertex would bury the outline and re-render heavily on every drag
// move. Polygonal/rect/ellipse selections stay far below this cap.
export const MAX_EDITABLE_SELECTION_VERTICES = 300;

export interface SelectionVertex {
  poly: number;
  index: number;
  point: Point;
}

export function editableSelectionVertices(polygons: Point[][]): SelectionVertex[] {
  const vertices: SelectionVertex[] = [];
  for (let poly = 0; poly < polygons.length; poly++) {
    if (polygons[poly].length < 3) return [];
    for (let index = 0; index < polygons[poly].length; index++) {
      vertices.push({ poly, index, point: polygons[poly][index] });
      if (vertices.length > MAX_EDITABLE_SELECTION_VERTICES) return [];
    }
  }
  return vertices;
}

// Move one vertex, copying only its polygon. Self-intersecting results are
// fine: every selection consumer already fills/tests with even-odd.
export function moveSelectionVertex(
  polygons: Point[][], poly: number, index: number, point: Point
): Point[][] {
  const target = polygons[poly];
  if (!target || index < 0 || index >= target.length) return polygons;
  const next = polygons.slice();
  next[poly] = target.map((p, i) => i === index ? { x: point.x, y: point.y } : p);
  return next;
}

// Project onto the closest real contour, including each closing segment.
// The canvas frame shown for an inverted selection is not a polygon.
export function selectionEdgeVertex(polygons: Point[][], cursor: Point): SelectionVertex | null {
  const count = polygons.reduce((sum, poly) => sum + poly.length, 0);
  if (count >= MAX_EDITABLE_SELECTION_VERTICES || polygons.some(poly => poly.length < 3)) return null;

  let closest: SelectionVertex | null = null;
  let best = Infinity;
  polygons.forEach((points, poly) => {
    points.forEach((a, i) => {
      const b = points[(i + 1) % points.length];
      const dx = b.x - a.x, dy = b.y - a.y;
      const lengthSquared = dx * dx + dy * dy;
      if (!lengthSquared) return;
      const projection = ((cursor.x - a.x) * dx + (cursor.y - a.y) * dy) / lengthSquared;
      const t = Math.max(0, Math.min(1, projection));
      const point = { x: a.x + t * dx, y: a.y + t * dy };
      const distance = (cursor.x - point.x) ** 2 + (cursor.y - point.y) ** 2;
      if (distance < best) {
        best = distance;
        closest = t === 0 || t === 1 ? null : { poly, index: i + 1, point };
      }
    });
  });
  return closest;
}

export function insertSelectionVertex(polygons: Point[][], { poly, index, point }: SelectionVertex): Point[][] {
  const target = polygons[poly];
  if (!target || index < 1 || index > target.length) return polygons;
  const next = polygons.slice();
  next[poly] = target.slice();
  next[poly].splice(index, 0, point);
  return next;
}

export function removeSelectionVertex(polygons: Point[][], { poly, index }: SelectionVertex): Point[][] {
  const target = polygons[poly];
  if (!target || target.length <= 3 || !Number.isInteger(index) || index < 0 || index >= target.length)
    return polygons;
  const next = polygons.slice();
  next[poly] = target.filter((_, i) => i !== index);
  return next;
}
