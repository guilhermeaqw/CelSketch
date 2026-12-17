const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
function desktop(ipcMain, file, appRoot) {
  const version = require(path.join(appRoot,'package.json')).version;
  for (const [channel, value] of Object.entries({
    'file:getLaunchFile': file, 'file:listRecoveries': [], 'file:checkRecovery': { exists: false },
    'app:getInfo': { version, installMode: 'installed', platform: process.platform, editorOpen: false },
    'launcher:takeAction': null, 'launcher:getPrefs': { autoLaunchIfUpToDate: false },
    'updater:check': { updateAvailable: false }, 'updater:getLastCheck': null,
    'window:setDirty': null, 'system:listFonts': ['Segoe UI', 'Arial'],
    'ref:setBoardState': { ok: true }, 'ref:getBoardState': null, 'file:autoSave': { ok: true }
  })) ipcMain.handle(channel, () => value);
  ipcMain.handle('file:openProjectByPath', (_, { filePath }) => {
    assert.equal(filePath, file);
    return { filePath, bytes: fs.readFileSync(file) };
  });
}

// Runs in the editor's main world before its first script.
function setup(disable, noOnion, animation) {
  if(animation)localStorage.setItem('studio.lastWorkspace',JSON.stringify('animation'));
  window.__sharedHits=0;
  if (disable) window.__disableSharedProjection = true;
  localStorage.setItem('celsketch_user_prefs', JSON.stringify({ autoSaveEnabled: false, onionSkin: !noOnion }));
  const hits = () => window.__sharedHits ?? null;
  let regions = 0, scissors = 0, native4k = 0;
  const scissor = WebGL2RenderingContext.prototype.scissor;
  WebGL2RenderingContext.prototype.scissor = function (...args) {
    scissors++;
    return scissor.apply(this,args);
  };
  const clip = CanvasRenderingContext2D.prototype.clip;
  CanvasRenderingContext2D.prototype.clip = function (...args) {
    if (args[0] instanceof Path2D && this.canvas.hasAttribute('data-drawing-canvas')) regions++;
    return clip.apply(this,args);
  };
  let raf, start, last, initial, frames, paints;
  function tick(now) {
    if (last !== undefined) frames.push(now - last);
    last = now;
    raf = requestAnimationFrame(tick);
  }
  window.qaStart = () => {
    regions = scissors = native4k = 0;
    frames = [];
    paints = [];
    last = undefined;
    initial = structuredClone(hits());
    start = performance.now();
    raf = requestAnimationFrame(tick);
  };
  window.qaObserve = () => {
    const ctx = document.querySelector('.panel-navigator canvas').getContext('2d');
    for (const key of ['drawImage', 'putImageData']) {
      const original = ctx[key];
      ctx[key] = function (...args) {
        const result = original.apply(this, args);
        if (args[0]?.width===3840 && args[0]?.height===2160) native4k++;
        paints.push(performance.now() - start);
        return result;
      };
    }
  };
  window.qaEnd = () => {
    cancelAnimationFrame(raf);
    const elapsedMs = performance.now() - start;
    const sharedHits = hits();
    frames.sort((a, b) => a - b);
    return {
      native4k, scissors, regions, elapsedMs, frames: frames.length, p50:frames[Math.floor(frames.length*.5)],p99:frames[Math.ceil(frames.length*.99)-1], p95FrameMs: frames[Math.ceil(frames.length * .95) - 1] ?? null,
      maxFrameMs: frames.at(-1) ?? null, over50ms: frames.filter(ms => ms > 50).length,
      navigatorPaints: paints.length, firstPaintMs: paints[0] ?? null,
      sharedHits, hitDelta: Number.isFinite(sharedHits) && Number.isFinite(initial)
        ? sharedHits - initial : null
    };
  };
}

module.exports={desktop,setup};
