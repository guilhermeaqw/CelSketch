'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const JSZip = require('jszip');
const { options, fixture } = require('./qa-smudge-temporal.cjs');
const { source, point, measure } = require('./smudge-clock.cjs');
const { stats, summarize } = require('./smudge-stats.cjs');

test('matrix and restricted CLI', () => {
  assert.equal(options([]).scenarios.length, 8);
  assert.deepEqual(options(['--brush=Arrasto','--hz=240','--seconds=60','--rounds=30']),
    { scenarios:[{brush:'Arrasto',hz:240,seconds:60}], rounds:30, fixtureOnly:false });
  for (const arg of ['--seconds=10','--hz=60','--rounds=0','--brush=Pen','--post'])
    assert.throws(() => options([arg]));
});

test('synthetic fixture is deterministic, layered and contains contrasting pigment', async () => {
  const bytes = await fixture();
  assert.deepEqual(await fixture(),bytes);
  const zip = await JSZip.loadAsync(bytes,{checkCRC32:true});
  const scene = JSON.parse(await zip.file('scene.json').async('string'));
  assert.deepEqual([scene.width,scene.height,scene.layers.length],[2184,1920,58]);
  assert.equal(scene.layers.filter(l => l.type === 'folder').length,3);
  assert.equal(scene.activeLayerId,scene.layers[2].id);
  assert.equal(new Set(scene.layers[2].frames[1].map(s => s.color)).size,3);
});

test('same timed path at both rates, with pressure, crossings and exact repeats', () => {
  for (let i=0;i<=2400;i++) {
    assert.deepEqual(point(i,120),point(i*2,240));
    assert.deepEqual(point(i,120),point(i+600,120));
  }
  const mid = point(300,120);
  assert(Math.hypot(mid.x,mid.y)<1e-8);
  assert(mid.pressure < point(0,120).pressure);
});

test('worker catches up on absolute deadlines without renderer ticks', () => {
  let time = 0;
  const messages = [], timers = [];
  const self = { postMessage:m => messages.push(m) };
  vm.runInNewContext('('+source+')()', { self, performance:{timeOrigin:1234,now:()=>time},
    setTimeout:(fn,ms)=>timers.push({fn,ms}) });
  assert.equal(messages.shift(),'ready');
  self.onmessage({data:{seconds:60,hz:240,start:1234}});
  time = 105;
  timers.shift().fn();
  assert.equal(messages.length,12);
  while (timers.length) {
    const {fn,ms} = timers.shift();
    time+=ms;
    fn();
  }
  assert.equal(messages.length,7200);
  messages.forEach((m,i) => assert.equal(m.batch,i+1));
  assert.equal(messages.at(-1).sent,61234);
});

test('nearest ranks, inclusive pauses and empty intervals', () => {
  assert.deepEqual(stats(Array.from({length:100},(_,i)=>100-i)),
    {count:100,p50:50,p95:95,p99:99,max:100,pauses50:51,pauses100:1});
  assert.equal(stats([]).p95,null);
});

test('scheduled slots, drain and crossing pause are kept separate', () => {
  const config = {seconds:20,hz:240};
  const moves = Array.from({length:2400},(_,i)=>{
    const sent = (i+1)*1000/120+1;
    return {sent,received:sent+10,ms:2,consumed:true};
  });
  const raw = {moves,frames:[10,20,4999,5000,15000,19999,20010],downMs:1,
    up:20020,upMs:30,after:[40,60,1010],
    calls:[4999,5000,20000,20021,20061].map(at=>({at,name:'getImageData',pixels:12,ms:2}))};
  const report = summarize(config,raw);
  assert.equal(report.segments.length,4);
  for (const b of report.segments) {
    assert.equal(b.samples,1200);
    assert.equal(b.coalesced,600);
    assert.equal(b.queueMs.p95,10);
    assert(Math.abs(b.scheduledLagMs.p95-11-1000/240)<1e-8);
    assert.equal(b.producerDelayMs.p95,1);
  }
  assert.equal(report.segments[0].frameMs.count,3);
  assert.equal(report.segments[1].frameMs.count,1);
  assert.equal(report.segments[2].frameMs.p95,null);
  assert.equal(report.drain.durationMs,20);
  assert.equal(report.release.crossingFrameMs,50);
  assert(report.release.pause50);
  assert.equal(report.release.readPixels,12);
  assert.equal(report.nextSecond.frameMs.max,950);
  assert.equal(report.nextSecond.readPixels,12);
  assert.throws(()=>summarize(config,{...raw,moves:moves.slice(1)}));
});

test('renderer emits timestamped pairs and releases once even without active frames', async () => {
  const events = [];
  let time = 0, terminated = false;
  class Worker {
    constructor() { queueMicrotask(()=>this.onmessage({data:'ready'})); }
    postMessage({start,seconds}) {
      queueMicrotask(() => this.send(start,seconds));
    }
    send(start,seconds) {
      for (let batch=1;batch<=seconds*120;batch++) {
        time = start + batch*1000/120;
        this.onmessage({data:{batch,sent:time}});
      }
    }
    terminate() { terminated=true; }
  }
  class CanvasRenderingContext2D { getImageData() { return {width:2,height:3}; } }
  const ctx = new CanvasRenderingContext2D();
  const read = ctx.getImageData;
  const canvas = { isConnected:true, getBoundingClientRect:()=>({left:0,top:0,width:800,height:600}),
    dispatchEvent(e) { events.push(e); e.getCoalescedEvents?.(); ctx.getImageData(); } };
  const execute = vm.runInNewContext('('+measure+')',{ Worker, URL, Blob, CanvasRenderingContext2D,
    document:{querySelector:()=>canvas}, performance:{timeOrigin:0,now:()=>time},
    PointerEvent:class {constructor(type,args){ Object.assign(this,{type},args); }},
    requestAnimationFrame:fn=>{ if (fn.name!=='tick') { time+=20; queueMicrotask(fn); } },
    cancelAnimationFrame:()=>{} });
  const raw = await execute({seconds:20,hz:240},source,point);
  assert.equal(events.length,2402);
  assert.equal(events[0].type,'pointerdown');
  assert.equal(events.at(-1).type,'pointerup');
  assert.equal(events.at(-1).pressure,0);
  const samples = events[1].getCoalescedEvents();
  assert.equal(samples[0].timeStamp,1000/240);
  assert.equal(samples[1].timeStamp,1000/120);
  assert.equal(raw.after[0],20);
  assert.equal(raw.calls.length,2402);
  assert.equal(raw.calls[0].pixels,6);
  assert.equal(ctx.getImageData,read);
  assert(terminated);
});
