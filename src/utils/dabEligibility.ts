import type { Stroke } from '../types/harmony';
/**
 * Returns true if this stroke uses O(1) stateful incremental dab stamping (100% pixel-identical live & committed!).
 */
export function canRenderLiveIncremental(stroke: Stroke): boolean {
  if(stroke.pressureMapping?.stamp)return false;
  if (stroke.tool !== 'brush' && stroke.tool !== 'pencil') return false;
  const p = stroke.preset || 'sai_pen';
  return (
    p === 'node_trama' || p === 'node_mina' ||
    p === 'csp_line' ||
    p === 'sai_airbrush' ||
    p === 'sai_water' ||
    p === 'sai_brush' ||
    p === 'sai_marker' ||
    p === 'sai_binary' ||
    p === 'sketch_graphite' ||
    p === 'sai_pencil'
  );
}
