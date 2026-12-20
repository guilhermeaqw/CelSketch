const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Channels the renderer calls while booting. Every test shell that boots
// the real renderer must stub all of them, or the console fills with
// "No handler registered" errors that mask the real failure.
const BOOT_CHANNELS = [
  'file:getLaunchFile', 'file:listRecoveries', 'file:checkRecovery',
  'app:getInfo', 'launcher:takeAction', 'launcher:getPrefs',
  'updater:check', 'updater:getLastCheck', 'window:setDirty',
  'system:listFonts', 'ref:setBoardState', 'ref:getBoardState',
  'ref:listRecentProjects', 'file:autoSave'
];

for (const file of ['bench-shell.cjs', 'test-e2e.cjs']) {
  test(file + ' stubs every boot IPC channel', () => {
    const source = fs.readFileSync(path.join(__dirname, file), 'utf8');
    for (const channel of BOOT_CHANNELS)
      assert.ok(source.includes("'" + channel + "'"), file + ' missing stub for ' + channel);
  });
}

// Electron throws on a second handler for the same channel. Scripts that
// boot through qa-graphics83/bench-shell already get its stubs (including
// monitor:sample, which qa-monitor93 once registered again and crashed the
// packaged QA), so overriding one requires removeHandler first.
test('bench-shell consumers never re-register a stubbed channel', () => {
  const stubbed = new Set();
  require('./bench-shell.cjs').registerBenchmarkShell({
    handle: channel => {
      assert.ok(!stubbed.has(channel), 'bench-shell duplicates ' + channel);
      stubbed.add(channel);
    }
  }, '0.0.0');
  assert.ok(stubbed.has('monitor:sample'));
  for (const file of fs.readdirSync(__dirname).filter(name => name.endsWith('.cjs'))) {
    const source = fs.readFileSync(path.join(__dirname, file), 'utf8');
    if (!/qa-graphics83|registerBenchmarkShell/.test(source) || file === 'bench-shell.cjs') continue;
    const registered = new Set(stubbed);
    for (const [, method, channel] of source.matchAll(/ipcMain\.(handle|removeHandler)\('([^']+)'/g)) {
      if (method === 'removeHandler') registered.delete(channel);
      else {
        assert.ok(!registered.has(channel),
          file + ' re-registers ' + channel + ' without removeHandler');
        registered.add(channel);
      }
    }
  }
});
