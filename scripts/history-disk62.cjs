'use strict';
// Node 24. One synthetic layer, one frame, no Electron.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {execFileSync} = require('node:child_process');
const {pushHistory, appendHistoryStrokes} = require('../src/store/historyBudget.ts');
const cases = {append:320, replace:120, image:96};
const mib = bytes => +(bytes / 1048576).toFixed(3);
const [scenario, mode] = process.argv.slice(2);

if (!scenario) {
  console.log(process.version, process.platform, process.arch);
  for (const name of Object.keys(cases)) {
    for (const policy of ['ram','disk']) {
      const rows = Array.from({length:3}, () => JSON.parse(execFileSync(process.execPath,
        ['--expose-gc', __filename, name, policy], {encoding:'utf8'})));
      const median = key => rows.map(row=>row[key]).sort((a,b)=>a-b)[1];
      console.log(name, policy, JSON.stringify(Object.fromEntries(
        Object.keys(rows[0]).map(key=>[key,median(key)]))));
    }
  }
} else {
  assert(Object.hasOwn(cases, scenario) && ['ram','disk'].includes(mode) && global.gc);
  console.log(JSON.stringify(run()));
}

function stroke(i) {
  if (scenario === 'image') {
    const data = createHash('shake256',{outputLength:576*1024}).update(String(i)).digest('base64');
    return {id:String(i),tool:'image',imageDataUrl:'data:image/png;base64,'+data,points:[]};
  }
  const points = Array.from({length:scenario==='append'?128:2048}, (_,j)=>({
    x:i+j/8, y:200+100*Math.sin((i+j)/30),pressure:(j%100)/100,elapsedMs:j*4
  }));
  return {id:String(i),tool:'pen',size:12,color:'#123456',points};
}
function frame(strokes) {
  return {layers:[{id:'ink',frames:{1:strokes}}],activeLayerId:'ink',selectedLayerIds:['ink']};
}
function heap() {
  global.gc();
  global.gc();
  return process.memoryUsage().heapUsed;
}
function run() {
  const disk = mode === 'disk';
  const dir = disk && fs.mkdtempSync(path.join(os.tmpdir(),'cel-history62-'));
  const file = disk && path.join(dir,'archive.bin');
  let fd;
  try {
    if (disk) fd = fs.openSync(file,'wx+');
    const index = [], blobs = new Map();
    let pos = 0, naive = 0;
    function write(value) {
      const data = Buffer.from(JSON.stringify(value));
      const start = pos;
      fs.writeFileSync(fd,data);
      pos += data.length;
      return [start,data.length];
    }
    function read([start,length]) {
      const data = Buffer.alloc(length);
      assert.equal(fs.readSync(fd,data,0,length,start),length);
      return JSON.parse(data.toString());
    }
    function archive(snapshot) {
      const refs = snapshot.layers[0].frames[1].map(s=>{
        // Synthetic IDs uniquely identify immutable versions.
        if (!blobs.has(s.id)) blobs.set(s.id,write(s));
        return blobs.get(s.id);
      });
      naive += Buffer.byteLength(JSON.stringify(frame([]))) + Math.max(0,refs.length-1)
        + refs.reduce((sum,ref)=>sum+ref[1],0);
      index.push(write(frame(refs)));
    }
    const count = cases[scenario];
    let stack = [], live = frame([]);
    const baseline = heap();
    for (let i=0;i<count;i++) {
      stack = pushHistory(stack,live);
      if (disk && stack.length>16) archive(stack.shift());
      live = frame(scenario==='append'
        ? appendHistoryStrokes(live.layers[0].frames[1],[stroke(i)]) : [stroke(i)]);
    }
    if (disk) {
      fs.fsyncSync(fd);
      assert.equal(fs.fstatSync(fd).size,pos);
      assert.equal(stack.length+index.length,count);
    }
    const used = heap();
    const result = {hot:stack.length,cold:index.length,heapMiB:mib(used-baseline),
      fileMiB:mib(pos),fullJsonMiB:mib(naive)};
    const timings = [];
    for (let i=index.length-1;i>=0;i--) {
      const start = performance.now();
      const snapshot = read(index[i]);
      const frames = snapshot.layers[0].frames;
      frames[1] = frames[1].map(read);
      timings.push(performance.now()-start);
      const expected = scenario==='append' ? Array.from({length:i},(_,j)=>stroke(j))
        : i ? [stroke(i-1)] : [];
      assert.equal(JSON.stringify(snapshot)===JSON.stringify(frame(expected)),true,'restore '+i);
    }
    timings.sort((a,b)=>a-b);
    result.p95ms = +(timings[Math.ceil(.95*timings.length)-1]??0).toFixed(3);
    assert.equal(live.layers[0].frames[1].at(-1).id,String(count-1));
    assert.equal(stack.at(-1).layers[0].frames[1].at(-1).id,String(count-2));
    assert.equal(blobs.size,Math.max(0,index.length-1));
    return result;
  } finally {
    if (fd !== undefined) {
      fs.closeSync(fd);
      fs.unlinkSync(file);
    }
    if (dir) fs.rmdirSync(dir);
  }
}
