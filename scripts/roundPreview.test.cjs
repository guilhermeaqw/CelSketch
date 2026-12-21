const {test} = require('node:test');
const assert = require('node:assert/strict');
const {roundPreview,nativeInk} = require('../src/utils/roundPreview.ts');
const {previewTargets} = require('../src/utils/variableRibbon.ts');

test('only committed preview targets use the uniform round nib shortcut', t => {
  const points = Array.from({length:81},(_,i)=>({x:i,y:i%7}));
  const pen = {size:15, smoothEdges:true, tool:'brush', preset:'sai_pen',minSizeRatio:1};
  let strokes=0, depth=0;
  const ctx = {save(){depth++;}, restore(){depth--;}, stroke(path){
    assert.equal(path.vertices,81);
    assert.equal(this.lineWidth,15);
    assert.equal(this.globalAlpha,.75);
    assert.equal(this.lineCap,'round');
    assert.equal(this.lineJoin,'round');
    strokes++;
  }};
  const draw = overrides => roundPreview(ctx,{...pen,...overrides},points,'#334455',.75);
  assert.equal(draw(),false);
  previewTargets.add(ctx);
  for(const variant of [{tool:'eraser'},{minSizeRatio:.4},{preset:'sai_inkpen'},{smoothEdges:false}])
    assert.equal(draw(variant),false);
  const original = global.Path2D;
  t.after(()=>{global.Path2D=original;});
  global.Path2D=class {moveTo(){this.vertices=1;} lineTo(){this.vertices++;}};
  assert.equal(draw(),true);
  assert.equal(strokes,1);
  assert.equal(depth,0);
});

test('native cache checks every radius and never leaks into export or variable pressure', t => {
  const original=global.Path2D;
  t.after(()=>{global.Path2D=original;});
  global.Path2D=class {moveTo(){} lineTo(){}};
  const points=Array.from({length:64},(_,x)=>({x,y:24,pressure:.75}));
  const pen={size:12,tool:'brush',preset:'sai_pen',smoothEdges:true,opacity:1,points};
  const ctx={save(){},restore(){},stroke(){assert.equal(this.lineWidth,9)}};
  const draw=()=>roundPreview(ctx,pen,points,'black',1,p=>p*6);
  const check=(patch,expected)=>nativeInk(ctx,{...pen,...patch},()=>assert.equal(draw(),expected));
  check({},true);
  assert.equal(draw(),false);
  for (const patch of [{opacity:.5},{alphaLock:true},{clipPolys:[points]},{pressureMapping:{}},{tool:'eraser'}])
    check(patch,false);
  points[32].pressure=.76;
  check({},false);
  points.fill(points[0]);
  check({},false);
});
