const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readSymmetry,symmetryCopies}=require('../src/utils/symmetry.ts');
const {projectData}=require('../src/store/projectData.ts');
const stroke={id:'ink',tool:'brush',points:[{x:7,y:4,pressure:.6,elapsedMs:10}],clipPolys:[[{x:1,y:1}]]};
function copies(mode,patch={}) {
  return symmetryCopies(stroke,readSymmetry({mode,x:5,y:3,...patch}),100,80);
}
const xy=rows=>rows.map(({points:[p]})=>[p.x,p.y]);

test('legacy projects start with vertical symmetry on the document center',()=>{
  assert.deepEqual(xy(symmetryCopies(stroke,readSymmetry(),100,80)),[[93,4]]);
  assert.deepEqual(readSymmetry({mode:'invalid',x:NaN,sectors:Infinity}),readSymmetry());
  assert.equal(readSymmetry({sectors:99}).sectors,16);
  assert.equal(readSymmetry({sectors:-2}).sectors,2);
});
test('custom axes and cross preserve the gesture and the original selection',()=>{
  assert.deepEqual(xy(copies('vertical',{x:0})),[[-7,4]]);
  assert.deepEqual(xy(copies('horizontal')),[[7,2]]);
  const cross=copies('cross');
  assert.deepEqual(xy(cross),[[3,4],[7,2],[3,2]]);
  assert.equal(new Set([stroke,...cross].map(s=>s.id)).size,4);
  for(const copy of cross){
    assert.equal(copy.points[0].pressure,.6);
    assert.equal(copy.points[0].elapsedMs,10);
    assert.deepEqual(copy.clipPolys,stroke.clipPolys);
  }
  assert.deepEqual(xy([stroke]),[[7,4]]);
});
test('radial sectors include the source, preserve radius and skip gradients',()=>{
  const radial=copies('radial',{sectors:8});
  assert.equal(radial.length,7);
  for(const [x,y] of xy(radial))assert.ok(Math.abs(Math.hypot(x-5,y-3)-Math.sqrt(5))<1e-9);
  assert.deepEqual(symmetryCopies({...stroke,tool:'gradient'},readSymmetry(),10,10),[]);
});
test('project writer retains settings even when symmetry is off',()=>{
  const symmetrySettings=readSymmetry({mode:'radial',x:-20,y:0,sectors:9});
  const output=JSON.parse(JSON.stringify(projectData({openScenes:[],symmetryMode:'none',symmetrySettings})));
  assert.deepEqual(output.symmetrySettings,symmetrySettings);
  assert.equal(output.symmetryMode,'none');
});
