// Run with electron scripts/rightPanel.electron.test.cjs. No application build or user profile.
const {app, BrowserWindow, ipcMain, ipcRenderer} = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

if (process.type === 'browser') {
  const dir = process.env.CELSKETCH_TEST_PROFILE || fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'right-panel-'));
  app.setPath('userData', dir);
  app.setPath('sessionData', dir);
  const html = path.join(dir, 'test.html');
  fs.writeFileSync(html, '<!doctype html><body><main></main></body>');
  // The preload can report success before Electron finishes navigation.
  // Wait for both events so closing the window cannot abort loadFile.
  const result = new Promise(resolve => ipcMain.once('panel-result', (_, error) => resolve(error)));
  setTimeout(() => app.exit(2), 30000);
  app.whenReady().then(() => {
    const win = new BrowserWindow({show:false, webPreferences:{
      preload:__filename, partition:'panel-test', sandbox:false, contextIsolation:true
    }});
    return Promise.all([win.loadFile(html), result]);
  }).then(([, error]) => {
    if (error) console.error(error);
    else console.log('PASS RightPanel: focus, gesture history, camera lock, effects, tool switching');
    app.exit(error ? 1 : 0);
  }).catch(error => { console.error(error); app.exit(1); });
} else {
  window.addEventListener('load', () => {
    try {
      exercise();
      ipcRenderer.send('panel-result', null);
    } catch (error) {
      ipcRenderer.send('panel-result', error.stack);
    }
  }, {once:true});
}

function exercise() {
  // In-memory source loader scoped to this renderer. No generated app files.
  const ts = require('typescript');
  const load = (mod, file) => mod._compile(ts.transpileModule(fs.readFileSync(file,'utf8'), {
    fileName:file, compilerOptions:{module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2020,
      jsx:ts.JsxEmit.ReactJSX, esModuleInterop:true}
  }).outputText, file);
  require.extensions['.ts'] = require.extensions['.tsx'] = load;
  require.extensions['.css'] = (_, file) => {
    if (path.basename(file) !== 'CameraControls.css') return;
    const style = document.createElement('style');
    style.textContent = fs.readFileSync(file,'utf8');
    document.head.append(style);
  };
  const React = require('react');
  const {createRoot} = require('react-dom/client');
  const {flushSync} = require('react-dom');
  const {PropertiesPanel} = require('../src/components/RightPanel');
  const {useHarmonyStore:store} = require('../src/store/useHarmonyStore');
  const state = store.getState;
  state().createNewScene('Panel', 640, 480, 24, 60);
  const drawing = state().activeLayerId;
  state().addCameraLayer('QA');
  const camera = state().activeLayerId;
  const root = createRoot(document.querySelector('main'));
  flushSync(() => root.render(React.createElement(PropertiesPanel)));
  const find = selector => {
    const el = document.querySelector(selector);
    assert.ok(el, selector);
    return el;
  };
  const depth = () => state().undoStack.length;
  const change = (el, value) => flushSync(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,String(value));
    el.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText'}));
  });
  function drag(selector, values) {
    const el = find(selector);
    const before = depth();
    el.focus();
    el.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));
    for (const value of values) {
      change(el,value);
      assert.equal(document.activeElement,el);
      assert.equal(find(selector),el);
    }
    el.dispatchEvent(new PointerEvent('pointerup',{bubbles:true}));
    assert.equal(depth(),before+1);
  }
  const zoom = '[aria-label="Zoom da câmera"]';
  drag(zoom,[125,140,160]);
  drag(zoom,[180,195]);
  flushSync(() => state().undo());
  assert.equal(find(zoom).value,'160');
  flushSync(() => state().redo());
  assert.equal(find(zoom).value,'195');
  const x = find('[aria-label^="Posição X"]');
  const before = depth();
  x.focus();
  change(x,-1);
  change(x,-15);
  assert.equal(depth(),before);
  assert.equal(document.activeElement,x);
  // A hidden BrowserWindow has no native focus transition.
  flushSync(() => x.dispatchEvent(new FocusEvent('focusout',{bubbles:true})));
  assert.equal(depth(),before+1);
  assert.equal(x.value,'-15');
  flushSync(() => state().addCameraEffect(camera,require('../src/utils/cameraUtils').CAMERA_EFFECT_PRESETS[0].type,1));
  drag('[aria-label^="Intensidade"]',[16,24,32]);
  const panel = find('.prop-group');
  const button = label => {
    const el = [...panel.querySelectorAll('button')].find(b => b.textContent.trim() === label);
    assert.ok(el,label);
    return el;
  };
  const click = el => flushSync(() => el.click());
  const lock = () => flushSync(() => state().toggleLayerLock(camera));
  const presets = require('../src/utils/cameraUtils').CAMERA_EFFECT_PRESETS;
  const cameraLayer = () => state().layers.find(l => l.id === camera);
  click(button('Efeitos'));
  const firstPreset = () => {
    const el = [...panel.querySelectorAll('button')].find(b => b.textContent.includes(presets[0].shortDesc));
    assert.ok(el);
    return el;
  };
  const preset = firstPreset();
  const savedDepth = depth();
  x.focus();
  change(x,88);
  assert.equal(x.value,'88');
  lock();
  const lockedLayer = cameraLayer();
  assert.equal(preset.disabled,true);
  assert.match(find('[data-camera-locked="true"] > [role="status"]').textContent,/bloqueada/);
  assert.equal(getComputedStyle(find(zoom)).cursor,'not-allowed');
  click(preset);
  assert.ok(preset.isConnected,'locked preset must not dismiss the catalog');
  assert.equal(x.value,'-15','discard unconfirmed input when locking');
  const view = find('[title^="Ver exatamente"]');
  const guides = find('[title^="Regra dos Terços"]');
  const close = button('Fechar');
  assert.ok(find('[title^="Mover início"]').disabled);
  for (const el of panel.querySelectorAll('button,input')) {
    const editable = ![view,guides,close].includes(el);
    assert.equal(el.disabled,editable,el.title || el.textContent);
    if (editable) click(el);
  }
  for (const [el,key] of [[view,'cameraViewMode'],[guides,'cameraGuides']]) {
    const initial = state()[key];
    click(el);
    assert.equal(state()[key],!initial);
    click(el);
  }
  click(close);
  click(button('Efeitos'));
  assert.equal(cameraLayer(),lockedLayer);
  assert.equal(depth(),savedDepth);
  lock();
  assert.equal(x.value,'-15');
  assert.equal(find(zoom).disabled,false);
  assert.equal(panel.querySelector('[role="status"]'),null);
  const add = firstPreset();
  assert.equal(add.disabled,false);
  click(add);
  assert.equal(cameraLayer().cameraEffects.length,2);
  assert.equal(add.isConnected,false);
  assert.equal(depth(),savedDepth+1);
  flushSync(() => state().undo());
  assert.equal(cameraLayer().cameraEffects.length,1);
  flushSync(() => state().setActiveLayer(drawing));
  const tool = activeTool => flushSync(() => store.setState({activeTool}));
  tool('enclosefill');
  const source = find('[data-fill-line-source]');
  assert.ok([...source.options].some(option => option.value === drawing));
  assert.ok(![...source.options].some(option => option.value === camera));
  flushSync(() => {
    source.value = drawing;
    source.dispatchEvent(new Event('change',{bubbles:true}));
  });
  assert.equal(state().bucketReference,drawing);
  tool('paint');
  assert.equal(find('.prop-group select').value,drawing);
  assert.equal(document.querySelector('[data-fill-line-source]'),null);
  tool('text');
  const filter = find('input[placeholder^="Buscar fonte"]');
  filter.focus();
  change(filter,'Arial');
  assert.equal(document.activeElement,filter);
  for (const name of ['gradient','enclosefill','paint','magicwand','liquify','eraser','lasso','brush','rectangle']) {
    tool(name);
    find('.prop-group');
    assert.equal(document.querySelector(zoom),null);
  }
  tool('text');
  assert.equal(find('input[placeholder^="Buscar fonte"]').value,'Arial');
  flushSync(() => state().setActiveLayer(camera));
  assert.equal(find(zoom).value,'195');
  root.unmount();
}
