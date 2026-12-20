const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const JSZip = require('jszip');

function compile(name) {
  const path = require.resolve('../src/utils/' + name + '.ts');
  const source = fs.readFileSync(path, 'utf8').replace('import.meta.url', JSON.stringify('file:///app/main.js'));
  const { outputText } = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true
  } });
  return new Function('exports', 'require', 'self', 'Worker', 'window', 'performance', outputText);
}

const codec = {};
const codecRequire = require('node:module').createRequire(require.resolve('../src/utils/projectCodec.ts'));
compile('projectCodec')(codec, codecRequire);
const workerScript = compile('projectPack.worker');
const sender = compile('backgroundSave');

// Execute both ends of the real protocol with structured clones and a virtual clock.
function fixture(cost = () => 0) {
  const messages = [];
  const timers = new Map();
  let now = 0, serial = 0, terminated = 0, workers = 0;
  const clock = {
    setTimeout(fn, delay) {
      timers.set(++serial, { fn, delay });
      return serial;
    },
    clearTimeout(id) { timers.delete(id); }
  };
  class Worker {
    constructor() {
      workers++;
      this.scope = { postMessage: data => this.onmessage({ data }) };
      workerScript({}, id => {
        assert.equal(id, './projectCodec');
        return codec;
      }, this.scope);
    }
    postMessage(message) {
      const data = structuredClone(message);
      // Count cloned points now: the worker reassembles pieces by mutating
      // the shell stroke it received, which would inflate a later recount.
      if (data.entries) data.clonedPoints = data.entries.reduce((sum, e) =>
        sum + (e.points ? e.points.length
          : e.strokes ? e.strokes.strokes.reduce((n, s) => n + (s.points?.length ?? 0), 0)
          : e.layer ? Object.values(e.layer.frames).flat()
              .reduce((n, s) => n + (s.points?.length ?? 0), 0)
          : 0), 0);
      messages.push(data);
      now += cost(data);
      this.scope.onmessage({ data });
    }
    terminate() { terminated++; }
  }
  const api = {};
  sender(api, require, undefined, Worker, clock, { now: () => now });
  return {
    save: api.packInBackground, messages,
    workers: () => workers,
    batches: () => messages.filter(m => m.entries)
      .map(m => m.entries.map(e => e.layer ? e.layer.id
        : e.begin ? 'begin:' + e.begin.id
        : e.strokes ? 'strokes:' + e.strokes.frame + ':' + e.strokes.strokes.length
        : e.points ? 'points:' + e.points.length
        : e.end ? 'end' : 'reuse:' + e.reuse)),
    // Layer ids in arrival order, however they were split into pieces.
    sentIds: (from = 0) => messages.slice(from).filter(m => m.entries)
      .flatMap(m => m.entries.flatMap(e => e.layer ? [e.layer.id]
        : e.begin ? [e.begin.id] : 'reuse' in e ? ['reuse:' + e.reuse] : [])),
    // Point-equivalents cloned by one message: the main-thread block bound.
    messagePoints: () => messages.filter(m => m.entries).map(m => m.clonedPoints),
    run(delay = 0) {
      const next = [...timers].find(([, timer]) => timer.delay === delay);
      assert.ok(next, 'expected scheduled callback');
      timers.delete(next[0]);
      next[1].fn();
    },
    drain() {
      for (let guard = 0; [...timers.values()].some(t => t.delay === 0); guard++) {
        assert.ok(guard < 1000, 'send loop keeps yielding');
        this.run();
      }
    },
    done(expectedTerminated = 1) {
      // The reused worker is released after the idle window.
      if ([...timers.values()].some(t => t.delay === 180000)) this.run(180000);
      assert.equal(terminated, expectedTerminated);
      assert.equal(timers.size, 0);
    }
  };
}

const layer = (id, strokes = []) => ({ id, type: 'drawing', frames: { 1: strokes } });
const dense = id => layer(id, [{ tool: 'brush', points: Array.from({ length: 3000 }, (_, x) => ({ x, y: 1 })) }]);

test('dense layers and assets travel separately, preserving ZIP content and order', async () => {
  const f = fixture(m => m.entries ? 4 : 0);
  const picture = layer(3, [{ tool: 'image', points: [], imageDataUrl: 'data:image/png;base64,AQID' }]);
  const project = { name: 'test', layers: Object.freeze([layer(0), layer(1), dense(2), picture, dense(4)]) };
  const result = f.save(project);
  await Promise.resolve();
  assert.deepEqual(f.batches()[0].slice(0, 2), [0, 1], 'light layers still batch together');
  f.drain();
  assert.deepEqual(f.sentIds(), [0, 1, 2, 3, 4], 'order preserved across pieces');
  assert.ok(f.messagePoints().every(n => n <= 2048),
    'no message clones a whole dense layer: ' + f.messagePoints());
  assert.ok(!f.messages.some(m => m.entries?.some(e => e.layer?.id === 2 || e.layer?.id === 4)),
    'dense layers never travel whole');
  const actual = await JSZip.loadAsync(await result, { checkCRC32: true });
  const expected = await JSZip.loadAsync(await codec.packProjectToZip(project));
  assert.deepEqual(Object.keys(actual.files), Object.keys(expected.files));
  for (const file of Object.values(expected.files)) {
    if (!file.dir) assert.deepEqual(await actual.file(file.name).async('nodebuffer'), await file.async('nodebuffer'));
  }
  f.done();
});

test('header consumes the first time slice, light layers use fewer messages', async () => {
  const f = fixture(m => m.header ? 4 : 0);
  const layers = Array.from({ length: 100 }, (_, i) => layer(i));
  const result = f.save({ layers });
  await Promise.resolve();
  assert.deepEqual(f.messages, [{ id: 1, header: {}, headerKeys: [] }]);
  f.run();
  await result;
  assert.ok(f.batches().length < Math.ceil(layers.length / 16));
  assert.deepEqual(f.batches().flat(), layers.map(l => l.id));
  assert.deepEqual(f.messages.at(-1), { id: 1, count: 100 });
  f.done();
});

test('empty project still finalizes', async () => {
  const f = fixture();
  await f.save({ layers: [] });
  assert.deepEqual(f.messages, [{ id: 1, header: {}, headerKeys: [] }, { id: 1, count: 0 }]);
  f.done();
});

test('timeout prevents queued layers from reaching a terminated worker', async () => {
  const f = fixture(() => 5);
  const result = f.save({ layers: [dense(1)] });
  await Promise.resolve();
  f.run(120000);
  await assert.rejects(result, /timeout/);
  f.run();
  assert.equal(f.messages.length, 1);
  f.done();
});

test('second save reuses the worker and sends only what changed', async () => {
  const f = fixture();
  const a = layer(0), b = dense(1), c = layer(2);
  const board = { items: [{ src: 'data:image/png;base64,AQID' }] };
  await f.save({ name: 'x', referenceBoard: board, layers: [a, b, c] });
  const sent = f.messages.length;

  const changed = dense(1);
  const second = { name: 'x', referenceBoard: board, layers: [a, changed, c] };
  const bytes = await f.save(second);
  const delta = f.messages.slice(sent);
  assert.deepEqual(delta[0].header, {});
  assert.deepEqual(delta[0].headerKeys, ['name', 'referenceBoard']);
  assert.deepEqual(f.sentIds(sent), ['reuse:0', 1, 'reuse:2']);
  assert.equal(f.workers(), 1);
  const scene = async zip => (await JSZip.loadAsync(zip)).file('scene.json').async('string');
  assert.equal(await scene(bytes), await scene(await codec.packProjectToZip(second)));

  // Reordering reuses by identity too, and still packs the new order.
  const third = { name: 'y', referenceBoard: board, layers: [c, a] };
  const thirdBytes = await f.save(third);
  assert.deepEqual(f.batches().at(-1), ['reuse:2', 'reuse:0']);
  assert.equal(await scene(thirdBytes), await scene(await codec.packProjectToZip(third)));
  assert.equal(f.workers(), 1);
  f.done();
});

test('idle release drops the worker; the next save sends everything again', async () => {
  const f = fixture();
  const a = layer(0);
  await f.save({ name: 'x', layers: [a] });
  f.run(180000);
  const sent = f.messages.length;
  await f.save({ name: 'x', layers: [a] });
  assert.equal(f.workers(), 2);
  assert.deepEqual(f.messages[sent].header, { name: 'x' });
  assert.deepEqual(f.batches().at(-1), [0]);
  f.done(2);
});

test('one huge changed layer crosses in bounded pieces and reassembles exactly', async () => {
  const f = fixture(m => m.entries ? 4 : 0);
  const stroke = (n, seed) => ({ tool: 'brush', points: Array.from({ length: n }, (_, x) => ({ x: x + seed, y: seed })) });
  const huge = {
    id: 'active', type: 'drawing',
    frames: { 1: [stroke(20000, 0), stroke(300, 1)], 2: [], 3: [
      stroke(5000, 2), stroke(10, 3),
      { ...stroke(5000, 4), pressureMapping: { stamp: { frames: [] } } }
    ] }
  };
  const project = { name: 'huge', layers: [huge] };
  const result = f.save(project);
  await Promise.resolve();
  assert.ok(f.batches().length >= 1 && f.messagePoints()[0] <= 2048,
    'first slice already bounded: ' + f.messagePoints());
  f.drain();
  assert.ok(f.batches().length > 8, 'split across many slices: ' + f.batches().length);
  assert.ok(f.messagePoints().every(n => n <= 2048), 'every clone bounded: ' + f.messagePoints());
  const scene = async zip => (await JSZip.loadAsync(zip)).file('scene.json').async('string');
  assert.equal(await scene(await result), await scene(await codec.packProjectToZip(project)),
    'reassembled layer packs byte-identical scene.json (empty cel included)');

  // The reassembled revision is retained: saving it again sends only reuse.
  const sent = f.messages.length;
  await f.save(project);
  assert.deepEqual(f.sentIds(sent), ['reuse:0']);
  f.done();
});
