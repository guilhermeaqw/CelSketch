const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');

function stage(name, imports, globals = {}) {
  const source = readFileSync(require.resolve('../src/components/stage/' + name + (name.endsWith('Press') ? '.tsx' : '.ts')), 'utf8');
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
  }).outputText;
  const sandbox = { ...globals, exports: {}, require: id => imports[id], window: { clearTimeout() {} } };
  runInNewContext(js, sandbox);
  return sandbox.exports[name] ?? sandbox.exports;
}

for (const result of [false, true, undefined]) {
  test('stage fill effects with addStroke returning ' + result, () => {
    const calls = [];
    const scene = {
      layers: [{ id: 'a', type: 'drawing' }], activeLayerId: 'a', bucketBehind: true,
      activeSwatch: { id: 'red' }, swatches: [{ id: 'red' }], autoFillSilhouetteTrigger: 0,
      addStroke(stroke, behind) { calls.push(behind ? 'behind' : 'front'); return result; },
      captureTimelapseStep() { calls.push('REC'); },
      pushRecentColor() { calls.push('color'); },
      setBucketProbe() {}
    };
    const fill = { x: 1, y: 2, w: 3, h: 4, dataUrl: 'png', canvas: { toDataURL: () => 'png' } };
    const smart = () => ({ fill, message: 'filled' });
    const imports = {
      react: {
        useMemo: make => make(), useEffect: run => run(), useCallback: fn => fn,
        useState: v => [v, () => {}], useRef: current => ({ current })
      },
      '../../store/useHarmonyStore': { useHarmonyStore: Object.assign(() => null, { getState: () => scene }) },
      '../../utils/canvasRenderer': { isLayerEffectivelyVisible: () => true },
      '../../utils/floodFill': { performFloodFill: () => fill },
      '../../utils/smartFill': { performEncloseAndFill: smart, performSmartBrushFill: smart },
      '../../utils/layerResolver': { getCachedImage() {} }
    };
    imports['../../utils/symmetry'] = stage('../../utils/symmetry', imports);
    imports['./fillSymmetry'] = stage('fillSymmetry', imports);
    const bucket = stage('useStageBucket', imports);
    const finish = stage('finishStageFill', imports);
    const feedback = { showFillToast: (_, success) => calls.push(success) };
    const cache = new Map([['a:1', {}]]);
    const surfaces = { layerBitmapCacheRef: { current: cache }, scheduleLivePaint: () => calls.push('paint') };
    const poly = [{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 0 }];
    const selection = { freeLasso: { current: poly }, setLassoPoints() {}, setLassoClosed() {} };
    const gesture = { enclosePointsRef: { current: poly }, encloseActiveRef: { current: true }, setIsDrawing() {} };
    const input = { scene, feedback, selection, surfaces, gesture, transformState: {} };
    const effects = result === false ? [] : ['color', 'REC'];
    const success = result === false ? [] : [...effects, true];

    bucket(input).applyBucket(poly[0]);
    assert.deepEqual(calls.splice(0), ['behind', ...effects]);
    scene.autoFillSilhouetteTrigger++;
    bucket(input);
    assert.deepEqual(calls.splice(0), ['behind', ...success]);
    finish(scene, gesture, selection, surfaces, feedback.showFillToast, 'enclosefill');
    assert.deepEqual(calls.splice(0), ['behind', ...success, 'paint']);
    assert.equal(cache.has('a:1'), result === false);
    assert.equal(gesture.encloseActiveRef.current, false);
    finish(scene, gesture, selection, surfaces, feedback.showFillToast, 'lassofill');
    assert.deepEqual(calls, ['behind', ...effects]);
    assert.equal(selection.freeLasso.current, null);
  });
}

test('symmetric bucket, smart brush and lasso commit once behind with a fixed inverted clip', async () => {
  const strokes = [], seeds = [], paths = [];
  const scene = {
    symmetryMode: 'vertical', symmetrySettings: { mode: 'vertical', x: 5, y: 5 },
    canvasWidth: 10, canvasHeight: 10, currentFrame: 1, activeSwatch: { id: 'red' },
    activeLayerId: 'a', layers: [{ id: 'a', type: 'drawing' }], bucketBehind: true,
    autoFillSilhouetteTrigger: 0, encloseMode: 'brush', setBucketProbe() {},
    addStroke(stroke, behind) { strokes.push({ stroke, behind }); },
    pushRecentColor() {}, captureTimelapseStep() {}
  };
  const poly = [{ x: 2, y: 1 }, { x: 3, y: 2 }, { x: 2, y: 3 }];
  const selection = {
    lassoClosed: true, selectionPolys: [poly], lassoInverted: true,
    freeLasso: { current: poly }, setLassoPoints() {}, setLassoClosed() {}
  };
  const canvas = () => ({ getContext: () => ({ drawImage() {} }), toDataURL: () => 'png' });
  const mask = x => ({ x, y: 1, w: 1, h: 1, canvas: canvas(), dataUrl: 'png' });
  const imports = {
    react: {
      useMemo: fn => fn(), useEffect: fn => fn(), useCallback: fn => fn,
      useState: v => [v, () => {}], useRef: current => ({ current })
    },
    '../../store/useHarmonyStore': { useHarmonyStore: Object.assign(() => null, { getState: () => scene }) },
    '../../utils/symmetry': stage('../../utils/symmetry', {}),
    '../../utils/canvasRenderer': { isLayerEffectivelyVisible: () => true },
    '../../utils/layerResolver': { getCachedImage() {} },
    '../../utils/floodFill': { performFloodFill(...args) {
      seeds.push([args[6], args[12], args[13]]);
      return mask(args[6]);
    } },
    '../../utils/smartFill': { performSmartBrushFill(...args) {
      paths.push([args[6][0].x, args[11], args[12]]);
      return { fill: mask(args[6][0].x), message: 'ok' };
    } }
  };
  imports['./fillSymmetry'] = stage('fillSymmetry', imports, {
    document: { createElement: canvas }, Image: class { async decode() {} }
  });
  const gesture = { enclosePointsRef: { current: poly }, encloseActiveRef: {}, setIsDrawing() {} };
  const surfaces = { layerBitmapCacheRef: { current: new Map() }, scheduleLivePaint() {} };
  const feedback = { showFillToast() {} };
  const input = { scene, selection, gesture, surfaces, feedback, transformState: {} };
  stage('useStageBucket', imports)(input).applyBucket(poly[0]);
  const finish = stage('finishStageFill', imports);
  const apply = mode => finish(scene, gesture, selection, surfaces, feedback.showFillToast, mode);
  apply('enclosefill');
  await new Promise(setImmediate);
  apply('lassofill');
  assert.deepEqual(seeds, [[2, [poly], true], [8, [poly], true]]);
  assert.deepEqual(paths, seeds);
  assert.deepEqual(strokes.map(s => s.behind), [true, true, true]);
  assert.equal(strokes[0].stroke.imageW, 7);
  assert.equal(strokes[1].stroke.imageW, 7);
  const lasso = strokes[2].stroke;
  assert.equal(lasso.clipPolys, selection.selectionPolys);
  assert.equal(lasso.clipInverted, true);
  assert.ok(lasso.points.some(p => p.x === 8));
  gesture.enclosePointsRef.current = poly;
  apply('enclosefill');
  scene.currentFrame++;
  await new Promise(setImmediate);
  assert.equal(strokes.length, 3);
});

test('fill lassos preserve the clip on press, selection lasso still drags', () => {
  const press = stage('createToolPress', { '../../utils/selectionUtils': { isPointInSelection: () => true } });
  const point = { x: 2, y: 2 };
  for (const activeTool of ['lassofill', 'polylassofill', 'lasso']) {
    const calls = [];
    const selection = {
      lassoClosed: true, selectionPolys: [[point]], lassoPoints: [], selectedStrokeIds: [],
      selectionOpModeRef: {}, freeLasso: {},
      setLassoPoints: p => calls.push(p[0]), setLassoCursor: p => calls.push(p),
      setIsDraggingSelection: value => calls.push(value), setDragLastPt: p => calls.push(p),
      setSelectionPolys: () => assert.fail('selection cleared')
    };
    press({
      scene: { activeTool, layers: [] }, selection, blocking: {}, surfaces: {},
      gesture: { setIsDrawing: value => calls.push(value) }
    })({}, point);
    if (activeTool === 'lassofill') {
      assert.equal(selection.freeLasso.current[0], point);
      assert.deepEqual(calls, [point, true]);
    } else assert.deepEqual(calls, activeTool === 'lasso' ? [true, point] : [point, point]);
  }
});

test('polygon close commits one clipped symmetric fill behind, rejection skips REC and color', () => {
  const poly = [{ x: 1, y: 2 }, { x: 2, y: 4 }, { x: 3, y: 2 }];
  const clip = [poly];
  const imports = {
    '../../utils/symmetry': stage('../../utils/symmetry', {}),
    react: { useCallback: fn => fn, useRef: current => ({ current }), useEffect() {} }
  };
  imports['./fillSymmetry'] = stage('fillSymmetry', imports);
  const useSelection = stage('useStageSelection', imports);
  const press = stage('createToolPress', imports);
  for (const accepted of [false, true]) {
    const effects = [], writes = [];
    const scene = {
      activeTool: 'polylassofill', zoom: 1, layers: [], activeSwatch: { id: 's' },
      symmetryMode: 'vertical', symmetrySettings: { mode: 'cross', x: 5, y: 5 },
      canvasWidth: 10, canvasHeight: 10, bucketBehind: true,
      addStroke(stroke, behind) { writes.push({ stroke, behind }); return accepted; },
      captureTimelapseStep() { effects.push('REC'); }, pushRecentColor() { effects.push('color'); }
    };
    const state = [];
    let index = 0;
    imports.react.useState = initial => {
      const key = index++;
      if (!(key in state)) state[key] = initial;
      return [state[key], value => { state[key] = value; }];
    };
    const first = useSelection({ scene });
    first.setSelectionPolys(clip);
    first.setLassoClosed(true);
    first.setLassoInverted(true);
    first.setLassoPoints(poly);
    index = 0;
    const selection = useSelection({ scene });
    press({ scene, selection, gesture: {}, blocking: {}, surfaces: {} })({}, poly[0]);
    assert.equal(writes.length, 1);
    const [{ stroke, behind }] = writes;
    assert.equal(behind, true);
    assert.equal(stroke.clipPolys, clip);
    assert.equal(stroke.clipInverted, true);
    for (const x of [1, 9]) for (const y of [2, 8])
      assert.ok(stroke.points.some(p => p.x === x && p.y === y));
    assert.deepEqual(effects, accepted ? ['color', 'REC'] : []);
    index = 0;
    const after = useSelection({ scene });
    assert.equal(after.lassoClosed, true);
    assert.equal(after.lassoPoints.length, 0);
    after.commitPolyFill(poly.slice(0, 2));
    assert.equal(writes.length, 1);
  }
});

test('silhouette click only invalidates cache and reports success after acceptance', () => {
  for (const accepted of [false, true]) {
    const calls = [], cache = new Map([['a:1', {}], ['b:1', {}]]);
    const press = stage('createPaintPress', {
      '../../utils/canvasRenderer': { isLayerEffectivelyVisible: () => true },
      '../../utils/smartFill': { performOutsideClickSilhouetteFill: () => ({
        fill: { x: 0, y: 1, w: 2, h: 3, dataUrl: 'png' }, message: 'ok'
      }) },
      '../../utils/layerResolver': { getCachedImage: url => calls.push(url) }
    });
    const scene = {
      activeTool: 'enclosefill', encloseMode: 'silhouette', activeLayerId: 'a',
      layers: [{ id: 'a' }], activeSwatch: { id: 's' }, bucketBehind: true,
      addStroke(stroke, behind) { calls.push(behind); return accepted; },
      pushRecentColor() { calls.push('color'); }, captureTimelapseStep() { calls.push('REC'); }
    };
    press({
      scene, blocking: {}, bucket: {}, gesture: {}, ruler: {}, input: {}, selection: {},
      surfaces: { layerBitmapCacheRef: { current: cache } },
      feedback: { showFillToast: (message, success) => calls.push(message, success) }
    })({}, { x: 1, y: 2 });
    assert.deepEqual(calls, accepted ? [true, 'png', 'color', 'REC', 'ok', true] : [true]);
    assert.equal(cache.has('a:1'), !accepted);
    assert.ok(cache.has('b:1'));
  }
});

test('first smart fill raster failure cancels without commit, REC or recent colors', async () => {
  const scene = {};
  const {smartUnion} = stage('fillSymmetry', {
    '../../store/useHarmonyStore': {useHarmonyStore: {getState: () => scene}}
  });
  const effects = [];
  await smartUnion([[{x:0,y:0}]], () => {throw Error('raster unavailable');},
    () => effects.push('commit','REC','color'), () => effects.push('cancel'));
  assert.deepEqual(effects, ['cancel']);
});
