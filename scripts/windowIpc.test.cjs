const { test } = require('node:test');
const assert = require('node:assert/strict');
const { registerWindowIpc } = require('../electron/windowIpc.ts');

function fixture(entryUrl = 'http://localhost:5173/') {
  const handlers = new Map();
  const log = [];
  const windows = {};
  for (const role of ['editor', 'launcher', 'reference']) {
    const mainFrame = { url: entryUrl + (role === 'editor' ? '?libraryAction=1' : '?mode=' + role) };
    let maximized = false;
    windows[role] = {
      isDestroyed: () => false,
      webContents: { mainFrame, isDestroyed: () => false, send: (...args) => log.push([role, ...args]) },
      close: () => log.push([role, 'close']),
      minimize: () => log.push([role, 'minimize']),
      maximize: () => { maximized = true; },
      unmaximize: () => { maximized = false; },
      isMaximized: () => maximized,
      isMaximizable: () => true,
      setOpacity: n => log.push([role, n]),
      setAlwaysOnTop: flag => log.push([role, flag])
    };
  }
  let closing = false;
  let queue = Promise.resolve();
  const recovery = {
    run: fn => queue = queue.then(fn),
    discardSession: async () => { log.push('discard'); }
  };
  registerWindowIpc({ handle(channel, fn) {
    assert.equal(handlers.has(channel), false);
    handlers.set(channel, fn);
  } }, {
    transferReference:()=>log.push('transfer'),
    entryUrl, window: role => windows[role], recovery,
    selectReferenceProject: () => {},
    closing: () => closing, closeEditor: win => { closing = true; win.close(); },
    setDirty: flag => log.push(['dirty', flag]), openReference: () => log.push('open')
  });
  const event = role => {
    const sender = windows[role].webContents;
    return { sender, senderFrame: sender.mainFrame };
  };
  const call = (who, channel, ...args) => handlers.get(channel)(typeof who === 'string' ? event(who) : who, ...args);
  return { call, event, windows, log, recovery, handlers };
}

for (const url of ['http://localhost:5173/', 'file:///C:/App%20Files/app.asar/dist/index.html']) {
  test('window controls target only their own window at ' + url, () => {
    const { call, log, windows } = fixture(url);
    for (const role of Object.keys(windows)) {
      assert.equal(call(role, 'window:maximize'), true);
      assert.equal(call(role, 'window:isMaximized'), true);
      assert.equal(call(role, 'window:maximize'), false);
      call(role, 'window:minimize');
      call(role, 'window:close');
      assert.deepEqual(log.splice(0), [[role, 'minimize'], [role, 'close']]);
    }
  });
}

test('foreign, nested, navigated and destroyed senders cannot control windows', () => {
  const { call, event, log, windows } = fixture();
  const editor = event('editor');
  call(fixture().event('editor'), 'window:close');
  call({ ...editor, senderFrame: { ...editor.senderFrame } }, 'window:close');
  for (const url of ['http://localhost:51730/', 'http://localhost:5173/?mode=launcher', 'file:///other.html']) {
    editor.senderFrame.url = url;
    call(editor, 'window:close');
  }
  windows.reference.isDestroyed = () => true;
  call('reference', 'window:close');
  assert.deepEqual(log, []);
});

test('editor alone can change dirty state and confirm once', async () => {
  const { call, log } = fixture();
  for (const role of ['launcher', 'reference']) {
    call(role, 'window:setDirty', false);
    await call(role, 'window:confirmClose', true);
  }
  call('editor', 'window:setDirty', 'false');
  await call('editor', 'window:confirmClose', 'true');
  call('editor', 'window:setDirty', true);
  await Promise.all([call('editor', 'window:confirmClose', true), call('editor', 'window:confirmClose', true)]);
  assert.deepEqual(log, [['dirty', true], 'discard', ['editor', 'close']]);
});

test('replacement editor is safe before and during queued disposal', async () => {
  for (const during of [false, true]) {
    const { call, windows, log, recovery } = fixture();
    const swap = () => { windows.editor = fixture().windows.editor; };
    if (during) recovery.discardSession = async () => { log.push('discard'); swap(); };
    const pending = call('editor', 'window:confirmClose', true);
    if (!during) swap();
    await pending;
    assert.deepEqual(log, during ? ['discard'] : []);
  }
});

test('preserve recovery on non-discard close or failed disposal', async () => {
  const { call, log, recovery } = fixture();
  recovery.discardSession = async () => { throw new Error('busy'); };
  await assert.rejects(call('editor', 'window:confirmClose', true), /busy/);
  assert.deepEqual(log, []);
  const next = fixture();
  await next.call('editor', 'window:confirmClose', false);
  assert.deepEqual(next.log, [['editor', 'close']]);
});

test('reference shortcut closes, restores or opens without recentering',()=>{
  const {call,windows,log}=fixture();
  const ref=windows.reference;
  ref.isMinimized=()=>false;
  ref.restore=()=>log.push('restore');
  ref.focus=()=>log.push('focus');
  const toggle=role=>call(role,'ref:togglePopout');
  assert.equal(toggle('launcher').ok,false);
  toggle('editor');
  ref.isMinimized=()=>true;
  toggle('editor');
  ref.isDestroyed=()=>true;
  toggle('editor');
  assert.deepEqual(log,[['reference','close'],'restore','focus','open']);
});

test('board relay, popout and color capabilities respect roles and parameters', () => {
  const { call, log } = fixture();
  const json = '{"items":[],"groups":[],"grayscale":false}';
  call('launcher', 'ref:openPopout');
  call('launcher', 'ref:closePopout');
  call('launcher', 'ref:setBoardState', json);
  call('editor', 'ref:pickColor', '#ffffff');
  call('reference', 'ref:pickColor', 'invalid');
  call('editor', 'ref:setWindowOpacity', NaN);
  call('reference', 'ref:setAlwaysOnTop', 'false');
  assert.deepEqual(log, []);
  call('editor', 'ref:openPopout');
  call('editor', 'ref:setBoardState', json);
  call('reference', 'ref:setBoardState', json);
  for (const bad of ['{', '{}', '{"items":1}']) assert.equal(call('editor', 'ref:setBoardState', bad).ok, false);
  assert.equal(call('launcher', 'ref:getBoardState'), null);
  assert.equal(call('reference', 'ref:getBoardState'), json);
  call('reference', 'ref:pickColor', '#ffAB23');
  call('reference', 'ref:setWindowOpacity', 0.1);
  call('editor', 'ref:setAlwaysOnTop', true);
  call('reference', 'ref:closePopout');
  assert.deepEqual(log, ['open', ['reference','ref:boardUpdated',json], ['editor','ref:boardUpdated',json],
    ['editor','ref:colorPicked','#ffAB23'], ['reference',0.2], ['reference',true], ['reference','close']]);
});

test('late reference edits reach the origin without replacing the next board', () => {
  const {call, log} = fixture();
  const send = (role, ...args) => call(role, 'ref:setBoardState', ...args).ok;
  const a = '{"items":[]}', b = '{"items":[{"id":"b"}]}';
  assert.equal(send('editor', a, 'A', null), true);
  assert.equal(send('editor', b, 'B', 'b.celsketch'), true);
  assert.deepEqual(log.at(-1), ['reference','ref:boardUpdated',b,'B']);
  assert.equal(send('reference', a, 'A'), true);
  assert.deepEqual(log.at(-1), ['editor','ref:boardUpdated',a,'A']);
  assert.equal(send('reference', a), false);
  assert.equal(send('reference', a, 'unknown'), false);
  assert.equal(send('reference', a, 'A', null), false);
  assert.deepEqual(call('reference','ref:getBoardState'), {json:b, scene:'B'});
});

test('all window and reference preload invokes have registered handlers', () => {
  const preload = require('node:fs').readFileSync(require.resolve('../electron/preload.ts'), 'utf8');
  const channels = [...preload.matchAll(/invoke\(['"]((?:window|ref):\w+)['"]/g)].map(match => match[1]);
  assert.deepEqual(new Set(fixture().handlers.keys()), new Set(channels));
});

test('reference delivery fails when the editor is unavailable', () => {
  const { call, windows } = fixture();
  windows.editor.isDestroyed = () => true;
  assert.equal(call('reference', 'ref:setBoardState', '{"items":[]}').ok, false);
});

test('maximized references transfer once on release and ignore intermediate moves',()=>{
  const {call,windows,log}=fixture();
  windows.reference.maximize();
  call('reference','ref:move',50,60);
  call('reference','ref:move',70,60);
  assert.deepEqual(log,[]);
  call('reference','ref:move',80,60,true);
  assert.deepEqual(log,['transfer']);
});
