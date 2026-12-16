import type { Limb, Study, Vec } from '../types/study';
import {
  add, createStudyGeometry, cross, dot, mul, rad, sub, turn, unit, type Ring
} from './studyGeometry';

export function dragVector(dx: number, dy: number, s: Study): Vec {
  return turn(turn([dx, dy, 0], 0, -s.pitch), -s.yaw, 0);
}

type Anchor = { id: Limb | 'head' | 'torso'; pos: Vec };
export function studyMesh(s: Study) {
  const { faces, rings, segment } = createStudyGeometry();
  const handles: Anchor[] = [];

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
