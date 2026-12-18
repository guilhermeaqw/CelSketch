import type { HarmonyState } from '../store/types';
import { getEffectiveFrameStrokes, renderStroke } from '../utils/canvasRenderer';
import { getSelectionBounds, traceSelectionPath } from '../utils/selectionUtils';

type SelectionTarget = Pick<HarmonyState,
  'currentFrame' | 'canvasWidth' | 'canvasHeight' | 'activeSelectionPolys' |
  'activeSelectionInverted' | 'addStrokesBatch'
> & {
  activeLayer: HarmonyState['layers'][number];
  activeSelectionPoly: NonNullable<HarmonyState['activeSelectionPoly']>;
};

export function applySelectionFilter(
  { activeLayer, currentFrame, canvasWidth, canvasHeight, activeSelectionPoly,
    activeSelectionPolys, activeSelectionInverted, addStrokesBatch }: SelectionTarget,
  prefix: 'lvl' | 'blur' | 'hsv',
  filter: (source: HTMLCanvasElement, output: HTMLCanvasElement) => void
) {
  const selPolys = activeSelectionPolys?.length ? activeSelectionPolys : [activeSelectionPoly];
  const strokes = getEffectiveFrameStrokes(activeLayer, currentFrame);
  const full = document.createElement('canvas');
  full.width = canvasWidth;
  full.height = canvasHeight;
  const fctx = full.getContext('2d');
  if (!fctx) return;

  // Filter the full frame before clipping so edges match the preview.
  for (const st of strokes) renderStroke(fctx, st);
  const filtered = document.createElement('canvas');
  filter(full, filtered);

  const bounds = getSelectionBounds(selPolys, activeSelectionInverted, canvasWidth, canvasHeight);
  if (!bounds) return;
  const bx = Math.max(0, Math.floor(bounds.minX) - 2);
  const by = Math.max(0, Math.floor(bounds.minY) - 2);
  const bw = Math.min(canvasWidth - bx, Math.ceil(bounds.maxX - bx) + 4);
  const bh = Math.min(canvasHeight - by, Math.ceil(bounds.maxY - by) + 4);
  if (bw <= 0 || bh <= 0) return;

  const cut = document.createElement('canvas');
  cut.width = bw;
  cut.height = bh;
  const cctx = cut.getContext('2d');
  if (!cctx) return;
  cctx.save();
  traceSelectionPath(cctx, selPolys, activeSelectionInverted, canvasWidth, canvasHeight, bx, by);
  cctx.clip('evenodd');
  cctx.drawImage(filtered, -bx, -by);
  cctx.restore();
  const dataUrl = cut.toDataURL('image/png');
  commitFilteredSelection(addStrokesBatch, prefix, selPolys, activeSelectionInverted, dataUrl, bx, by, bw, bh);
}

export function commitFilteredSelection(addStrokesBatch: HarmonyState['addStrokesBatch'], prefix: string,
  selPolys: import('../types/harmony').Point[][], activeSelectionInverted:boolean,
  dataUrl:string, bx:number, by:number, bw:number, bh:number) {
  const eraseMask = {
    id: `${prefix}-erase-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    tool: 'erase_poly' as const,
    artLayer: 'LA' as const,
    swatchId: 'sw-black',
    color: '#000000',
    size: 1,
    opacity: 1,
    smoothing: 0,
    points: selPolys[0].map((p) => ({ x: p.x, y: p.y })),
    extraPolys: selPolys.length > 1 ? selPolys.slice(1).map((poly) => poly.map((p) => ({ x: p.x, y: p.y }))) : undefined,
    inverted: activeSelectionInverted || undefined
  };
  const filteredImg = {
    id: `${prefix}-img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    tool: 'image' as const,
    artLayer: 'LA' as const,
    swatchId: 'sw-black',
    color: '#000000',
    size: 1,
    opacity: 1,
    smoothing: 0,
    points: [],
    imageDataUrl: dataUrl,
    imageX: bx,
    imageY: by,
    imageW: bw,
    imageH: bh
  };
  addStrokesBatch([eraseMask, filteredImg], true, true);
}
