const path = require('node:path');
const { selectionBytes } = require('./fixture.cjs');

const sizes = [1, 2, 502];

function summarize(samples) {
  if (samples.length !== 16 || samples.some(ms => !Number.isFinite(ms) || ms < 0)) {
    throw Error('Invalid layer selection samples');
  }
  const sorted = [...samples].sort((a, b) => a - b);
  const percentile = p => sorted[Math.ceil(p * sorted.length) - 1];
  return { p50: percentile(.5), p95: percentile(.95) };
}

// Executed in Chromium. Keep DOM checks outside the two timing intervals.
async function measureLayerSelection(expected) {
  const rows = () => Array.from(document.querySelectorAll('.panel-layers .layer-entry'));
  const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
  const initial = rows();
  if (initial.length !== expected) throw Error('Expected ' + expected + ' layers, got ' + initial.length);
  const ids = initial.map(row => row.dataset.moveLayer);
  if (ids.some(id => !id) || new Set(ids).size !== expected) throw Error('Invalid layer IDs');
  const click = [], dispatch = [];
  const offset = expected > 1 && initial[0].dataset.active === 'true' ? 1 : 0;
  for (let i = 0; i < 16; i++) {
    const index = (i + offset) % Math.min(2, expected);
    const row = rows()[index];
    const button = row?.querySelector('.layer-name');
    if (!button || row.dataset.moveLayer !== ids[index] ||
        (row.dataset.active === 'true') !== (expected === 1)) {
      throw Error('Unexpected layer before click ' + i);
    }
    await frame();
    const start = performance.now();
    for (const type of ['pointerdown', 'pointerup']) {
      button.dispatchEvent(new PointerEvent(type, {
        bubbles: true, button: 0, buttons: type === 'pointerdown' ? 1 : 0,
        isPrimary: true, pointerType: 'mouse', pointerId: 1
      }));
    }
    button.click();
    dispatch.push(performance.now() - start);
    await frame();
    await frame();
    click.push(performance.now() - start);

    const current = rows();
    if (current.length !== expected || current.some((entry, j) =>
      entry.dataset.moveLayer !== ids[j] ||
      (entry.dataset.active === 'true') !== (j === index) ||
      (entry.dataset.selected === 'true') !== (j === index)
    ) || document.querySelector('.panel-layers .layer-name-input')) {
      throw Error('Selection mismatch at click ' + i + ' on ' + ids[index]);
    }
  }
  return { click, dispatch };
}

async function runLayerSelection({ ipcMain, fixture, profile, stack, js, pause, load, record }) {
  if (stack !== 0 && !sizes.includes(stack)) throw Error('Use --stack=1, 2 or 502 for --select-layers');
  let project;
  ipcMain.removeHandler('file:getLaunchFile');
  ipcMain.handle('file:getLaunchFile', () => project.filePath);
  ipcMain.handle('file:openProjectByPath', () => project);
  for (const count of stack ? [stack] : sizes) {
    project = {
      filePath: path.join(profile, 'selection-' + count + '.celsketch'),
      bytes: await selectionBytes(fixture, count)
    };
    console.log("Loading",count);
    await load();
    const query = "document.querySelectorAll('.panel-layers .layer-entry').length";
    for (let i = 0; i < 100 && await js(query) !== count; i++) await pause(50);
    console.log("Loaded",await js(query));
    await pause(2200);
    const { click, dispatch } = await js('(' + measureLayerSelection + ')(' + count + ')');
    record({
      name: 'select-layers', count, samples: click.length,
      clickMs: summarize(click), dispatchMs: summarize(dispatch)
    });
  }
}

module.exports = { runLayerSelection, measureLayerSelection, summarize };
