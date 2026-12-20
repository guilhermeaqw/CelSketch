const {app,BrowserWindow}=require('electron');
const {buildSync}=require('esbuild');
const assert=require('node:assert/strict');
app.setPath('userData',process.env.CELSKETCH_TEST_PROFILE);
function compare({StageTiles,localStack,renderStroke}) {
  const width=840, height=540;
  const surface=(alpha=false)=>Object.assign(document.createElement('canvas'),{width,height}).getContext('2d',{alpha});
  const actual=surface(), expected=surface(), ink=surface(true), cache=new StageTiles();
  const read=surface(true);
  let max=0, regions=0, frames=0, firstDifference, diffs=0;
  const clippedByScale = {};
  const clip=actual.clip.bind(actual);
  actual.clip=(...args)=>{
    const path = args[0];
    // A full-canvas clip would trivially match the reference.
    if ([[0,0],[width-1,0],[0,height-1],[width-1,height-1]].every(
      ([x,y]) => actual.isPointInPath(path,x+.5,y+.5)
    )) throw Error('Expected a regional clip');
    regions++;
    clip(...args);
  };
  if(localStack([{adjustment:{} }]) || localStack([{effects:{glow:4}}]) || !localStack([{clippingMask:true}]))
    throw Error('stack locality');
  const seed = new DOMMatrix([.25,0,0,.25,0,0]);
  const first = new StageTiles();
  const initial = {tool:'brush',preset:'sai_pen',size:10,points:[{x:240,y:180,pressure:.6}]};
  actual.save();
  const commit = first.begin(actual,initial,null,'same',seed);
  if (!commit || !first.dirty?.documentClip(seed)) throw Error('First dab should use tiles at 25%');
  commit(seed);
  actual.restore();
  const rotated = new StageTiles();
  const view = seed.rotate(10);
  actual.save();
  const complete = rotated.begin(actual,initial,null,'rotated',view);
  const region = rotated.dirty?.documentClip(view);
  if (!complete || !region || !actual.isPointInPath(region,240,180) ||
      actual.isPointInPath(region,3000,1800)) throw Error('Incorrect rotated dab clip');
  complete(view);
  actual.restore();
  const singular = new StageTiles();
  if (singular.begin(actual,initial,null,'singular',seed.scale(0)) || singular.dirty)
    throw Error('Singular seed must fall back to a full frame');
  const adjustment={type:'drawing',adjustment:true};
  if (!localStack([{...adjustment,effects:{curveMid:160}}, {...adjustment,postProcess:{enabled:true}}], true) ||
      localStack([{...adjustment,postProcess:{enabled:true,motionBlur:8}}]) ||
      localStack([{...adjustment,effects:{blur:5}}], true)) throw Error('adjustment locality');
  for(const preset of ['sai_pen','node_sumi','sai_inkpen','sai_binary','sai_airbrush','air_soft','sai_pencil','node_mina','node_trama','sai_marker','sai_water','sai_brush','sketch_graphite','csp_line','csp_sketch','sai_opacity_pen','blur_smudge','blur_drag','blur_soft']) for(const scale of [.41,1,1.73]){
    const before = regions;
    // smoothEdges puts the ribbon presets on the segment clip (new segment
    // plus old tail) instead of the cumulative union; the dab presets are
    // unaffected. Either way the clipped pass must match the full pass to
    // within the sampling-phase tolerance asserted below.
    const stroke={tool:'brush',preset,size:21,color:'#c04028',opacity:.7,smoothEdges:true,points:[]};
    for(let i=0;i<21;i++){
      if(i===9)stroke.points.length=1;
      stroke.points.push({x:54+i*14,y:110+35*Math.sin(i),pressure:.7});
      ink.clearRect(0,0,width,height);
      renderStroke(ink,stroke,undefined,1,true);
      const cursor={x:i===12?430:100+i*12,y:200};
      for(const c of [actual,expected]){
        c.save();
        const finish=c===actual && cache.begin(c,i===15?null:stroke,cursor,String(scale));
        c.clearRect(0,0,width,height);
        c.setTransform(scale,0,0,scale,15.5,23.25);
        const view=c.getTransform();
        c.fillStyle='#7788cc6a';
        c.fillRect(10,0,790,400);
        const region=finish && cache.dirty?.documentClip(view);
        if(region) c.clip(region);
        c.globalAlpha=.83;
        c.drawImage(ink.canvas,0,0);
        c.globalCompositeOperation='multiply';
        c.fillStyle='#0044aa88';
        c.fillRect(120,12,250,480);
        c.fillRect(cursor.x,cursor.y,2,2);
        c.restore();
        if(finish)finish(view);
      }
      const pixels=c=>{read.drawImage(c.canvas,0,0);return read.getImageData(0,0,width,height).data};
      const a=pixels(actual),b=pixels(expected);
      for(let j=0;j<a.length;j++){
        if(a[j]===b[j]) continue;
        firstDifference ??= { preset,
          scale, frame:i, x:(j>>2)%width, y:Math.floor(j/(4*width)),
          channel:'RGBA'[j%4], actual:a[j], expected:b[j]
        };
        diffs++;
        max=Math.max(max,Math.abs(a[j]-b[j]));
      }
      frames++;
    }
    clippedByScale[scale] = Math.min(clippedByScale[scale] ?? Infinity, regions-before);
  }
  return {regions,frames,max,diffs,clippedByScale,firstDifference};
}
app.whenReady().then(async()=>{
  const source=buildSync({stdin:{contents:"export {lineSutImg,sketchSutImg,sketchPaperImg} from './src/utils/brushSurfaces';export * from './src/tiles/stageTiles'; export {renderStroke} from './src/utils/strokePainter'",resolveDir:process.cwd()},
    bundle:true,write:false,platform:'browser',format:'iife',globalName:'paint',define:{'import.meta.env.DEV':'false'}}).outputFiles[0].text;
  const win=new BrowserWindow({show:false});
  await win.loadURL('about:blank');
  await win.webContents.executeJavaScript(source+'\nPromise.all([paint.lineSutImg,paint.sketchSutImg,paint.sketchPaperImg].map(i=>i.decode()))');
  const result=await win.webContents.executeJavaScript(
    'try { ('+compare+')(paint) } catch (e) { ({failure:String(e.stack || e)}) }');
  if (result.failure) throw Error(result.failure);
  console.log(result);
  assert.equal(result.frames,19*3*21); // 19 presets x 3 scales x 21 frames
  // A tile-anchored clip at fractional zoom shifts Skia's sampling phase by
  // a level or three inside the region (measured max 3/255 over 326 channel
  // values in 1008 frames); anchoring at x=0 was exact but repainted the
  // whole left strip. Stale ink from a too-small clip would differ by far
  // more, in value and in count, so bound both.
  assert.ok(result.max<=3,JSON.stringify(result.firstDifference));
  assert.ok(result.diffs<=1000,'diffs '+result.diffs);
  for(const scale of [.41,1,1.73]) assert.ok(result.clippedByScale[scale]>0);
  assert.ok(result.regions>=30);
  app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});
