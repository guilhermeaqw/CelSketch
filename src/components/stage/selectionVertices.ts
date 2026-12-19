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
