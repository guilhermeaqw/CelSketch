const {test} = require('node:test');
const assert = require('node:assert/strict');
const {createReferenceVideos, embeddedVideoLimit, detachVideo} =
  require('../src/components/reference/referenceVideos.ts');

function fixture(t) {
  const probes = [], readers = [], revoked = [], items = [];
  let created = 0, failures = 0;
  t.mock.method(URL, 'createObjectURL', () => 'blob:test-' + ++created);
  t.mock.method(URL, 'revokeObjectURL', src => revoked.push(src));
  global.document = {createElement() {
    const video = {
      pause(){ this.paused = true; },
      removeAttribute(name){ delete this[name]; },
      load(){ this.reloaded = true; }
    };
    probes.push(video);
    return video;
  }};
  global.FileReader = class {
    static LOADING = 1;
    readAsDataURL(){ readers.push(this); this.readyState = 1; }
    abort(){ this.aborted = true; }
  };
  t.after(() => { delete global.document; delete global.FileReader; });
  const board = createReferenceVideos();
  function add(size = embeddedVideoLimit + 1) {
    board.load({size}, info => items.push(info), () => failures++);
  }
  return {board, add, items, probes, readers, revoked, failures:()=>failures};
}

test('shared cards survive deletion, clipboard recreates one URL after last deletion', t => {
  const {board,add,items,probes,revoked} = fixture(t);
  add();
  probes[0].onloadedmetadata();
  assert.ok(probes[0].paused && probes[0].reloaded && !probes[0].src);
  const copies = [{...items[0]}, {...items[0]}];
  const files = board.copy(copies);
  board.paste(copies, files);
  assert.equal(copies[0].src, items[0].src);
  board.sync(copies);
  board.sync(copies.slice(1));
  assert.deepEqual(revoked, []);
  board.sync([{src:'blob:foreign'}]);
  assert.deepEqual(revoked, ['blob:test-1']);
  board.paste(copies, files);
  assert.deepEqual(copies.map(it=>it.src), ['blob:test-2','blob:test-2']);
  board.sync(copies);
  board.reset();
  board.reset();
  assert.deepEqual(revoked, ['blob:test-1','blob:test-2']);
});

test('overlapping imports, failed metadata and late events after scene switch', t => {
  const {board,add,items,probes,readers,revoked,failures} = fixture(t);
  add(); add(); add(1);
  const late = probes[0].onloadedmetadata;
  const lateRead = readers[0].onload;
  board.sync([]);
  assert.deepEqual(revoked, []);
  probes[1].onerror();
  assert.equal(failures(), 1);
  board.reset();
  late();
  lateRead();
  assert.equal(readers[0].aborted, true);
  assert.deepEqual(items, []);
  assert.deepEqual(revoked, ['blob:test-2','blob:test-1']);
  add();
  probes[3].onloadedmetadata();
  board.reset();
  assert.equal(revoked.at(-1),'blob:test-3');
});

test('embedded data at the limit and detached player never revoke a shared source', t => {
  const {board,add,items,probes,readers,revoked} = fixture(t);
  add(embeddedVideoLimit);
  readers[0].result = 'data:video/mp4;base64,AA==';
  readers[0].readyState = 2;
  readers[0].onload();
  probes[0].onloadedmetadata();
  assert.equal(items[0].src, readers[0].result);
  board.sync(items);
  const player = document.createElement('video');
  player.src = 'blob:shared';
  detachVideo(player);
  assert.ok(player.paused && player.reloaded && !player.src);
  board.reset();
  assert.deepEqual(revoked, []);
});
