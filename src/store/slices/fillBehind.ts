import type { Stroke } from '../../types/harmony';
import { renderStroke } from '../../utils/canvasRenderer';
import { getCachedImage, pendingCrop } from '../../utils/layerResolver';

function decoded(url?: string) {
  if (!url) return false;
  const image = getCachedImage(url);
  // A temporary crop can be displayed before decode, but skips image filters.
  return !pendingCrop(image) && image.complete && image.naturalWidth > 0 && image.naturalHeight > 0;
}

function ready(stroke: Stroke) {
  if (stroke.tool === 'image' && !decoded(stroke.imageDataUrl)) return false;
  const stamp = stroke.pressureMapping?.stamp;
  return !stamp || (stamp.frames.every(decoded) &&
    !stamp.overlays?.some(overlay => !overlay.frames.every(decoded)));
}

function cancel(reason: string): null {
  const message = 'Preenchimento atrás cancelado. ' + reason;
  if (typeof window !== 'undefined' && window.alert) window.alert(message);
  else console.warn(message);
  return null;
}

// Render only the old strokes so past erasers cannot cut into the new fill.
export function fillBehind(existing: Stroke[], fill: Stroke, width: number, height: number, infiniteCanvas = false): Stroke[] | null {
  if (!existing.some(st => st.tool === 'eraser' || st.tool === 'erase_poly')) {
    return [fill, ...existing];
  }

  // The finite raster would discard artwork outside the frame.
  if (infiniteCanvas) {
    return cancel('Após apagar no canvas infinito, preencher atrás pode cortar o desenho fora do quadro. Use uma camada abaixo.');
  }

  let canvas: HTMLCanvasElement | undefined;
  try {
    canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw Error('Missing canvas context');
    for (const stroke of existing) {
      // Check immediately before rendering because the image cache evicts older entries.
      if (!ready(stroke)) {
        return cancel('Uma imagem ainda não carregou. Aguarde e tente novamente. Se persistir, verifique a imagem.');
      }
      renderStroke(ctx, stroke);
    }
    const pixels = ctx.getImageData(0, 0, width, height).data;
    if (ctx.isContextLost?.()) throw Error('Lost canvas context');
    for (let i = 3; i < pixels.length; i += 4) {
      if (!pixels[i]) continue;
      const imageDataUrl = canvas.toDataURL('image/png');
      if (ctx.isContextLost?.() || !imageDataUrl.startsWith('data:image/png;base64,') ||
          imageDataUrl.endsWith(',')) throw Error('Invalid fill PNG');
      return [fill, {
        id: crypto.randomUUID(), tool: 'image', artLayer: 'LA', swatchId: 'sw-black',
        color: '#ffffff', size: 1, opacity: 1, smoothing: 0, points: [{ x: 0, y: 0 }],
        imageDataUrl, imageX: 0, imageY: 0, imageW: width, imageH: height
      }];
    }
    return [fill];
  } catch (error) {
    console.warn('Cannot rasterize erased strokes', error);
    return cancel('Não foi possível renderizar o quadro. O desenho foi preservado.');
  } finally {
    if (canvas) canvas.width = canvas.height = 0;
  }
}
