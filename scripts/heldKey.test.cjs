const { test } = require('node:test');
const assert = require('node:assert/strict');
const { registerHooks } = require('node:module');
const hook = registerHooks({
  resolve(spec, context, next) {
    return next(spec.startsWith('.') && !spec.endsWith('.ts') ? spec + '.ts' : spec, context);
  }
});
const { createHeldKey } = require('../src/components/stage/heldKey.ts');
hook.deregister();

test('holding D does not flicker on keyup/keydown repeat pairs', async () => {
  const seen = [];
  const key = createHeldKey(v => seen.push(v), 20);
  key.down(false);
  for (let i = 0; i < 10; i++) { key.up(); key.down(true); }
  assert.deepEqual(seen, [true]);
  key.up();
  await new Promise(r => setTimeout(r, 40));
  assert.deepEqual(seen, [true, false]);
  key.down(false);
  key.release();
  assert.deepEqual(seen, [true, false, true, false]);
});
