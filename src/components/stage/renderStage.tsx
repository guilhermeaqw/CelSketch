import { CurveHandles } from './CurveHandles';
import { AttentionOverlay } from './AttentionOverlay';
import { startTrace, moveTrace, finishTrace } from './strokeTrace';
import { ownsPointer } from './pointerOwner';
import { separateSelection, SelectionOutline } from './SelectionOutline';
import { insertSelectionVertex, removeSelectionVertex, moveSelectionVertex } from './selectionVertices';
import type { useStageSurfaces } from './useStageSurfaces';
import type { useStageRulers } from './useStageRulers';
import type { useStudyPreview } from './useStudyPreview';
import type { useStageTransform } from './useStageTransform';
import type { useStageScene } from './useStageScene';
import type { useStrokeSession } from './useStrokeSession';
import type { usePointerPress } from './usePointerPress';
import type { usePointerMotion } from './usePointerMotion';
import type { usePointerRelease } from './usePointerRelease';
import type { useStageBucket } from './useStageBucket';
import type { useStageFeedback } from './useStageFeedback';
import type { useStageCursor } from './useStageCursor';
import type { useStageSelection } from './useStageSelection';
import type { useStageCrop } from './useStageCrop';
import type { usePaintGuard } from './usePaintGuard';
import type { useStageNavigation } from './useStageNavigation';
import { renderStageLabels } from './renderStageLabels';
import { renderStageCursors } from './renderStageCursors';
import { importImages } from '../canvasImages';
import { MixerBrush } from '../MixerBrush';
import { StageFloatingPanels } from '../canvas/StageFloatingPanels';
import { SymmetryGuide } from '../canvas/SymmetryGuide';
import React from 'react';
import { useHarmonyStore } from '../../store/useHarmonyStore';
import { newStudy } from '../../types/study';
type Inputs = {
  surfaces: Pick<
    ReturnType<typeof useStageSurfaces>,
    'containerRef' | 'canvasRecoveryKey' | 'canvasRef' | 'scheduleLivePaint'
  >;
  ruler: Pick<
    ReturnType<typeof useStageRulers>,
    'screenToCanvas' | 'setMixerStamp' | 'linePreview' | 'mapPointer' | 'ellipseRuler'
  >;
  studyView: Pick<ReturnType<typeof useStudyPreview>, 'editingStudy' | 'study' | 'editStudy'>;
  transformState: ReturnType<typeof useStageTransform>;
  scene: ReturnType<typeof useStageScene>;
  gesture: ReturnType<typeof useStrokeSession>;
  press: Pick<ReturnType<typeof usePointerPress>, 'handlePointerDown'>;
  motion: Pick<ReturnType<typeof usePointerMotion>, 'handlePointerMove'>;
  release: Pick<ReturnType<typeof usePointerRelease>, 'curve' | 'finishCurve' | 'handlePointerUp' | 'handlePointerCancel' | 'handleDoubleClick'>;
  bucket: Pick<ReturnType<typeof useStageBucket>, 'clearBucketHover'>;
  feedback: ReturnType<typeof useStageFeedback>;
  cursorState: Pick<
    ReturnType<typeof useStageCursor>,
    | 'cursorStyle'
    | 'isEyedropperActive'
    | 'studyTransform'
    | 'activeCamZoomForCursor'
    | 'showBrushRing'
    | 'brushRingDiameter'
  >;
  selection: ReturnType<typeof useStageSelection>;
  crop: Pick<ReturnType<typeof useStageCrop>, 'cropRect' | 'setCropRect'>;
  blocking: Pick<ReturnType<typeof usePaintGuard>, 'blockedHint' | 'paintBlock'>;
  navigation: Pick<ReturnType<typeof useStageNavigation>, 'zoomPercent'>;
};
const StudyEditor = React.lazy(() => import('../canvas/StudyEditor'));
export function renderStage({
  surfaces,
  ruler,
  studyView,
  transformState,
  scene,
  gesture,
  press,
  motion,
  release,
  bucket,
  feedback,
  cursorState,
  selection,
  crop,
  blocking,
  navigation
}: Inputs) {
  return (
    <div
      ref={surfaces.containerRef}
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          importImages(e.dataTransfer, false, ruler.screenToCanvas(e.clientX, e.clientY));
        }}
      style={{
        flex: 1,
        position: 'relative',
        overflow: 'hidden',
        background: '#141417'
      }}
    >
      <MixerBrush
        map={ruler.screenToCanvas}
        setStamp={ruler.setMixerStamp}
        blocked={
          studyView.editingStudy ||
          transformState.transformActive ||
          scene.isPlaying ||
          gesture.isDrawing ||
          scene.cropMode
        }
      />
      {/* High-Fidelity Rec.709 Luminance Grayscale SVG Filter (Ctrl+Y) */}
      <svg style={{ position: 'absolute', width: 0, height: 0 }}>
        <filter id="nexo-rec709-grayscale">
          <feColorMatrix
            type="matrix"
            values="0.2126 0.7152 0.0722 0 0
                    0.2126 0.7152 0.0722 0 0
                    0.2126 0.7152 0.0722 0 0
                    0      0      0      1 0"
          />
        </filter>
      </svg>

      <canvas
        key={surfaces.canvasRecoveryKey}
        ref={surfaces.canvasRef}
        data-drawing-canvas
        onPointerDown={e=>startTrace(e,press.handlePointerDown,gesture.draftStrokeRef)}
        onPointerMove={e=>moveTrace(e,motion.handlePointerMove,ownsPointer(gesture.activePointer.current,e))}
        onPointerUp={e=>{
          const owned=ownsPointer(gesture.activePointer.current,e);
          const at=performance.now();
          const draft=gesture.draftStrokeRef.current;
          release.handlePointerUp(e);
          if(owned)finishTrace(e.currentTarget,'end',performance.now()-at,draft?.points.length);
        }}
        onPointerCancel={e=>{
          release.handlePointerCancel(e);
          if(!gesture.activePointer.current)finishTrace(e.currentTarget,'cancel');
        }}
        onLostPointerCapture={e=>{
          release.handlePointerCancel(e);
          if(!gesture.activePointer.current)finishTrace(e.currentTarget,'cancel');
        }}
        onPointerLeave={(e) => {
          if (gesture.activePointer.current && !ownsPointer(gesture.activePointer.current, e)) return;
          bucket.clearBucketHover();
          feedback.cursorInsideCanvasRef.current = false;
          if (ruler.linePreview.current) {
            ruler.linePreview.current = null;
            surfaces.scheduleLivePaint();
          }
          if (feedback.brushRingRef.current) feedback.brushRingRef.current.style.opacity = '0';
        }}
        onDoubleClick={release.handleDoubleClick}
        onContextMenu={(e) => {
          e.preventDefault();
          if (gesture.activePointer.current !== null || studyView.editingStudy) return;
          if (!transformState.transformActive) return;
          const rect = surfaces.containerRef.current?.getBoundingClientRect();
          if (rect) transformState.setTransformMenuPos({ x: e.clientX - rect.left, y: e.clientY - rect.top });
        }}
        style={{
          display: 'block',
          cursor: cursorState.cursorStyle,
          touchAction: 'none',
          filter: scene.grayscaleMode ? 'url(#nexo-rec709-grayscale)' : 'none'
        }}
      />

      {release.curve && <CurveHandles stroke={release.curve} scene={scene}
        map={ruler.screenToCanvas} finish={release.finishCurve} />}
      <AttentionOverlay scene={scene} drawing={gesture.isDrawing} />
      {!selection.selectionHidden && selection.lassoClosed && selection.selectionPolys.length > 0 &&
        separateSelection(scene, transformState.transformActive) &&
        <SelectionOutline scene={scene} polygons={selection.selectionPolys} inverted={selection.lassoInverted}
          editable={!gesture.isDrawing && selection.lassoPoints.length === 0 &&
            ['polylasso', 'rectselect', 'ellipseselect'].includes(scene.activeTool)}
          mapPoint={ruler.screenToCanvas}
          onEditing={selection.setEditingVertex}
          onRemoveVertex={vertex => selection.setSelectionPolys(prev => removeSelectionVertex(prev, vertex))}
          onInsertVertex={vertex => selection.setSelectionPolys(prev => insertSelectionVertex(prev, vertex))}
          onMoveVertex={(poly, index, point) =>
            selection.setSelectionPolys(prev => moveSelectionVertex(prev, poly, index, point))} />}

      {scene.symmetryMode !== 'none' &&
        !studyView.editingStudy &&
        !scene.cropMode &&
        !transformState.transformActive &&
        !scene.isPlaying && (
          <SymmetryGuide
            key={scene.activeSceneId}
            settings={scene.symmetrySettings}
            width={scene.canvasWidth}
            height={scene.canvasHeight}
            map={ruler.mapPointer}
            disabled={
              gesture.isDrawing ||
              gesture.spaceHeld ||
              gesture.rHeld ||
              gesture.isPanning ||
              gesture.isRotating ||
              cursorState.isEyedropperActive ||
              scene.activeTool === 'hand'
            }
          />
        )}
      {studyView.editingStudy && (
        <React.Suspense fallback={null}>
          <StudyEditor
            initial={studyView.study ?? newStudy(scene.canvasWidth, scene.canvasHeight)}
            transform={cursorState.studyTransform}
            scale={scene.zoom * cursorState.activeCamZoomForCursor}
            point={ruler.screenToCanvas}
            onCancel={() => studyView.editStudy(null)}
            onDone={(next) => {
              useHarmonyStore.getState().commitStudy(scene.activeSceneId, next);
              studyView.editStudy(null);
            }}
          />
        </React.Suspense>
      )}

      {renderStageCursors(cursorState, feedback)}

      {ruler.ellipseRuler.guide &&
        !scene.isPlaying &&
        !studyView.editingStudy &&
        !scene.cropMode &&
        !transformState.transformActive && (
          <div
            style={{
              position: 'absolute',
              top: 12,
              right: 12,
              zIndex: 45,
              maxHeight: '90%',
              overflow: 'auto',
              borderRadius: 8,
              boxShadow: '0 3px 12px #0005'
            }}
          >
            {ruler.ellipseRuler.controls}
          </div>
        )}
      <StageFloatingPanels
        containerHeight={surfaces.containerRef.current?.clientHeight || 600}
        brushSizeHud={feedback.brushSizeHud}
        transformActive={transformState.transformActive}
        transformQuad={transformState.transformQuad}
        transformSubMode={transformState.transformSubMode}
        transformMenuPos={transformState.transformMenuPos}
        onSetTransformSubMode={transformState.setTransformSubMode}
        onCloseTransformMenu={() => transformState.setTransformMenuPos(null)}
        onFlipQuadH={transformState.flipQuadH}
        onFlipQuadV={transformState.flipQuadV}
        onRotateQuadBy={transformState.rotateQuadBy}
        onCommitTransform={transformState.commitTransform}
        onCancelTransform={transformState.cancelTransform}
        cameraViewMode={scene.cameraViewMode}
        layers={scene.layers}
        currentFrame={scene.currentFrame}
        onExitCameraView={() => scene.setCameraViewMode(false)}
        lassoClosed={selection.lassoClosed && !selection.selectionHidden}
        selectionCount={selection.selectionPolys.length}
        cropMode={scene.cropMode}
        onFillSelection={selection.fillSelection}
        onDeleteSelection={selection.deleteSelection}
        onClearSelection={() => {
          selection.setSelectionPolys([]);
          selection.setLassoPoints([]);
          selection.setLassoClosed(false);
          selection.setLassoInverted(false);
          selection.setSelectedStrokeIds([]);
        }}
        cropRect={crop.cropRect}
        canvasWidth={scene.canvasWidth}
        canvasHeight={scene.canvasHeight}
        onChangeCropRect={crop.setCropRect}
        onApplyCrop={() => {
          const w = Math.max(64, Math.round(crop.cropRect.right - crop.cropRect.left));
          const h = Math.max(64, Math.round(crop.cropRect.bottom - crop.cropRect.top));
          scene.resizeCanvas(Math.round(crop.cropRect.left), Math.round(crop.cropRect.top), w, h);
        }}
        onCancelCrop={() => scene.setCropMode(false)}
        onResetCrop={() => crop.setCropRect({ left: 0, top: 0, right: scene.canvasWidth, bottom: scene.canvasHeight })}
      />

      {renderStageLabels({ gesture, surfaces, scene, blocking, feedback, navigation })}
    </div>
  );
}
