type DocumentSize = {canvasWidth:number;canvasHeight:number;infiniteCanvas?:boolean};

// Keep an already selected tip usable after a resize or a document switch.
export function brushLimit(s:DocumentSize, current=1) {
  const extent = Math.max(s.canvasWidth,s.canvasHeight) || 0;
  return Math.min(2048, Math.max(300, current, s.infiniteCanvas ? 2048 : Math.ceil(extent/4)));
}

export function clampTip(s:DocumentSize, current:number, requested:number) {
  return Number.isFinite(requested) ? Math.max(1,Math.min(brushLimit(s,current),requested)) : current;
}
