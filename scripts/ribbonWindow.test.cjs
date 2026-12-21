const {test}=require('node:test');
const assert=require('node:assert/strict');
const {buildSync}=require('esbuild');
function load(entry){
  const mod={exports:{}};
  const js=buildSync({entryPoints:[entry],bundle:true,format:'cjs',write:false}).outputFiles[0].text;
  new Function('module','exports',js)(mod,mod.exports);
  return mod.exports;
}
const {RibbonWindow}=load('src/utils/ribbonWindow.ts');
const {smoothPoints,subdivideCurve}=load('src/utils/brushGeometry.ts');
const {visibleRuns}=load('src/components/canvas/visualStroke.ts');
for(const smoothing of [0,35,80])for(const factor of [1,.22]){
  test('bounded viewport curve matches full replay at '+smoothing+' / '+factor,()=>{
    const window=new RibbonWindow(smoothing,factor), points=[], prior=[];
    const matrix={a:1,b:0,c:0,d:1,e:0,f:0};
    for(let i=0;i<12000;i++){
      points.push({x:400+100*Math.sin(i*.028),y:410+90*Math.sin(i*.017),
        elapsedMs:i*4,pressure:.5+.45*Math.sin(i*.039)});
      if(i%5!==0 && i!==11999)continue;
      const out=window.advance(points);
      if(!out)continue;
      assert.ok(window.retained<=13);
      if(i<180 || i%2000===0 || i===11999){
        const [run]=visibleRuns(points,matrix,1024,1024,32,factor);
        const expected=subdivideCurve(smoothPoints(run,smoothing));
        const actual=prior.concat(out.curve);
        assert.equal(actual.length,expected.length,'sample '+i);
        assert.deepEqual(actual,expected);
      }
      prior.push(...out.curve.slice(0,out.sealed));
    }
    assert.ok(prior.length>1000);
  });
}
