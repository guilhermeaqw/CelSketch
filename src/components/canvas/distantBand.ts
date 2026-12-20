type Projection = {
  revision: object;
  scale: number;
  smoothing: boolean;
  quality: ImageSmoothingQuality;
  ctx: CanvasRenderingContext2D;
};

// Filtered reductions round differently on GPU even with opaque source pixels.
// Keep native filtering and never force synchronous alpha readback.
export class DistantBand {
  private levels: Projection[] = [];

  private release(entry: Projection) {
    const index = this.levels.indexOf(entry);
    if (index < 0) return;
    this.levels.splice(index,1);
    entry.ctx.canvas.width = 0;
  }

  clear() {
    while (this.levels.length) this.release(this.levels[0]);
  }

  bytes() {
    let bytes = 0;
    for (const {ctx:{canvas}} of this.levels) bytes += canvas.width * canvas.height * 4;
    return bytes;
  }

  // Caller saves/restores the destination, including its existing clip.
  // A revision identifies immutable native pixels and dimensions.
  draw(target: CanvasRenderingContext2D, source: HTMLCanvasElement, revision: object, spareBytes: number) {
    const {a,b,c,d,e,f} = target.getTransform();
    const width = source.width * a, height = source.height * d;
    const smoothing = target.imageSmoothingEnabled;
    const quality = target.imageSmoothingQuality;
    const bytes = width * height * 4;
    const budget = Number.isFinite(spareBytes) ? Math.min(1024 * 1024, spareBytes) : 0;
    if (this.levels[0]?.revision !== revision) this.clear();
    while (this.levels.length && this.bytes() > budget) this.release(this.levels[0]);
    if (b !== 0 || c !== 0 || a !== d ||
        // Exact binary reductions keep nearest-neighbor samples aligned under integer pans.
        ![1/2, 1/4, 1/8, 1/16, 1/32].includes(a) ||
        ![width,height,e,f].every(Number.isSafeInteger) || width < 1 || height < 1 ||
        bytes > budget || smoothing ||
        target.globalAlpha !== 1 || target.globalCompositeOperation !== 'source-over' ||
        target.filter !== 'none' || target.shadowBlur || target.shadowOffsetX || target.shadowOffsetY ||
        target.getContextAttributes().colorSpace !== 'srgb' || target.isContextLost()) {
      // A fractional pan can return to aligned pixels on the next frame.
      if (smoothing || target.isContextLost() || a >= 1) this.clear();
      return false;
    }
    let entry = this.levels.find(level => level.scale === a);
    if (entry && (entry.ctx.isContextLost() || entry.quality !== quality)) {
      this.release(entry);
      entry = undefined;
    }
    if (entry) {
      this.levels.splice(this.levels.indexOf(entry),1);
    } else {
      // Evict before allocating. Both levels together share the old single-level cap.
      while (this.levels.length >= 2 || this.bytes() + bytes > budget) this.release(this.levels[0]);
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
      const created = { revision, scale:a, smoothing, quality, ctx };
      canvas.addEventListener('contextrestored', () => this.release(created));
      entry = created;
    }
    this.levels.push(entry);
    target.resetTransform();
    target.imageSmoothingEnabled = false;
    target.drawImage(entry.ctx.canvas,e,f);
    return true;
  }
}
