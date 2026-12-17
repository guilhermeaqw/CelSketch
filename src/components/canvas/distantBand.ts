type Projection = {
  revision: object;
  ctx: CanvasRenderingContext2D;
  quality: ImageSmoothingQuality;
};

// Experimental. A transparent intermediate can change premultiplied rounding.
// Own one RGBA8 surface per composition, up to 1 MiB within the band budget.
export class DistantBand {
  private entry?: Projection;

  clear() {
    if (this.entry) this.entry.ctx.canvas.width = 0;
    this.entry = undefined;
  }

  // Caller saves/restores the destination, including its existing clip.
  draw(target: CanvasRenderingContext2D, source: HTMLCanvasElement, revision: object, spareBytes: number) {
    const {a,b,c,d,e,f} = target.getTransform();
    const width = source.width * a, height = source.height * d;
    // Limit sampling to the two exact scales covered by pixel comparisons.
    if (target.imageSmoothingEnabled || b !== 0 || c !== 0 || a !== d ||
        (a !== 0.25 && a !== 0.125) ||
        ![width,height,e,f].every(Number.isSafeInteger) || width < 1 || height < 1 ||
        width * height * 4 > Math.min(spareBytes, 1024 * 1024) ||
        target.globalAlpha !== 1 || target.globalCompositeOperation !== 'source-over' ||
        target.filter !== 'none' || target.shadowBlur || target.shadowOffsetX || target.shadowOffsetY ||
        target.getContextAttributes().colorSpace !== 'srgb' || target.isContextLost()) {
      this.clear();
      return false;
    }
    const quality = target.imageSmoothingQuality;
    const old = this.entry;
    if (!old || old.revision !== revision || old.ctx.canvas.width !== width ||
        old.ctx.canvas.height !== height ||
        old.quality !== quality || old.ctx.isContextLost()) {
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
      ctx.imageSmoothingEnabled = false;
      ctx.imageSmoothingQuality = quality;
      ctx.setTransform(a,0,0,d,0,0);
      ctx.drawImage(source,0,0);
      if (ctx.isContextLost()) {
        canvas.width = 0;
        return false;
      }
      this.entry = {revision, ctx, quality};
      canvas.addEventListener('contextrestored', () => {
        if (this.entry?.ctx === ctx) this.clear();
      });
    }
    target.resetTransform();
    target.drawImage(this.entry!.ctx.canvas,e,f);
    return true;
  }
}
