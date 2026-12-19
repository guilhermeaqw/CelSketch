type Projection = {
  revision: object;
  scale: number;
  smoothing: boolean;
  quality: ImageSmoothingQuality;
  ctx?: CanvasRenderingContext2D;
};

// Filtered reductions round differently on GPU even with opaque source pixels.
// Keep native filtering and never force synchronous alpha readback.
export class DistantBand {
  private entry?: Projection;

  clear() {
    if (this.entry?.ctx) this.entry.ctx.canvas.width = 0;
    this.entry = undefined;
  }

  bytes() {
    const canvas = this.entry?.ctx?.canvas;
    return canvas ? canvas.width * canvas.height * 4 : 0;
  }

  // Caller saves/restores the destination, including its existing clip.
  // A revision identifies immutable native pixels and dimensions.
  draw(target: CanvasRenderingContext2D, source: HTMLCanvasElement, revision: object, spareBytes: number) {
    const {a,b,c,d,e,f} = target.getTransform();
    const width = source.width * a, height = source.height * d;
    const smoothing = target.imageSmoothingEnabled;
    const quality = target.imageSmoothingQuality;
    const bytes = width * height * 4;
    if (b !== 0 || c !== 0 || a !== d ||
        // Exact binary reductions keep nearest-neighbor samples aligned under integer pans.
        ![1/2, 1/4, 1/8, 1/16, 1/32].includes(a) ||
        ![width,height,e,f].every(Number.isSafeInteger) || width < 1 || height < 1 ||
        bytes > 1024 * 1024 || !Number.isFinite(spareBytes) || bytes > spareBytes || smoothing ||
        target.globalAlpha !== 1 || target.globalCompositeOperation !== 'source-over' ||
        target.filter !== 'none' || target.shadowBlur || target.shadowOffsetX || target.shadowOffsetY ||
        target.getContextAttributes().colorSpace !== 'srgb' || target.isContextLost()) {
      this.clear();
      return false;
    }
    let entry = this.entry;
    if (!entry || entry.revision !== revision || entry.scale !== a ||
        entry.smoothing !== smoothing || entry.quality !== quality ||
        entry.ctx?.isContextLost()) {
      this.clear();
      const canvas = document.createElement('canvas');
      canvas.width = 0;
      canvas.height = height;
      canvas.width = width;
      const ctx = canvas.getContext('2d');
      if (!ctx || ctx.isContextLost()) {
        canvas.width = 0;
        return false;
      }
      ctx.imageSmoothingEnabled = smoothing;
      ctx.imageSmoothingQuality = quality;
      ctx.setTransform(a,0,0,d,0,0);
      ctx.drawImage(source,0,0);
      if (ctx.isContextLost()) {
        canvas.width = 0;
        return false;
      }
      entry = this.entry = {revision, scale:a, smoothing, quality};

      entry.ctx = ctx;
      canvas.addEventListener('contextrestored', () => {
        if (this.entry?.ctx === ctx) this.clear();
      });
    }
    if (!entry.ctx) return false;
    target.resetTransform();
    target.imageSmoothingEnabled = false;
    target.drawImage(entry.ctx.canvas,e,f);
    return true;
  }
}
