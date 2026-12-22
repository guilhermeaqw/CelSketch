import type { HarmonyState } from '../store/types';
import { exportImages } from './layerResolver';
import { renderFrameToCanvas } from './canvasRenderer';
import { paperColor } from './canvasPaper';
import { withPngDensity } from './pngDensity';
import { stampCopyright, type Watermark } from './watermark';

export async function copyrightFrame(state: HarmonyState, preview = false) {
  const frame = document.createElement('canvas');
  const { layers, currentFrame, canvasWidth, canvasHeight, postProcess } = state;
  if (state.infiniteCanvas) {
    frame.width = 0;
    const capture = (source: HTMLCanvasElement) => {
      frame.width = source.width;
      frame.height = source.height;
      frame.getContext('2d')!.drawImage(source, 0, 0);
    };
    window.dispatchEvent(new CustomEvent('celsketch:export-view', { detail: capture }));
    if (!frame.width || !frame.height) throw Error('Não foi possível capturar a vista.');
  } else {
    const images = exportImages();
    try {
      await images.preload(layers, currentFrame, currentFrame, true, true);
      renderFrameToCanvas(frame, layers, currentFrame, canvasWidth, canvasHeight, paperColor(state), true, postProcess);
    } finally { images.release(); }
  }
  const ratio = 1024 / Math.max(frame.width, frame.height);
  if (!preview || ratio >= 1) return frame;
  const small = document.createElement('canvas');
  small.width = Math.max(1, Math.round(frame.width * ratio));
  small.height = Math.max(1, Math.round(frame.height * ratio));
  small.getContext('2d')!.drawImage(frame, 0, 0, small.width, small.height);
  frame.width = 0;
  return small;
}

export async function saveCopyright(state: HarmonyState, mark: Watermark) {
  const api = window.harmonyAPI;
  if (!api?.exportPng) throw Error('Exportação indisponível.');
  const frame = await copyrightFrame(state);
  const url = await new Promise<string>((resolve, reject) => {
    stampCopyright(frame, mark);
    frame.toBlob(blob => {
      frame.width = 0;
      if (!blob) return reject(Error('Falha ao gerar o PNG.'));
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(Error('Falha ao ler o PNG.'));
      reader.readAsDataURL(blob);
    }, 'image/png');
  });
  const dpi = state.openScenes.find(s => s.id === state.activeSceneId)?.dpi;
  const result = await api.exportPng(withPngDensity(url, dpi), (state.projectName || 'CelSketch') + '_copyright.png');
  if (result.error) throw Error(result.error);
  return !result.canceled;
}
