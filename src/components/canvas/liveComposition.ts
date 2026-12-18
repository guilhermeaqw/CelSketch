import { canReuseNativeBands, independent, longestBand } from './nativeBandRange.ts';
import { TileBackdrop } from './tileBackdrop.ts';
import { DistantBand } from './distantBand.ts';
import type { DrawingLayer } from '../../types/harmony';
type PaintRange = (ctx: CanvasRenderingContext2D, start: number, end: number) => void;
type Share = { layers: DrawingLayer[]; frame: number; ready: (layer: DrawingLayer, frame: number) => boolean };
type Band = { revision?: object; shareable?: boolean; context: CanvasRenderingContext2D; ready: boolean };

// Fixed documents can reuse static bands at native resolution across view changes.
// Infinite canvases use screen space. The destination owns the paper and clip.
export class LiveComposition {
  private tiles = new TileBackdrop();
  private distant?: DistantBand;
  constructor(options?: { experimentalDistantBand?: boolean }) {
    if (options?.experimentalDistantBand) this.distant = new DistantBand();
  }
  private bands: (Band | undefined)[] = [];
  private checkpointEnd = 0;
  private signature: unknown[] = [];
  private activeIndex = -1;
  private activeId?: string;
  private above = {from:0,length:0};
  private belowEnd=0;
  private belowStart=0;
  private previous:DrawingLayer[]=[];
  private shared?: Share;
  private ranges: { start:number; end:number; band:Band }[] = [];

  // Consumers borrow each native band synchronously. A new draw revokes all ranges.
  borrow(layers:DrawingLayer[], frame:number, first:DrawingLayer) {
    if (!this.shared || this.shared.layers !== layers || this.shared.frame !== frame) return;
    for (const range of this.ranges) {
      const {start,end,band} = range;
      if (!band.ready || !band.shareable || band.context.isContextLost?.()) continue;
      let from = start;
      while (from < end && this.previous[from].type === 'folder') from++;
      if (from < end && this.previous[from] === first) {
        return {revision:band.revision,canvas:band.context.canvas, ordered:this.previous, from, end};
      }
    }
  }

  clear() {
    this.tiles.clear();
    this.distant?.clear();
    this.shared = undefined;
    this.ranges.length = 0;
    for (const band of this.bands) {
      if (band) band.context.canvas.width = band.context.canvas.height = 0;
    }
    this.bands = [];
    this.signature = [];
    this.activeIndex = -1;
    this.previous=[];
  }

  draw(target: CanvasRenderingContext2D, layers: DrawingLayer[], activeId: string,
       live: boolean, eco: boolean, dependencies: unknown[], paint: PaintRange, isolatedStack = false, paper?: {width:number; height:number; share?: Share}) {
    const lastShare = this.shared;
    this.shared = undefined;
    this.ranges.length = 0;
    const sameOrder = this.previous === layers && this.activeId === activeId;
    const index = sameOrder ? this.activeIndex : layers.findIndex(l => l.id === activeId);
    // An isolated adjustment stack must blend at document resolution.
    // Allow one UHD band on either side of the active layer, never two in eco.
    const denseStack = isolatedStack && Math.max(index, layers.length - index - 1) >= 32 && target.canvas.width * target.canvas.height > 4194304;
    const budget = (eco ? (denseStack ? 32 : 16) : 64) * 1024 * 1024;
    const native = !!paper && paper.width * paper.height * 4 <= budget;
    const { width, height } = native ? paper : target.canvas;
    // Only ordinary source-over layers can be grouped independently of
    // the backdrop. Masks can reference the live layer from either side.
    if (layers.length < 3 || index < 0 || layers[index].type !== 'drawing' ||
        (!live && !this.signature.length)) {
      this.clear();
      paint(target, 0, layers.length);
      return;
    }
    const matrix = native ? undefined : target.getTransform();
    const signature = [isolatedStack, native, width, height, matrix?.a, matrix?.b, matrix?.c, matrix?.d, matrix?.e, matrix?.f,
      target.imageSmoothingEnabled,native ? "low" : target.imageSmoothingQuality,eco,!!layers[index].solo, ...dependencies];
    const previous = this.previous;
    // A selection change may cross a clip boundary. A clipping edit still invalidates the stack.
    const switching = previous === layers && index !== this.activeIndex;
    const sameView = (switching || !!previous[this.activeIndex]?.clippingMask === !!layers[index].clippingMask) &&
      signature.length===this.signature.length && signature.every((v,i)=>v===this.signature[i]);
    // CanvasStage keeps the immutable render order stable between pen samples.
    const repeat = sameView && sameOrder;
    if (!repeat || !paper?.share) this.distant?.clear();
    // The adjustment canvas starts transparent. Its whole lower prefix can be
    // replayed verbatim, including blends and global effects. A mask can read
    // from the live layer, and a clipped active layer still needs its base.
    let cachePrefix = !repeat && isolatedStack && !layers[index].clippingMask;
    for (let i = 0; cachePrefix && i < index; i++) {
      if (layers[i].maskLayerId === activeId) cachePrefix = false;
    }
    const below = repeat ? {from:this.belowStart,length:this.belowEnd-this.belowStart} : cachePrefix ? { from: 0, length: index } : longestBand(layers, native, 0, index, activeId);
    const above = repeat ? this.above : longestBand(layers, native, index + 1, layers.length, activeId);
    const belowEnd=below.from+below.length;
    // When a layer is added on top, append only the old active cel to the
    // existing band. Reuse requires identical lower layers and all ancestors.
    const canAppend=sameView && below.from===this.belowStart &&
      belowEnd===index && index===layers.length-1 && previous.length===index &&
      this.belowEnd===index-1 && !layers[index].solo && !layers[index].clippingMask &&
      previous.every((l,i)=>layers[i]===l);
    const unchanged=repeat || sameView && previous.length===layers.length &&
      this.activeId===activeId && previous[index]?.id===activeId && layers.every((l,i)=>i===index || l===previous[i]);
    if(!unchanged && !live){
      this.clear();
      paint(target,0,layers.length);
      return;
    }
    // A forward switch can extend an unchanged source-over band in paint order.
    // The old active layer was outside the band, so paint it now without its preview.
    // Never subtract pixels or prepend to an already composited upper band.
    const extendLower = sameView && !isolatedStack && previous === layers &&
      index > this.activeIndex && this.belowEnd === this.activeIndex &&
      below.from === this.belowStart && belowEnd === index &&
      (index === this.activeIndex + 1
        ? independent(layers[this.activeIndex]) && independent(layers[index])
        // For longer jumps require a complete native prefix and no cross-layer dependencies.
        : native && below.from === 0 && layers.every(independent));
    const lower = this.bands[0], upper = this.bands[1];
    const reuse = switching && native && !isolatedStack && sameView && lastShare &&
      paper.share?.layers === lastShare.layers && paper.share.frame === lastShare.frame &&
      canReuseNativeBands(layers);
    // Both runs start at the same base and longestBand ends only at complete group boundaries.
    const extendGroups = reuse && lower?.shareable && below.from === this.belowStart && belowEnd > this.belowEnd;
    const appendFrom = (canAppend || extendLower || extendGroups) && lower?.ready ? this.belowEnd : null;
    if (!unchanged) {
      // A change on one side of the active cel need not replay the other side.
      // Require both the old and the new stack to be independent, including
      // when a solo flag or a mask has just been removed.
      const split = sameView && this.activeId === activeId && previous.length === layers.length &&
        previous[index]?.id === activeId && previous.every(independent) && layers.every(independent);
      if (lower?.ready && (below.from !== this.belowStart || belowEnd !== this.belowEnd ||
          !(reuse && lower.shareable || split && sameRange(below.from, belowEnd)))) lower.ready = false;
      if (upper?.ready && (above.from !== this.above.from || above.length !== this.above.length ||
          !(reuse && upper.shareable || split && sameRange(above.from, above.from + above.length)))) upper.ready = false;
    }
    function sameRange(start: number, end: number) {
      for (let i = start; i < end; i++) if (layers[i] !== previous[i]) return false;
      return true;
    }
    this.signature=signature;
    this.activeIndex = index;
    this.activeId=activeId;
    this.previous=layers;
    this.above=above;
    this.belowStart=below.from;
    this.belowEnd=belowEnd;
    // Spend a bounded amount of VRAM, prioritizing the larger side at 4K.
    const slots = Math.floor(budget / (width * height * 4));
    // One checkpoint inside the existing band budget. A native, flat prefix
    // can be restored without replaying hundreds of layers when moving down.
    const checkpoint = native && slots >= 3 && !isolatedStack && below.from === 0 &&
      belowEnd === index && index >= 128 && (repeat || layers.every(independent))
      ? (repeat ? this.checkpointEnd : Math.floor((index-3)/8)*8) : 0;
    if (this.bands[2] && (!checkpoint || checkpoint !== this.checkpointEnd ||
        !sameView || (!repeat && !sameRange(0,checkpoint)))) {
      this.bands[2].context.canvas.width = 0;
      this.bands[2] = undefined;
    }
    this.checkpointEnd = checkpoint;
    // Only replace a complete native backdrop. The active cel owns all transient previews.
    if (native && width * height > 1920 * 1080) this.distant ??= new DistantBand();
    const topmost = index === layers.length - 1;
    const tileShare = native && !isolatedStack && !checkpoint && index >= 2 &&
      (topmost || width * height <= 1920 * 1080) &&
      below.from === 0 && belowEnd === index && appendFrom === null
      ? paper.share : undefined;
    if (!tileShare || !sameView) this.tiles.clear();
    if (tileShare && topmost && this.bands[1]) {
      this.bands[1].context.canvas.width = 0;
      this.bands[1] = undefined;
    }
    const larger = below.length >= above.length ? 0 : 1;
    if (slots === 1) {
      // Retire the other slot before growing the winner. When the active
      // layer crosses the midpoint, reuse the existing backing surface.
      const other = this.bands[1 - larger];
      if (other) {
        this.bands[1 - larger] = undefined;
        if (this.bands[larger]) {
          other.context.canvas.width = other.context.canvas.height = 0;
        } else {
          other.ready = false;
          this.bands[larger] = other;
        }
      }
    }
    let cursor = 0;
    const drawBand = (slot: number, start: number, end: number) => {
      if (end - start < 2 || slots < 1 || (slots === 1 && slot !== larger)) {
        const old = this.bands[slot];
        if (old) old.context.canvas.width = old.context.canvas.height = 0;
        this.bands[slot] = undefined;
        return;
      }
      if (cursor < start) paint(target, cursor, start);
      cursor = end;
      let band = this.bands[slot];
      if (!band) {
        const context = document.createElement('canvas').getContext('2d');
        if (!context) return paint(target, start, end);
        const entry = { context, ready: false };
        context.canvas.addEventListener('contextrestored', () => { entry.ready = false; });
        this.bands[slot] = band = entry;
      }
      const ctx = band.context;
      const canvas = ctx.canvas;
      if (ctx.isContextLost?.()) {
        band.ready = false;
        return paint(target, start, end);
      }
      if (!band.ready) {
        // Shrink first when rotating a portrait surface to landscape.
        if (canvas.height > height) canvas.height = height;
        if (canvas.width !== width) canvas.width = width;
        if (canvas.height !== height) canvas.height = height;
        ctx.resetTransform();
        let offset=slot===0 && appendFrom!==null ? appendFrom : start;
        const preserved = offset === start && this.tiles.ownsPixels(ctx);
        if(offset===start && !preserved)ctx.clearRect(0, 0, width, height);
        if(matrix)ctx.setTransform(matrix);
        ctx.imageSmoothingEnabled=target.imageSmoothingEnabled;
        // Native bands composite at 1:1. Only the final view scales the result.
        ctx.imageSmoothingQuality = native ? "low" : target.imageSmoothingQuality;
        // A jump crossing a checkpoint can snapshot the extended prefix for a reverse switch.
        if (slot===0 && checkpoint && offset<=checkpoint) {
          const cached = this.bands[2];
          const discardCheckpoint = () => {
            const old = this.bands[2];
            if (old) old.context.canvas.width = 0;
            this.bands[2] = undefined;
            band.ready = false;
          };
          if (offset===start && cached?.ready && !cached.context.isContextLost?.()) {
            ctx.drawImage(cached.context.canvas, 0, 0);
            if (cached.context.isContextLost?.() || ctx.isContextLost?.()) {
              discardCheckpoint();
              return paint(target, start, end);
            }
          } else {
            if (offset < checkpoint) paint(ctx, offset, checkpoint);
            if (ctx.isContextLost?.()) {
              discardCheckpoint();
              return paint(target, start, end);
            }
            const copy = document.createElement('canvas');
            copy.width = width;
            copy.height = height;
            const context = copy.getContext('2d');
            if (context && !context.isContextLost?.()) {
              context.drawImage(canvas, 0, 0);
              if (ctx.isContextLost?.() || context.isContextLost?.()) {
                copy.width = 0;
                discardCheckpoint();
                return paint(target, start, end);
              }
              const entry = { context, ready: true };
              copy.addEventListener('contextrestored', () => { entry.ready=false; });
              this.bands[2] = entry;
            }
          }
          offset = checkpoint;
        }
        const projected = slot === 0 && tileShare && offset === 0 &&
          this.tiles.paint(ctx, layers, tileShare, budget, end);
        if (!projected && offset < end) {
          if (preserved) {
            ctx.globalAlpha = 1;
            ctx.resetTransform();
            ctx.clearRect(0, 0, width, height);
          }
          paint(ctx, offset, end);
        }
        if (ctx.isContextLost?.()) return paint(target, start, end);
        band.shareable = !!paper?.share && (appendFrom === null || slot !== 0 || !!band.shareable);
        for(let j=start; band.shareable && j<end; j++){
          band.shareable = paper!.share!.ready(layers[j],paper!.share!.frame);
        }
        band.revision = {};
        band.ready = true;
      }
      target.save();
      if (native && paper?.share && band.shareable) this.ranges.push({start,end,band});
      if(!native)target.resetTransform();
      const spare = budget - (checkpoint ? 3 : Math.min(2, slots)) * width * height * 4;
      const reduced = this.distant && !this.tiles.ownsPixels(ctx) && native && repeat && !isolatedStack && paper.share && slot === 0 && start === 0 &&
        band.shareable && band.revision && this.distant.draw(target, canvas, band.revision, spare);
      if (!reduced) target.drawImage(canvas, 0, 0);
      target.restore();
    };
    drawBand(0, below.from, below.from + below.length);
    drawBand(1, above.from, above.from + above.length);
    if (cursor < layers.length) paint(target, cursor, layers.length);
    if (native && !isolatedStack) this.shared = paper?.share;
  }
}
