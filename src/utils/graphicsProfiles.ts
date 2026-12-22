import type { GraphicsPreference } from './graphicsPreference';

export type PerformanceMode = 'auto' | 'eco' | 'high' | 'ultra' | 'custom';
export type GraphicsSettings = {
  scale: 1 | 1.5 | 2;
  layerCache: boolean;
  playbackCache: boolean;
  studyDetail: boolean;
  filters: GraphicsPreference;
};

const profiles: Record<'eco' | 'high' | 'ultra', GraphicsSettings> = {
  eco: { scale: 1, layerCache: false, playbackCache: false, studyDetail: false, filters: 'auto' },
  high: { scale: 1.5, layerCache: true, playbackCache: true, studyDetail: true, filters: 'hybrid' },
  ultra: { scale: 2, layerCache: true, playbackCache: true, studyDetail: true, filters: 'gpu' }
};

let recommended: GraphicsSettings | undefined;
function recommend(): GraphicsSettings {
  if (recommended) return recommended;
  let selected = profiles.eco;
  try {
    const cores = navigator.hardwareConcurrency || 4;
    const memory = (navigator as Navigator & {deviceMemory?:number}).deviceMemory;
    if (cores > 4 && (memory == null || memory > 4)) {
      const gl = document.createElement('canvas').getContext('webgl2', {failIfMajorPerformanceCaveat:true});
      if (gl) {
        const info = gl.getExtension('WEBGL_debug_renderer_info');
        const device = String(gl.getParameter(info?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER) ?? '');
        if (!/swiftshader|basic render|llvmpipe|softpipe|swrast|software|virgl|\bwarp\b/i.test(device)) {
          // Shared-memory adapters keep hardware rendering, but skip 2x
          // preview buffers in Auto. Manual profiles and export stay intact.
          const integrated = /intel.*(?:uhd|hd graphics|iris|integrated)|radeon(?:\(tm\))? (?:graphics|vega \d+ graphics|\d{3,4}m\b)/i.test(device);
          selected = !integrated && cores >= 8 && window.devicePixelRatio > 1.5 ? profiles.ultra : profiles.high;
        }
        gl.getExtension('WEBGL_lose_context')?.loseContext();
      }
    }
  } catch { /* Stay within the lower memory budget if probing fails. */ }
  recommended = {...selected, filters:'auto'};
  return recommended;
}

export function resolveGraphics(mode: PerformanceMode, custom?: GraphicsSettings | null): GraphicsSettings {
  if (mode === 'custom' && custom) return custom;
  return mode === 'auto' || mode === 'custom' ? recommend() : profiles[mode];
}

export function loadGraphics(mode: unknown, custom: Partial<GraphicsSettings> | null | undefined, legacy: GraphicsPreference) {
  const performanceMode: PerformanceMode = mode === 'eco' || mode === 'high' || mode === 'ultra' || mode === 'custom' ? mode : 'auto';
  if (custom && [1, 1.5, 2].includes(custom.scale!) &&
      [custom.layerCache, custom.playbackCache, custom.studyDetail].every(v => typeof v === 'boolean') &&
      ['auto','gpu','cpu','hybrid'].includes(custom.filters!)) {
    return {performanceMode, customGraphics: custom as GraphicsSettings};
  }
  if (custom === undefined && legacy !== 'auto') {
    return {performanceMode:'custom' as const, customGraphics:{...resolveGraphics(performanceMode), filters:legacy}};
  }
  return {performanceMode, customGraphics:null};
}
