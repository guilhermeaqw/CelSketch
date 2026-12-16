import { getCachedImage, pendingCrop } from '../../utils/layerResolver';
import { visitStamp } from '../../utils/stampGeometry';
import { Point, Stroke } from '../../types/harmony';
import { renderStroke } from '../../utils/canvasRenderer';
import { getSelectionBounds, traceSelectionPath } from '../../utils/selectionUtils';
import type { useStageScene } from './useStageScene';

type Scene = ReturnType<typeof useStageScene>;

export function cutTransformSelection(
  frameStrokes: Stroke[], selectionPolys: Point[][], lassoInverted: boolean,
  canvasWidth: number, canvasHeight: number,
  activeArtLayer: Scene['activeArtLayer'], activeSwatch: Scene['activeSwatch']
) {
  const bounds = getSelectionBounds(selectionPolys, lassoInverted, canvasWidth, canvasHeight);
  if (!bounds) return;
  const { minX, minY, maxX, maxY } = bounds;
  if (maxX <= 0 || maxY <= 0 || minX >= canvasWidth || minY >= canvasHeight) return;
  const bx = Math.max(0, Math.floor(minX));
  const by = Math.max(0, Math.floor(minY));
  const ex = Math.min(canvasWidth, Math.ceil(maxX));
  const ey = Math.min(canvasHeight, Math.ceil(maxY));
  const bw = ex - bx;
  const bh = ey - by;
  if (bw < 2 || bh < 2) return;

  let prepared: HTMLCanvasElement | undefined;
  let encoded: string | undefined;
  let revision = -1;
  let empty = false;
  function transparent(pixels: HTMLCanvasElement) {
    const ctx = pixels.getContext('2d');
    if (!ctx || ctx.isContextLost?.() || bw * bh > 1024 * 1024) return false;
    const data = ctx.getImageData(0, 0, bw, bh).data;
    for (let i = 3; i < data.length; i += 4) if (data[i]) return false;
    return !ctx.isContextLost?.();
  }
  function remember(source: HTMLCanvasElement, tick: number) {
    if (prepared && revision === tick) return;
    prepared = crop(source);
    revision = tick;
    empty = false;
    encoded = undefined;
    const pixels = prepared;
    // Encode the stationary source while the user moves the selection.
    if (!pixels) return;
    requestIdleCallback(() => {
      if (prepared !== pixels) return;
      empty = transparent(pixels);
      if (empty) return;
      pixels.toBlob(blob => {
        if (!blob || prepared !== pixels) return;
        const reader = new FileReader();
        reader.onload = () => {
          if (prepared === pixels && typeof reader.result === 'string') encoded = reader.result;
        };
        reader.readAsDataURL(blob);
      }, 'image/png');
    });
  }
  function crop(resident?: HTMLCanvasElement) {
    const full = resident ?? document.createElement('canvas');
    if (!resident) {
      full.width = canvasWidth;
      full.height = canvasHeight;
      const fctx = full.getContext('2d');
      if (!fctx) return;
      for (const st of frameStrokes) renderStroke(fctx, st);
    }

    const cropCanvas = document.createElement('canvas');
    cropCanvas.width = bw;
    cropCanvas.height = bh;
    const cctx = cropCanvas.getContext('2d');
    if (!cctx) return;
    traceSelectionPath(cctx, selectionPolys, lassoInverted, canvasWidth, canvasHeight, bx, by);
    cctx.clip('evenodd');
    cctx.drawImage(full, bx, by, bw, bh, 0, 0, bw, bh);

    if (!resident) full.width = 0;
    return cropCanvas;
  }
  function materialize(resident?: HTMLCanvasElement, tick?: number) {
    const cropCanvas = prepared && tick === revision ? prepared : crop(resident);
    const ready = prepared === cropCanvas ? encoded : undefined;
    prepared = undefined;
    encoded = undefined;
    if (!cropCanvas) return;
    if (!ready && ((empty && tick === revision) || transparent(cropCanvas))) {
      cropCanvas.width = 0;
      return null;
    }
    const url = ready ?? cropCanvas.toDataURL('image/png');
    if (url === 'data:,') throw new Error('Falha ao codificar recorte');
    const image = getCachedImage(url, cropCanvas);
    if (pendingCrop(image) !== cropCanvas) cropCanvas.width = 0;
    return url;
  }
  const floatingStroke: Stroke = {
    id: `st-tf-sel-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    tool: 'image',
    artLayer: activeArtLayer,
    swatchId: activeSwatch.id,
    color: '#ffffff',
    size: 1,
    opacity: 1,
    smoothing: 0,
    points: [{ x: bx, y: by }],

    imageX: bx,
    imageY: by,
    imageW: bw,
    imageH: bh,
    imageQuad: {
      tl: { x: bx, y: by },
      tr: { x: bx + bw, y: by },
      br: { x: bx + bw, y: by + bh },
      bl: { x: bx, y: by + bh }
    }
  };
  const eraseMask: Stroke = {
    id: `st-tf-cut-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    tool: 'erase_poly',
    artLayer: activeArtLayer,
    swatchId: activeSwatch.id,
    color: '#000000',
    size: 1,
    opacity: 1,
    smoothing: 0,
    points: selectionPolys[0].map((p) => ({ x: p.x, y: p.y })),
    extraPolys:
      selectionPolys.length > 1
        ? selectionPolys.slice(1).map((poly) => poly.map((p) => ({ x: p.x, y: p.y })))
        : undefined,
    filled: true,
    inverted: lassoInverted || undefined
  };
  function image(resident?: HTMLCanvasElement, tick?: number) {
    if (!floatingStroke.imageDataUrl) {
      const url = materialize(resident, tick);
      if (url === null) return null;
      floatingStroke.imageDataUrl = url;
    }
    if (!floatingStroke.imageDataUrl) throw new Error('Falha ao preparar recorte');
    return floatingStroke;
  }
  return { image, remember, eraseMask, bx, by, bw, bh };
}

export function frameTransformBounds(frameStrokes: Stroke[], canvasWidth: number, canvasHeight: number) {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const st of frameStrokes) {
    if (st.tool === 'image') {
      if (st.imageQuad) {
        for (const p of [st.imageQuad.tl, st.imageQuad.tr, st.imageQuad.br, st.imageQuad.bl]) {
          if (p.x < minX) minX = p.x;
          if (p.y < minY) minY = p.y;
          if (p.x > maxX) maxX = p.x;
          if (p.y > maxY) maxY = p.y;
        }
      } else {
        const ix = st.imageX ?? 0;
        const iy = st.imageY ?? 0;
        const iw = st.imageW ?? canvasWidth;
        const ih = st.imageH ?? canvasHeight;
        if (ix < minX) minX = ix;
        if (iy < minY) minY = iy;
        if (ix + iw > maxX) maxX = ix + iw;
        if (iy + ih > maxY) maxY = iy + ih;
      }
    } else if (st.tool === 'text' && st.points.length >= 1) {
      const tx = st.points[0].x;
      const ty = st.points[0].y;
      const fs = st.fontSize || 48;
      const lines = (st.text || '').split(/\r?\n/);
      const maxChars = Math.max(1, ...lines.map((l) => l.length));
      const tw = Math.max(fs, maxChars * fs * 0.62);
      const th = Math.max(fs, lines.length * fs * 1.2);
      if (tx < minX) minX = tx;
      if (ty < minY) minY = ty;
      if (tx + tw > maxX) maxX = tx + tw;
      if (ty + th > maxY) maxY = ty + th;
    } else if (st.pressureMapping?.stamp?.frames.length) {
      visitStamp(st, st.pressureMapping.stamp, (_img, _pt, x, y, w, h, angle) => {
        const c = Math.abs(Math.cos(angle)),
          s = Math.abs(Math.sin(angle));
        const rx = (w * c + h * s) / 2,
          ry = (w * s + h * c) / 2;
        minX = Math.min(minX, x - rx);
        maxX = Math.max(maxX, x + rx);
        minY = Math.min(minY, y - ry);
        maxY = Math.max(maxY, y + ry);
      });
    } else {
      for (const p of st.points) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      }
    }
  }
  if (![minX, minY, maxX, maxY].every(Number.isFinite)) return;
  if (maxX - minX < 10) {
    minX -= 5;
    maxX += 5;
  }
  if (maxY - minY < 10) {
    minY -= 5;
    maxY += 5;
  }
  return { minX, minY, maxX, maxY };
}
