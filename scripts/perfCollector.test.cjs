const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');

test('closed monitor writes no log and never samples the GPU worker', () => {
  const source = readFileSync(require.resolve('../src/components/perfCollector.ts'), 'utf8');
  // Every logEvent call sits inside the monitorOpen block.
  const openBlock = source.slice(source.indexOf('if (monitorOpen) {'),
    source.indexOf('pending = true;'));
  assert.ok(openBlock.includes("log?.('frame:gap'"));
  assert.ok(openBlock.includes("log?.('tiles:cached'"));
  assert.equal(source.split('log?.(').length - 1,
    openBlock.split('log?.(').length - 1, 'log call outside the open block');
  // monitorSample IPC (which keeps the PowerShell GPU worker alive in the
  // main process) is only invoked while open.
  assert.match(source, /monitorOpen\s*\?\s*Promise\.resolve\(window\.harmonyAPI\?\.monitorSample/);
});
