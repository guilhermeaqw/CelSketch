// Browser entry for qa-projection-preview.cjs. Measurements are diagnostic, not CI thresholds.
import { mapStrokesToQuadPure as map } from '../src/components/canvas/transformHelpers';
import { createQuadProjection, quadCoefficients, nearestQuadHandle, dragPerspective,
  validQuad, sameQuad } from '../src/components/canvas/perspectiveTransform';
import { symmetryCopies, readSymmetry } from '../src/utils/symmetry';
import { compositeScratchSymmetry } from '../src/components/canvas/strokePreview';
import { getCachedImage } from '../src/utils/layerResolver';
import { renderStroke, renderLiveStrokeIncremental, createLiveDabState,
  liveIncrementalUsesScratch } from '../src/utils/canvasRenderer';

function context(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return canvas.getContext('2d');
}
const pixel = (ctx,x,y) => Array.from(ctx.getImageData(x,y,1,1).data);
const point = (x,y) => ({x,y});
const quad = (w,h,d=0) => ({
  tl:point(w/4+d,0), tr:point(3*w/4,0), br:point(w,h), bl:point(0,h)
});
const bounds = {minX:0,minY:0,maxX:120,maxY:120};
const brush = {id:'ink',tool:'brush',preset:'csp_line',color:'#112233',opacity:1,size:12,
  points:[{x:20,y:60,pressure:1},{x:100,y:60,pressure:1}]};

export async function run() {
  const failures = [], checks = [], metrics = [];
  function check(ok, label) { (ok ? checks : failures).push(label); }
  const near = (a,b) => Math.abs(a-b)<1e-6;
  const q = quad(120,120);
  check(nearestQuadHandle(point(60,5),q,2)==='t' &&
    nearestQuadHandle(point(60,7),q,2)===null,'handle tolerance follows zoom');
  const locked = dragPerspective(q,'t',3,12,true,true);
  check(locked.tl.x===30 && locked.tr.x===90 && locked.tl.y===12 && locked.tr.y===12 &&
    locked.bl.y===108 && locked.br.y===108,'axis lock and opposite edge motion');
  const flipped = {tl:q.tr,tr:q.tl,bl:q.br,br:q.bl};
  check(validQuad(flipped,-1) && !validQuad(flipped,1) &&
    validQuad(dragPerspective(flipped,'tl',-200,200,false,false),-1),'flipped winding survives large drag');
  check(sameQuad(q,dragPerspective(q,'br',Infinity,0,false,false)) &&
    sameQuad(q,quad(120,120)),'invalid input and original geometry preserved');
  for(const handle of ['tl','tr','br','bl','t','r','b','l']){
    const moved = dragPerspective(q,handle,250,200,false,false);
    check(validQuad(moved,1) && !sameQuad(moved,q),'convex drag '+handle);
  }
  const project = createQuadProjection(q);
  // The diagonals meet at (60,40). Bilinear interpolation would give (60,60).
  const center = project(.5,.5);
  check(near(center.x,60) && near(center.y,40),'projective diagonal intersection');
  for (const bad of [{...q,br:q.tl},{...q,tr:q.br,br:q.tr}]) {
    const p = createQuadProjection(bad)(.25,.75);
    check(!quadCoefficients(bad).valid && Number.isFinite(p.x+p.y),'finite fallback '+bad.br.x);
  }
  const mask = [[point(60,60),point(120,120),point(0,120)]];
  const seed = {...brush,clipPolys:mask,extraPolys:mask};
  const before = JSON.stringify(seed);
  const radial = symmetryCopies(seed,readSymmetry({mode:'radial',sectors:4}),120,120);
  check(radial.length===3 && near(radial[0].points[0].x,60) &&
    near(radial[0].points[0].y,20) && near(radial[0].extraPolys[0][1].x,0) &&
    radial[0].clipPolys[0][1].x===120,'radial rotates gesture and holes but keeps selection');
  const mapped = map([seed,...radial],bounds,q,120,120);
  check(mapped.every(s=>near(s.clipPolys[0][0].y,40) && near(s.extraPolys[0][0].y,40)
    && s.points[0].pressure===1) && JSON.stringify(seed)===before,'mapped masks and immutable pressure samples');
  const src = context(120,120);
  src.fillStyle='red'; src.fillRect(0,0,120,60);
  src.fillStyle='blue'; src.fillRect(0,60,120,60);
  const image = {id:'image',tool:'image',points:[],opacity:.5,imageDataUrl:src.canvas.toDataURL()};
  await getCachedImage(image.imageDataUrl).decode();
  const out = context(140,140);
  out.translate(10,10);
  renderStroke(out,map([image],bounds,q,120,120)[0]);
  check(pixel(out,70,47)[0]>245 && pixel(out,70,53)[2]>245 &&
    pixel(out,12,12)[3]===0 && out.getTransform().e===10,'raster matches vector projection and translation');
  const row = out.getImageData(30,100,80,1).data;
  check(row.every((v,i)=>i%4!==3 || Math.abs(v-128)<=1),'uniform alpha without mesh seams');

  for (const preset of ['csp_line','sai_binary']) {
    for (const mode of ['vertical','cross','radial']) {
      const line = {...brush,preset,opacity:.5};
      const settings = readSymmetry({mode,sectors:4});
      const scratch = context(120,120), preview = context(120,120), final = context(120,120);
      renderLiveStrokeIncremental(scratch,line,createLiveDabState(),true);
      compositeScratchSymmetry(preview,scratch.canvas,line,settings,120,120,false);
      for (const stroke of [line,...symmetryCopies(line,settings,120,120)]) renderStroke(final,stroke);
      const liveAlpha=pixel(preview,60,60)[3], finalAlpha=pixel(final,60,60)[3];
      const label=preset+' '+mode;
      check(liveIncrementalUsesScratch(line) && liveAlpha>0 && finalAlpha>0,label+' overlapping mirrored ink rendered');
      check(Math.abs(liveAlpha-finalAlpha)<=1,label+' mirror opacity preview='+liveAlpha+' committed='+finalAlpha);
    }
    const partial = {...brush,preset,opacity:.5,points:[brush.points[0],{x:70,y:60,pressure:1}]};
    const scratch = context(120,120);
    renderLiveStrokeIncremental(scratch,partial,createLiveDabState(),true);
    for (const alphaLock of [false,true]) {
      const layer = context(120,120);
      if (alphaLock) layer.fillRect(0,0,75,120);
      compositeScratchSymmetry(layer,scratch.canvas,{...partial,alphaLock},readSymmetry(),120,120,alphaLock);
      const alphas = [35,60,85].map(x=>pixel(layer,x,60)[3]);
      const expected = alphaLock ? [255,255,0] : [128,192,128];
      check(alphas.every((a,i)=>Math.abs(a-expected[i])<=1),preset+' partial overlap alphaLock='+alphaLock+' '+alphas);
    }
    const single = context(120,120);
    compositeScratchSymmetry(single,scratch.canvas,partial,null,120,120,false);
    check(Math.abs(pixel(single,60,60)[3]-128)<=1 && pixel(single,85,60)[3]===0,preset+' symmetry disabled');
  }

  function bench(name,fn,batch=1) {
    const samples=[];
    for(let i=0;i<18;i++){
      const start=performance.now();
      for(let j=0;j<batch;j++)fn(i*batch+j);
      if(i>=3)samples.push((performance.now()-start)/batch);
    }
    samples.sort((a,b)=>a-b);
    metrics.push({name,medianMs:+samples[7].toFixed(3),maxMs:+samples[14].toFixed(3)});
  }
  for(const [w,h] of [[640,360],[1920,1080]]) {
    const ctx=context(w,h);
    for(const perspective of [false,true]){
      bench((perspective?'perspective ':'affine ')+w+'x'+h,i=>{
        ctx.clearRect(0,0,w,h);
        const shape=perspective?quad(w,h,i%8):{tl:point(i%8,0),tr:point(w+i%8,0),br:point(w+i%8,h),bl:point(i%8,h)};
        renderStroke(ctx,map([image],bounds,shape,w,h)[0]);
        pixel(ctx,w/2,h/2); // include a readback for both paths
      });
    }
  }
  for(const n of [256,4096]){
    const stroke={...brush,points:Array.from({length:n},(_,i)=>({x:i%120,y:i%97,pressure:.65,elapsedMs:i}))};
    for(const sectors of [2,16]){
      const settings=readSymmetry({mode:'radial',sectors});
      bench('copies only '+n+' points x '+sectors+' sectors',i=>{
        stroke.points[n-1].x=i%120;
        const copies=symmetryCopies(stroke,settings,120,120);
        if(copies.length!==sectors-1 || copies[0].points.length!==n)throw Error('missing samples');
      },8);
    }
  }
  return {checks,failures,metrics};
}
