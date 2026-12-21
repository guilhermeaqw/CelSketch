const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');

test('closed monitor skips continuous event logging and never samples the GPU worker', () => {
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

test('closed monitor sleeps between bursts instead of holding a perpetual rAF', () => {
  const source = readFileSync(require.resolve('../src/components/perfCollector.ts'), 'utf8');
  // After a closed-mode sample the rAF loop is cancelled and only resumes
  // after the sleep, so an idle editor is not woken at refresh rate.
  assert.match(source, /if \(!monitorOpen\) \{\s*\/\/ Burst done[\s\S]*?cancelAnimationFrame\(request\);[\s\S]*?setTimeout\([\s\S]*?CLOSED_SLEEP_MS\)/);
  assert.match(source, /const CLOSED_SLEEP_MS = 3000;/);
  // Opening F9 wakes a sleeping collector immediately (continuous sampling).
  assert.match(source, /export function setPerfMonitorOpen\(open:boolean\) \{\s*monitorOpen = open;\s*if \(open\) wakeCollector\?\.\(\);/);
  assert.match(source, /wakeCollector = \(\) => \{\s*if \(!sleepTimer\) return;\s*clearTimeout\(sleepTimer\);/);
});
