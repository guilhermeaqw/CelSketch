import type { DrawingLayer } from '../types/harmony';

// Keep the page fast path only when no drawing can appear beneath the paper.
export function orderedPaper(layers: DrawingLayer[]) {
  const index = layers.findIndex(layer => layer.background);
  if (index < 0) return undefined;
  for (let i = index + 1; i < layers.length; i++) {
    if (layers[i].type === 'drawing') return layers[index];
  }
}

let scratch: HTMLCanvasElement | undefined;

// Combine ink and white before applying layer opacity. Never modify cached ink.
export function onWhite(ink: HTMLCanvasElement) {
  const canvas = scratch ??= document.createElement('canvas');
  if (canvas.width !== ink.width) canvas.width = ink.width;
  if (canvas.height !== ink.height) canvas.height = ink.height;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(ink, 0, 0);
  return canvas;
}
