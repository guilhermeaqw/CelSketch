// node scripts/qa-pick86.cjs (QA_APP_ROOT overrides the unpacked release's app.asar)
'use strict';
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(process.env.QA_APP_ROOT ||
  path.join(__dirname, '../release-celsketch/win-unpacked/resources/app.asar'));
process.env.QA_APP_ROOT = root;
const count = 502;
const rounds = Number(process.env.QA_ROUNDS || 20);
assert.ok(Number.isSafeInteger(rounds) && rounds > 0, 'Invalid QA_ROUNDS');
assert.ok(!process.argv.some(arg => arg.startsWith('--layers=') && arg !== '--layers=502'));
if (!process.argv.includes('--layers=502')) process.argv.push('--layers=502');

const {launch, electronMain, targets, pick} = require('./qa-graphics83.cjs');

function p95(values) {
  assert.ok(values.length === rounds && values.every(v => Number.isFinite(v) && v >= 0));
  return +values.sort((a,b) => a-b)[Math.ceil(.95 * values.length)-1].toFixed(2);
}

async function exercise(app, win) {
  const wc = win.webContents;
  const js = code => wc.executeJavaScript(code);
  async function wait(code) {
    const end = Date.now() + 45000;
    do {
      const result = await js(code);
      if (result) return result;
      await new Promise(resolve => setTimeout(resolve, 100));
    } while (Date.now() < end);
    throw Error('Timeout: ' + code.slice(0,100));
  }
  await win.loadFile(path.join(root, 'dist/index.html'));
  win.show();
  win.focus();
  wc.focus();
  await wait("document.querySelectorAll('.panel-layers .layer-entry').length === 502");
  await wait('(' + targets + ')()');
  await new Promise(resolve => setTimeout(resolve, 1500));
  const points = await wait('(' + targets + ')()');
  const samples = { deep: [], shallow: [] };
  const hint = "document.querySelector('.stage-status')?.textContent.includes('D + Clique')";
  for (let i = 0; i <= rounds; i++) {
    for (const [depth, point, id] of [
      ['deep', points[0], 'stress-500'], ['shallow', points[1], 'background']
    ]) {
      wc.focus();
      wc.sendInputEvent({ type: 'keyDown', keyCode: 'D' });
      try {
        await wait(hint);
        const sample = await js('(' + pick + ')(...' + JSON.stringify([point,id]) + ')');
        assert.ok(sample.expected === id && sample.visibleMs >= sample.dispatchMs);
        if (i) samples[depth].push(sample);
        else console.log(JSON.stringify({ warmup: depth, ...sample }));
      } catch (error) {
        console.error({ round: i, depth, focused: wc.isFocused(), held: await js(hint) });
        throw error;
      } finally {
        wc.sendInputEvent({ type: 'keyUp', keyCode: 'D' });
      }
      await wait('!(' + hint + ')');
    }
  }
  // Both latencies start at pointerdown. Visible includes the frame after
  // the expected active row appears in the DOM (a presentation proxy).
  const summary = rows => ({
    n: rows.length, dispatchP95Ms: p95(rows.map(r => r.dispatchMs)),
    visibleP95Ms: p95(rows.map(r => r.visibleMs))
  });
  console.log(JSON.stringify({ result: 'PASS', root, layers: count,
    deep: summary(samples.deep), shallow: summary(samples.shallow) }));
}

if (process.versions.electron) electronMain(exercise);
else launch(__filename).catch(error => { console.error(error); process.exitCode = 1; });
