const {test}=require('node:test');
const assert=require('node:assert/strict');
const {selectionTest}=require('../src/utils/selectionTest.ts');
const {outputFiles}=require('esbuild').buildSync({
  entryPoints:['src/utils/selectionUtils.ts'],bundle:true,platform:'node',write:false
});
const ref={exports:{}};
new Function('module',outputFiles[0].text)(ref);
test('indexed lasso matches original parity for holes, edge samples and inverted contours',()=>{
  const outline=Array.from({length:2000},(_,i)=>({x:Math.sin(i*.003)*900,y:i-1000}));
  const polys=[outline,[{x:1,y:3},{x:40,y:7},{x:3,y:99}],[],[{x:0,y:0}]];
  const points=outline.concat(Array.from({length:5000},(_,i)=>({x:i%273-128,y:i%2100-1050})));
  for(const inverted of [true,false]){
    const hit=selectionTest(polys,inverted);
    for(const p of points) assert.equal(hit(p),ref.exports.isPointInSelection(p,polys,inverted));
  }
});
