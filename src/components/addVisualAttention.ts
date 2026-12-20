import { useHarmonyStore, type HarmonyState } from '../store/useHarmonyStore';
import { makeSnapshot } from '../store/storeHelpers';
import { pushHistory } from '../store/historyBudget';
import { paperColor } from '../utils/canvasPaper';
import { frameSlices } from '../utils/frameRenderer';
import { exportImages, getInterpolatedLayerTransform } from '../utils/layerResolver';
import { attentionLayer, attentionSize } from '../utils/visualAttention';
import { viewportLayer } from './canvas/infiniteView';

function unchanged(source: HarmonyState, current: HarmonyState) {
  return current.activeSceneId === source.activeSceneId && current.layers === source.layers &&
    current.currentFrame === source.currentFrame && current.canvasWidth === source.canvasWidth &&
    current.canvasHeight === source.canvasHeight;
}

async function sampleFrame(source: HarmonyState) {
  const { layers, currentFrame: frame, canvasWidth: w, canvasHeight: h } = source;
  const { width, height, scale } = attentionSize(w, h);
  const canvas = document.createElement('canvas');
  const view = new DOMMatrix().scale(width / w, height / h);
  const images = exportImages();
  try {
    await images.preload(layers, frame, frame, true, true);
    const slices = frameSlices(canvas, layers, frame, width, height, paperColor(source),
      false, null, undefined, {
        scale,
        painter: layer => viewportLayer(view, w, h, getInterpolatedLayerTransform(layer, frame)).paintCommitted
      });
    for (const _ of slices) {
      await new Promise<void>(resolve => setTimeout(resolve, 0));
      if (!unchanged(source, useHarmonyStore.getState())) return;
    }
    return canvas.getContext('2d')!.getImageData(0, 0, width, height);
  } finally {
    images.release();
    canvas.width = 0;
  }
}

async function encodeHeatmap(sample: ImageData) {
  const worker = new Worker(new URL('../utils/visualAttention.worker.ts', import.meta.url), { type: 'module' });
  try {
    return await new Promise<string>((resolve, reject) => {
      worker.onerror = worker.onmessageerror = () => reject(Error('Falha no processamento'));
      worker.onmessage = ({ data }: MessageEvent<string | null>) =>
        data ? resolve(data) : reject(Error('Falha ao gerar a imagem'));
      worker.postMessage(sample, [sample.data.buffer]);
    });
  } finally {
    worker.terminate();
  }
}

let running = false;

export async function addVisualAttention() {
  if (running) return;
  running = true;
  const source = useHarmonyStore.getState();
  try {
    const sample = await sampleFrame(source);
    if (!sample || !unchanged(source, useHarmonyStore.getState())) return;
    const url = await encodeHeatmap(sample);
    useHarmonyStore.setState(s => {
      if (!unchanged(source, s)) return s;
      const layer = attentionLayer('attention-' + crypto.randomUUID(), url, s.currentFrame,
        s.canvasWidth, s.canvasHeight, s.layers.some(l => l.solo && l.type !== 'folder'));
      layer.nodeX += s.layers.length * 160;
      return {
        layers: [layer, ...s.layers], activeLayerId: layer.id, selectedLayerIds: [layer.id],
        undoStack: pushHistory(s.undoStack, makeSnapshot(s)), redoStack: [], isDirty: true
      };
    });
  } catch (error) {
    console.error(error);
    window.alert('Não foi possível gerar o mapa de calor de atenção visual.');
  } finally {
    running = false;
  }
}
