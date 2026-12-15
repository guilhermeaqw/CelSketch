const { test } = require('node:test');
const assert = require('node:assert/strict');
const { crc32, deflateSync } = require('node:zlib');
const initSql = require('sql.js/dist/sql-wasm-inline.js');
const { clipPreviews } = require('../src/utils/clipPreview.ts');

// Synthetic 17 x 11 grayscale gradients encoded once with Pillow.
const jpeg = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAALABEBAREA/8QAFgABAQEAAAAAAAAAAAAAAAAAAAYI/8QAGxAAAQQDAAAAAAAAAAAAAAAAAAIEFBdTY6H/2gAIAQEAAD8AnK508Fc6eCudPDR0BrgQIDXAgQGuBB//2Q==', 'base64');
const progressive = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wgALCAALABEBAREA/8QAFgABAQEAAAAAAAAAAAAAAAAAAAUH/9oACAEBAAAAAZpo5//EABcQAQADAAAAAAAAAAAAAAAAAAACEhX/2gAIAQEAAQUCzmczlIqRUi//xAAVEAEBAAAAAAAAAAAAAAAAAAAAMf/aAAgBAQAGPwKIiIj/xAAWEAEBAQAAAAAAAAAAAAAAAAAAYRD/2gAIAQEAAT8h3+dOnf/aAAgBAQAAABD/AP/EABcQAAMBAAAAAAAAAAAAAAAAAAAR8CD/2gAIAQEAAT8QhEIhYu7/AP/Z', 'base64');

function uint32(value) {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32BE(value);
  return bytes;
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  return Buffer.concat([uint32(data.length), body, uint32(crc32(body))]);
}

// Store uncompressed scanlines to force SQLite overflow pages.
const png = Buffer.concat([
  Buffer.from('89504e470d0a1a0a', 'hex'),
  chunk('IHDR', Buffer.concat([uint32(64), uint32(48), Buffer.from([8, 0, 0, 0, 0])])),
  chunk('IDAT', deflateSync(Buffer.alloc(65 * 48), { level: 0 })),
  chunk('IEND', Buffer.alloc(0))
]);

// A JPEG comment can contain marker-like bytes, including a false EOI.
const largeJpeg = Buffer.concat([
  jpeg.subarray(0, 2), Buffer.from([0xff, 0xfe, 0x08, 0x02]),
  Buffer.alloc(2048, 0x20), jpeg.subarray(2)
]);
largeJpeg.set([0xff, 0xd9], 20);

async function container(image) {
  const SQL = await initSql();
  const db = new SQL.Database();
  try {
    db.run('PRAGMA page_size=512');
    db.run('CREATE TABLE CanvasPreview (ImageData BLOB)');
    db.run('INSERT INTO CanvasPreview VALUES (?)', [image]);
    const bytes = Buffer.from(db.export());
    assert.equal(bytes.readUInt16BE(16), 512);
    assert.equal(bytes.indexOf(image), -1, 'fixture must span overflow pages');
    return Buffer.concat([Buffer.from('CSFCHUNK'), jpeg, bytes, Buffer.from('CHNKFoot')]);
  } finally {
    db.close();
  }
}

async function first(bytes) {
  for await (const preview of clipPreviews(bytes)) return preview;
}

for (const [name, bytes, mime, area] of [
  ['PNG', png, 'image/png', 64 * 48],
  ['JPEG', jpeg, 'image/jpeg', 17 * 11],
  ['progressive JPEG', progressive, 'image/jpeg', 17 * 11],
  ['JPEG with embedded marker', largeJpeg, 'image/jpeg', 17 * 11]
]) {
  test(name + ' at exact EOF, with nonzero input offset', async () => {
    const input = Buffer.concat([Buffer.alloc(19), bytes]).subarray(7);
    const preview = await first(input);
    assert.equal(preview.mime, mime);
    assert.equal(preview.area, area);
    assert.deepEqual(Buffer.from(preview.bytes), bytes);
  });
  test(name + ' rejects missing end marker', async () => {
    assert.equal(await first(bytes.subarray(0, -2)), undefined);
  });
}

for (const [mime, bytes] of [['image/png', png], ['image/jpeg', largeJpeg]]) {
  test('SQLite reconstructs fragmented ' + mime + ' before standalone thumbnail', async () => {
    const preview = await first(await container(bytes));
    assert.equal(preview.mime, mime);
    assert.deepEqual(Buffer.from(preview.bytes), bytes);
  });
}

test('invalid SQLite pages leave the standalone preview available', async () => {
  const bad = Buffer.alloc(512);
  bad.write('SQLite format 3\0');
  bad.writeUInt16BE(512, 16);
  bad.writeUInt32BE(1, 28);
  const preview = await first(Buffer.concat([bad, progressive]));
  assert.deepEqual(Buffer.from(preview.bytes), progressive);
});
