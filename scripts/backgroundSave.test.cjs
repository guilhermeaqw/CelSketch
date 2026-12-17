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
  let now = 0, serial = 0, terminated = 0;
  const clock = {
    setTimeout(fn, delay) {
      timers.set(++serial, { fn, delay });
      return serial;
    },
    clearTimeout(id) { timers.delete(id); }
  };
  class Worker {
    constructor() {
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
    batches: () => messages.filter(m => m.layers).map(m => m.layers.map(l => l.id)),
    run(delay = 0) {
      const next = [...timers].find(([, timer]) => timer.delay === delay);
      assert.ok(next, 'expected scheduled callback');
      timers.delete(next[0]);
      next[1].fn();
    },
    done() {
      assert.equal(terminated, 1);
      assert.equal(timers.size, 0);
    }
  };
}

const layer = (id, strokes = []) => ({ id, type: 'drawing', frames: { 1: strokes } });
const dense = id => layer(id, [{ tool: 'brush', points: Array.from({ length: 3000 }, (_, x) => ({ x, y: 1 })) }]);

test('dense layers and assets travel separately, preserving ZIP content and order', async () => {
  const f = fixture(m => m.layers ? 4 : 0);
  const picture = layer(3, [{ tool: 'image', points: [], imageDataUrl: 'data:image/png;base64,AQID' }]);
  const project = { name: 'test', layers: Object.freeze([layer(0), layer(1), dense(2), picture, dense(4)]) };
  const result = f.save(project);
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
  assert.deepEqual(f.messages, [{ header: {} }]);
  f.run();
  await result;
  assert.ok(f.batches().length < Math.ceil(layers.length / 16));
  assert.deepEqual(f.batches().flat(), layers.map(l => l.id));
  assert.deepEqual(f.messages.at(-1), { count: 100 });
  f.done();
});

test('empty project still finalizes', async () => {
  const f = fixture();
  await f.save({ layers: [] });
  assert.deepEqual(f.messages, [{ header: {} }, { count: 0 }]);
  f.done();
});

test('timeout prevents queued layers from reaching a terminated worker', async () => {
  const f = fixture(() => 5);
  const result = f.save({ layers: [dense(1)] });
  f.run(120000);
  await assert.rejects(result, /timeout/);
  f.run();
  assert.equal(f.messages.length, 1);
  f.done();
});
