const {test}=require('node:test');
const assert=require('node:assert/strict');
const {buildSync}=require('esbuild');
const code=buildSync({entryPoints:['src/utils/brushProgram.ts'],bundle:true,write:false,format:'cjs'}).outputFiles[0].text;
const api={exports:{}};
new Function('module',code)(api);
const {compileProgram,evaluate}=api.exports;
const inputs=[[1/3,2/3],[1,1],[0,0]];
test('six saturated operations with shared inputs',()=>{
  for(const [op,expected] of Object.entries({multiply:.109375,add:1,subtract:.75,difference:.75,min:.125,max:.875})){
    const program=compileProgram({nodes:[{kind:'math',inputs:[1,2],op,percent:50}]},3,inputs);
    assert.equal(evaluate(program,.5,0,0,0),expected);
  }
});
for(const kind of ['noise','random'])test(kind+' survives JSON and varies by position and stroke seed',()=>{
  const program=compileProgram({nodes:[{kind,scale:8,percent:80,seed:12},{kind:'math',inputs:[3,3],op:'multiply',percent:50}]},4,inputs);
  assert.equal(program.length,2);
  const restored=JSON.parse(JSON.stringify(program));
  const v=(x,seed=9)=>evaluate(restored,.7,x,3,seed);
  assert.equal(v(2),evaluate(program,.7,2,3,9));
  assert.notEqual(v(2),v(20));
  assert.notEqual(v(2),v(2,4));
  assert.equal(v(2)===v(3),kind==='random');
  for(let i=-500;i<500;i++)assert.ok(v(i)>=0&&v(i)<=1);
});
for(const [wave,expected] of Object.entries({
  sine:[1,.5,0,.5,1],triangle:[0,.5,1,.5,0],ramp:[0,.25,.5,.75,0],pulse:[1,1,0,0,1]
}))test('Timed brush '+wave+' repeats after 500ms and survives replay',()=>{
  const program=compileProgram({nodes:[
    {kind:'time',frequency:2,percent:100,wave},
    {kind:'math',inputs:[0,3],op:'multiply',percent:100}
  ]},4,inputs);
  const replay=JSON.parse(JSON.stringify(program));
  expected.forEach((v,i)=>{
    assert.ok(Math.abs(evaluate(replay,.8,1,1,0,i*125)-.8*v)<1e-9);
  });
});
