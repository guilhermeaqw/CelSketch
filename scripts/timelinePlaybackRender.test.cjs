const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');

// Playback advances currentFrame every tick. The grid (tracks, ruler cells,
// toolbar, labels, audio peaks) must not rebuild for that: only the small
// playhead-following pieces subscribe to the frame. These tests load the real
// components with a stub store and inspect their element trees.
const jsx = (type, props, key) => ({ type, props, key });
const react = {
  memo: fn => ({ $$typeof: 'react.memo', type: fn }),
  useState: initial => [typeof initial === 'function' ? initial() : initial, () => {}]
};

function makeStore() {
  const state = {
    currentFrame: 5,
    timelineMarkers: {},
    setActiveLayer() {}, setCurrentFrame(frame) { state.currentFrame = frame; },
    deleteCameraKeyframe() {}, setCameraKeyframe() {},
    nextFrame() {}, prevFrame() {}, setFps() {}, setTotalFrames() {}, setPlayRange() {},
    togglePlay() {}, toggleLoop() {}, toggleOnionSkin() {}, setTimelineMarker() {},
    setTimelineCellWidth() {}, deleteFrameRange() {}, duplicateFrameToNext() {},
    insertFrameAfterCurrent() {}, clearCurrentFrame() {}
  };
  const useHarmonyStore = Object.assign(selector => selector(state), { getState: () => state });
  return { state, useHarmonyStore };
}

function load(file, modules) {
  const src = readFileSync(require.resolve('../src/components/timeline/' + file), 'utf8');
  const { outputText } = ts.transpileModule(src, { compilerOptions: {
    target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } });
  const sandbox = { exports: {}, console, require: name => {
    if (name === 'react') return react;
    if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx, Fragment: 'Fragment' };
    if (name in modules) return modules[name];
    throw new Error('unstubbed import: ' + name);
  } };
  runInNewContext(outputText, sandbox);
  return sandbox.exports;
}

function walk(node, found = []) {
  if (Array.isArray(node)) { for (const child of node) walk(child, found); return found; }
  if (node && typeof node === 'object' && 'type' in node) {
    found.push(node);
    walk(node.props?.children, found);
  }
  return found;
}
const byName = (tree, name) => walk(tree).find(el =>
  el.type?.name === name || el.type?.type?.name === name);
const noop = () => {};

function loadTrack(store) {
  const parts = load('TimelineTrackParts.tsx', {
    '../../store/useHarmonyStore': { useHarmonyStore: store.useHarmonyStore }
  });
  return load('TimelineTrack.tsx', {
    '../../store/useHarmonyStore': { useHarmonyStore: store.useHarmonyStore },
    './TimelineTrackParts': parts,
    './TimelineCameraRanges': { TimelineCameraRanges: () => null },
    './exposures': {
      visibleCelBlocks: () => [],
      mapExposureCells: (layer, frames, blocks, render) => frames.map(f => render(f, false))
    },
    './TimelineHelpers': { TAG_COLORS: {} }
  }).TimelineTrack;
}

const trackProps = layer => ({
  layer,
  viewport: {
    visibleFrames: Array.from({ length: 80 }, (_, i) => i + 1),
    visStart: 1, visEnd: 80, totalFrames: 240,
    timelineCellWidth: 24, leftSpacerPx: 0, gridWidth: 240 * 24
  },
  selRange: null, setSelRange: noop, setHoveredCell: noop, setTimelineFocus: noop,
  frameFromClientX: () => 1, beginDrag: noop, isScrubbing: false, draggingOnion: null,
  resizingCel: null, movingCel: null, setFrameMenu: noop, setHoverPreview: noop
});

test('track grid carries no current frame; one tint overlay follows playback', () => {
  const store = makeStore();
  const TimelineTrack = loadTrack(store);
  assert.equal(TimelineTrack.$$typeof, 'react.memo');
  const layer = { id: 'L1', type: 'drawing', frames: {}, celDurations: {} };
  const tree = TimelineTrack.type(trackProps(layer));

  const cells = walk(tree).filter(el => el.type === 'div' && el.props.style?.height === 26 &&
    el.props.style?.width === 24 && el.props.onClick);
  assert.equal(cells.length, 80);
  assert.ok(cells.every(cell => cell.props.style.background !== 'rgba(229, 57, 53, 0.22)'),
    'cells must not paint the current-frame tint themselves');

  const tint = byName(tree, 'CurrentFrameTint');
  assert.ok(tint, 'track renders a current-frame tint overlay');
  store.state.currentFrame = 5;
  assert.equal(tint.type(tint.props).props.style.left, 4 * 24);
  store.state.currentFrame = 9;
  const moved = tint.type(tint.props);
  assert.equal(moved.props.style.left, 8 * 24);
  assert.equal(moved.props.style.background, 'rgba(229, 57, 53, 0.22)');
  assert.equal(moved.props.style.pointerEvents, 'none');
});

test('camera keyframe diamond flips color from its own frame subscription', () => {
  const store = makeStore();
  const TimelineTrack = loadTrack(store);
  const layer = { id: 'C1', type: 'camera', frames: {}, celDurations: {},
    cameraKeyframes: { 5: { zoom: 1, x: 0, y: 0, rotation: 0 } } };
  const diamond = byName(TimelineTrack.type(trackProps(layer)), 'CameraKeyframeDiamond');
  assert.ok(diamond);
  store.state.currentFrame = 5;
  assert.equal(diamond.type(diamond.props).props.style.background, '#f59e0b');
  store.state.currentFrame = 6;
  assert.equal(diamond.type(diamond.props).props.style.background, '#38bdf8');
});

test('ruler cells are memoized without the frame; overlay shows it', () => {
  const { TimelineRuler } = load('TimelineRuler.tsx', {});
  assert.equal(TimelineRuler.$$typeof, 'react.memo');
  const visibleFrames = Array.from({ length: 80 }, (_, i) => i + 1);
  const tree = TimelineRuler.type({
    rulerRef: null, gridWidth: 240 * 24, timelineCellWidth: 24, leftSpacerPx: 0,
    visibleFrames, currentFrame: 7, totalFrames: 240, playStart: 1, playEnd: 80,
    onionSkin: false, onionPrev: 0, onionNext: 0, timelineMarkers: { 10: 'x' },
    beginRuler: noop, setHoverPreview: noop
  });
  const cells = byName(tree, 'RulerCells');
  assert.equal(cells.type.$$typeof, 'react.memo');
  assert.ok(!('currentFrame' in cells.props), 'ruler cells must not receive the frame');
  assert.equal(cells.props.visibleFrames, visibleFrames);

  const rendered = walk(cells.type.type(cells.props))
    .filter(el => el.props?.className === 'timeline-ruler-cell');
  assert.equal(rendered.length, 80);
  assert.ok(rendered.every(cell => cell.props['data-current'] === false));

  const overlay = walk(tree).find(el => el.props?.['data-current'] === true);
  assert.ok(overlay);
  assert.equal(overlay.props.style.left, 6 * 24);
  assert.equal(overlay.props.style.pointerEvents, 'none');
  assert.equal(walk(overlay).find(el => el.type === 'span').props.children, 7);
});

test('toolbar is memoized; only its counter follows the frame', () => {
  const store = makeStore();
  const icon = () => null;
  const { TimelineToolbar } = load('TimelineToolbar.tsx', {
    'lucide-react': new Proxy({}, { get: () => icon }),
    './TimelinePopover': { TimelinePopover: ({ children }) => children },
    './TimelineHelpers': { SafeNumInput: () => null, formatTimecode: frame => 'tc' + frame },
    '../../store/useHarmonyStore': { useHarmonyStore: store.useHarmonyStore }
  });
  assert.equal(TimelineToolbar.$$typeof, 'react.memo');
  const tree = TimelineToolbar.type({
    activeLayerId: 'L1', timelineCellWidth: 24, totalFrames: 240, fps: 24,
    isPlaying: true, loopPlayback: true, onionSkin: false, onionPrev: 0, onionNext: 0,
    selRange: null, playStart: 1, playEnd: 240
  });
  const counter = byName(tree, 'FrameCounter');
  assert.ok(counter);
  store.state.currentFrame = 12;
  assert.equal(counter.type(counter.props).props.children, 'Quadro 12');
});

test('panel never feeds the playback frame into the grid components', () => {
  const panel = readFileSync(require.resolve('../src/components/TimelinePanel.tsx'), 'utf8');
  const track = panel.match(/<TimelineTrack[\s\S]*?\/>/)[0];
  assert.doesNotMatch(track, /currentFrame|selection=|gestures=/);
  assert.match(track, /selRange=\{selRange\?\.layerId === layer\.id \? selRange : null\}/);
  assert.match(track, /resizingCel=\{resizingCel\?\.layerId === layer\.id \? resizingCel : null\}/);
  const toolbar = panel.match(/<TimelineToolbar[\s\S]*?\/>/)[0];
  assert.doesNotMatch(toolbar, /currentFrame|timelineMarkers/);
  for (const file of ['TimelineRuler.tsx', 'TimelineToolbar.tsx', 'TimelineAudioRow.tsx',
    'TimelineLayerHeader.tsx', 'TimelineMenus.tsx']) {
    const src = readFileSync(require.resolve('../src/components/timeline/' + file), 'utf8');
    assert.match(src, /export const \w+ = memo\(function/, file);
  }
});
