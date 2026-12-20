// Replay the same 16-second path on both tools.
module.exports = async function continuous({ wc, wait, run }) {
  for (const [keyCode, title, name] of [['B', 'Pincel', 'brush'], ['E', 'Borracha', 'eraser']]) {
    wc.sendInputEvent({type:'keyDown', keyCode});
    wc.sendInputEvent({type:'keyUp', keyCode});
    await wait(`document.querySelector('.tool-btn.active')?.title.startsWith('${title}')`);
    const points = 2000;
    await run('continuous-' + name, points, points, { compareEnds: true });
  }
};
