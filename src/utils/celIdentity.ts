import type { DrawingLayer, Stroke } from '../types/harmony';

// Immutable frame lists keep distinct editable IDs. A replacement list starts unlinked.
const groups = new WeakMap<Stroke[], number>();
// Single-image cels retain just the header ID for prefix checks.
const paths = new WeakMap<Stroke[], number | number[]>();
// An edit on a borrowed copy can still start from its immutable base.
// Keep just the group number, never the document or its history.
const inherited = new WeakMap<Stroke[], number>();
export function rememberAppendedPixels(base:Stroke[], result:Stroke[]) {
  const group=groups.get(base) ?? inherited.get(base);
  if(group!==undefined && result.length>base.length) inherited.set(result,group);
}
export function canHavePixelPrefix(frame: Stroke[]) {
  return inherited.has(frame) || Array.isArray(paths.get(frame));
}
export function pixelPrefix(prefix: Stroke[], frame: Stroke[]) {
  const group=inherited.get(frame);
  if(group!==undefined && prefix.length<frame.length && group===groups.get(prefix))return true;
  const a = paths.get(prefix), b = paths.get(frame);
  if (a === undefined || !Array.isArray(b)) return false;
  if (typeof a === 'number') return a === b[0];
  return a.length < b.length && a.every((id,i) => id === b[i]);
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
  const candidates = new Map<string | number, Stroke[]>();
  const headers = new Map<string, {id:number, stroke:Stroke}>();
  const headerId = (stroke: Stroke) => {
    const data = JSON.stringify({...stroke,id:0});
    const saved = headers.get(data);
    if (saved) {
      stroke.points = saved.stroke.points;
      return saved.id;
    }
    const id = ++serial;
    headers.set(data,{id,stroke});
    return id;
  };
  // Drawn folders can also be duplicated. Compare JSON values only on a
  // plausible collision, without serializing millions of pointer samples.
  const drawings=new Map<string,Stroke[]>();
  let inkBudget=240000;
  let budget = 160000;
  for (const layer of layers) {
    for (const list of Object.values(layer.frames ?? {})) {
      if (!list?.length) continue;
      if (!list[0]?.imageDataUrl?.startsWith('@asset:')) {
        if (inkBudget<=0 || list.some(s=>s.pressureMapping?.stamp || (s.imageDataUrl && !s.imageDataUrl.startsWith('@asset:')))) continue;
        const n=list.reduce((sum,s)=>sum+1+(s.points?.length??0),0);
        if (n>inkBudget) continue;
        inkBudget-=n;
        const first=list[0], pt=first.points?.[0];
        const key=[list.length,n,first.tool,first.preset,pt?.x,pt?.y].join('/');
        const candidate=drawings.get(key);
        if (!candidate) drawings.set(key,list);
        else if (list.every((st,i)=>equalInk(st,candidate[i],0))) linkCopy(candidate,list);
        continue;
      }
      if (list.some(s => s.pressureMapping?.stamp || (s.imageDataUrl && !s.imageDataUrl.startsWith('@asset:')))) continue;
      const count = list.reduce((n,s) => n + 1 + (s.points?.length ?? 0), 0);
      if ((budget -= count) < 0) return;
      const path = list.length === 1 ? headerId(list[0]) : list.map(headerId);
      paths.set(list,path);
      const key = typeof path === 'number' ? path : path.join(',');
      const other = candidates.get(key);
      if (other) linkCopy(other,list);
      else candidates.set(key,list);
    }
  }
}

// Only a stroke's outer ID is editable metadata. Nested identifiers, pressure,
// timing and every other field must agree before a surface can be borrowed.
function equalInk(a:unknown,b:unknown,depth:number):boolean {
  if (Object.is(a,b)) return true;
  if (depth>32 || !a || !b || typeof a!=='object' || typeof b!=='object') return false;
  if (Array.isArray(a)) return Array.isArray(b) && a.length===b.length &&
    a.every((value,i)=>equalInk(value,b[i],depth+1));
  if (Array.isArray(b)) return false;
  const keys=Object.keys(a);
  if(keys.length!==Object.keys(b).length) return false;
  for(const key of keys) {
    if(!Object.prototype.hasOwnProperty.call(b,key)) return false;
    if(depth===0 && key==='id')continue;
    if(!equalInk((a as Record<string,unknown>)[key],(b as Record<string,unknown>)[key],depth+1))return false;
  }
  return true;
}
