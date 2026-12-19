const { test } = require('node:test');
const assert = require('node:assert/strict');
const { altHeldFromSignal, nextAltHeld, reconcileAltHeld } = require('../src/components/stage/altPickState.ts');

test('lost Alt keyup is repaired by the next pointer event without Alt', () => {
  let held = nextAltHeld(false, { type: 'keydown', key: 'Alt', altKey: true });
  assert.equal(held, true);
  // Alt+Tab / pointer capture swallows the keyup: no signal arrives.
  // The next move proves Alt is up and must end the pick.
  held = nextAltHeld(held, { type: 'pointer', altKey: false });
  assert.equal(held, false);
});

test('lost Alt keydown is repaired by a pointer event with Alt', () => {
  assert.equal(nextAltHeld(false, { type: 'pointer', altKey: true }), true);
});

test('blur, hidden tab and pagehide always release Alt', () => {
  for (const type of ['blur', 'hidden', 'pagehide']) {
    assert.equal(nextAltHeld(true, { type }), false);
  }
});

test('any key event reconciles Alt from its modifier flag', () => {
  // Typing after a lost keyup: altKey is false, pick ends.
  assert.equal(nextAltHeld(true, { type: 'keydown', key: 'b', altKey: false }), false);
  assert.equal(nextAltHeld(true, { type: 'keyup', key: 'b', altKey: false }), false);
  // Releasing another key while Alt stays down keeps the pick.
  assert.equal(nextAltHeld(true, { type: 'keyup', key: 'b', altKey: true }), true);
  assert.equal(nextAltHeld(false, { type: 'keydown', key: 'b', altKey: true }), true);
  // Alt keyup ends it even with a stale modifier flag.
  assert.equal(nextAltHeld(true, { type: 'keyup', key: 'Alt', altKey: true }), false);
});

test('reconcile applies setters only on transition and clears preview on release', () => {
  const calls = [];
  const set = v => calls.push(['set', v]);
  const clear = () => calls.push(['clear']);
  assert.equal(reconcileAltHeld(true, { type: 'pointer', altKey: false }, set, clear), false);
  assert.deepEqual(calls, [['set', false], ['clear']]);
  calls.length = 0;
  // No transition: eyedropper-tool preview must survive.
  assert.equal(reconcileAltHeld(false, { type: 'pointer', altKey: false }, set, clear), false);
  assert.deepEqual(calls, []);
  assert.equal(reconcileAltHeld(false, { type: 'pointer', altKey: true }, set, clear), true);
  assert.deepEqual(calls, [['set', true]]);
});

test('altHeldFromSignal proves a value for every signal kind', () => {
  assert.equal(altHeldFromSignal({ type: 'keydown', key: 'Alt', altKey: false }), true);
  assert.equal(altHeldFromSignal({ type: 'pointer', altKey: false }), false);
});
