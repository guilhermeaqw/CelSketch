import type { Point, Stroke } from '../types/harmony';

function textLayout(st: Stroke) {
  const size = st.fontSize || 48;
  const style = st.fontItalic ? 'italic' : 'normal';
  const weight = st.fontBold ? 'bold' : 'normal';
  return {
    font: `${style} ${weight} ${size}px "${st.fontFamily || 'Segoe UI'}", sans-serif`,
    lines: (st.text || '').split(/\r?\n/),
    lineHeight: size * 1.2
  };
}

let measure: CanvasRenderingContext2D | null | undefined;

export function textCorners(st: Stroke): Point[] {
  const { font, lines, lineHeight } = textLayout(st);
  if (typeof document !== 'undefined') measure ??= document.createElement('canvas').getContext('2d');
  if (measure) measure.font = font;
  let width = 0;
  for (const line of lines) {
    width = Math.max(width, measure?.measureText(line).width ?? line.length * (st.fontSize || 48) * 0.62);
  }
  const height = lines.length * lineHeight;
  const { x, y } = st.points[0];
  const [a, b, c, d] = st.textMatrix ?? [1, 0, 0, 1];
  const corner = (u: number, v: number) => ({ x: x + a * u + c * v, y: y + b * u + d * v });
  return [corner(0, 0), corner(width, 0), corner(width, height), corner(0, height)];
}

// The frame projection already moves the origin around the Ctrl+T pivot.
// Project the existing local axes relative to it, without applying translation twice.
export function transformText(st: Stroke, project: (x: number, y: number) => Point): Stroke {
  if (!st.points.length) return st;
  const points = st.points.map(p => ({ ...p, ...project(p.x, p.y) }));
  const { x, y } = st.points[0];
  const [a, b, c, d] = st.textMatrix ?? [1, 0, 0, 1];
  const u = project(x + a, y + b);
  const v = project(x + c, y + d);
  const origin = points[0];
  return {
    ...st, points,
    textMatrix: [u.x - origin.x, u.y - origin.y, v.x - origin.x, v.y - origin.y]
  };
}

// Called inside the stroke painter's save/restore, after clipping in frame coordinates.
export function paintText(ctx: CanvasRenderingContext2D, st: Stroke) {
  const { font, lines, lineHeight } = textLayout(st);
  const { x, y } = st.points[0];
  if (st.textMatrix) ctx.transform(...st.textMatrix, x, y);
  ctx.font = font;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  lines.forEach((line, i) => {
    ctx.fillText(line, st.textMatrix ? 0 : x, (st.textMatrix ? 0 : y) + i * lineHeight);
  });
}
