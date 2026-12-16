import type { DrawingLayer } from '../../types/harmony';

type PaintRange = (ctx: CanvasRenderingContext2D, start: number, end: number) => void;
type Band = { context: CanvasRenderingContext2D; ready: boolean };

// Fixed documents can reuse static bands at native resolution across view changes.
// Infinite canvases use screen space. The destination owns the paper and clip.
export class LiveComposition {
  private bands: (Band | undefined)[] = [];
  private signature: unknown[] = [];
  private activeId?: string;
  private above = {from:0,length:0};
  private belowEnd=0;
  private belowStart=0;
  private previous:DrawingLayer[]=[];

  clear() {
    for (const band of this.bands) {
      if (band) band.context.canvas.width = band.context.canvas.height = 0;
    }
    this.bands = [];
    this.signature = [];
    this.previous=[];
  }

  draw(target: CanvasRenderingContext2D, layers: DrawingLayer[], activeId: string,
       live: boolean, eco: boolean, dependencies: unknown[], paint: PaintRange, isolatedStack = false, paper?: {width:number; height:number}) {
    const index = layers.findIndex(l => l.id === activeId);
    const budget = (eco ? 16 : 64) * 1024 * 1024;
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
    // A complete source-over clip group is independent of the backdrop.
    // Never cache half a group, including when editing one of its children.
    function longest(start: number, end: number) {
      let from = start, length = 0, run = 0;
      for (let i = start; i < end;) {
        const base = layers[i];
        let next=i+1;
        while(next<end && layers[next].clippingMask)next++;
        let safe=!base.clippingMask && !layers[next]?.clippingMask &&
          (!base.blendMode || base.blendMode==='source-over');
        for(let k=i;safe && k<next;k++){
          const layer=layers[k];
          if(layer.adjustment || layer.maskLayerId)safe=false;
          // Screen-space filters and animated transforms must keep their own sampling.
          if(native && (layer.effects?.blur || layer.effects?.dropShadow || layer.effects?.glow ||
            (layer.keyframes && Object.keys(layer.keyframes).length)))safe=false;
        }
        run=safe?run+next-i:0;
        if(run>length){length=run;from=next-run}
        i=next;
      }
      return { from, length };
    }
    const signature = [isolatedStack, native, width, height, matrix?.a, matrix?.b, matrix?.c, matrix?.d, matrix?.e, matrix?.f,
      target.imageSmoothingEnabled,native ? "high" : target.imageSmoothingQuality,eco,!!layers[index].solo,
      !!layers[index].clippingMask,...dependencies];
    const sameView=signature.length===this.signature.length && signature.every((v,i)=>v===this.signature[i]);
    // CanvasStage keeps the immutable render order stable between pen samples.
    const repeat = sameView && this.previous === layers && this.activeId === activeId;
    // The adjustment canvas starts transparent. Its whole lower prefix can be
    // replayed verbatim, including blends and global effects. A mask can read
    // from the live layer, and a clipped active layer still needs its base.
    const cachePrefix = !repeat && isolatedStack && !layers[index].clippingMask &&
      layers.slice(0, index).every(layer => !layer.maskLayerId);
    const below = repeat ? {from:this.belowStart,length:this.belowEnd-this.belowStart} : cachePrefix ? { from: 0, length: index } : longest(0, index);
    const above = repeat ? this.above : longest(index + 1, layers.length);
    const belowEnd=below.from+below.length;
    // When a layer is added on top, append only the old active cel to the
    // existing band. Reuse requires identical lower layers and all ancestors.
    const previous=this.previous;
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
    const appendFrom=canAppend && this.bands[0]?.ready ? this.belowEnd : null;
    if(!unchanged)for(const band of this.bands)if(band)band.ready=false;
    this.signature=signature;
    this.activeId=activeId;
    this.previous=layers;
    this.above=above;
    this.belowStart=below.from;
    this.belowEnd=belowEnd;
    // Spend a bounded amount of VRAM, prioritizing the larger side at 4K.
    const slots = Math.floor(budget / (width * height * 4));
    const larger = below.length >= above.length ? 0 : 1;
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
        if (canvas.width !== width) canvas.width = width;
        if (canvas.height !== height) canvas.height = height;
        ctx.resetTransform();
        const offset=slot===0 && appendFrom!==null ? appendFrom : start;
        if(offset===start)ctx.clearRect(0, 0, width, height);
        if(matrix)ctx.setTransform(matrix);
        ctx.imageSmoothingEnabled=target.imageSmoothingEnabled;
        ctx.imageSmoothingQuality = native ? "high" : target.imageSmoothingQuality;
        if(offset<end)paint(ctx, offset, end);
        band.ready = true;
      }
      target.save();
      if(!native)target.resetTransform();
      target.drawImage(canvas, 0, 0);
      target.restore();
    };
    drawBand(0, below.from, below.from + below.length);
    drawBand(1, above.from, above.from + above.length);
    if (cursor < layers.length) paint(target, cursor, layers.length);
  }
}
