import type { Point, Stroke } from '../types/harmony';
import { appendCurveSegments, smoothSpaced, trimEndpointHooks } from './brushGeometry';
import { fillTwoCircleCapsule } from './variableRibbon';
import { makeRibbonRadius } from './paintBrush';

function coverage() {
  return {
    path: new Path2D(), last: undefined as Point | undefined, radius: 0,
    count: 0, left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity,
    short: [] as Point[]
  };
}

export type Coverage = ReturnType<typeof coverage>;

function extend(out: Coverage, curve: Point[], from: number, end: number, final: boolean, stroke: Stroke) {
  const radius = makeRibbonRadius(stroke, curve);
  for (let i = from; i < end; i++) {
    const p = curve[i];
    out.left = Math.min(out.left, p.x);
    out.top = Math.min(out.top, p.y);
    out.right = Math.max(out.right, p.x);
    out.bottom = Math.max(out.bottom, p.y);
    const a = out.last;
    if (a && !(final && i === end - 1) && Math.hypot(p.x-a.x, p.y-a.y) < .35) continue;
    const r = Math.fround(radius(p.pressure ?? 1, i, curve.length));
    if (a) fillTwoCircleCapsule(out.path, a.x, a.y, out.radius, p.x, p.y, r, true);
    out.last = p;
    out.radius = r;
    // Below 1024 points the reference builds the path on the transformed
    // context. Keep those points to match its coordinate rounding.
    if (++out.count < 1024) out.short.push(p);
    else if (out.count === 1024) out.short.length = 0;
  }
}

// A sector owns only its stable path and a small smoothing window. Spacing
// must run AFTER the transform: even tiny rotation rounding at 2.6 matters.
export class SymmetryCurve {
  private ink = coverage();
  private controls: Point[] = [];
  private start = 1;
  private next = 0;
  private distance = 0;
  private previous?: Point;
  private first?: Point;
  long = false;

  update(stroke: Stroke, transform: (p: Point) => Point) {
    const raw = stroke.points;
    const strength = stroke.smoothing ?? 35;
    if (!this.first) {
      const head = raw.slice(0, 5).map(transform);
      this.first = head[0];
      this.previous = trimEndpointHooks(head)[0];
      this.controls.push(this.previous);
      this.next = this.previous === head[0] ? 1 : 2;
    }
    const tail = raw.slice(-4).map(transform);
    const end = raw.length - Number(trimEndpointHooks(tail).at(-1) !== tail[3]);
    let previous = this.previous!;
    let distance = this.distance;
    const samples = this.controls;
    const step = (p: Point, last: boolean) => {
      const d = Math.hypot(p.x-previous.x, p.y-previous.y);
      previous = p;
      if (Math.abs(p.x-this.first!.x)>16384 || Math.abs(p.y-this.first!.y)>16384) this.long = true;
      if (strength > 0 && d < .001) return;
      distance += d;
      if (strength <= 0 || distance >= 2.6 || last) {
        samples.push(p);
        distance = 0;
      }
    };
    // A hook may drop the last point, making the penultimate sample
    // provisional too. Neither is folded into the spacing checkpoint.
    for (; this.next < raw.length-2; this.next++) step(transform(raw[this.next]), false);
    this.previous = previous;
    this.distance = distance;
    const stable = samples.length;
    for (let i = this.next; i < end; i++) step(tail[i-raw.length+4], i === end-1);

    const smoothed = smoothSpaced(samples, strength);
    const curve: Point[] = this.start === 1 ? [smoothed[0]] : [];
    const ends: number[] = [];
    if (smoothed.length === 2) curve.push(smoothed[1]);
    else if (smoothed.length > 2) appendCurveSegments(smoothed, curve, this.start, ends);
    samples.length = stable;
    // Two smoothing passes, a midpoint neighbour and the special final
    // segment all have to stay outside the persistent path.
    const seal = stable - 5;
    const split = seal >= this.start ? ends[seal] : 0;
    if (split) {
      extend(this.ink, curve, 0, split, false, stroke);
      const discard = Math.max(0, seal - 3);
      samples.splice(0, discard);
      this.start = seal + 1 - discard;
    }
    const frame = { ...this.ink, path: new Path2D(this.ink.path), short: this.ink.short.slice() };
    extend(frame, curve, split, curve.length, true, stroke);
    return frame;
  }
}
