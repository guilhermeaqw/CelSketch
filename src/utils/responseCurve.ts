export type ResponseCurve = readonly [number,number];
export const linear:ResponseCurve=[1/3,2/3];

// Cubic Bézier with uniformly spaced horizontal handles, so t equals input.
export function response(t:number,curve:ResponseCurve){
  if(curve===linear || t===1 || t===0)return t;
  const u=1-t;
  return t*(3*u*u*curve[0]+3*u*t*curve[1]+t*t);
}
