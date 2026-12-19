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
