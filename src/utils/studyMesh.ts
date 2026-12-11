import type { Limb, Study, Vec } from '../types/study';

const rad = Math.PI / 180;
const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: Vec, k: number): Vec => [a[0] * k, a[1] * k, a[2] * k];
const sub = (a: Vec, b: Vec) => add(a, mul(b, -1));
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const unit = (a: Vec) => mul(a, 1 / (Math.hypot(...a) || 1));
function turn([x, y, z]: Vec, yaw: number, pitch: number): Vec {
  const a = yaw * rad,
    b = pitch * rad,
    depth = z * Math.cos(a) - x * Math.sin(a);
  return [
    x * Math.cos(a) + z * Math.sin(a),
    y * Math.cos(b) - depth * Math.sin(b),
    y * Math.sin(b) + depth * Math.cos(b),
  ];
}
export function dragVector(dx: number, dy: number, s: Study): Vec {
  return turn(turn([dx, dy, 0], 0, -s.pitch), -s.yaw, 0);
}
type Ring = [number, number, number, number]; // height, width, depth, forward offset
type Face = { points: Vec[]; tone: number };
type Anchor = { id: Limb | 'head' | 'torso'; pos: Vec };
export function studyMesh(s: Study) {
  const faces: Face[] = [],
    handles: Anchor[] = [];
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
  function head(origin: Vec, k: number, angle: number) {
    const part = (
      rows: Ring[],
      x: number,
      y: number,
      z: number,
      tone: number,
      segments = 10,
    ) =>
      rings(
        rows,
        add(origin, mul(turn([x, y, z], angle, 0), k)),
        k,
        tone,
        angle,
        segments,
      );
    part(
      [
        [-0.9, 0.02, 0.02, 0],
        [-0.82, 0.36, 0.36, 0],
        [-0.62, 0.53, 0.5, 0],
        [-0.31, 0.59, 0.54, 0],
        [-0.08, 0.55, 0.51, -0.01],
        [0.16, 0.49, 0.48, 0],
        [0.42, 0.39, 0.39, 0.035],
        [0.63, 0.23, 0.29, 0.1],
        [0.69, 0.1, 0.13, 0.16],
      ],
      0,
      0,
      0,
      198,
    );
    part(
      [
        [-0.22, 0.05, 0.03, 0],
        [0.07, 0.087, 0.11, 0.055],
        [0.16, 0.15, 0.13, 0.075],
        [0.21, 0.09, 0.06, 0],
      ],
      0,
      0,
      0.48,
      203,
    );
    for (const side of [-1, 1]) {
      // Malar and mandibular planes share the cheek ridge and meet at the chin.
      const cheek = [
        [0.11, 0.1, 0.49],
        [0.38, 0.035, 0.39],
        [0.48, 0.14, 0.28],
        [0.31, 0.31, 0.38],
        [0.14, 0.23, 0.46],
        [0.23, 0.56, 0.32],
        [0.1, 0.63, 0.34],
      ];
      for (const indices of [
        [0, 1, 2, 4],
        [4, 2, 3],
        [3, 2, 5],
        [4, 3, 5, 6],
      ]) {
        const ordered = side > 0 ? indices : [...indices].reverse();
        faces.push({
          points: ordered.map((i) =>
            add(
              origin,
              mul(
                turn([side * cheek[i][0], cheek[i][1], cheek[i][2]], angle, 0),
                k,
              ),
            ),
          ),
          tone: 197,
        });
      }
      part(
        [
          [-0.14, 0.05, 0.03, 0],
          [-0.09, 0.19, 0.1, 0],
          [-0.035, 0.16, 0.06, 0],
        ],
        side * 0.25,
        -0.075,
        0.435,
        187,
        8,
      );
      part(
        [
          [-0.045, 0.12, 0.045, 0],
          [0, 0.15, 0.06, 0],
          [0.036, 0.11, 0.04, 0],
        ],
        side * 0.24,
        -0.05,
        0.448,
        151,
        8,
      );
      part(
        [
          [-0.14, 0.04, 0.05, 0],
          [-0.08, 0.095, 0.1, 0],
          [0.12, 0.07, 0.07, 0],
          [0.16, 0.02, 0.03, 0],
        ],
        side * 0.535,
        -0.025,
        -0.015,
        185,
        8,
      );
    }
    part(
      [
        [-0.045, 0.09, 0.04, 0],
        [0, 0.17, 0.075, 0],
        [0.055, 0.115, 0.05, 0],
      ],
      0,
      0.35,
      0.417,
      178,
    );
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
  if (s.model === 'head') head([0, 0.08, 0], 1, 0);
  else {
    const lean = s.lean * rad;
    const tilt = ([x, y, z]: Vec): Vec => [
      x * Math.cos(lean) - y * Math.sin(lean),
      x * Math.sin(lean) + y * Math.cos(lean),
      z,
    ];
    const upperBodyStart = faces.length;
    rings(
      [
        [-0.49, 0.1, 0.09, 0],
        [-0.43, 0.24, 0.12, 0],
        [-0.29, 0.22, 0.135, 0.013],
        [-0.11, 0.14, 0.1, 0],
        [0, 0.165, 0.12, 0],
      ],
      [0, 0, 0],
      1,
      187,
    );

    segment([0, -0.47, 0], [0, -0.59, 0], 0.067, 0.06, 192);
    head([0, -0.68, 0], 0.25, s.headTurn);
    // Sculpted hair cap with a tapered fringe for the stylized figure.
    rings(
      [
        [-0.255, 0.025, 0.025, 0],
        [-0.228, 0.11, 0.1, 0],
        [-0.162, 0.157, 0.142, 0],
        [-0.092, 0.15, 0.143, -0.01],
      ],
      [0, -0.66, 0],
      1,
      127,
      s.headTurn,
    );
    for (const [x, length] of [
      [-0.088, 0.1],
      [-0.037, 0.055],
      [0.025, 0.09],
      [0.09, 0.12],
    ]) {
      const root = add([0, -0.78, 0], turn([x, 0, 0.112], s.headTurn, 0));
      rings(
        [
          [0, 0.042, 0.026, 0],
          [length * 0.4, 0.034, 0.026, 0.004],
          [length, 0.004, 0.003, 0],
        ],
        root,
        1,
        136,
        s.headTurn,
        6,
      );
    }
    for (const face of faces.slice(upperBodyStart))
      face.points = face.points.map(tilt);
    rings(
      [
        [-0.12, 0.14, 0.1, 0],
        [0, 0.2, 0.14, 0],
        [0.1, 0.17, 0.12, 0],
        [0.14, 0.1, 0.075, 0],
      ],
      [0, 0, 0],
      1,
      170,
    );
    handles.push(
      { id: 'head', pos: tilt([0, -0.68, 0.1]) },
      { id: 'torso', pos: tilt([0, -0.28, 0.12]) },
    );
    for (const id of Object.keys(s.targets) as Limb[]) {
      const arm = id.endsWith('Hand'),
        side = id.startsWith('left') ? -1 : 1;
      const root: Vec = arm
        ? tilt([side * 0.215, -0.426, 0])
        : [side * 0.108, 0.065, 0];
      const upper = arm ? 0.307 : 0.42,
        lower = arm ? 0.29 : 0.415;
      const delta = sub(s.targets[id], root),
        axis = unit(delta);
      const distance = Math.min(
        upper + lower - 0.0001,
        Math.max(Math.abs(upper - lower) + 0.0001, Math.hypot(...delta)),
      );
      const end = add(root, mul(axis, distance));
      const pole: Vec = arm ? [side, 0.1, -0.65] : [side * 0.15, 0, 1];
      const normal = unit(sub(pole, mul(axis, dot(pole, axis))));
      const angle = s.bends[id] * rad;
      const bend = add(
        mul(normal, Math.cos(angle)),
        mul(cross(axis, normal), Math.sin(angle)),
      );
      const along =
        (upper * upper - lower * lower + distance * distance) / (2 * distance);
      const joint = add(
        root,
        add(
          mul(axis, along),
          mul(bend, Math.sqrt(Math.max(0, upper * upper - along * along))),
        ),
      );
      segment(root, joint, arm ? 0.071 : 0.103, arm ? 0.045 : 0.071, 196);
      segment(joint, end, arm ? 0.056 : 0.082, arm ? 0.033 : 0.047, 192);
      segment(
        end,
        add(end, arm ? [side * 0.022, 0.088, 0.018] : [0, 0.035, 0.13]),
        arm ? 0.047 : 0.061,
        arm ? 0.024 : 0.048,
        183,
      );
      handles.push({ id, pos: end });
    }
  }
  const project = (p: Vec) => turn(p, s.yaw, s.pitch);
  const light = unit([s.light[0], s.light[1], 0.6]);
  const polygons = faces
    .map((face) => {
      const pts = face.points.map(project);
      const n = unit(cross(sub(pts[1], pts[0]), sub(pts[2], pts[0])));
      const shade = Math.round(
        face.tone *
          (0.42 + s.intensity * (0.23 + 0.45 * Math.max(0, dot(n, light)))),
      );
      return {
        depth: pts.reduce((v, p) => v + p[2], 0) / pts.length,
        points: pts
          .map((p) => p[0].toFixed(4) + ',' + p[1].toFixed(4))
          .join(' '),
        color:
          'rgb(' +
          [shade, Math.round(shade * 0.965), Math.round(shade * 0.92)].join(
            ',',
          ) +
          ')',
      };
    })
    .sort((a, b) => a.depth - b.depth);
  return {
    polygons,
    handles: handles.map((h) => ({ ...h, pos: project(h.pos) })),
  };
}
