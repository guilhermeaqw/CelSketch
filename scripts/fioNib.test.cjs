const {test}=require('node:test');
const assert=require('node:assert/strict');
const mod={exports:{}};
new Function('module',require('esbuild').buildSync({entryPoints:['src/utils/fioNib.ts'],
  bundle:true,write:false,format:'cjs'}).outputFiles[0].text)(mod);
const {shapeFio}=mod.exports;
test('Fio uses a finer cross stroke without changing coordinates or stabilizer pressure',()=>{
  const raw=[{x:0,y:0},{x:10,y:0,pressure:.75},{x:10,y:10,pressure:.75}];
  const points=raw.slice();
  shapeFio(points,1,11);
  assert.ok(points[1].pressure<points[2].pressure);
  assert.ok(points[2].pressure<=.75);
  assert.equal(raw[1].pressure,.75);
  assert.deepEqual(points.map(p=>[p.x,p.y]),raw.map(p=>[p.x,p.y]));
});
test('Fio keeps the sealed prefix and gives identical results across pointer batching',()=>{
  const points=Array.from({length:2400},(_,i)=>({x:i*.7,y:Math.sin(i/12)*12,pressure:i%120/120}));
  const entire=points.slice(),batched=[];
  shapeFio(entire,1,11);
  for(let i=0;i<points.length;i+=8){
    const previous=batched[i-1];
    batched.push(...points.slice(i,i+8));
    shapeFio(batched,i,11);
    assert.equal(batched[i-1],previous);
  }
  assert.deepEqual(entire,batched);
});