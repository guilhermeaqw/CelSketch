import type { Stroke } from '../types/harmony';

const DAB_PRESETS = new Set([
  'node_trama', 'node_mina', 'csp_line', 'air_soft', 'sai_airbrush', 'sai_water',
  'sai_brush', 'sai_marker', 'sai_binary', 'sketch_graphite', 'sai_pencil'
]);

export function isDabPreset(preset: string | undefined): boolean {
  return DAB_PRESETS.has(preset || 'sai_pen');
}

/**
 * Returns true if this stroke uses O(1) stateful incremental dab stamping (100% pixel-identical live & committed!).
 * Eraser strokes only qualify when flagged dabErase at creation: older
 * eraser strokes replay through the legacy path so saved projects keep
 * their exact pixels.
 */
export function canRenderLiveIncremental(stroke: Stroke): boolean {
  if (stroke.pressureMapping?.stamp) return false;
  if (stroke.tool !== 'brush' && stroke.tool !== 'pencil' &&
      !(stroke.tool === 'eraser' && stroke.dabErase)) return false;
  return isDabPreset(stroke.preset);
}
