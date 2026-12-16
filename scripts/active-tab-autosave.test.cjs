const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { RecoveryStore } = require('../electron/recovery.ts');

// Each session has fresh store and save modules. Only browser services and IPC
// are simulated. Load source in memory without a renderer or Electron build.
const scripts = new Map();
function session(harmonyAPI = {}) {
  const context = vm.createContext({
    window: { harmonyAPI, addEventListener() {}, setTimeout() {}, clearTimeout() {} },
    localStorage: { getItem: () => null, setItem() {} },
    Image: class {}, crypto: require('node:crypto'), console, Uint8Array, atob, btoa
  });
  const modules = new Map();
  function load(file) {
    if (!file.endsWith('.ts')) file += '.ts';
    if (modules.has(file)) return modules.get(file);
    if (!scripts.has(file)) {
      const { outputText } = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true }
      });
      scripts.set(file, new vm.Script('(function(exports, require) {\n' + outputText + '\n})', { filename: file }));
    }
    const exports = {};
    modules.set(file, exports);
    scripts.get(file).runInContext(context)(exports, id =>
      id.startsWith('.') ? load(path.resolve(path.dirname(file), id)) : require(id));
    return exports;
  }
  const src = path.resolve(__dirname, '../src');
  const { useHarmonyStore } = load(path.join(src, 'store/useHarmonyStore'));
  const { saveProject } = load(path.join(src, 'utils/projectSave'));
  const { openProject } = load(path.join(src, 'utils/openProject'));
  return { state: useHarmonyStore.getState, saveProject, openProject };
}

test('autosave of A survives switching to dirty B and reopening recovery in a fresh session', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cel-active-tab-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const recovery = new RecoveryStore(root);
  const started = Promise.withResolvers();
  const resume = Promise.withResolvers();
  const { state, saveProject } = session({
    async autoSave(bytes, currentPath, sceneId, name) {
      started.resolve({ currentPath, sceneId, name });
      await resume.promise;
      return recovery.run(() => recovery.save(Buffer.from(bytes), currentPath, sceneId, name));
    },
    clearRecovery: id => recovery.run(() => recovery.clear(id))
  });
  function create(name, x) {
    state().createNewScene(name, 640, 480, 24);
    state().addStroke({ id: 'ink-' + name, tool: 'brush', size: 3, points: [{ x, y: 7, pressure: 0.6 }] });
    return state().activeSceneId;
  }
  const a = create('A', 12);
  const b = create('B', 78);
  const bLayers = state().layers;
  state().switchSceneTab(a);
  assert.equal(state().openScenes.find(tab => tab.id === a).layers.length, 0);
  const expected = JSON.stringify(state().layers);
  assert.match(expected, /"ink-A"/);
  const saving = saveProject('auto');
  const request = await Promise.race([started.promise, saving]);
  assert.deepEqual(request, { currentPath: null, sceneId: a, name: 'A' });
  state().switchSceneTab(b);
  resume.resolve();
  assert.equal((await saving).status, 'auto');
  assert.equal(state().activeSceneId, b);
  assert.equal(state().layers, bLayers);
  assert.equal(state().isDirty, true);
  assert.equal(JSON.stringify(state().openScenes.find(tab => tab.id === a).layers), expected);

  const reopened = new RecoveryStore(root);
  const entries = await reopened.list();
  assert.deepEqual(entries.map(entry => entry.name), ['A']);
  const payload = await reopened.read(entries[0].recoveryId);
  assert.ok(payload.bytes?.length);
  const fresh = session();
  const project = await fresh.openProject(payload);
  fresh.state().loadProjectData(project, null);
  assert.equal(fresh.state().projectName, 'A');
  assert.equal(JSON.stringify(fresh.state().layers), expected);
});
