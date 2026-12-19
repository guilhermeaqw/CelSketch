const { test } = require('node:test');
const assert = require('node:assert/strict');
const { registerHooks } = require('node:module');
const { readFileSync } = require('node:fs');

// Run the real stage handlers without a browser or a mounted React tree.
const stubs = {
  react: 'export default {}; export const useEffect=()=>{}, useCallback=fn=>fn',
  '../canvas/transformHelpers': 'export const cloneQuad=null',
  '../canvas/perspectiveTransform': 'export const sameQuad=null',
  '../../utils/liquifyUtils': 'export const commitLiquifySessionToStroke=null',
  './commitDraftStroke': 'export const commitDraftStroke=draft=>draft.commits++',
  './finishStageFill': 'export const finishStageFill=null',
  // Preloads brush tip Images at module load; no DOM in this test.
  './brushSurfaces': 'export const lineSutImg=null, sketchSutImg=null, sketchPaperImg=null, ' +
    'getOnionTintCanvas=null, getReusableCanvas=null, getSketchScratch=null, getTintedSutTip=null, hexToRgbaZero=null'
};
const hook = registerHooks({
  resolve(spec, context, next) {
    if (Object.hasOwn(stubs, spec)) return next('data:text/javascript,' + encodeURIComponent(stubs[spec]), context);
    return next(spec.startsWith('.') && !/\.(ts|tsx|js|css)$/.test(spec) ? spec + '.ts' : spec, context);
  },
  load(url, context, next) {
    if (url.endsWith('.tsx')) return {format:'module-typescript', source:readFileSync(new URL(url),'utf8'), shortCircuit:true};
    return next(url,context);
  }
});
const { usePointerPress } = require('../src/components/stage/usePointerPress.tsx');
const { usePointerMotion } = require('../src/components/stage/usePointerMotion.tsx');
const { usePointerRelease } = require('../src/components/stage/usePointerRelease.tsx');
hook.deregister();

const ref = (current=null) => ({current});
const noop = () => {};
function stage() {
  const moves = [], captures = [], draft = {commits:0};
  const gesture = {
    activePointer:ref(), cameraDragRef:ref(), draggingVpIndex:null, isDrawing:true, drawingRef:ref(true),
    draftStrokeRef:ref(draft), stabilizerCursorRef:ref(), setIsDrawing:noop
  };
  const args = {
    gesture, scene:{activeTool:'brush'}, studyView:{}, transformState:{}, props:{},
    input:{getPointFromEvent:()=>({})}, navigation:{}, feedback:{setPenStatus:noop},
    crop:{}, bucket:{}, cursorState:{}, selection:{}, startTool:noop,
    ruler:{screenToCanvas:x=>x, ellipseRuler:{append:ref()}},
    surfaces:{containerRectRef:ref(), containerRef:ref(), liveStrokeIdRef:ref(), liveStrokeRenderedCountRef:ref()},
    dragTool:(_,x)=>moves.push(x)
  };
  return {
    ...usePointerPress(args), ...usePointerMotion(args), ...usePointerRelease(args),
    moves, captures, draft, gesture, currentTarget:{setPointerCapture:id=>captures.push(id)}
  };
}

for (const button of [0,5]) {
  test('simulated pen button ' + button + ' isolates movement and release', () => {
    const s = stage();
    const pen = {pointerId:91, pointerType:'pen', isTrusted:false, button, buttons:button===5?32:1, currentTarget:s.currentTarget};
    s.handlePointerDown(pen);
    s.handlePointerMove({...pen,clientX:10});
    for (const other of [
      {...pen,pointerId:1,pointerType:'mouse',isTrusted:true},
      {...pen,pointerType:'mouse'},
      {...pen,isTrusted:true}
    ]) {
      s.handlePointerDown(other);
      s.handlePointerMove({...other,clientX:999});
      assert.deepEqual(s.moves,[10]);
      s.handlePointerUp(other);
      s.handlePointerCancel(other);
      assert.equal(s.draft.commits,0);
    }
    s.handlePointerMove({...pen,clientX:20});
    s.handlePointerUp(pen);
    assert.deepEqual(s.moves,[10,20]);
    assert.equal(s.draft.commits,1);
    assert.equal(s.gesture.activePointer.current,null);
    assert.deepEqual(s.captures,[]);
  });
}

test('physical pen retains capture and ignores synthetic input with the same ID', () => {
  const s = stage();
  const pen = {pointerId:91,pointerType:'pen',isTrusted:true,button:0,buttons:1,currentTarget:s.currentTarget};
  s.handlePointerDown(pen);
  assert.deepEqual(s.captures,[91]);
  s.handlePointerMove({...pen,isTrusted:false,clientX:999});
  s.handlePointerMove({...pen,clientX:30});
  assert.deepEqual(s.moves,[30]);
  s.handlePointerUp(pen);
  assert.equal(s.draft.commits,1);
});
