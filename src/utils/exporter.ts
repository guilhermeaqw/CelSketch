import { sanitizeExportName } from './exportName';
import { withPngDensity } from './pngDensity';
import { exportImages } from './layerResolver';
import { type DrawingLayer, type PostProcessSettings } from '../types/harmony';
import { claimExportFrame } from './frameGlitch.ts';
import { createExportFrameCache, renderFrameToCanvas } from './canvasRenderer';
export { type GifExportProfile, computeGifExportProfile, computeGifDimensions, exportGifAnimation } from './gifExport';
export { pickSupportedVideoCodec, exportVideoAnimation } from './videoExport';



export async function exportPngSequence(
  layers: DrawingLayer[],
  startFrame: number,
  endFrame: number,
  width: number,
  height: number,
  projectName: string,
  onProgress?: (msg: string) => void,
  transparentBg:boolean | ((frame:number)=>string|null) = false,
  postProcess?: PostProcessSettings | null,
  dpi = 96
): Promise<{ canceled?: boolean; dirPath?: string; count?: number; error?: string }> {
  if (!window.harmonyAPI) return { canceled: true };
  const sFrame = Math.min(startFrame, endFrame);
  const eFrame = Math.max(startFrame, endFrame);
  const pick = await window.harmonyAPI.pickDirectory('Selecionar pasta para Sequência PNG');
  if (pick.canceled || !pick.dirPath) return { canceled: true };

  onProgress?.('Preparando imagens...');

  const safeName = sanitizeExportName(projectName);
  const offscreen = document.createElement('canvas');
  let count = 0;

  const images=exportImages();
  // Hold frames reuse the encoded PNG byte for byte; a moving character over
  // a static background reuses the background raster (see exportFrameCache).
  const cache = createExportFrameCache();
  let dataUrl = '';
  try {
    for (let f = sFrame; f <= eFrame; f++) {
      onProgress?.(`Exportando PNG ${f}/${eFrame}...`);
      const bg = typeof transparentBg==='function' ? transparentBg(f) : transparentBg ? null : '#ffffff';
      const rendered = !claimExportFrame(cache, offscreen, layers, f, width, height, bg, true, postProcess);
      if (rendered) {
        await images.prepareFrame(layers, f, true);
        renderFrameToCanvas(offscreen, layers, f, width, height, bg, true, postProcess, undefined, undefined, false, cache);
        dataUrl = withPngDensity(offscreen.toDataURL('image/png'), dpi);
      }
      const pad = String(f).padStart(4, '0');
      const writeRes = await window.harmonyAPI.writeFrameToDir(pick.dirPath, `${safeName}_${pad}.png`, dataUrl);
      if (!writeRes?.ok) {
        return { canceled: false, error: writeRes?.error || 'Falha ao gravar PNG' };
      }
      count++;
      // The write already yielded; only a fresh render needs a UI breath.
      if (rendered) await new Promise((r) => setTimeout(r, 0));
    }

    await window.harmonyAPI.openPath(pick.dirPath);
    return { canceled: false, dirPath: pick.dirPath, count };
  } finally {
    cache.release();
    images.release();
    onProgress?.('');
  }
}
