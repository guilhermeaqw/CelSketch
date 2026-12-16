const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { stripTypeScriptTypes } = require('node:module');
const { nextRecordingStep } = require('../electron/recordingSteps.ts');

// Exercise the actual IPC callbacks without starting Electron or reading dist.
const source = require('node:fs').readFileSync(require.resolve('../electron/main.ts'), 'utf8');
const handlers = {};
for (const name of ['file:getNextStepNumber', 'file:writeFrameToDir']) {
  const start = source.indexOf("ipcMain.handle('" + name + "'");
  assert.notEqual(start, -1);
  const handler = source.slice(start, source.indexOf('\n});', start) + 4);
  const sanitize = source.match(/function sanitizeFilename\([^]*?\n\}/)[0];
  const register = new Function('ipcMain','nextRecordingStep','fsp','path',
    stripTypeScriptTypes(sanitize + '\n' + handler));
  register({handle: (key, fn) => handlers[key] = fn}, nextRecordingStep, fs, path);
}

async function setup(t) {
  const dirPath = await fs.mkdtemp(path.join(os.tmpdir(), 'rec-steps-'));
  t.after(() => fs.rm(dirPath, {recursive:true, force:true}));
  const name = 'Scene/step_0001.jpg';
  const file = path.join(dirPath, name);
  const next = () => handlers['file:getNextStepNumber'](null, {dirPath, subFolder:'Scene'});
  const write = (text, target=name) => handlers['file:writeFrameToDir'](null, {
    dirPath, name:target, dataUrl:'data:image/jpeg;base64,' + Buffer.from(text).toString('base64')
  });
  return {dirPath, file, next, write};
}

test('transient read failure propagates and stale index cannot replace an existing JPEG', async t => {
  const {file,next,write} = await setup(t);
  assert.equal(await next(), 1);
  assert.equal((await write('original')).ok, true);
  const error = Object.assign(new Error('temporary read failure'), {code:'EIO'});
  t.mock.method(fs, 'readdir', async () => {throw error}, {times:1});
  await assert.rejects(next(), {code:'EIO'});
  const stale = await write('replacement');
  assert.equal(stale.ok, false);
  assert.match(stale.error, /EEXIST/);
  assert.equal(await fs.readFile(file,'utf8'), 'original');
  assert.equal(await next(), 2);
});

test('only one concurrent writer wins a REC index', async t => {
  const {file,write} = await setup(t);
  const results = await Promise.all([write('first'),write('second')]);
  assert.equal(results.filter(r=>r.ok).length, 1);
  assert.equal(await fs.readFile(file,'utf8'), results[0].ok ? 'first' : 'second');
});

test('legacy numbering and repeat PNG exports still work', async t => {
  const {dirPath,next,write} = await setup(t);
  await write('legacy','Scene/STEP_0010.JPEG');
  await write('unrelated','Scene/other_9999.jpg');
  assert.equal(await next(),11);
  const png = 'Scene/step_0012.png';
  for (const text of ['a','b']) assert.equal((await write(text,png)).ok,true);
  assert.equal(await fs.readFile(path.join(dirPath,png),'utf8'),'b');
  assert.equal(await next(),13);
});
