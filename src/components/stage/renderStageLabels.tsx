import type { useStrokeSession } from './useStrokeSession';
import type { useStageSurfaces } from './useStageSurfaces';
import type { useStageScene } from './useStageScene';
import type { usePaintGuard } from './usePaintGuard';
import type { useStageFeedback } from './useStageFeedback';
import type { useStageNavigation } from './useStageNavigation';
import { isDarkHexColor } from '../canvas/transformHelpers';
type Inputs = {
  gesture: Pick<ReturnType<typeof useStrokeSession>, 'textDraft' | 'setTextDraft' | 'dHeld'>;
  surfaces: Pick<ReturnType<typeof useStageSurfaces>, 'containerRef'>;
  scene: ReturnType<typeof useStageScene>;
  blocking: Pick<ReturnType<typeof usePaintGuard>, 'blockedHint' | 'paintBlock'>;
  feedback: Pick<ReturnType<typeof useStageFeedback>, 'fillToast' | 'pickedLayerToast' | 'penHudSpanRef' | 'penStatus'>;
  navigation: Pick<ReturnType<typeof useStageNavigation>, 'zoomPercent'>;
};

export function renderStageLabels({ gesture, surfaces, scene, blocking, feedback, navigation }: Inputs) {
  const { textDraft, setTextDraft, dHeld } = gesture;
  const { containerRef } = surfaces;
  const {
    addStroke,
    activeArtLayer,
    activeSwatch,
    activeColor,
    brushOpacity,
    textFontFamily,
    textFontSize,
    textBold,
    textItalic,
    pushRecentColor,
    captureTimelapseStep,
    zoom,
    flipX,
    grayscaleMode,
    currentFrame
  } = scene;
  const { blockedHint, paintBlock } = blocking;
  const { fillToast, pickedLayerToast, penHudSpanRef, penStatus } = feedback;
  const { zoomPercent } = navigation;
  return (
    <>
      {/* Floating Live Text Input Overlay (Text Tool — T) */}
      {textDraft && (
        <div
          style={{
            position: 'absolute',
            left: Math.max(12, Math.min(textDraft.screenX, (containerRef.current?.clientWidth || 800) - 240)),
            top: Math.max(12, Math.min(textDraft.screenY, (containerRef.current?.clientHeight || 600) - 90)),
            zIndex: 85,
            display: 'flex',
            flexDirection: 'column',
            gap: 4
          }}
        >
          <textarea
            autoFocus
            rows={2}
            placeholder="Digite seu texto..."
            value={textDraft.value}
            onChange={(e) => setTextDraft((d) => (d ? { ...d, value: e.target.value } : d))}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Escape') {
                setTextDraft(null);
              } else if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                if (textDraft.value.trim()) {
                  addStroke({
                    id: `st-txt-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                    tool: 'text',
                    artLayer: activeArtLayer,
                    swatchId: activeSwatch.id,
                    color: activeColor,
                    size: 1,
                    opacity: brushOpacity,
                    smoothing: 0,
                    points: [{ x: textDraft.canvasX, y: textDraft.canvasY }],
                    text: textDraft.value,
                    fontFamily: textFontFamily,
                    fontSize: textFontSize,
                    fontBold: textBold,
                    fontItalic: textItalic
                  });
                  pushRecentColor(activeColor);
                  captureTimelapseStep();
                }
                setTextDraft(null);
              }
            }}
            style={{
              minWidth: 200,
              background: isDarkHexColor(activeColor) ? 'rgba(248, 248, 248, 0.92)' : 'rgba(20, 20, 20, 0.88)',
              color: activeColor,
              border: '1.5px dashed #3a86ff',
              borderRadius: 4,
              padding: '4px 8px',
              fontFamily: `"${textFontFamily}", sans-serif`,
              fontSize: Math.max(13, Math.min(48, Math.round(textFontSize * zoom))),
              fontWeight: textBold ? 'bold' : 'normal',
              fontStyle: textItalic ? 'italic' : 'normal',
              outline: 'none',
              resize: 'both'
            }}
          />
          <div style={{ display: 'flex', gap: 4 }}>
            <button
              className="icon-btn active"
              onClick={() => {
                if (textDraft.value.trim()) {
                  addStroke({
                    id: `st-txt-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                    tool: 'text',
                    artLayer: activeArtLayer,
                    swatchId: activeSwatch.id,
                    color: activeColor,
                    size: 1,
                    opacity: brushOpacity,
                    smoothing: 0,
                    points: [{ x: textDraft.canvasX, y: textDraft.canvasY }],
                    text: textDraft.value,
                    fontFamily: textFontFamily,
                    fontSize: textFontSize,
                    fontBold: textBold,
                    fontItalic: textItalic
                  });
                  pushRecentColor(activeColor);
                  captureTimelapseStep();
                }
                setTextDraft(null);
              }}
              style={{ fontSize: 10.5, height: 22 }}
            >
              OK (Enter)
            </button>
            <button className="icon-btn" onClick={() => setTextDraft(null)} style={{ fontSize: 10.5, height: 22 }}>
              Cancelar (Esc)
            </button>
          </div>
        </div>
      )}

      {blockedHint && paintBlock && (
        <div
          role="status"
          style={{
            position: 'absolute',
            bottom: 36,
            left: '50%',
            transform: 'translateX(-50%)',
            background: 'var(--bg-panel, #252529)',
            color: 'var(--text-main, #f5f5f7)',
            boxShadow: '0 3px 16px #0004',
            pointerEvents: 'none',
            padding: '7px 12px',
            borderRadius: 8,
            zIndex: 65,
            fontSize: 12
          }}
        >
          {paintBlock}
        </div>
      )}
      {/* Smart Fill Feedback Toast */}
      {fillToast && (
        <div
          data-fill-toast={fillToast.ok ? 'ok' : 'warn'}
          data-fill-bbox={fillToast.bbox || ''}
          style={{
            position: 'absolute',
            left: '50%',
            bottom: 36,
            transform: 'translateX(-50%)',
            background: fillToast.ok ? 'rgba(16, 48, 36, 0.94)' : 'rgba(54, 34, 16, 0.95)',
            border: `1px solid ${fillToast.ok ? '#34d399' : '#f59e0b'}`,
            borderRadius: 6,
            padding: '5px 12px',
            fontSize: 11.5,
            fontWeight: 600,
            color: fillToast.ok ? '#d1fae5' : '#fef3c7',
            pointerEvents: 'none',
            zIndex: 65,
            boxShadow: '0 6px 18px rgba(0,0,0,0.48)',
            whiteSpace: 'nowrap'
          }}
        >
          {fillToast.text}
        </div>
      )}

      {/* Floating Picked Layer Toast (Hold D + Click) */}
      {pickedLayerToast && (
        <div
          style={{
            position: 'absolute',
            left: Math.max(12, pickedLayerToast.x + 14),
            top: Math.max(12, pickedLayerToast.y - 26),
            background: 'rgba(24, 34, 52, 0.94)',
            border: '1px solid #3a86ff',
            borderRadius: 5,
            padding: '3px 9px',
            fontSize: 11,
            fontWeight: 600,
            color: '#e0f2fe',
            pointerEvents: 'none',
            zIndex: 60,
            boxShadow: '0 4px 12px rgba(0,0,0,0.45)'
          }}
        >
          Layer: {pickedLayerToast.name}
        </div>
      )}

      {/* Bottom-left Zoom / Frame / Pen Pressure HUD */}
      <div
        className="stage-status"
        data-active-hint={dHeld || flipX || grayscaleMode}
        style={{
          position: 'absolute',
          left: 10,
          bottom: 8,
          background: 'rgba(30, 30, 30, 0.85)',
          border: '1px solid #3c3c3c',
          borderRadius: 3,
          padding: '2px 8px',
          fontSize: 11,
          color: '#bbb',
          display: 'flex',
          gap: 10
        }}
      >
        <span>Zoom: {zoomPercent()}%</span>
        <span>Frame: {currentFrame}</span>
        {dHeld && <span style={{ color: '#38bdf8', fontWeight: 700 }}>PEGAR LAYER (D + Clique)</span>}
        {flipX && <span style={{ color: '#f59e0b', fontWeight: 700 }}>FLIPPED (F1)</span>}
        {grayscaleMode && <span style={{ color: '#e5e5e5', fontWeight: 700 }}>GRAYSCALE (Ctrl+Y)</span>}
        <span ref={penHudSpanRef} style={{ color: penStatus.type === 'pen' ? '#4ade80' : '#888' }}>
          {penStatus.type === 'pen' ? `Pen: ${Math.round(penStatus.pressure * 100)}%` : 'Mouse'}
        </span>
      </div>
    </>
  );
}
