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
  for (let i = 0; i < 12; i++) {
    const row = i % Math.min(3, await js("document.querySelectorAll('.panel-layers .layer-name').length"));
    await js("document.querySelectorAll('.panel-layers .layer-name')[" + row + "].click()");
    await key('B');
    await activeTool('Pincel');
    await run('draw-'+i, 300, 20);
    await key('E');
    await activeTool('Borracha');
    await run('erase-'+i, 120, 20);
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
