const {test} = require('node:test');
const assert = require('node:assert/strict');
const {stagePaintRevisionDeps} = require('../src/components/stage/stagePaintRevision.ts');

test('first contact preserves the displayed frame only when the view is unchanged', () => {
  const inputs = {
    scene: { layers: [], zoom: .25, activeTool: 'brush', brushOpacity: 1,
      activeColor: '#123456', secondaryColor: '#ffffff', brushSmoothing: 50 },
    selection: {lassoPoints: []}, ruler: {ellipseRuler: {}}, surfaces: {imageTick: 0},
    gesture: {isDrawing: false}, bucket: {}, crop: {}, transformState: {}, studyView: {}
  };
  const deps = () => stagePaintRevisionDeps(inputs, true);
  const same = (a,b) => a.length === b.length && a.every((v,i) => Object.is(v,b[i]));
  for (const tool of ['brush','eraser','pencil']) {
    inputs.scene.activeTool = tool;
    inputs.gesture.isDrawing = false;
    const before = deps();
    inputs.gesture.isDrawing = true;
    assert.ok(same(before, deps()));
    for (const [obj, key, changed] of [[inputs.scene,'zoom',1], [inputs.scene,'layers',[]],
      [inputs.surfaces,'imageTick',1], [inputs.scene,'panX',20], [inputs.scene,'rotation',45]]) {
      const previous = obj[key];
      obj[key] = changed;
      assert.ok(!same(before, deps()), key);
      obj[key] = previous;
    }
  }
  inputs.bucket.bucketMask = {};
  const mask = deps();
  inputs.scene.activeColor = '#000000';
  assert.ok(!same(mask, deps()));
});
