import type { Point } from '../types/harmony';

// Build once on release. Store each crossing edge only in the rows it spans.
// Long edges stay in a separate list so the index remains linear in path size.
export function selectionTest(polys: Point[][], inverted: boolean) {
  type Edge = { a: Point; b: Point };
  let top = Infinity, bottom = -Infinity, count = 0;
  for (const poly of polys) {
    if (poly.length < 3) continue;
    count += poly.length;
    for (const p of poly) {
      top = Math.min(top,p.y);
      bottom = Math.max(bottom,p.y);
    }
  }
  if (!(bottom > top)) return () => inverted;
  const size = Math.max(1,Math.min(256,Math.ceil(count/8)));
  const rows: Edge[][] = Array.from({length:size},()=>[]);
  const long: Edge[] = [];
  const row = (y:number) => Math.min(size-1,Math.floor((y-top)/(bottom-top)*size));
  for (const poly of polys) {
    if (poly.length < 3) continue;
    for (let i=0,j=poly.length-1; i<poly.length; j=i++) {
      const a=poly[i], b=poly[j];
      if (a.y===b.y) continue;
      const first=row(Math.min(a.y,b.y)), last=row(Math.max(a.y,b.y));
      const edge={a,b};
      if (last-first>8) long.push(edge);
      else for(let k=first;k<=last;k++) rows[k].push(edge);
    }
  }
  function parity(p:Point, edges:Edge[]) {
    let inside=false;
    for(const {a,b} of edges) {
      if ((a.y>p.y)!==(b.y>p.y) && p.x < ((b.x-a.x)*(p.y-a.y))/(b.y-a.y+1e-9)+a.x)
        inside=!inside;
    }
    return inside;
  }
  return (p:Point) => {
    if (!(p.y>=top && p.y<bottom)) return inverted;
    return (parity(p,rows[row(p.y)]) !== parity(p,long)) !== inverted;
  };
}
