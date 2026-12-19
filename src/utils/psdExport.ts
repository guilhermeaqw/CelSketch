import { DrawingLayer, PostProcessSettings } from '../types/harmony';
import { renderFrameToCanvas } from './canvasRenderer';
import { sanitizeExportName } from './exportName';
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
  projectName: string,
  onProgress: ((msg: string) => void) | undefined,
  options: PsdExportOptions
): Promise<PsdExportResult> {
  if (!window.harmonyAPI?.saveBinaryFile) {
    return { canceled: true, error: 'Exportação PSD indisponível nesta versão.' };
  }
  const targets = layers.filter(layer => layer.type === 'drawing' && !layer.adjustment);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { canceled: true, error: 'Não foi possível criar a superfície de exportação.' };

  try {
    const rendered = new Map<string, CroppedPixels | null>();
    for (let i = 0; i < targets.length; i++) {
      const target = targets[i];
      onProgress?.(`Exportando PSD: camada ${i + 1}/${targets.length} (${target.name})...`);
      renderFrameToCanvas(
        canvas, isolatedLayerStack(layers, target.id), frame, width, height, null, true, null
      );
      rendered.set(target.id, cropToAlpha(ctx.getImageData(0, 0, width, height)));
      await yieldToUi();
    }

    onProgress?.('Exportando PSD: prévia composta...');
    renderFrameToCanvas(
      canvas, layers, frame, width, height, options.bgColor, true, options.postProcess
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

    const safeName = sanitizeExportName(projectName);
    const pad = String(frame).padStart(4, '0');
    const res = await window.harmonyAPI.saveBinaryFile(
      `${safeName}_${pad}.psd`, 'Photoshop PSD', ['psd'], bytes
    );
    return { ...res, byteLength: bytes.byteLength, layerCount, skippedAdjustments };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
    onProgress?.('');
  }
}
