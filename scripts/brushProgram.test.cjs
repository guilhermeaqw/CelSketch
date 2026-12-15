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
const dryModule={exports:{}};
new Function('module',buildSync({entryPoints:['src/utils/dryBrushes.ts'],bundle:true,write:false,format:'cjs'}).outputFiles[0].text)(dryModule);
for(const id of dryModule.exports.dryIds)test(id+' uses every node and reproduces its dry stroke',()=>{
  const {graph,positions}=dryModule.exports.dryGraph(id);
  const seen=new Set();
  function visit(index){
    if(seen.has(index))return;
    seen.add(index);
    if(index<3)return;
    const n=graph.nodes[index-3];
    if(['math','mix'].includes(n.kind)){
      for(const parent of n.inputs){assert.ok(parent<index);visit(parent)}
    }
  }
  const channels=[...graph.outputs];
  if(graph.shape!==undefined)channels.push(graph.shape);
  for(const channel of channels){
    visit(channel);
    const program=compileProgram(graph,channel,inputs);
    const snapshot=JSON.parse(JSON.stringify(program));
    for(let i=0;i<=100;i++){
      const args=[i/100,i,0,41,i*10];
      const v=evaluate(program,...args);
      assert.ok(v>=0&&v<=1);
      assert.equal(v,evaluate(snapshot,...args));
    }
  }
  assert.equal(seen.size,graph.nodes.length+3);
  assert.equal(positions.length,graph.nodes.length+4);
  assert.equal(new Set(graph.nodes.map(n=>n.kind)).size,6);
});

test('cached instructions preserve replay across interleaved programs and growing code',()=>{
  const ramp=[{kind:'time',wave:'ramp',frequency:1,amount:1}];
  const pulse=[{kind:'time',wave:'pulse',frequency:1,amount:1}];
  for(const ms of [100,750,250,1500]){
    const phase=(ms/1000)%1;
    assert.equal(evaluate(ramp,0,0,0,0,ms),1-(1-phase));
    assert.equal(evaluate(pulse,0,0,0,0,ms),phase<.5?1:0);
  }
  ramp.push({kind:'math',a:0,b:0,op:'multiply',weight:1});
  assert.equal(evaluate(ramp,0,0,0,0,500),.25);
});
