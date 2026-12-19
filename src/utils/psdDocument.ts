import type { BlendMode, Layer as PsdLayer, Psd } from 'ag-psd';
import type { DrawingLayer } from '../types/harmony';
import { getInterpolatedLayerTransform } from './layerResolver.ts';

// Pure PSD document assembly: no DOM access, so Node tests can round-trip a
// synthetic document through ag-psd. Browser rendering lives in psdExport.ts.

export interface PsdPixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export interface CroppedPixels {
  pixels: PsdPixels;
  left: number;
  top: number;
}

// Inverse of the import map in importer.ts. Canvas operations without a
// Photoshop equivalent (destination-*, xor, copy...) fall back to normal.
const BLEND_MAP: Record<string, BlendMode> = {
  'source-over': 'normal',
  multiply: 'multiply',
  screen: 'screen',
  overlay: 'overlay',
  darken: 'darken',
  lighten: 'lighten',
  'color-dodge': 'color dodge',
  'color-burn': 'color burn',
  'hard-light': 'hard light',
  'soft-light': 'soft light',
  difference: 'difference',
  exclusion: 'exclusion',
  hue: 'hue',
  saturation: 'saturation',
  color: 'color',
  luminosity: 'luminosity'
};

export function psdBlendMode(op?: string): BlendMode {
  return (op && BLEND_MAP[op]) || 'normal';
}

// Trim fully transparent borders so sparse layers stay small in the file.
// Returns null for a fully transparent layer. Full-bleed input is returned
// as-is, without a copy.
export function cropToAlpha(source: PsdPixels): CroppedPixels | null {
  const { data, width, height } = source;
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y++) {
    let offset = y * width * 4 + 3;
    for (let x = 0; x < width; x++, offset += 4) {
      if (data[offset] === 0) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      maxY = y;
    }
  }
  if (maxX < 0) return null;
  const w = maxX - minX + 1;
  const h = maxY - minY + 1;
  // Near full-bleed layers (paint spread over the frame) keep the original
  // pixels: copying almost the whole canvas saves nothing in the file, the
  // transparent border compresses away.
  if (w * h >= width * height * 0.9) return { pixels: source, left: 0, top: 0 };
  const cropped = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const start = ((minY + y) * width + minX) * 4;
    cropped.set(data.subarray(start, start + w * 4), y * w * 4);
  }
  return { pixels: { data: cropped, width: w, height: h }, left: minX, top: minY };
}

// Solid color layer pixels (the Fundo/background), for the color strings the
// PNG export already produces: #rgb, #rrggbb, rgb() and rgba().
export function solidPixels(width: number, height: number, color: string): PsdPixels | null {
  let rgba: number[] | null = null;
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
  if (hex) {
    const h = hex[1].length === 3 ? hex[1].split('').map(c => c + c).join('') : hex[1];
    rgba = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)).concat(255);
  } else {
    const fn = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+%?))?\s*\)$/i.exec(color.trim());
    if (fn) {
      const alpha = fn[4] === undefined ? 1
        : fn[4].endsWith('%') ? parseFloat(fn[4]) / 100 : parseFloat(fn[4]);
      rgba = [Number(fn[1]), Number(fn[2]), Number(fn[3]), Math.round(alpha * 255)];
    }
  }
  if (!rgba) return null;
  const data = new Uint8ClampedArray(width * height * 4);
  data.set(rgba);
  // Fill by doubling copies instead of a per-pixel loop.
  for (let filled = 4; filled < data.length; filled *= 2) {
    data.copyWithin(filled, 0, Math.min(filled, data.length - filled));
  }
  return { data, width, height };
}

function withFullOpacity(layer: DrawingLayer): DrawingLayer {
  if (!layer.keyframes) return { ...layer, opacity: 1 };
  const keyframes = Object.fromEntries(
    Object.entries(layer.keyframes).map(([frame, kf]) => [frame, { ...kf, opacity: 1 }])
  );
  return { ...layer, opacity: 1, keyframes };
}

// Clone of the stack where only the target layer paints, so the existing
// frame renderer can rasterize one layer at a time. Opacity is forced to 1
// on the target and its ancestor folders because the PSD layer/group opacity
// carries it instead of baking it into the pixels. Mask sources stay in the
// stack (the renderer samples them regardless of visibility), adjustment
// layers are hidden, and clipping is carried by the PSD clipping flag.
export function isolatedLayerStack(layers: DrawingLayer[], targetId: string): DrawingLayer[] {
  const byId = new Map(layers.map(layer => [layer.id, layer]));
  const ancestors = new Set<string>();
  let parentId = byId.get(targetId)?.parentId;
  while (parentId && !ancestors.has(parentId)) {
    ancestors.add(parentId);
    parentId = byId.get(parentId)?.parentId;
  }
  return layers.map(layer => {
    if (layer.id === targetId) {
      return { ...withFullOpacity(layer), visible: true, solo: false, clippingMask: false };
    }
    if (layer.type === 'drawing') return { ...layer, visible: false, solo: false };
    if (ancestors.has(layer.id)) return { ...withFullOpacity(layer), visible: true, solo: false };
    return { ...layer, solo: false };
  });
}

export interface AssembledPsd {
  children: PsdLayer[];
  layerCount: number;
  skippedAdjustments: number;
}

// Build the PSD layer tree (bottom-to-top, folders as groups) from the
// document stack (top-to-bottom) and the rasterized pixels per layer id.
// Adjustment layers have no PSD equivalent here and are counted as skipped;
// camera/peg layers are not artwork and are dropped.
export function assemblePsdChildren(
  layers: DrawingLayer[],
  frame: number,
  rendered: Map<string, CroppedPixels | null>,
  fundo?: PsdLayer | null
): AssembledPsd {
  const soloActive = layers.some(layer => layer.solo && layer.type !== 'folder');
  const folderIds = new Set(layers.filter(layer => layer.type === 'folder').map(layer => layer.id));
  let layerCount = 0;
  let skippedAdjustments = 0;

  const buildLevel = (parentId: string | null): PsdLayer[] => {
    const siblings = layers.filter(layer =>
      (layer.parentId && folderIds.has(layer.parentId) ? layer.parentId : null) === parentId);
    const nodes: PsdLayer[] = [];
    // Document order is top-to-bottom; PSD children are bottom-to-top.
    for (let i = siblings.length - 1; i >= 0; i--) {
      const layer = siblings[i];
      const opacity = getInterpolatedLayerTransform(layer, frame).opacity;
      if (layer.type === 'folder') {
        nodes.push({
          name: layer.name || 'Pasta',
          hidden: !layer.visible,
          opacity,
          blendMode: layer.blendMode && layer.blendMode !== 'source-over'
            ? psdBlendMode(layer.blendMode) : undefined,
          opened: !layer.collapsed,
          children: buildLevel(layer.id)
        });
      } else if (layer.type === 'drawing' && layer.adjustment) {
        if (layer.visible) skippedAdjustments++;
      } else if (layer.type === 'drawing') {
        layerCount++;
        const cropped = rendered.get(layer.id) ?? null;
        nodes.push({
          name: layer.name || 'Camada',
          hidden: !layer.visible || (soloActive && !layer.solo),
          opacity,
          blendMode: psdBlendMode(layer.blendMode),
          clipping: !!layer.clippingMask,
          left: cropped?.left ?? 0,
          top: cropped?.top ?? 0,
          right: cropped ? cropped.left + cropped.pixels.width : 0,
          bottom: cropped ? cropped.top + cropped.pixels.height : 0,
          imageData: cropped?.pixels
        });
      }
    }
    return nodes;
  };

  const children = buildLevel(null);
  if (fundo) children.unshift(fundo);
  return { children, layerCount, skippedAdjustments };
}

export interface PsdDocumentInput {
  width: number;
  height: number;
  children: PsdLayer[];
  composite?: PsdPixels | null;
  dpi?: number;
}

// Serialize with ag-psd (lazy-loaded, like the PSD importer) straight to
// bytes: no base64 anywhere in the path.
export async function writePsdBytes(input: PsdDocumentInput): Promise<Uint8Array> {
  const { writePsdUint8Array } = await import('ag-psd');
  const psd: Psd = {
    width: input.width,
    height: input.height,
    children: input.children,
    imageData: input.composite ?? undefined,
    imageResources: input.dpi && input.dpi > 0 ? {
      resolutionInfo: {
        horizontalResolution: input.dpi,
        horizontalResolutionUnit: 'PPI',
        widthUnit: 'Inches',
        verticalResolution: input.dpi,
        verticalResolutionUnit: 'PPI',
        heightUnit: 'Inches'
      }
    } : undefined
  };
  // noBackground keeps the bottom layer a named, toggleable layer instead of
  // a locked Photoshop Background.
  return writePsdUint8Array(psd, { noBackground: true });
}
