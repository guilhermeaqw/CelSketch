'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { zoomBurst } = require('./zoomBurst.cjs');

const config = { layers: 502, cpu: true, masks: true, postLayer: true, pairs: 10,
  wheel: { count: 16, intervalMs: 8, settleMs: 3000, stallMs: 50 } };

// Runs in the renderer. Read the HUD only outside the timed interval.
async function scenario(burst, { pairs, wheel }) {
  const zoom = () => {
    const label = document.querySelector('.stage-status')?.textContent;
    const value = Number(/Zoom:\s*(\d+)%/.exec(label)?.[1]);
    if (!value) throw Error('Missing zoom percentage');
    return value;
  };
  const initial = zoom();
  const samples = [];
  for (let i = 0; i <= pairs; i++) {
    const pair = {};
    for (const direction of ['in', 'out']) {
      const before = zoom();
      const result = await burst({ ...wheel, deltaY: direction === 'in' ? -10 : 10 });
      if (result.twoFramesAfterMs === null) throw Error('Zoom timeout: ' + JSON.stringify(result));
      const after = zoom();
      if (direction === 'in' ? after <= before : after >= before || after !== initial)
        throw Error('Unexpected zoom ' + direction + ': ' + before + ' -> ' + after);
      pair[direction] = { before, after, ...result };
    }
    if (i) samples.push(pair);
  }
  return samples;
}

async function exercise(app, win) {
  const { targets } = require('./qa-graphics83.cjs');
  const js = code => win.webContents.executeJavaScript(code);
  const errors = [];
  win.webContents.on('console-message', (_, details, message) => {
    if (details?.level === 'error' || details === 3) errors.push(details?.message ?? message);
  });
  const root = process.env.QA_APP_ROOT;
  await win.loadFile(path.join(root, 'dist/index.html'));
  const deadline = Date.now() + 45000;
  while (!await js("document.querySelectorAll('.panel-layers .layer-entry').length === " +
      config.layers + ' && (' + targets + ')()')) {
    assert(Date.now() < deadline, 'Zoom fixture did not load');
    await new Promise(resolve => setTimeout(resolve, 120));
  }
  await new Promise(resolve => setTimeout(resolve, 1500));
  const samples = await js('(' + scenario + ')(' + zoomBurst + ',' + JSON.stringify(config) + ')');
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ result: 'ZOOM_PASS', config, samples,
    version: require(path.join(root, 'package.json')).version,
    electron: process.versions.electron, gpu: app.getGPUFeatureStatus().gpu_compositing }));
}

module.exports = { scenario, config };
if (process.versions.electron || require.main === module) {
  process.env.QA_APP_ROOT = path.resolve(process.env.QA_APP_ROOT || 'release-celsketch/win-unpacked/resources/app.asar');
  process.env.QA_CPU_ONLY = '1';
  delete process.env.QA_DENSE_WIDTH;
  if (!process.versions.electron) {
    assert(process.argv.slice(2).every(arg => arg === '--fixture-only'), 'Only --fixture-only is supported');
    process.argv.push('--layers=' + config.layers, '--post', '--post-layer', '--masks');
  }
  const { launch, electronMain } = require('./qa-graphics83.cjs');
  if (process.versions.electron) electronMain(exercise,true);
  else launch(__filename).catch(error => { console.error(error); process.exitCode = 1; });
}
