const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const ts = require('typescript');
const vm = require('node:vm');
const { saveFormat, imageBytes } = require('../electron/saveTarget.ts');

const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
const jpeg = 'data:image/jpeg;base64,/9j/2Q==';

test('extension, MIME and signature must agree', () => {
  assert.equal(saveFormat('test.CELSKETCH', false), 'project');
  assert.equal(imageBytes('test.JPG', jpeg)[0], 255);
  assert.equal(imageBytes('test.jpeg', jpeg)[0], 255);
  assert.equal(imageBytes('test.PNG', png)[0], 137);
  assert.throws(() => imageBytes('test.celsketch', png));
  assert.throws(() => imageBytes('test.jpg', png));
  assert.throws(() => imageBytes('test.png', 'data:image/png;base64,AAAA'));
  assert.throws(() => saveFormat('test.gif', false));
});

const source = fs.readFileSync(require.resolve('../src/utils/projectSave.ts'), 'utf8');
const js = ts.transpileModule(source, { compilerOptions: {
  module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020
}}).outputText;

function setup(path, target, ok = true) {
  const log = [];
  const state = {
    activeSceneId: 'a', openScenes: [{ id: 'a', dpi: 300 }], layers: [],
    currentFrame: 7, canvasWidth: 200, canvasHeight: 100, projectPath: path,
    isDirty: true, projectName: 'scene', postProcess: { enabled: true },
    markSceneSaved: (...args) => log.push(['saved', ...args])
  };
  const api = {
    pickSaveTarget: async (name, only) => { log.push(['pick', only]); return target },
    saveImageCopy: async (file, url) => {
      log.push(['copy', file, imageBytes(file, url)[0]]);
      return { ok, error: ok ? undefined : 'disk full' };
    },
    saveProject: async (_, filePath) => { log.push(['project', filePath]); return { filePath } },
    autoSave: async () => { log.push(['auto']); return { ok: true } },
    clearRecovery: async () => { log.push(['clear']); return { ok: true } }
  };
  const modules = {
    '../store/useHarmonyStore': { useHarmonyStore: { getState: () => state } },
    '../store/projectData': require('../src/store/projectData.ts'),
    './canvasPaper': { paperColor: () => null },
    './layerResolver': { exportImages: () => ({
      preload: async (_, a, b) => log.push(['preload', a, b]),
      release: () => log.push(['release'])
    }) },
    './canvasRenderer': { renderFrameToCanvas: (_, layers, ...args) => log.push(['frame', ...args]) },
    './pngDensity': require('../src/utils/pngDensity.ts'),
    './projectCodec': { packProjectToZip: async () => log.push(['pack']) },
    './previewCache': {}
  };
  const exports = {};
  vm.runInNewContext(js, { exports, require: id => modules[id], window: { harmonyAPI: api },
    localStorage: { getItem: () => null, setItem: () => log.push(['recent']) },
    FileReader: class { readAsDataURL(value) { this.result = value; this.onload(); } },
    document: { createElement: () => ({ toBlob: (done, mime) => done(mime === 'image/png' ? png : jpeg) }) }
  });
  exports.registerRecovery('a', 'recover');
  return { save: exports.saveProject, log, state };
}

for (const [mode, path, format] of [
  ['saveAs', 'a.celsketch', 'png'], ['save', null, 'jpeg'], ['copy', 'a.celsketch', 'jpeg']
]) test(mode + ' exports ' + format + ' without touching project or recovery', async () => {
  const filePath = 'frame.' + format;
  const { save, log, state } = setup(path, { format, filePath });
  assert.equal((await save(mode)).status, 'exported');
  assert.equal(state.isDirty, true);
  assert.equal(state.projectPath, path);
  assert.deepEqual(log, [
    ['pick', mode === 'copy'], ['preload', 7, 7],
    ['frame', 7, 200, 100, format === 'png' ? null : '#ffffff', true, state.postProcess],
    ['copy', filePath, format === 'png' ? 137 : 255], ['release']
  ]);
});

test('cancel and write error leave project pending', async () => {
  const canceled = setup(null, {});
  assert.equal((await canceled.save('save')).status, 'canceled');
  assert.deepEqual(canceled.log, [['pick', false]]);
  const failed = setup(null, { filePath: 'x.png', format: 'png' }, false);
  assert.equal((await failed.save('saveAs')).error, 'disk full');
  assert.deepEqual(failed.log.at(-1), ['release']);
  assert.equal(failed.state.isDirty, true);
});

test('project Save As, direct Save, close and autosave retain project semantics', async () => {
  for (const mode of ['saveAs', 'save', 'close', 'auto']) {
    const { save, log } = setup('a.celsketch', { filePath: 'b.celsketch', format: 'project' });
    assert.equal((await save(mode)).status, mode === 'auto' ? 'auto' : 'saved');
    assert.equal(log.some(x => x[0] === 'pick'), mode === 'saveAs');
    if (mode !== 'auto') {
      assert.equal(log.find(x => x[0] === 'saved')[3], mode === 'saveAs' ? 'b.celsketch' : 'a.celsketch');
    }
  }
});
