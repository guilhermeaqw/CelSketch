const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { RecoveryStore } = require('../dist-electron/recovery.js');

test('scene recovery survives restarts and selective cleanup', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'celsketch-recovery-'));
  t.after(() => fs.rm(root, {recursive: true, force: true}));
  await fs.writeFile(path.join(root, 'autosave_recovery.celsketch'), 'legacy');
  const store = new RecoveryStore(root);
  const save = (scene, text) => store.run(() => store.save(text, null, scene, scene));
  const [first, second, revised] = await Promise.all([
    save('A', 'first'), save('B', 'other'), save('A', 'latest')
  ]);
  assert.equal((await store.read(first.recoveryId)).exists, false);
  await assert.rejects(save('A', ''));
  const reopened = new RecoveryStore(root);
  assert.equal((await reopened.list()).length, 3);
  assert.equal((await reopened.read(revised.recoveryId)).content, 'latest');
  await reopened.clear(revised.recoveryId);
  assert.equal((await reopened.read(second.recoveryId)).content, 'other');
  assert.equal((await reopened.read('legacy')).content, 'legacy');
});
