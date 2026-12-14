const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const JSZip = require('jszip');
const { writeFileAtomic } = require('../electron/atomicFileWriter.ts');
const { RecoveryStore } = require('../electron/recovery.ts');
const { packProjectToZip, unpackProjectPayload } = require('../src/utils/projectCodec.ts');

async function workspace(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'celsketch-write-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
}

test('persistent lock preserves original and removes staging file', async t => {
  const dir = await workspace(t);
  const file = path.join(dir, 'scene.celsketch');
  await fs.writeFile(file, 'original');
  const rename = t.mock.method(fs, 'rename', async () => {
    throw Object.assign(new Error('locked'), { code: 'EBUSY' });
  });
  await assert.rejects(writeFileAtomic(file, 'changed'), { code: 'EBUSY' });
  assert.equal(rename.mock.callCount(), 5);
  assert.equal(await fs.readFile(file, 'utf8'), 'original');
  assert.deepEqual(await fs.readdir(dir), ['scene.celsketch']);
});

test('queued writes recover after failure and retry transient locks in order', async t => {
  const file = path.join(await workspace(t), 'sub', 'scene');
  const realRename = fs.rename;
  const seen = [];
  t.mock.method(fs, 'rename', async (temp, target) => {
    seen.push(await fs.readFile(temp, 'utf8'));
    if (seen.length < 3) throw Object.assign(new Error(), { code: seen.length === 1 ? 'EIO' : 'EPERM' });
    await realRename(temp, target);
  });
  await Promise.all([
    assert.rejects(writeFileAtomic(file, 'A'), { code: 'EIO' }),
    writeFileAtomic(file, 'B'),
    writeFileAtomic(file, Buffer.from('C'))
  ]);
  assert.deepEqual(seen, ['A', 'B', 'B', 'C']);
  assert.equal(await fs.readFile(file, 'utf8'), 'C');
});

const image = 'data:image/png;base64,AQID';
const scenes = {
  drawing: { layers: [{ frames: { 1: [{ tool: 'image', imageDataUrl: image }] } }] },
  study: { study: { preview: image } },
  reference: { referenceBoard: { items: [{ src: image }] } }
};
for (const [name, scene] of Object.entries(scenes)) {
  test(name + ' rejects missing ZIP asset with its path', async () => {
    const zip = await JSZip.loadAsync(await packProjectToZip(scene));
    const asset = Object.keys(zip.files).find(key => key.endsWith('.png'));
    assert.ok(asset);
    zip.remove(asset);
    const bytes = await zip.generateAsync({ type: 'uint8array' });
    await assert.rejects(unpackProjectPayload({ bytes }), err => err.message.includes(asset));
  });
}

test('binary recovery survives restart and only current session is discarded', async t => {
  const dir = await workspace(t);
  const scene = Object.assign({}, ...Object.values(scenes));
  const data = Buffer.from(await packProjectToZip(scene));
  const first = new RecoveryStore(dir);
  const saved = await first.run(() => first.save(data, null, 'A'));
  const next = new RecoveryStore(dir);
  await next.run(() => next.save(data, null, 'A'));
  await next.run(() => next.discardSession());
  assert.deepEqual((await next.list()).map(item => item.recoveryId), [saved.recoveryId]);
  const restored = await unpackProjectPayload(await next.read(saved.recoveryId));
  assert.deepEqual(restored, { ...scene, version: '2.0' });
  assert.deepEqual(await unpackProjectPayload({ content: JSON.stringify(scene) }), scene);
});
