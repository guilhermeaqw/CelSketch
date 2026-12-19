const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync,existsSync} = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const source = name => readFileSync(path.join(__dirname, '../src', name), 'utf8');

// Exercise the real CPU filters with a single row of unpremultiplied pixels.
class ImageRow {
  naturalWidth = 3;
  naturalHeight = 1;
  pixels = new Uint8ClampedArray([255,0,0,255, 48,134,192,128, 0,0,0,0]);
}
class CanvasRow {
  width = 3;
  height = 1;
  pixels = new Uint8ClampedArray(12);
  getContext() { return this; }
  clearRect() { this.pixels.fill(0); }
  drawImage(src) { this.pixels.set(src.pixels); }
  getImageData() { return {data:this.pixels.slice()}; }
  putImageData({data}) { this.pixels.set(data); }
}
const modules = {'./webglFilters': {applyHslWebGL:()=>false, applyLevelsWebGL:()=>false}};
function load(name) {
  if (modules[name]) return modules[name];
  const code = ts.transpileModule(source('utils/'+name.replace(/\.ts$/,'')+'.ts'), {
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
  }).outputText;
  const api = modules[name] = {};
  new Function('require','exports','document','HTMLImageElement',code)(
    load,api,{createElement:()=>new CanvasRow()},ImageRow);
  return api;
}
const {getFilteredImage} = load('./filteredImageCache');
const {applyHslToCanvas} = load('./hsvUtils');
const {applyLevelsToCanvas,DEFAULT_LEVELS} = load('./levelsUtils');
const hue = {h:120,s:0,v:0};
const levels = {...DEFAULT_LEVELS,blackPoint:15,whitePoint:240};

test('hue then levels matches separate surfaces, including alpha and cache hit',()=>{
  const image = new ImageRow();
  const original = image.pixels.slice();
  const adjusted = applyHslToCanvas(image,new CanvasRow(),hue);
  const expected = applyLevelsToCanvas(adjusted,new CanvasRow(),levels);
  assert.deepEqual([...expected.pixels.slice(0,4)],[0,255,0,255]);
  assert.equal(expected.pixels[7],128);
  assert.equal(expected.pixels[11],0);
  const actual = getFilteredImage(image,[hue],[levels]);
  assert.deepEqual(actual.pixels,expected.pixels);
  assert.equal(getFilteredImage(image,[{...hue}],[{...levels}]),actual);
  assert.deepEqual(actual.pixels,expected.pixels);
  assert.deepEqual(image.pixels,original);
});

for (const [name,apply,steps] of [
  ['levels',applyLevelsToCanvas,[levels,DEFAULT_LEVELS]],
  ['hue',applyHslToCanvas,[hue,{h:0,s:0,v:0}]]
]) test(name+' supports in-place adjustments and neutral settings',()=>{
  for (const step of steps) {
    const image = new ImageRow(), canvas = new CanvasRow();
    canvas.drawImage(image);
    const expected = apply(image,new CanvasRow(),step);
    assert.equal(apply(canvas,canvas,step),canvas);
    assert.deepEqual(canvas.pixels,expected.pixels);
  }
});

test('renderer has no runtime dependency on either fill module',()=>{
  const seen = new Set();
  function visit(file) {
    if (seen.has(file)) return;
    seen.add(file);
    const code = ts.transpileModule(source(file),{
      compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}
    }).outputText;
    for(const {fileName} of ts.preProcessFile(code).importedFiles) {
      if (!fileName.startsWith('.')) continue;
      const next = path.posix.join(path.posix.dirname(file),fileName.replace(/\.ts$/,'')+'.ts');
      assert.ok(!['utils/floodFill.ts','utils/smartFill.ts'].includes(next),file+' -> '+next);
      if (existsSync(path.join(__dirname,'../src',next))) visit(next);
    }
  }
  visit('utils/canvasRenderer.ts');
});

test('stage selection, fill and export resolve to their defining modules',()=>{
  function importsOf(file) {
    const ast = ts.createSourceFile(file,source(file),ts.ScriptTarget.Latest);
    const imports = new Map();
    for (const node of ast.statements) {
      if (!ts.isImportDeclaration(node) || node.importClause?.isTypeOnly) continue;
      const names = node.importClause?.namedBindings;
      if (!names || !ts.isNamedImports(names)) continue;
      for (const item of names.elements) {
        if (!item.isTypeOnly) imports.set((item.propertyName ?? item.name).text,node.moduleSpecifier.text);
      }
    }
    return imports;
  }
  const stage = new Map(['createToolPress.tsx','createPaintPress.tsx','usePointerRelease.tsx','finishStageFill.ts','useStageBucket.ts']
    .flatMap(name => [...importsOf('components/stage/' + name)]));
  for (const fn of ['performMagicWandPolygon','performFloodFill'])
    assert.equal(stage.get(fn),'../../utils/floodFill');
  for (const fn of ['performEncloseAndFill','performOutsideClickSilhouetteFill','performSmartBrushFill'])
    assert.equal(stage.get(fn),'../../utils/smartFill');
  for (const file of ['exporter','smartFill','floodFill'])
    assert.equal(importsOf('utils/'+file+'.ts').get('renderFrameToCanvas'),'./canvasRenderer');
});
