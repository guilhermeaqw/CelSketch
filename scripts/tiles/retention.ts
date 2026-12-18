import { TileProjection } from '../../src/tiles/projection';
import { presentProjection } from '../../src/tiles/presentation';
import { renderFrameToCanvas } from '../../src/utils/frameRenderer';
import { fixture } from './fixture';
import { canvas } from './reference';

// Inspect ownership without extending the production API or relying on GC.
export function verifyRetention(size: number) {
  const w = 1920, h = 1080;
  const engine = new TileProjection(w, h, size);
  const oracle = canvas(w,h);
  const nav = canvas(120,68);
  const [upper, lower] = fixture(w,h,2);
  const ink = upper.frames[1][0];
  const back = {...lower, frames:{1:[{...ink, id:'back', color:'#0000ff'}]}};
  const extra = {...ink, id:'extra', points:ink.points.map(p=>({...p,x:p.x < w/2 ? p.x+w/2 : p.x-w/2}))};
  const appended = {...upper, frames:{1:[ink,extra]}};
  const transparent = {...appended, opacity:0};
  const bytes = (c:HTMLCanvasElement) => 4*c.width*c.height;
  const read = (c:HTMLCanvasElement) => c.getContext('2d')!.getImageData(0,0,w,h).data;
  try {
    const first = engine.update([upper,back],1);
    if (!first) throw Error('Initial projection refused');
    const old = engine['rows'][0].bins;
    const surfaces = [engine['scratch']!.canvas,...engine['bases'].values()];
    const before = surfaces.reduce((n,c)=>n+bytes(c),0);
    for (const top of [appended,transparent,appended,upper]) {
      const layers = [top,back];
      const output = engine.update(layers,1);
      if (output !== first) throw Error('Output replaced');
      renderFrameToCanvas(oracle,layers,1,w,h,null,false);
      const expected = read(oracle);
      if (read(output).some((v,i)=>v!==expected[i])) throw Error('Retention RGBA mismatch');
      if (top === appended && size <= 256) {
        for (const [key,bin] of old) {
          if (engine['rows'][0].bins.get(key)!==bin) throw Error('Untouched bin rebuilt');
        }
      }
      if (top === transparent && (surfaces.some(bytes) || engine['scratch'] || engine['bases'].size))
        throw Error('Transparent foreground retained scratch or cache');
    }
    const stack = [{...upper,opacity:.24},{...back,opacity:.3},{...upper,id:'ground'}];
    const blended = engine.update(stack,1);
    renderFrameToCanvas(oracle,stack,1,w,h,null,false);
    const reference = read(oracle);
    if (!blended || read(blended).some((v,i)=>v!==reference[i])) throw Error('Stacked alpha mismatch');
    if (engine.stats.tiles !== Math.ceil(w/size)*Math.ceil(h/size)) throw Error('Expected native composition');
    engine.update(stack,1);
    if (engine.stats.tiles) throw Error('Repeated alpha stack repainted');
    const ctx = nav.getContext('2d')!;
    ctx.globalAlpha = .25;
    ctx.translate(4,5);
    for (const [paper,alpha] of [['#abc',255],['#ff000080',128],[null,0]] as const) {
      presentProjection(first,nav,paper);
      if (ctx.getImageData(0,0,1,1).data[3]!==alpha || ctx.globalAlpha!==.25 || ctx.getTransform().e!==4)
        throw Error('Navigator paper or state mismatch');
    }
    return {releasedBytes:before, manyLayers:verifyManyLayers(), fourK: size <= 256 ? verify4K(size) : undefined};
  } finally {
    engine.dispose();
    oracle.width = nav.width = 0;
  }
}

function verifyManyLayers() {
  const w = 512, h = 256;
  const engine = new TileProjection(w,h,128);
  const oracle = canvas(w,h);
  const layers = fixture(w,h,500);
  const original = layers[0].frames[1];
  Object.freeze(original);
  const extra = {...original[0], id:'overprint', color:'#ff8800'};
  const edited = [{...layers[0], frames:{1:[...original,extra]}}, ...layers.slice(1)];
  const read = (c: HTMLCanvasElement) => c.getContext('2d')!.getImageData(0,0,w,h).data;
  try {
    let extraArrays = 0;
    for (const stack of [layers,edited,layers]) {
      const output = engine.update(stack,1);
      if (!output) throw Error('500-layer projection refused');
      renderFrameToCanvas(oracle,stack,1,w,h,null,false);
      const expected = read(oracle);
      if (read(output).some((v,i)=>v!==expected[i])) throw Error('500-layer RGBA mismatch');
      if (stack === edited) continue;
      const owned = new Set<typeof original>();
      for (const row of engine['rows']) {
        for (const bin of row.bins.values()) if (bin !== row.strokes) owned.add(bin);
      }
      extraArrays = owned.size;
      if (engine.stats.references < layers.length || extraArrays)
        throw Error(`500 layers: ${extraArrays} extra arrays for ${engine.stats.references} references`);
    }
    return {references:engine.stats.references, extraArrays};
  } finally {
    engine.dispose();
    oracle.width = 0;
  }
}

function verify4K(size: number) {
  const w = 3840, h = 2160;
  const engine = new TileProjection(w,h,size);
  const oracle = canvas(w,h);
  const [a,b,c] = fixture(w,h,3);
  const top = {...a, opacity:.24};
  const middle = {...b, opacity:.3};
  const separate = [top,middle,c];
  const ink = a.frames[1][0];
  const overlap = [top, ...[middle,c].map(layer => ({
    ...layer, frames:{1:[{...layer.frames[1][0], points:ink.points}]}
  }))];
  const opaque = [{...top, opacity:1}, ...overlap.slice(1)];
  const read = (canvas: HTMLCanvasElement) =>
    new Uint32Array(canvas.getContext('2d')!.getImageData(0,0,w,h).data.buffer);
  const sizes: number[] = [];
  let prior: HTMLCanvasElement | undefined;
  try {
    for (const layers of [separate, overlap, opaque, overlap, separate]) {
      const output = engine.update(layers,1);
      const scratch = engine['scratch']?.canvas;
      const full = layers === overlap;
      if (!output || !scratch || scratch.width !== (full ? w : size+32) ||
          scratch.height !== (full ? h : size+32) || prior?.width)
        throw Error('4K scratch transition ' + sizes.length);
      const refs = engine.stats.references;
      if (engine.update([...layers],1) !== output || engine.stats.tiles || engine.stats.strokes ||
          engine.stats.references !== refs || engine['scratch']?.canvas !== scratch)
        throw Error('4K unchanged revision rebuilt');
      prior = scratch;
      sizes.push(4*scratch.width*scratch.height);
      renderFrameToCanvas(oracle,layers,1,w,h,null,false);
      const actual = read(output), expected = read(oracle);
      for (let i=0; i<expected.length; i++)
        if (actual[i] !== expected[i]) throw Error('4K step '+sizes.length+' pixel '+i);
    }
    // An append in the same tile must leave the previous index intact for undo.
    const previous = engine['rows'][0];
    const extra = {...ink, id:'overprint', color:'#ff8800'};
    const appended = [{...top, frames:{1:[ink,extra]}},middle,c];
    for (const layers of [appended,separate]) {
      const output = engine.update(layers,1);
      if (!output || !engine.stats.tiles || engine.stats.tiles !== previous.bins.size)
        throw Error('4K append or undo dirtied unexpected tiles');
      for (const bin of previous.bins.values())
        if (bin.length !== 1 || bin[0] !== ink) throw Error('4K previous bin mutated');
      renderFrameToCanvas(oracle,layers,1,w,h,null,false);
      const actual = read(output), expected = read(oracle);
      for (let i=0; i<expected.length; i++)
        if (actual[i] !== expected[i]) throw Error('4K overprint or undo pixel '+i);
    }
    const strokes = Array.from({length:128}, (_,i) => ({...ink, id:'dense-'+i}));
    const dense = {...a, id:'dense', frames:{1:strokes}};
    const compact = engine['scratch']!.canvas;
    const original = read(oracle);
    for (const layer of [{...dense, visible:false}, {...dense, opacity:0}]) {
      const output = engine.update([...separate,layer],1);
      if (!output || engine['scratch']?.canvas !== compact || compact.width !== size+32)
        throw Error('4K invisible layer with 128 strokes displaced compact scratch');
      const actual = read(output);
      for (let i=0; i<original.length; i++)
        if (actual[i] !== original[i]) throw Error('4K invisible layer changed pixel '+i);
    }
    if (!engine.update([...separate,dense],1) || engine['scratch']?.canvas.width !== w)
      throw Error('4K visible layer with 128 strokes should use full scratch');
    const denseBytes = 4 * engine['scratch']!.canvas.width * engine['scratch']!.canvas.height;
    const alternate = [{...top, opacity:.42}, ...overlap.slice(1)];
    const timings: number[] = [];
    for (let i=0; i<24; i++) {
      const start = performance.now();
      const output = engine.update(i%2 ? alternate : overlap,1);
      const elapsed = performance.now() - start;
      if (!output || !engine.stats.tiles) throw Error('4K alpha edit refused');
      if (i>=4) timings.push(elapsed);
    }
    timings.sort((a,b)=>a-b);
    engine.dispose();
    oracle.width = 0;
    const borrowedBytes = verifyBorrowed(size,w,h,[[...separate,dense],overlap,separate]);
    return {scratchBytes:sizes, denseBytes, borrowedBytes, alphaUpdateP95Ms:timings[18]};
  } finally {
    engine.dispose();
    oracle.width = 0;
  }
}

function verifyBorrowed(size: number, w: number, h: number, scenes: ReturnType<typeof fixture>[]) {
  const oracle = canvas(w,h);
  const band = canvas(w,h);
  const ctx = band.getContext('2d')!;
  const engine = new TileProjection(w,h,size,ctx);
  const bytes = (c: HTMLCanvasElement) => 4*c.width*c.height;
  let peak = 0;
  try {
    for (const layers of scenes) {
      ctx.fillRect(0,0,w,h);
      if (engine.update(layers,1) !== band) throw Error('Borrowed output replaced');
      for (let pass=0; pass<2; pass++) {
        if (pass) {
          ctx.fillRect(0,0,w,h);
          band.dispatchEvent(new Event('contextrestored'));
          if (engine.update(layers,1) !== band || !engine.stats.tiles) throw Error('Restore skipped');
        }
        renderFrameToCanvas(oracle,layers,1,w,h,null,false);
        const expected = oracle.getContext('2d')!.getImageData(0,0,w,h).data;
        const actual = ctx.getImageData(0,0,w,h).data;
        for (let i=0; i<actual.length; i++)
          if (actual[i] !== expected[i]) throw Error('Borrowed RGBA mismatch at byte '+i+' scene '+scenes.indexOf(layers)+' pass '+pass+' got '+actual[i]+' expected '+expected[i]);
        const scratch = engine['scratch']!.canvas;
        const bases = [...engine['bases'].values()];
        peak = Math.max(peak,bytes(band)+bytes(scratch)+bases.reduce((n,c)=>n+bytes(c),0));
        if (peak > 64*1024**2) throw Error('Borrowed projection over budget');
      }
      engine.dispose();
      band.dispatchEvent(new Event('contextrestored'));
      if (engine['invalid'] || band.width !== w || band.height !== h) throw Error('Borrowed disposal');
    }
    if (engine.update([],1) !== band || ctx.getImageData(0,0,w,h).data.some(Boolean))
      throw Error('Empty restart retained pixels');
    if (new TileProjection(w-1,h,size,ctx).update([],1) || band.width !== w)
      throw Error('Accepted mismatched output');
    band.height = 2200;
    if (new TileProjection(w,2200,size,ctx).update([],1) || band.height !== 2200)
      throw Error('Borrowed output bypassed budget');
    return peak;
  } finally {
    engine.dispose();
    oracle.width = band.width = 0;
  }
}
