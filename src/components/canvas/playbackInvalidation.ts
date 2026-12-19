import type { DrawingLayer } from '../../types/harmony';

/**
 * Quais frames de playback uma edição invalida.
 *
 * O documento é imutável: editar um cel troca só o array daquele cel na
 * camada editada. Comparando as camadas antigas com as novas por identidade,
 * dá para invalidar só os frames que exibiam o cel alterado (incluindo o
 * hold/exposição dele), em vez de jogar o cache inteiro fora a cada edição.
 * Qualquer mudança que pode afetar a composição inteira (ordem, visibilidade,
 * opacidade, efeitos, keyframes, câmera, máscara...) devolve 'all'.
 */
export interface FrameRange {
  from: number;
  /** Exclusivo; Infinity quando o cel segura até o fim (hold sem próximo cel). */
  to: number;
}

// Campos que não mudam pixel composto: edição neles não invalida frame algum.
const NON_PIXEL_FIELDS = new Set([
  'frames', 'celDurations', 'frameTags',
  'name', 'tagColor', 'nodeX', 'nodeY', 'collapsed', 'locked'
]);

function layerRanges(oldLayer: DrawingLayer, newLayer: DrawingLayer): FrameRange[] | 'all' {
  const keys = new Set([...Object.keys(oldLayer), ...Object.keys(newLayer)]);
  for (const key of keys) {
    if (NON_PIXEL_FIELDS.has(key)) continue;
    if (oldLayer[key as keyof DrawingLayer] !== newLayer[key as keyof DrawingLayer]) return 'all';
  }
  const starts = [...new Set([
    ...Object.keys(oldLayer.frames),
    ...Object.keys(newLayer.frames)
  ].map(Number).filter(f => Number.isInteger(f) && f > 0))].sort((a, b) => a - b);
  const ranges: FrameRange[] = [];
  for (let i = 0; i < starts.length; i++) {
    const frame = starts[i];
    const next = starts[i + 1] ?? Infinity;
    const celChanged = oldLayer.frames[frame] !== newLayer.frames[frame];
    const oldDuration = oldLayer.celDurations?.[frame] ?? 1;
    const newDuration = newLayer.celDurations?.[frame] ?? 1;
    const durationChanged = !newLayer.holdFrames && oldDuration !== newDuration;
    if (!celChanged && !durationChanged) continue;
    // Sem hold, o cel só aparece durante a própria exposição; com hold,
    // aparece até o próximo cel começar.
    const exposure = newLayer.holdFrames
      ? next
      : Math.min(next, frame + Math.max(oldDuration, newDuration, 1));
    ranges.push({ from: frame, to: exposure });
  }
  return ranges;
}

export function playbackInvalidation(
  oldLayers: DrawingLayer[],
  newLayers: DrawingLayer[]
): FrameRange[] | 'all' {
  if (oldLayers === newLayers) return [];
  if (oldLayers.length !== newLayers.length) return 'all';
  const ranges: FrameRange[] = [];
  for (let i = 0; i < oldLayers.length; i++) {
    const oldLayer = oldLayers[i];
    const newLayer = newLayers[i];
    if (oldLayer === newLayer) continue;
    if (oldLayer.id !== newLayer.id) return 'all';
    const layer = layerRanges(oldLayer, newLayer);
    if (layer === 'all') return 'all';
    ranges.push(...layer);
  }
  ranges.sort((a, b) => a.from - b.from);
  const merged: FrameRange[] = [];
  for (const range of ranges) {
    const last = merged[merged.length - 1];
    if (last && range.from <= last.to) last.to = Math.max(last.to, range.to);
    else merged.push({ ...range });
  }
  return merged;
}

export function frameInvalidated(ranges: FrameRange[], frame: number) {
  return ranges.some(range => frame >= range.from && frame < range.to);
}
