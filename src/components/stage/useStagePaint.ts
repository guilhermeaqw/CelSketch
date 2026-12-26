import { releaseWheelPreview } from './wheelPreview';
import { shiftPage, rememberPage, fullPage } from './panPreview';
import { hasActiveAdjustment, stageFeatures } from './stageFeatures';
import { strokeStackHalo } from '../../tiles/postHalo';
import { hasActivePostProcess } from '../../utils/postProcessUtils';
import { startPaint, finishPaint, notePenUpLocal, notePenUpFallback } from '../../tiles/paintStats';
import { stageMeter } from '../../utils/stageMeter';
import { StageTiles, localStack } from '../../tiles/stageTiles';
import { reuseVisibility } from './visibilityPreview';
import { artworkLayers, pixelRevision } from '../../store/layerPresentation';
import { separateSelection } from './SelectionOutline';
import { paintWithPostProjection } from './postProjection';
import { hasNeighborInk } from './onionFrames';
import { isLayerEffectivelyVisible } from '../../utils/canvasRenderer';
import type { useStageScene } from './useStageScene';
import type { useStrokeSession } from './useStrokeSession';
import type { useStageSurfaces } from './useStageSurfaces';
import type { useStageTransform } from './useStageTransform';
import type { useStudyPreview } from './useStudyPreview';
import type { useStageRulers } from './useStageRulers';
import type { useStageBucket } from './useStageBucket';
import type { useStageSelection } from './useStageSelection';
import type { useStageCrop } from './useStageCrop';
import { createOverlayPainter } from './createOverlayPainter';
import { drawStagePaper } from './drawStagePaper';
import { paintStageScene } from './paintStageScene';
import { stagePaintRevisionDeps } from './stagePaintRevision';
import { createIdleStabilizer } from './idleStabilizer';
import { effectTarget } from '../../store/effectMask';
import { compositionOrder } from '../../utils/adjustmentStack';
import { trackVisibleImages } from "../../utils/imageCache";
import { useLayoutEffect, useMemo, useEffect, useRef } from 'react';
export type Inputs = {
  scene: ReturnType<typeof useStageScene>;
  gesture: Pick<
    ReturnType<typeof useStrokeSession>,
    | 'draftStrokeRef'
    | 'stabilizerCursorRef'
    | 'stabilizerTipRef'
    | 'timedStart'
    | 'isPanning'
    | 'liquifySessionRef'
    | 'isDrawing'
    | 'vanishingPoints'
    | 'shiftLineAxisRef'
    | 'enclosePointsRef'
  >;
  surfaces: ReturnType<typeof useStageSurfaces>;
  transformState: Pick<
    ReturnType<typeof useStageTransform>,
    | 'activeTransformHandle'
    | 'transformActive'
    | 'transformQuad'
    | 'transformSubMode'
    | 'transformOrigStrokes'
    | 'transformCuts'
    | 'transformOrigBounds'
    | 'mapStrokesToQuad'
  >;
  studyView: Pick<ReturnType<typeof useStudyPreview>, 'editingStudy' | 'study' | 'studyImage'>;
  ruler: Pick<ReturnType<typeof useStageRulers>, 'ellipseRuler' | 'linePreview' | 'lastLinePoint'>;
  bucket: Pick<ReturnType<typeof useStageBucket>, 'bucketMask'>;
  selection: Pick<
    ReturnType<typeof useStageSelection>,
    | 'lassoPoints'
    | 'lassoClosed' | 'selectionHidden'
    | 'lassoInverted'
    | 'lassoCursor'
    | 'selectionPolys'
    | 'freeLasso'
    | 'selectionOpModeRef'
  >;
  crop: Pick<ReturnType<typeof useStageCrop>, 'cropRect'>;
};
export function useStagePaint({
  scene: current,
  gesture, surfaces, transformState, studyView,
  ruler, bucket, selection, crop
}: Inputs) {
  const advanceTip = useMemo(createIdleStabilizer, []);
  const draftTool=gesture.isDrawing?gesture.draftStrokeRef.current?.tool:undefined;
  // Keep the same render target across pen-up so cached composition survives.
  const mask=useMemo(()=>!current.eraseIds?effectTarget(current,draftTool??current.activeTool,!!draftTool):undefined,
    [draftTool,current.activeTool,current.layers,current.activeLayerId,current.canvasWidth,current.canvasHeight,current.currentFrame,current.eraseIds]);
  const layers = artworkLayers(mask?.layers??current.layers);
  const sole = current.activeTool === 'eraser' && !current.lightTable && current.eraseIds?.size === 1
    ? current.eraseIds.values().next().value : undefined;
  const scene = mask ? {...current,layers,activeLayerId:mask.activeLayerId} : sole ? { ...current, layers, activeLayerId:sole, eraseIds:undefined }
    : layers === current.layers ? current : { ...current, layers };
  useLayoutEffect(() => trackVisibleImages(layers, scene.currentFrame), [layers, scene.currentFrame]);
  const ordered = useMemo(
    () => compositionOrder(scene.layers.filter((l) => l.type !== 'camera').reverse()),
    [scene.layers]
  );
  const soloActive = useMemo(() => scene.layers.some((l) => l.solo && l.type !== 'folder'), [scene.layers]);
  const hasOnion = useMemo(() => scene.onionSkin && ordered.some(layer => {
    return hasNeighborInk(layer,scene.currentFrame,scene.onionPrev,scene.onionNext) &&
      isLayerEffectivelyVisible(layer, scene.layers, soloActive);
  }), [ordered, scene.layers, scene.onionSkin, scene.currentFrame, scene.onionPrev, scene.onionNext, soloActive]);
  const tilesRef = useRef<StageTiles | null>(null);
  if (!tilesRef.current) tilesRef.current = new StageTiles();
  const wasDrawingRef = useRef(false);
  const displayed = useRef<{
    revision: object; matrix: DOMMatrix;
    canvas: HTMLCanvasElement;
    dpr: number;
    width: number;
    height: number;
  } | null>(null);
  const detached = separateSelection(scene, transformState.transformActive);
  const omitOutline = detached || selection.selectionHidden;
  const drawing = gesture.isDrawing;
  const background = useMemo(() => ({}), stagePaintRevisionDeps(
    { scene, gesture, surfaces, transformState, studyView, ruler, bucket, selection, crop },
    omitOutline,false,false));
  const content=useMemo(()=>({}),[background,pixelRevision(scene.layers)]);
  const revision=useMemo(()=>({}),[content,scene.panX,scene.panY,gesture.isPanning]);
  useEffect(() => {
    const targetType = drawing ? undefined : scene.layers.find(layer => layer.id === scene.activeLayerId)?.type;
    const stableDrawing = !scene.lightTable && !hasOnion && !scene.isPlaying &&
      !scene.hsvPreview && !scene.levelsPreview && !scene.blurPreview && !bucket.bucketMask &&
      !gesture.isDrawing && !gesture.isPanning && !transformState.transformActive &&
      !scene.cropMode && (detached || !selection.lassoClosed) && !selection.lassoPoints.length &&
      !selection.lassoCursor && !ruler.ellipseRuler.guide &&
      (targetType === 'drawing' || targetType === 'folder');
    const tiles = tilesRef.current!;
    const selectionBlocks = selection.lassoClosed && !(detached && scene.activeTool === 'eraser');
    const local = gesture.isDrawing && (scene.activeTool === 'brush' || scene.activeTool === 'pencil' || scene.activeTool === 'eraser') && !scene.infiniteCanvas &&
      !scene.cameraViewMode && !scene.isPlaying && !gesture.isPanning && !transformState.transformActive &&
      !scene.hsvPreview && !scene.levelsPreview && !scene.blurPreview &&
      scene.symmetryMode === 'none' && !selectionBlocks && !selection.lassoPoints.length &&
      !ruler.ellipseRuler.guide && !studyView.study && !scene.lightTable && localStack(ordered, true, scene.eraseIds ? undefined : scene.activeLayerId);
    const penUpFrame = wasDrawingRef.current && !gesture.isDrawing;
    wasDrawingRef.current = gesture.isDrawing;
    let penUpCounted = false;
    const penUpBlocker = gesture.isDrawing ? '' :
      scene.infiniteCanvas ? 'tela-infinita' :
      scene.cameraViewMode ? 'camera' :
      scene.isPlaying ? 'reproduzindo' :
      gesture.isPanning ? 'pan' :
      transformState.transformActive ? 'transformacao' :
      scene.hsvPreview || scene.levelsPreview || scene.blurPreview ? 'preview-ajuste' :
      scene.symmetryMode !== 'none' ? 'simetria' :
      selectionBlocks || selection.lassoPoints.length ? 'selecao' :
      ruler.ellipseRuler.guide ? 'regua' :
      studyView.study ? 'estudo' :
      scene.lightTable ? 'mesa-de-luz' :
      !localStack(ordered, true, scene.eraseIds ? undefined : scene.activeLayerId) ? 'pilha-nao-local' : '';
    const penUpLocal = !gesture.isDrawing && !penUpBlocker;
    const penUpHalo = (local || penUpLocal) &&
      (hasActiveAdjustment(scene.layers) || hasActivePostProcess(scene.postProcess))
      ? strokeStackHalo(ordered,scene.eraseIds ? undefined : scene.activeLayerId,scene.comparingPost ? null : scene.postProcess)
      : 0;
    const viewScene=scene;
    const drawScene = (snapshot?: (canvas: HTMLCanvasElement) => void, layerSwitch = false) => {
      const previous = displayed.current;
      if (!snapshot) displayed.current = null;
      const draftStroke = gesture.draftStrokeRef.current;
      const stabilizerCursor = gesture.stabilizerCursorRef.current;
      const canvas = snapshot ? document.createElement('canvas') : surfaces.canvasRef.current;
      const container = surfaces.containerRef.current;
      if (!canvas || !container) return;
      const dpr = Math.min(viewScene.graphics.scale, window.devicePixelRatio || 1);
      const rect = surfaces.containerRectRef.current || container.getBoundingClientRect();
      if (!rect || rect.width <= 0 || rect.height <= 0) return;
      const targetW = Math.floor(rect.width * dpr);
      const targetH = Math.floor(rect.height * dpr);
      const resized = canvas.width !== targetW || canvas.height !== targetH;
      if (resized) {
        canvas.width = targetW;
        canvas.height = targetH;
        canvas.style.width = `${rect.width}px`;
        canvas.style.height = `${rect.height}px`;
      }
      const ctx = canvas.getContext('2d', { alpha: !!snapshot, willReadFrequently: false });
      if (!ctx) return;
      if (ctx.isContextLost?.()) {
        surfaces.setCanvasRecoveryKey((k) => k + 1);
        return;
      }
      if (!snapshot) releaseWheelPreview(canvas,viewScene);
      const clean=!snapshot && !draftStroke && !drawing && !transformState.transformActive && !studyView.study &&
        !gesture.liquifySessionRef.current && !ruler.linePreview.current && !selection.freeLasso.current &&
        !gesture.enclosePointsRef.current.length && !selection.lassoPoints.length && !selection.lassoClosed &&
        !ruler.ellipseRuler.guide && !bucket.bucketMask && !hasOnion && !viewScene.lightTable;
      const page=clean && fullPage(viewScene,rect,dpr);
      if (!snapshot && shiftPage(ctx,content,viewScene,rect,dpr,gesture.isPanning,
          !!page && !resized && (gesture.isPanning || layerSwitch))) {
        if(previous?.revision===revision) displayed.current=previous;
        else tiles.clear();
        return;
      }
      if (!snapshot && reuseVisibility(ctx,background,viewScene,rect,dpr,clean && (!page || page===viewScene) &&
          !viewScene.isPlaying && !viewScene.cropMode && !viewScene.infiniteCanvas && !viewScene.cameraViewMode &&
          !viewScene.hsvPreview && !viewScene.levelsPreview && !viewScene.blurPreview && !viewScene.perspectiveMode &&
          !penUpFrame && !gesture.isPanning && layerSwitch && !resized && !selection.lassoCursor)) {
        tiles.clear(); if(page) rememberPage(canvas,content,viewScene,rect,dpr); return;
      }
      const scene=page && !penUpFrame ? page : viewScene;
      const reusable = !snapshot && stableDrawing && !draftStroke && !gesture.liquifySessionRef.current &&
        !ruler.linePreview.current && !selection.freeLasso.current && !gesture.enclosePointsRef.current.length;
      const unchanged = !resized && previous?.revision === revision &&
          previous.canvas === canvas && previous.dpr === dpr &&
          previous.width === rect.width && previous.height === rect.height;
      if (layerSwitch && reusable && unchanged) {
        displayed.current = previous;
        return;
      }
      if (!snapshot) {
        surfaces.cancelLivePaint();
        if (advanceTip(gesture, scene.brushSmoothing, scene.zoom, performance.now())) {
          surfaces.scheduleLivePaint();
        }
      }
      ctx.save();
      try {
        if (!snapshot && draftStroke) startPaint();
        const seed = unchanged && !hasOnion ? previous.matrix : undefined;
        const view = [rect.width, rect.height, dpr, scene.zoom, scene.panX, scene.panY,
          scene.rotation, scene.flipX, scene.activeLayerId, scene.currentFrame,
          scene.activeSceneId, scene.canvasWidth, scene.canvasHeight].join('/');
        const keepView = !!scene.eraseIds && targetW*targetH*2 <
          scene.canvasWidth*scene.canvasHeight*(scene.zoom*dpr)**2;
        const finish = !snapshot && (local
          ? tiles.begin(ctx, resized || ruler.linePreview.current ? null : draftStroke,
              stabilizerCursor, view, seed, penUpHalo, keepView)
          : penUpLocal && !draftStroke && !resized
            ? tiles.beginPenUp(ctx, view, penUpHalo, keepView)
            : undefined);
        if (!snapshot && !finish && !draftStroke) tiles.clear();
        if (penUpFrame && !snapshot && !penUpCounted) {
          penUpCounted = true;
          if (finish) notePenUpLocal();
          else notePenUpFallback(penUpBlocker ||
            (draftStroke ? 'draft-presente' : resized ? 'redimensionado' :
              tiles.penUpRefusal || 'sem-clip'));
        }
        drawStagePaper(ctx, scene, rect, dpr, !!snapshot);
        const matrix = (finish || reusable) && ctx.getTransform();
        const finishComposition = stageMeter?.begin('Composição');
        let projected:ReturnType<typeof paintWithPostProjection>;
        try {
          projected = paintWithPostProjection(paintStageScene,
            { scene, bucket, gesture, transformState, surfaces, selection, studyView },
            ctx, ordered, soloActive, draftStroke, snapshot, hasOnion,
            finish && matrix && stageFeatures(scene.layers).adjustments ? tiles.dirty?.documentClip(matrix) : undefined,
            !snapshot && (scene.canvasWidth*scene.canvasHeight > 4194304 || ordered.length >= 16) ? target => drawStagePaper(target,scene,rect,dpr,false) : undefined,
            false,
            finish && matrix ? tiles.dirty?.documentRect(matrix, scene.canvasWidth, scene.canvasHeight) : undefined
          );
        } finally { finishComposition?.(); }
        const { composed, isThroughCamera, activeCamState, activeCamLayer } = projected;
        if (snapshot) {
          snapshot(canvas);
          return;
        }
        const finishOverlay = stageMeter?.begin('Sobreposições');
        try {
          createOverlayPainter(
            { scene, ruler, gesture, transformState, selection: omitOutline ? { ...selection, lassoClosed: false } : selection, crop },
            { ctx, isThroughCamera, activeCamState, draftStroke, stabilizerCursor, activeCamLayer }
          );
        } finally { finishOverlay?.(); }
        if (draftStroke && !ctx.isContextLost?.()) finishPaint(canvas,draftStroke.id,scene.activeSceneId);
        if (finish && matrix && composed && !ctx.isContextLost?.()) finish(matrix);
        if (page && composed && scene===page && !ctx.isContextLost?.()) {
          rememberPage(canvas,content,scene,rect,dpr);
          if (scene!==viewScene) {
            shiftPage(ctx,content,viewScene,rect,dpr,gesture.isPanning,true);
            return;
          }
        }
        if (reusable && composed && matrix) {
          displayed.current = { revision, matrix, canvas, dpr, width: rect.width, height: rect.height };
        }
      } finally {
        ctx.restore();
      }
    };
    const paintStage:typeof drawScene = (snapshot, layerSwitch) => {
      if (!stageMeter) return drawScene(snapshot, layerSwitch);
      const finish = stageMeter.begin('Cena');
      try { return drawScene(snapshot, layerSwitch); } finally { finish(); }
    };
    surfaces.drawStageRef.current = () => paintStage();
    if (scene.zoom !== .55 || scene.zoom === scene.readSelection().zoom) paintStage(undefined, true);
    if (scene.infiniteCanvas) {
      const exportView = (event: Event) => {
        const receive = (event as CustomEvent<(canvas: HTMLCanvasElement) => void>).detail;
        if (typeof receive !== 'function') return;
        paintStage(receive);
      };
      window.addEventListener('celsketch:export-view', exportView);
      return () => window.removeEventListener('celsketch:export-view', exportView);
    }
  }, [revision, drawing, scene.layers, scene.activeTool, scene.activeLayerId, scene.eraseIds, hasOnion,
    drawing && scene.brushOpacity, drawing && scene.activeColor, drawing && scene.secondaryColor,
    drawing && scene.gradientToTransparent, drawing && scene.brushSmoothing]);
}
