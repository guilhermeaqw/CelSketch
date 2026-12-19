import type { DrawingLayer } from '../../types/harmony';
import { supportsLayer } from '../../tiles/eligibility.ts';
import type { TileProjection } from '../../tiles/projection';

type Share = {
  layers: DrawingLayer[];
  frame: number;
  ready: (layer: DrawingLayer, frame: number) => boolean;
};

// Loading the painter must never stall the synchronous stage. Until loaded,
// build the ordinary band and keep it until its next natural invalidation.
let Engine: typeof TileProjection | undefined;
if (typeof window !== 'undefined') {
  void import('../../tiles/projection').then(module => { Engine = module.TileProjection; })
    .catch(error => console.warn('Tile projection unavailable', error));
}

let active: WeakRef<TileProjection> | undefined;

export function readBackdropTiles() {
  return active?.deref()?.diagnostics();
}

export class TileBackdrop {
  private projection?: TileProjection;

  private borrowed?: CanvasRenderingContext2D;

  ownsPixels(ctx: CanvasRenderingContext2D) {
    return this.borrowed === ctx;
  }

  /** Bytes dos tiles retidos (a saída emprestada é a própria banda, já contada nela). */
  bytes() {
    return this.projection?.diagnostics()?.bytes ?? 0;
  }

  clear() {
    this.borrowed = undefined;
    this.projection?.dispose();
    this.projection = undefined;
    return false;
  }

  // At 4K the band itself is the projection output. There is no upper
  // band, so the second surface fits in the same 64 MiB as the two bands.
  paint(ctx: CanvasRenderingContext2D, ordered: DrawingLayer[], share: Share, budget: number, end = ordered.length - 1) {
    const { width, height } = ctx.canvas;
    const pixels = width * height;
    const large = pixels > 1920 * 1080;
    const fits = large
      ? budget >= 64 * 1024 ** 2 && pixels <= 3840 * 2160
      : pixels * 16 + 2 * 1024 ** 2 <= budget;
    if (!Engine || !pixels || !fits || !Number.isInteger(end) || end < 2 || end >= ordered.length ||
        (large && end !== ordered.length - 1) ||
        ordered.length > (large ? 512 : 128) || share.layers.length !== ordered.length) return this.clear();

    const { layers, frame } = share;
    // UI order runs top to bottom. Validate stack dependencies everywhere,
    // but only the lower band consumes frame pixels.
    const first = layers.length - end;
    for (let i = 0; i < layers.length; i++) {
      const layer = layers[i];
      if (ordered[ordered.length - 1 - i] !== layer || !supportsLayer(layer) ||
          !layer.frames || typeof layer.visible !== 'boolean' || !Number.isFinite(layer.opacity) ||
          layer.opacity < 0 || layer.opacity > 1 || (i >= first && !share.ready(layer, frame))) return this.clear();
    }

    try {
      const output = large ? ctx : undefined;
      if (this.borrowed !== output) this.clear();
      this.borrowed = output;
      this.projection ??= new Engine(width, height, large ? 256 : 128, output);
      const source = this.projection.update(layers.slice(first), frame);
      if (!source) return this.clear();
      if (active?.deref() !== this.projection) active = new WeakRef(this.projection);
      // Never lend mutable projection pixels or append a layer into its output.
      if (source !== ctx.canvas) ctx.drawImage(source, 0, 0);
      if (!source.getContext('2d')?.isContextLost()) return true;
    } catch (error) {
      console.warn('Tile backdrop failed, repainting native band', error);
    }
    ctx.clearRect(0, 0, width, height);
    return this.clear();
  }
}
