const { app, BrowserWindow } = require('electron');
const { buildSync } = require('esbuild');
const path = require('node:path');

function check() {
  const { store, visitStamp } = qa;
  const state = store.getState;
  const failures = [];
  let count = 0;
  function equal(label, actual, expected) {
    count++;
    const a = JSON.stringify(actual), b = JSON.stringify(expected);
    if (a !== b) failures.push(label + ': got ' + a?.slice(0, 250) + ', expected ' + b?.slice(0, 250));
  }
  const clone = value => JSON.parse(JSON.stringify(value));
  const drawing = state().layers.find(l => l.type === 'drawing');
  store.setState({
    canvasWidth: 800, canvasHeight: 600, currentFrame: 1, symmetryMode: 'none',
    layers: [{ ...drawing, frames: {} }], activeLayerId: drawing.id, selectedLayerIds: [drawing.id]
  });
  state().toggleSymmetry();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 2;
  canvas.getContext('2d').fillRect(0, 0, 2, 2);
  const png = canvas.toDataURL();
  const stamp = { frames: [png], durations: [100], spacing: 50, speed: 1 };
  const brush = {
    id: 'ink', tool: 'brush', artLayer: 'LA', swatchId: 'sw-black', color: '#000000',
    size: 10, smoothing: 0, opacity: 1,
    pressureMapping: { stamp, size: [0,1], opacity: [0,1], seed: 7 },
    points: [{x:120,y:150,pressure:0.5},{x:160,y:180,pressure:1}]
  };
  // CanvasStage commits both strokes together.
  state().addStrokesBatch([brush, { ...brush, id:'ink-sym', mirroredStampWidth:800,
    points: [{x:680,y:150,pressure:0.5},{x:640,y:180,pressure:1}] }]);
  const triangle = [{x:80,y:90},{x:110,y:90},{x:100,y:130}];
  store.setState({currentFrame: 5});
  state().setFrameStrokes([{...brush, id:'poly', tool:'fill', points:triangle,
    clipPolys:[triangle], extraPolys:[[...triangle].reverse()]}]);
  state().importImageLayer('QA', png, 90, 70, 120, 80);
  const imageId = state().activeLayerId;
  const layer = id => state().layers.find(l => l.id === id);
  const image = () => layer(imageId).frames[5][0];
  state().setFrameStrokes([{...image(), imageQuad:{
    tl:{x:90,y:70}, tr:{x:210,y:75}, br:{x:205,y:150}, bl:{x:90,y:145}
  }}]);
  state().addCameraLayer();
  const cameraId = state().activeLayerId;
  state().setCameraKeyframe(cameraId,5,{x:30,y:-15,zoom:1.5,rotation:12,easing:'linear'});
  store.setState({undoStack:[],redoStack:[],isDirty:false,cropMode:true});
  function read() {
    const s = state();
    return clone({
      size:[s.canvasWidth,s.canvasHeight], symmetry:s.symmetryMode,
      frames:layer(drawing.id).frames, image:image(), camera:layer(cameraId).cameraKeyframes
    });
  }
  function compare(stage, expected, actual = read()) {
    for (const key of Object.keys(expected)) equal(stage+' '+key, actual[key], expected[key]);
  }
  function history(stage, undo, redo) {
    equal(stage+' history',[state().undoStack.length,state().redoStack.length],[undo,redo]);
  }
  function stampInput(stroke) {
    const samples = [];
    visitStamp(stroke,stroke.pressureMapping.stamp,(_,pt) => samples.push([pt.x,pt.y]));
    if (!samples.length) throw Error('No stamp samples');
    return samples;
  }
  const before = read();
  equal('enable symmetry',before.symmetry,'vertical');
  equal('setup frames',Object.keys(before.frames),['1','5']);
  equal('setup camera',Object.keys(before.camera),['1','5']);
  equal('setup image corners',Object.keys(before.image.imageQuad).length,4);
  const pair = before.frames[1];
  equal('original stamp inputs',stampInput(pair[1]),stampInput(pair[0]));
  const expected = clone(before);
  expected.size = [600,480];
  const shift = p => ({...p,x:p.x-40,y:p.y-25});
  for (const stroke of [...Object.values(expected.frames).flat(),expected.image]) {
    stroke.points = stroke.points.map(shift);
    for (const key of ['clipPolys','extraPolys']) {
      if (stroke[key]) stroke[key] = stroke[key].map(poly => poly.map(shift));
    }
  }
  Object.assign(expected.image,{imageX:50,imageY:45});
  for (const corner of Object.keys(expected.image.imageQuad)) {
    expected.image.imageQuad[corner] = shift(expected.image.imageQuad[corner]);
  }
  state().resizeCanvas(40,25,600,480);
  history('resize',1,0);
  equal('dirty and crop',[state().isDirty,state().cropMode],[true,false]);
  const after = read();
  const {camera, ...geometry} = expected;
  // Compare physical points separately from the stamp sampling convention.
  delete geometry.frames[1][1].mirroredStampWidth;
  const resized = read();
  delete resized.frames[1][1].mirroredStampWidth;
  compare('resize',geometry,resized);
  const moved = after.frames[1];
  equal('resize mirrored stamp inputs',stampInput(moved[1]),stampInput(moved[0]));
  for (const [frame,k] of Object.entries(camera)) {
    const {x,y,...rest} = after.camera[frame];
    const {x:oldX,y:oldY,...oldRest} = k;
    equal('camera properties '+frame,rest,oldRest);
    // cameraUtils measures pan relative to the canvas center. Preserve the subject.
    equal('camera target '+frame,[300+x,240+y],[400+oldX-40,300+oldY-25]);
  }
  const saved = clone(state().exportProjectData());
  state().undo();
  history('undo',0,1);
  compare('undo',before);
  state().redo();
  history('redo',1,0);
  compare('redo',after);
  state().undo();
  state().resizeCanvas(-20,-30,840,660);
  history('branch',1,0);
  equal('expand image',[image().imageX,image().imageY],[110,100]);
  state().undo();
  compare('undo expansion',before);
  // Load from JSON with unrelated live state to catch accidental carry-over.
  store.setState({symmetryMode:'none',layers:[],canvasWidth:256,canvasHeight:256});
  state().loadProjectData(saved,null);
  history('reload',0,0);
  equal('reload clean',state().isDirty,false);
  compare('reload',after);
  return {count,failures};
}

app.whenReady().then(async () => {
  const code = buildSync({
    stdin:{resolveDir:path.resolve(__dirname,'..'),loader:'tsx',contents:`
      export {useHarmonyStore as store} from './src/store/useHarmonyStore';
      export {visitStamp} from './src/utils/stampGeometry';
    `},
    loader:{'.css':'empty'},bundle:true,write:false,platform:'browser',format:'iife',
    globalName:'qa',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'}
  }).outputFiles[0].text;
  const win = new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});
  await win.loadFile(__filename);
  const {count,failures} = await win.webContents.executeJavaScript(code+'\n('+check+')()');
  for (const failure of failures) console.error('FAIL',failure);
  console.log('qa-next-round:',count-failures.length,'passed,',failures.length,'failed');
  app.exit(failures.length ? 1 : 0);
}).catch(e => { console.error(e); app.exit(1); });
