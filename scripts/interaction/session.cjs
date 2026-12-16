// Executed in the renderer. Layer names are virtualized, so pin IDs once.
function stressLayer(action, target, previous) {
  const panel = document.querySelector('.panel-layers');
  if (!panel) throw Error('Missing layer panel');
  const rows = Array.from(panel.querySelectorAll('.layer-entry'));
  const id = row => row.dataset.moveLayer;
  const active = rows.filter(row => row.dataset.active === 'true');
  if (active.length !== 1 || !id(active[0])) throw Error('Expected one active layer');
  const current = id(active[0]);

  if (action === 'targets') {
    const ids = rows.filter(row => row.querySelector('.layer-name')).slice(0, 3).map(id);
    if (ids.length < 2 || ids.some(value => !value) || new Set(ids).size !== ids.length) {
      throw Error('Layer switch stress requires at least two distinct mounted layer IDs');
    }
    return ids;
  }

  const matches = rows.filter(row => id(row) === target);
  if (matches.length !== 1) throw Error('Missing or duplicate layer: ' + target);
  if (action === 'click') {
    if (previous !== null && (current !== previous || current === target)) {
      throw Error('Unexpected layer before switch: expected ' + previous + ', got ' + current);
    }
    const button = matches[0].querySelector('.layer-name');
    if (!button) throw Error('Layer button not mounted: ' + target);
    button.click();
    return;
  }

  const selected = rows.filter(row => row.dataset.selected === 'true');
  if (current !== target || selected.length !== 1 || selected[0] !== matches[0] ||
      panel.querySelector('.layer-name-input')) {
    throw Error('Layer switch failed: expected ' + target + ', active ' + current +
      ', selected ' + selected.map(id).join(','));
  }
}

module.exports = async function session({ wc, js, run, pause, click, wait, metrics }) {
  if (!process.argv.includes('--pen')) throw Error('This session needs --pen');
  async function key(keyCode, modifiers = []) {
    wc.sendInputEvent({type:'keyDown', keyCode, modifiers});
    wc.sendInputEvent({type:'keyUp', keyCode, modifiers});
    await pause(130);
  }
  const activeTool = async expected => {
    const title = await js("document.querySelector('.tool-btn.active')?.title");
    if (!title?.startsWith(expected)) throw Error('Unexpected tool: ' + title);
  };
  const tabs = "document.querySelectorAll('.scene-name').length";
  await wait(tabs + '===1');
  await run('before', 0);
  const stress = process.argv.includes('--stress');
  const checkLayer = (...args) => js('(' + stressLayer + ')(...' + JSON.stringify(args) + ')');
  const targets = stress ? await checkLayer('targets') : [];
  const trace = stress && process.argv.includes('--trace') && require('electron').contentTracing;
  let previous = null;
  const cycles = stress ? (process.argv.includes('--extended') ? 36 : 24) : 12;
  for (let i = 0; i < cycles; i++) {
    if (trace && i === cycles-5) {
      await trace.startRecording({included_categories:['devtools.timeline','v8','gpu','cc','blink.user_timing','viz','toplevel']});
    }
    if (trace && i === cycles-3) console.log('trace',await trace.stopRecording());
    const long = stress && i % 4 === 3;
    const target = stress ? targets[i % targets.length] : null;
    if (stress) {
      await checkLayer('click', target, previous);
    } else {
      const row = i % Math.min(3, await js("document.querySelectorAll('.panel-layers .layer-name').length"));
      await js("document.querySelectorAll('.panel-layers .layer-name')[" + row + "].click()");
    }
    await key('B');
    await activeTool('Pincel');
    if (stress) {
      await checkLayer('verify', target);
      previous = target;
    }
    await run('draw-'+i, long ? 600 : 300, long ? 600 : 20);
    await key('E');
    await activeTool('Borracha');
    await run('erase-'+i, 120, long ? 120 : 20);
    await key('Z',['control']);
    await key('Z',['control','shift']);
  }
  await run('idle', 0);
  await click('.scene-add');
  await click('[data-new-project-category=illustration]');
  await click('[data-new-project-fixed]');
  await click('[data-new-project-create]');
  await wait(tabs + '===2');
  await run('other-tab', 0);
  // Only the synthetic test window uses this confirmation stub.
  await js("window.confirm=()=>true;document.querySelector('.scene-header .panel-tab:not(.active) [title=\"Fechar cena\"]').click()");
  await wait(tabs + '===1');
  await run('closed', 0);
  await pause(8000);
  await run('settled', 0);
  console.log('Final renderer MiB',metrics()[2]);
};
