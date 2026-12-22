// Diameter in document pixels, independent of zoom and paper dimensions.
export const MAX_TIP_SIZE = 10_000;

export function clampTip(current:number, requested:number) {
  return Number.isFinite(requested) ? Math.max(1,Math.min(MAX_TIP_SIZE,requested)) : current;
}

// Each quarter of the track spans one decade (1, 10, 100, 1000, 10000).
export function tipPosition(size:number) {
  return Math.log(clampTip(1,size))/Math.log(MAX_TIP_SIZE);
}

export function tipAt(position:number) {
  return Math.round(MAX_TIP_SIZE ** Math.max(0, Math.min(1,position)));
}
