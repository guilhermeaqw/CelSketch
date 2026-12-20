import { shrinkIndex } from './shrinkIndex';
import { costlyReplay } from './replay';
import { needsNativeBlend, overlapsTranslucentTop } from './nativeBlend';
import type { DrawingLayer, Stroke } from '../types/harmony';
import { getEffectiveFrameStrokes } from '../utils/frameIndex';
import { renderStroke } from '../utils/strokePainter';
import { TileGrid } from './grid';
import { supportsLayer, strokeBounds } from './eligibility';

type Row = { layer: DrawingLayer; strokes: Stroke[]; bins: Map<number, Stroke[]>; references: number };

// Experimental. The caller owns the immutable document and must fall back on null.
// The returned canvas is borrowed until the next update. No UI overlays belong here.
export class TileProjection {
  private rows: Row[] = [];
  private grid: TileGrid;
  private output?: CanvasRenderingContext2D;
  private scratch?: CanvasRenderingContext2D;
  // Keep only recently used background tiles under the first layer.
  private bases = new Map<number, HTMLCanvasElement>();
  private clearBases() {
    for (const c of this.bases.values()) c.width = 0;
    this.bases.clear();
  }
  private expiry?: ReturnType<typeof setTimeout>;
  private releaseScratch() {
    clearTimeout(this.expiry);
    if (this.scratch) this.scratch.canvas.width = 0;
    this.scratch = undefined;
  }
  private beginBase(key: number, capacity: number) {
    const { width, height } = this.grid.rect(key);
    let tile: HTMLCanvasElement | undefined;
    if (this.bases.size >= capacity) {
      const oldest = this.bases.keys().next().value!;
      tile = this.bases.get(oldest)!;
      this.bases.delete(oldest);
    }
    if (!tile) {
      tile = document.createElement('canvas');
      tile.addEventListener('contextlost', this.invalidate);
    }
    if (tile.width !== width) tile.width = width;
    if (tile.height !== height) tile.height = height;
    const context = tile.getContext('2d');
    if (!context || context.isContextLost?.()) {
      tile.width = 0;
      return;
    }
    // Reused tiles may contain opaque pixels behind transparent source pixels.
    context.clearRect(0, 0, width, height);
    this.bases.set(key, tile);
    return context;
  }
  private invalid = false;

  diagnostics() {
    if (!this.output || this.invalid) return;
    let bytes = 0;
    for (const tile of this.bases.values()) bytes += tile.width * tile.height * 4;
    return { cached: this.bases.size, bytes, total: this.grid.count,
      size: this.grid.size, updated: this.stats.tiles, strokes: this.stats.strokes };
  }
  stats = { tiles: 0, strokes: 0, references: 0 };
  private invalidate = () => { this.invalid = true; };
  // Exclusive, exact-size RGBA target. First use and recovery reset pixels and state.
  constructor(private width: number, private height: number, size: number,
              private borrowed?: CanvasRenderingContext2D) {
    this.grid = new TileGrid(width, height, size);
  }
  private surface(span?: number) {
    const canvas = document.createElement('canvas');
    canvas.width = span ?? this.width;
    canvas.height = span ?? this.height;
    canvas.addEventListener('contextrestored', this.invalidate);
    // Match frameRenderer: forcing CPU readback changes 4K alpha rounding.
    return canvas.getContext('2d') ?? undefined;
  }

  dispose() {
    this.output?.canvas.removeEventListener('contextrestored', this.invalidate);
    if (this.output && !this.borrowed) this.output.canvas.width = 0;
    this.output = undefined;
    this.releaseScratch();
    this.clearBases();
    this.rows = [];
    this.invalid = false;
    return null;
  }
  private index(layer: DrawingLayer, frame: number, remaining: number, old?: Row): Row | null {
    if (!supportsLayer(layer)) return null;
    const strokes = getEffectiveFrameStrokes(layer, frame);
    const reduced = old && shrinkIndex(old, strokes, this.grid);
    if (reduced) return reduced.references <= remaining ? { layer, ...reduced } : null;
    // Immutable prefix: share unchanged bins, copy only on the first write.
    const prefix = old && old.strokes.length <= strokes.length &&
      old.strokes.every((s,i) => s === strokes[i]) ? old : undefined;
    let references = prefix?.references ?? 0;
    if (references > remaining) return null;
    if (prefix && strokes.length === prefix.strokes.length)
      return { layer, strokes, bins: prefix.bins, references };
    const bins = new Map<number, Stroke[]>(prefix?.bins);
    for (let i = prefix?.strokes.length ?? 0; i < strokes.length; i++) {
      const stroke = strokes[i];
      const bounds = strokeBounds(stroke);
      if (!bounds) return null;
      const keys = this.grid.keys(bounds);
      references += keys.length;
      if (references > remaining) return null;
      // A single stroke fills every affected bin. Later appends copy prefix bins before writing.
      if (strokes.length === 1) {
        for (const key of keys) bins.set(key, strokes);
        continue;
      }
      for (const key of keys) {
        let bin = bins.get(key);
        if (!bin) bins.set(key, bin = []);
        else if (bin === prefix?.bins.get(key)) bins.set(key, bin = bin.slice());
        bin.push(stroke);
      }
    }
    return { layer, strokes, bins, references };
  }

  update(layers: DrawingLayer[], frame: number): HTMLCanvasElement | null {
    if (this.invalid) this.dispose();
    if (this.width * this.height * 8 > 64 * 1024 ** 2 || this.grid.count > 16384) return this.dispose();
    this.stats = { tiles: 0, strokes: 0, references: 0 };
    const dirtyBase = new Set<number>();
    const dirty = new Set<number>();
    const next: Row[] = [];
    for (let i = 0; i < Math.max(layers.length, this.rows.length); i++) {
      const old = this.rows[i];
      const layer = layers[i];
      if (layer && old && old.layer === layer && old.strokes === getEffectiveFrameStrokes(layer, frame)) {
        next.push(old);
        this.stats.references += old.references;
        if (this.stats.references > 100000) return this.dispose();
        continue;
      }
      const row = layer && this.index(layer, frame, 100000 - this.stats.references, old);
      if (layer && !row) return this.dispose();
      if (row) {
        this.stats.references += row.references;
        next.push(row);
      }
      // Equal subsequences in a tile survive appends, undo and edits elsewhere.
      const sameStyle = old && row && old.layer.opacity === layer.opacity && old.layer.visible === layer.visible;
      if (old) for (const key of old.bins.keys()) if (!row?.bins.has(key)) { dirty.add(key); if (i) dirtyBase.add(key); }
      if (row) for (const [key, bin] of row.bins) {
        const previous = old?.bins.get(key);
        if (sameStyle && bin === previous) continue;
        if (!sameStyle || previous?.length !== bin.length || !bin.every((s,j) => previous[j] === s)) { dirty.add(key); if (i) dirtyBase.add(key); }
      }
    }
    const dst = this.output ?? this.borrowed ?? this.surface();
    if (!dst || dst.isContextLost?.() || this.scratch?.isContextLost?.()) return this.dispose();
    if (dst.canvas.width !== this.width || dst.canvas.height !== this.height) return this.dispose();
    if (!this.output && this.borrowed) {
      dst.canvas.addEventListener('contextrestored', this.invalidate);
      dst.reset();
    }
    this.output = dst;
    if (next.length === this.rows.length && next.every((row, i) => row === this.rows[i])) return dst.canvas;
    this.invalid = true;
    const prior = this.rows[0]?.strokes ?? [];
    const current = next[0]?.strokes ?? [];
    const foreground = next[0]?.layer.visible && next[0].layer.opacity !== 0 && next[0].bins.size > 0;
    if (next.length <= 1) this.clearBases();
    let tmp = this.scratch;
    const remainingBytes = 64 * 1024 ** 2 - this.width * this.height * 8;
    const cacheBytes = Math.min(2 * 1024 ** 2, remainingBytes);
    const capacity = Math.min(64, Math.floor(cacheBytes / (4 * this.grid.size ** 2)));
    const pad = 16;
    const dense = next.some(({layer, strokes}) => layer.visible && layer.opacity > 0 && strokes.length >= 128);
    const translucent = overlapsTranslucentTop(next) || needsNativeBlend(next, this.grid.count);
    const wide = dirty.size > this.grid.count/4;
    const tiled = !this.borrowed && this.width*this.height > 3_000_000 && this.grid.size <= 256;
    const longReplay = wide && !dense && !translucent && costlyReplay(next, dirty, tiled,
      key => dirtyBase.has(key) || (!this.bases.has(key) && !!this.rows[0]?.bins.has(key)));
    const compact = tiled && !longReplay && !translucent && !dense;
    const span = compact ? this.grid.size + 2*pad : undefined;
    if (tmp && (tmp.canvas.width !== (span ?? this.width) || tmp.canvas.height !== (span ?? this.height))) {
      this.releaseScratch();
      tmp=undefined;
    }
    if (!compact && this.width*this.height > 3_000_000) {
      clearTimeout(this.expiry);
      this.expiry = setTimeout(() => this.releaseScratch(), 1500);
    }
    // Replay broad edits and overlapping alpha in native layer order.
    const broad = wide &&
      (longReplay || dense || next.some(row=>row.strokes.some(stroke=>stroke.pressureMapping)));
    if (!compact && (broad || (translucent && dirty.size))) {
      this.clearBases();
      tmp ??= this.scratch=this.surface();
      if(!tmp) return this.dispose();
      tmp.resetTransform();
      dst.clearRect(0,0,this.width,this.height);
      for(let i=next.length-1;i>=0;i--){
        const {layer,strokes}=next[i];
        // Each contributing layer clears scratch before painting. Without
        // a foreground we release scratch below, so no final clear is needed.
        if(!layer.visible || !layer.opacity || strokes.length === 0)continue;
        tmp.clearRect(0,0,this.width,this.height);
        for(const stroke of strokes)renderStroke(tmp,stroke);
        this.stats.strokes+=strokes.length;
        dst.globalAlpha=layer.opacity;
        dst.drawImage(tmp.canvas,0,0);
      }
      dst.globalAlpha=1;
      if(!foreground)this.releaseScratch();
      if(dst.isContextLost?.()||tmp.isContextLost?.())return this.dispose();
      this.rows=next;
      this.invalid=false;
      this.stats.tiles=this.grid.count;
      return dst.canvas;
    }
    let replay = false;
    for (const key of dirty) {
      if (dirtyBase.has(key)) {
        const stale = this.bases.get(key);
        if (stale) stale.width=0;
        this.bases.delete(key);
      }
      const { x, y, width: w, height: h } = this.grid.rect(key);
      const bare = !dirtyBase.has(key) && !this.rows[0]?.bins.has(key);
      if (!bare) dst.clearRect(x,y,w,h);
      const cached = this.bases.get(key);
      if (cached && !bare) dst.drawImage(cached,x,y);
      // Cache fragments directly to avoid pinning the entire output backing store.
      const cacheable = capacity > 0 && foreground && next[0].bins.has(key);
      // Once restored, an uncovered background already lives in the output.
      if (cached && !cacheable) {
        cached.width = 0;
        this.bases.delete(key);
      }
      let base: CanvasRenderingContext2D | undefined;
      for (let i = cached || bare ? 0 : next.length - 1; i > 0; i--) {
        const { layer, bins } = next[i];
        const strokes = bins.get(key);
        if (!strokes || !layer.visible || !layer.opacity) continue;
        tmp ??= this.scratch = this.surface(span);
        if (!tmp || tmp.isContextLost?.()) return this.dispose();
        replay = true;
        if (compact) tmp.setTransform(1,0,0,1,pad-x,pad-y);
        tmp.clearRect(x,y,w,h);
        for (const stroke of strokes) renderStroke(tmp, stroke);
        this.stats.strokes += strokes.length;
        const sx = compact ? pad : x;
        const sy = compact ? pad : y;
        dst.globalAlpha = layer.opacity;
        dst.drawImage(tmp.canvas,sx,sy,w,h,x,y,w,h);
        dst.globalAlpha=1;
        if (cacheable) {
          base ??= this.beginBase(key, capacity);
          if (!base) return this.dispose();
          base.globalAlpha = layer.opacity;
          base.drawImage(tmp.canvas,sx,sy,w,h,0,0,w,h);
          base.globalAlpha = 1;
        }
      }
      const top = compact && foreground && next[0].bins.get(key);
      if (top) {
        tmp ??= this.scratch = this.surface(span);
        if (!tmp || tmp.isContextLost?.()) return this.dispose();
        tmp.setTransform(1,0,0,1,pad-x,pad-y);
        tmp.clearRect(x,y,w,h);
        for (const stroke of top) renderStroke(tmp,stroke);
        this.stats.strokes += top.length;
        dst.globalAlpha=next[0].layer.opacity;
        dst.drawImage(tmp.canvas,pad,pad,w,h,x,y,w,h);
        dst.globalAlpha=1;
      }
    }
    if (foreground && !compact) {
      const append = tmp && !replay && prior.length <= current.length && prior.every((s,i)=>s===current[i]);
      tmp ??= this.scratch = this.surface();
      if (!tmp || tmp.isContextLost?.()) return this.dispose();
      if (!append) tmp.clearRect(0,0,this.width,this.height);
      for (let i=append ? prior.length : 0;i<current.length;i++) {
        renderStroke(tmp,current[i]);
        this.stats.strokes++;
      }
      dst.globalAlpha=next[0].layer.opacity;
      for (const key of dirty) {
        if (!next[0].bins.has(key)) continue;
        const {x,y,width:w,height:h}=this.grid.rect(key);
        dst.drawImage(tmp.canvas,x,y,w,h,x,y,w,h);
      }
    }
    dst.globalAlpha = 1;
    if (dst.isContextLost?.() || tmp?.isContextLost?.()) return this.dispose();
    if (!foreground) { this.releaseScratch(); this.clearBases(); }
    this.stats.tiles = dirty.size;
    this.rows = next;
    this.invalid = false;
    return dst.canvas;
  }
}
