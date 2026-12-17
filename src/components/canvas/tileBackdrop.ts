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

export class TileBackdrop {
  private projection?: TileProjection;

  clear() {
    this.projection?.dispose();
    this.projection = undefined;
    return false;
  }

  // LiveComposition clears this owner before a view/size change. Keep two
  // band slots, output, full scratch and up to 2 MiB of background fragments
  // within the existing RGBA budget. The index has its own reference cap.
  paint(ctx: CanvasRenderingContext2D, ordered: DrawingLayer[], share: Share, budget: number) {
    const { width, height } = ctx.canvas;
    const pixels = width * height;
    if (!Engine || !pixels || pixels > 1920 * 1080 || pixels * 16 + 2 * 1024 ** 2 > budget ||
        ordered.length > 128 || share.layers.length !== ordered.length) return this.clear();

    const { layers, frame } = share;
    for (let i = 0; i < layers.length; i++) {
      const layer = layers[i];
      if (ordered[ordered.length - 1 - i] !== layer || !supportsLayer(layer) ||
          !layer.frames || typeof layer.visible !== 'boolean' || !Number.isFinite(layer.opacity) ||
          layer.opacity < 0 || layer.opacity > 1 || !share.ready(layer, frame)) return this.clear();
    }

    try {
      this.projection ??= new Engine(width, height, 128);
      const source = this.projection.update(layers.slice(1), frame);
      if (!source) return this.clear();
      // Never lend mutable projection pixels or append a layer into its output.
      ctx.drawImage(source, 0, 0);
      if (!source.getContext('2d')?.isContextLost()) return true;
    } catch (error) {
      console.warn('Tile backdrop failed, repainting native band', error);
    }
    ctx.clearRect(0, 0, width, height);
    return this.clear();
  }
}
