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
compile('projectCodec')(codec, require);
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
      .map(m => m.entries.map(e => e.layer ? e.layer.id : 'reuse:' + e.reuse)),
    run(delay = 0) {
      const next = [...timers].find(([, timer]) => timer.delay === delay);
      assert.ok(next, 'expected scheduled callback');
      timers.delete(next[0]);
      next[1].fn();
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
  assert.deepEqual(f.batches(), [[0, 1]]);
  for (let i = 0; i < 3; i++) f.run();
  assert.deepEqual(f.batches(), [[0, 1], [2], [3], [4]]);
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
  assert.deepEqual(delta.filter(m => m.entries).flatMap(m => m.entries.map(e => e.layer ? e.layer.id : 'reuse:' + e.reuse)), ['reuse:0', 1, 'reuse:2']);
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
