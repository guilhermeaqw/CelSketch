import { type DrawingLayer, type PostProcessSettings } from '../types/harmony';
import { createExportFrameCache, renderFrameToCanvas } from './canvasRenderer';
import {
  assemblePsdChildren,
  cropToAlpha,
  isolatedLayerStack,
  solidPixels,
  writePsdBytes,
  type CroppedPixels
} from './psdDocument.ts';

export interface PsdExportOptions {
  // Same background decision as the single-frame PNG: paper color, opaque
  // white, or null for transparent. Becomes the bottom Fundo layer.
  bgColor: string | null;
  postProcess?: PostProcessSettings | null;
  dpi?: number;
  // Exact path the user already confirmed in Salvar como; the PSD is written
  // there directly, without opening a second save dialog.
  destination: string;
}

export interface PsdExportResult {
  canceled: boolean;
  filePath?: string;
  error?: string;
  byteLength?: number;
  layerCount?: number;
  skippedAdjustments?: number;
}

const yieldToUi = () => new Promise<void>(resolve => setTimeout(resolve, 0));

// Export the current frame as a layered PSD. Each drawing layer is
// rasterized on its own through the regular frame renderer (transform,
// effects, masks and camera included, opacity carried by the PSD layer),
// cropped to its painted bounds and released before the next one, yielding
// to the UI between layers like the PNG sequence export. The composite
// preview is the regular frame render, post-process included.
export async function exportPsdFrame(
  layers: DrawingLayer[],
  frame: number,
  width: number,
  height: number,
  onProgress: ((msg: string) => void) | undefined,
  options: PsdExportOptions
): Promise<PsdExportResult> {
  if (!window.harmonyAPI?.saveBinaryCopy) {
    return { canceled: true, error: 'Salvar PSD indisponível nesta versão.' };
  }
  const targets = layers.filter(layer => layer.type === 'drawing' && !layer.adjustment);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { canceled: true, error: 'Não foi possível criar a superfície de exportação.' };

  // Each cel rasterizes once isolated; the composite then only composites.
  const cache = createExportFrameCache();
  try {
    const rendered = new Map<string, CroppedPixels | null>();
    for (let i = 0; i < targets.length; i++) {
      const target = targets[i];
      onProgress?.(`Exportando PSD: camada ${i + 1}/${targets.length} (${target.name})...`);
      renderFrameToCanvas(
        canvas, isolatedLayerStack(layers, target.id), frame, width, height, null, true, null, undefined, undefined, false, cache
      );
      rendered.set(target.id, cropToAlpha(ctx.getImageData(0, 0, width, height)));
      await yieldToUi();
    }

    onProgress?.('Exportando PSD: prévia composta...');
    renderFrameToCanvas(
      canvas, layers, frame, width, height, options.bgColor, true, options.postProcess, undefined, undefined, false, cache
    );
    const composite = ctx.getImageData(0, 0, width, height);
    await yieldToUi();

    const fundoPixels = options.bgColor ? solidPixels(width, height, options.bgColor) : null;
    const { children, layerCount, skippedAdjustments } = assemblePsdChildren(
      layers, frame, rendered,
      fundoPixels ? { name: 'Fundo', imageData: fundoPixels } : null
    );

    onProgress?.('Gravando PSD...');
    await yieldToUi();
    const bytes = await writePsdBytes({
      width, height, children, composite, dpi: options.dpi
    });

    const res = await window.harmonyAPI.saveBinaryCopy(options.destination, bytes);
    if (!res.ok) return { canceled: false, error: res.error || 'Falha ao salvar o PSD.' };
    return {
      canceled: false, filePath: options.destination,
      byteLength: bytes.byteLength, layerCount, skippedAdjustments
    };
  } finally {
    cache.release();
    canvas.width = 0;
    canvas.height = 0;
    onProgress?.('');
  }
}
