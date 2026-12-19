// Shared zoom steps so keyboard shortcuts and the command palette agree.
export const ZOOM_IN_FACTOR = 1.15;
export const ZOOM_OUT_FACTOR = 0.85;

/**
 * Fixed keyboard zoom: key 1 zooms in, key 2 zooms out. Plain keys only, so
 * Ctrl+1 / Alt+2 and friends keep their other meanings. Returns 0 for any
 * other key. The remappable Ctrl+= / Ctrl+- shortcuts live in shortcuts.ts.
 */
export function numberKeyZoomFactor(e: KeyboardEvent): number {
  if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return 0;
  if (e.key === '1') return ZOOM_IN_FACTOR;
  if (e.key === '2') return ZOOM_OUT_FACTOR;
  return 0;
}
