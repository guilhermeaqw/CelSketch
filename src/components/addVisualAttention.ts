import { useHarmonyStore, type HarmonyState } from '../store/useHarmonyStore';
import { paperColor } from '../utils/canvasPaper';
import { frameSlices } from '../utils/frameRenderer';
import { exportImages, getInterpolatedLayerTransform, getEffectiveFrameStrokes, isLayerEffectivelyVisible } from '../utils/layerResolver';
import { attentionSize } from '../utils/visualAttention';
import { viewportLayer } from './canvas/infiniteView';

function unchanged(source: HarmonyState, current: HarmonyState) {
  return current.activeSceneId === source.activeSceneId && current.layers === source.layers &&
    current.currentFrame === source.currentFrame && current.canvasWidth === source.canvasWidth &&
    current.canvasHeight === source.canvasHeight;
}

// A pasted illustration may occupy only part of the page. Omit the
// document's blank paper for analysis only. White painted into the image
// or into an actual drawing still counts, including details near an edge.
function imageStudy(source: HarmonyState) {
  const {layers, currentFrame} = source;
  const solo = layers.some(layer => layer.solo && layer.type !== 'folder');
  let images = false;
  for (const layer of layers) {
    if (!isLayerEffectivelyVisible(layer, layers, solo) || layer.type === 'camera') continue;
    if (layer.adjustment || layer.clippingMask || layer.maskLayerId ||
        (layer.blendMode && layer.blendMode !== 'source-over')) return false;
    const strokes = getEffectiveFrameStrokes(layer, currentFrame);
    // Drawing over a pasted study must not bring the blank margins into the field.
    if (!layer.background && strokes.some(stroke => stroke.tool === "image")) images = true;
  }
  return images;
}

async function sampleFrame(source: HarmonyState, signal: AbortSignal) {
  const { layers, currentFrame: frame, canvasWidth: w, canvasHeight: h } = source;
  const { width, height, scale } = attentionSize(w, h, 1536);
  const canvas = document.createElement('canvas');
  const view = new DOMMatrix().scale(width / w, height / h);
  const images = exportImages();
  try {
    await images.preload(layers, frame, frame, true, true);
    if (signal.aborted) return;
    const slices = frameSlices(canvas, layers, frame, width, height, imageStudy(source) ? null : paperColor(source),
      false, source.postProcess, undefined, {
        scale,
        painter: layer => viewportLayer(view, w, h, getInterpolatedLayerTransform(layer, frame), true).paintCommitted
      });
    for (const _ of slices) {
      await new Promise<void>(resolve => setTimeout(resolve, 0));
      if (signal.aborted || !unchanged(source, useHarmonyStore.getState())) return;
    }
    return canvas.getContext('2d')!.getImageData(0, 0, width, height);
  } finally {
    images.release();
    canvas.width = 0;
  }
}

async function encodeHeatmap(sample: ImageData, signal: AbortSignal) {
  const worker = new Worker(new URL('../utils/visualAttention.worker.ts', import.meta.url), { type: 'module' });
  try {
    return await new Promise<Blob>((resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      worker.onerror = worker.onmessageerror = () => reject(Error('Falha no processamento'));
      worker.onmessage = ({ data }: MessageEvent<Blob | null>) =>
        data ? resolve(data) : reject(Error('Falha ao gerar a imagem'));
      worker.postMessage(sample, [sample.data.buffer]);
    });
  } finally {
    worker.terminate();
  }
}

export async function attentionImage(signal: AbortSignal) {
  const source = useHarmonyStore.getState();
  const sample = await sampleFrame(source, signal);
  if (!sample || signal.aborted) return;
  const blob = await encodeHeatmap(sample, signal);
  if (!signal.aborted && unchanged(source, useHarmonyStore.getState())) return blob;
}
