import type { DrawingLayer, Stroke } from '../../types/harmony';
import { renderFrameToCanvas } from '../../utils/canvasRenderer';
import { exportImages, getCachedImage } from '../../utils/layerResolver';
import { getEffectiveFrameStrokes } from '../../utils/frameIndex';

async function ready(url: string) {
  const image = getCachedImage(url);
  if (!image.complete) {
    await new Promise<void>(resolve => {
      const finish = () => {
        image.removeEventListener("load", finish);
        image.removeEventListener("error", finish);
        resolve();
      };
      image.addEventListener("load", finish);
      image.addEventListener("error", finish);
    });
  }
  if (!image.complete || !image.naturalWidth) throw Error('Invalid merge image');
}

async function loadImages(urls: Set<string>) {
  const list = Array.from(urls);
  for (let i = 0; i < list.length; i += 16) {
    await Promise.all(list.slice(i, i + 16).map(ready));
  }
}

// Keep the source layers on screen until the renderer can draw the replacement.
export async function rasterMerge(layers: DrawingLayer[], frames: number[], width: number, height: number, preserveStack = false) {
  const canvas = document.createElement('canvas');
  const sources = exportImages();
  const result: Record<number, Stroke[]> = {};
  try {
    await sources.preload(layers, 1, Infinity);
    // Export preload also resolves on errors. A merge must never bake a missing input.
    const urls = new Set<string>();
    for (const layer of layers) for (const cel of Object.values(layer.frames)) {
      for (const stroke of cel) {
        if (stroke.tool === 'image') urls.add(stroke.imageDataUrl ?? '');
        const stamp = stroke.pressureMapping?.stamp;
        stamp?.frames.forEach(url => urls.add(url));
        stamp?.overlays?.forEach(overlay => overlay.frames.forEach(url => urls.add(url)));
      }
    }
    await loadImages(urls);
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw Error('Missing merge context');
    // The destination retains its own opacity, effects and transforms.
    const renderList = preserveStack ? layers : layers.map((layer, i) => ({
      ...layer, visible: true, solo: false, parentId: null,
      ...(i === layers.length - 1 ? { opacity: 1, effects: undefined, keyframes: undefined } : {})
    }));
    for (const frame of frames) {
      if (!layers.some(layer => getEffectiveFrameStrokes(layer, frame).length)) {
        result[frame] = [];
        continue;
      }
      renderFrameToCanvas(canvas, renderList, frame, width, height, 'transparent', false);
      const imageDataUrl = canvas.toDataURL('image/png');
      if (ctx.isContextLost?.() || !imageDataUrl.startsWith('data:image/png;')) throw Error('Invalid merge PNG');
      result[frame] = [{
        id: crypto.randomUUID(), tool: 'image', artLayer: 'LA', swatchId: 'sw-black',
        color: '#ffffff', size: 1, opacity: 1, smoothing: 0, points: [{ x: 0, y: 0 }],
        imageDataUrl, imageX: 0, imageY: 0, imageW: width, imageH: height
      }];
    }
    // Only the visible output needs decoding before the atomic swap.
  } finally {
    sources.release();
    canvas.width = canvas.height = 0;
  }
  return result;
}

// Keep offscreen animation frames encoded until playback.
export async function ensureVisibleMerge(layer: DrawingLayer, frame: number) {
  const url = getEffectiveFrameStrokes(layer, frame)[0]?.imageDataUrl;
  if (url) {
    await ready(url);
    await getCachedImage(url).decode();
  }
}
