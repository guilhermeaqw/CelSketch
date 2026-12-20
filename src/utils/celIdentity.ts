import type { DrawingLayer, Stroke } from '../types/harmony';

// Immutable frame lists keep distinct editable IDs. A replacement list starts unlinked.
const groups = new WeakMap<Stroke[], number>();
const paths = new WeakMap<Stroke[], number[]>();
export function pixelPrefix(prefix: Stroke[], frame: Stroke[]) {
  const a = paths.get(prefix), b = paths.get(frame);
  return !!a && !!b && a.length < b.length && a.every((id,i) => id === b[i]);
}
let serial = 0;
export const pixelGroup = (frame: Stroke[]) => groups.get(frame);
export function linkCopy(source: Stroke[], copy: Stroke[]) {
  if (!source.length) return;
  const group = groups.get(source) ?? ++serial;
  groups.set(source, group);
  groups.set(copy, group);
  const path = paths.get(source);
  if (path) paths.set(copy,path);
}

export function samePixels(a: Stroke[], b: Stroke[]) {
  return a === b || (groups.has(a) && groups.get(a) === groups.get(b));
}

// Before asset hydration, images are short archive references. Only compare
// plausible duplicates, with a bounded temporary index for large files.
export function indexCopies(layers: DrawingLayer[]) {
  const candidates = new Map<string, Stroke[]>();
  const headers = new Map<string, {id:number, stroke:Stroke}>();
  let budget = 160000;
  for (const layer of layers) {
    for (const list of Object.values(layer.frames ?? {})) {
      if (!list?.length || !list[0]?.imageDataUrl?.startsWith('@asset:')) continue;
      if (list.some(s => s.pressureMapping?.stamp || (s.imageDataUrl && !s.imageDataUrl.startsWith('@asset:')))) continue;
      const count = list.reduce((n,s) => n + 1 + (s.points?.length ?? 0), 0);
      if ((budget -= count) < 0) return;
      const path = list.map(stroke => {
        const data = JSON.stringify({...stroke,id:0});
        const saved = headers.get(data);
        if (saved) {
          stroke.points = saved.stroke.points;
          return saved.id;
        }
        const id = ++serial;
        headers.set(data,{id,stroke});
        return id;
      });
      paths.set(list,path);
      const key = path.join(',');
      const other = candidates.get(key);
      if (other) linkCopy(other,list);
      else candidates.set(key,list);
    }
  }
}
