const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

// Load the production IPC handlers without starting Electron or using dist.
function setup() {
  const handlers = new Map();
  const writes = [];
  const ipcMain = { handle: (name, fn) => handlers.set(name, fn) };
  const dialog = { showSaveDialog: async () => ({ filePath: 'copy.celsketch' }) };
  const modules = {
    electron: { ipcMain, dialog },
    './atomicFileWriter': { writeFileAtomic: async (_, data) => writes.push(data) }
  };
  function load(id) {
    if (!id.startsWith('.')) return modules[id] ?? require(id);
    if (modules[id]) return modules[id];
    const file = path.resolve(__dirname, '../electron', id + '.ts');
    const source = fs.readFileSync(file, 'utf8');
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
    });
    const exports = {};
    new Function('exports', 'require', outputText)(exports, load);
    return modules[id] = exports;
  }
  load('./fileIpc').registerFileIpc({
    editor: () => ({}), isEditor: () => true, closing: () => false,
    recovery: {
      run: fn => fn(),
      save: async data => {
        writes.push(data);
        return { ok: true, savedToProject: false };
      }
    }
  });
  return {
    writes,
    invoke: (name, content, currentPath) => handlers.get('file:' + name)(null, { content, currentPath }),
    invokeRaw: (name, payload) => handlers.get('file:' + name)(null, payload)
  };
}

test('project saves and recovery reuse only the received IPC byte range', async () => {
  const { invoke, writes } = setup();
  const sender = Uint8Array.of(99, 80, 75, 3, 4, 88);
  const received = structuredClone(sender.subarray(1, 5));
  sender.fill(0);
  assert.equal((await invoke('saveProject', received, 'a.celsketch')).canceled, false);
  assert.equal((await invoke('saveProjectAs', received)).canceled, false);
  assert.equal((await invoke('autoSave', received, 'a.celsketch')).savedToProject, true);
  assert.equal((await invoke('autoSave', received)).savedToProject, false);
  assert.equal(writes.length, 4);
  for (const data of writes) {
    assert.ok(Buffer.isBuffer(data));
    assert.ok(data.buffer === received.buffer, 'unexpected copy of the IPC payload');
    assert.equal(data.byteOffset, received.byteOffset);
    assert.deepEqual([...data], [80, 75, 3, 4]);
  }
});

test('shared bytes are copied before asynchronous writes and legacy JSON stays text', async () => {
  const { invoke, writes } = setup();
  const shared = new Uint8Array(new SharedArrayBuffer(5));
  shared.set([9, 1, 2, 3, 9]);
  const saving = invoke('saveProject', shared.subarray(1, 4), 'a.celsketch');
  shared.fill(0);
  await saving;
  assert.deepEqual([...writes[0]], [1, 2, 3]);
  const json = '{"name":"ação"}';
  await invoke('autoSave', json);
  assert.equal(writes[1], json);
});

test('binary exports (MP4/GIF) reuse the IPC byte range; shared bytes are copied', async () => {
  const { invokeRaw, writes } = setup();
  const sender = Uint8Array.of(99, 0, 0, 0, 24, 102, 116, 121, 112, 88);
  const received = structuredClone(sender.subarray(1, 9));
  sender.fill(0);
  const res = await invokeRaw('saveBinaryFile', {
    defaultName: 'anim.mp4', filterName: 'MP4 Video', extensions: ['mp4'], bytes: received
  });
  assert.equal(res.canceled, false);
  assert.ok(Buffer.isBuffer(writes[0]));
  assert.ok(writes[0].buffer === received.buffer, 'unexpected copy of the export payload');
  assert.equal(writes[0].byteOffset, received.byteOffset);
  assert.deepEqual([...writes[0]], [0, 0, 0, 24, 102, 116, 121, 112]);

  const shared = new Uint8Array(new SharedArrayBuffer(5));
  shared.set([9, 1, 2, 3, 9]);
  await invokeRaw('saveBinaryFile', {
    defaultName: 'anim.gif', filterName: 'GIF', extensions: ['gif'], bytes: shared.subarray(1, 4)
  });
  assert.ok(writes[1].buffer !== shared.buffer, 'shared export bytes must be copied');
  assert.deepEqual([...writes[1]], [1, 2, 3]);
});

test('single PNG export decodes the data URL payload unchanged', async () => {
  const { invokeRaw, writes } = setup();
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
  const res = await invokeRaw('exportPng', {
    dataUrl: 'data:image/png;base64,' + png.toString('base64'), defaultName: 'frame.png'
  });
  assert.equal(res.canceled, false);
  assert.deepEqual(writes[0], png);
  // Input without the PNG prefix keeps the previous decode behavior.
  await invokeRaw('exportPng', { dataUrl: png.toString('base64'), defaultName: 'frame.png' });
  assert.deepEqual(writes[1], png);
});
