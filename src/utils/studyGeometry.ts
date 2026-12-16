import type { Vec } from '../types/study';

export const rad = Math.PI / 180;
export const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const mul = (a: Vec, k: number): Vec => [a[0] * k, a[1] * k, a[2] * k];
export const sub = (a: Vec, b: Vec) => add(a, mul(b, -1));
export const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const unit = (a: Vec) => mul(a, 1 / (Math.hypot(...a) || 1));
export function turn([x, y, z]: Vec, yaw: number, pitch: number): Vec {
  const a = yaw * rad,
    b = pitch * rad,
    depth = z * Math.cos(a) - x * Math.sin(a);
  return [
    x * Math.cos(a) + z * Math.sin(a),
    y * Math.cos(b) - depth * Math.sin(b),
    y * Math.sin(b) + depth * Math.cos(b),
  ];
}

export type Ring = [number, number, number, number]; // height, width, depth, forward offset
export type Face = { points: Vec[]; tone: number };

export function createStudyGeometry() {
  const faces: Face[] = [];

  function rings(
    rows: Ring[],
    origin: Vec,
    scale: number,
    tone: number,
    angle = 0,
    segments = 12,
  ) {
    const loops = rows.map(([y, w, d, z]) =>
      Array.from({ length: segments }, (_, i) => {
        const a = (2 * Math.PI * i) / segments;
        return add(
          origin,
          mul(turn([Math.sin(a) * w, y, z + Math.cos(a) * d], angle, 0), scale),
        );
      }),
    );
    for (let r = 1; r < loops.length; r++)
      for (let i = 0; i < segments; i++) {
        const n = (i + 1) % segments;
        faces.push({
          points: [loops[r - 1][i], loops[r - 1][n], loops[r][n], loops[r][i]],
          tone,
        });
      }
  }

  function segment(a: Vec, b: Vec, width: number, end: number, tone: number) {
    const axis = unit(sub(b, a)),
      u = unit(cross(axis, Math.abs(axis[2]) > 0.9 ? [0, 1, 0] : [0, 0, 1])),
      v = cross(axis, u);
    const loops = [
      [0, width * 0.72],
      [0.18, width],
      [0.72, (width + end) / 2],
      [1, end],
    ].map(([t, r]) =>
      Array.from({ length: 10 }, (_, i) =>
        add(
          add(a, mul(sub(b, a), t)),
          add(
            mul(u, r * Math.cos((i * Math.PI) / 5)),
            mul(v, r * Math.sin((i * Math.PI) / 5)),
          ),
        ),
      ),
    );
    for (let j = 1; j < loops.length; j++)
      for (let i = 0; i < 10; i++) {
        const n = (i + 1) % 10;
        faces.push({
          points: [loops[j - 1][i], loops[j][i], loops[j][n], loops[j - 1][n]],
          tone,
        });
      }
  }

  return { faces, rings, segment };
}
