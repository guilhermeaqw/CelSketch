import type { useStageFeedback } from './useStageFeedback';
import type { useStageCursor } from './useStageCursor';

export function renderStageCursors(
  cursorState: Pick<ReturnType<typeof useStageCursor>, 'isEyedropperActive' | 'showBrushRing' | 'brushRingDiameter'>,
  feedback: Pick<ReturnType<typeof useStageFeedback>, 'eyedropperPreviewHex' | 'eyedropperSwatchRef' | 'brushRingRef'>
) {
  return (
    <>
      {/* Live Eyedropper Color Swatch Preview next to cursor (GPU-composited) */}
      {cursorState.isEyedropperActive && feedback.eyedropperPreviewHex && (
        <div
          ref={feedback.eyedropperSwatchRef}
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            background: 'rgba(25, 25, 25, 0.92)',
            border: '1px solid #555',
            borderRadius: 4,
            padding: '3px 6px',
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            pointerEvents: 'none',
            willChange: 'transform',
            zIndex: 70,
            boxShadow: '0 4px 12px rgba(0,0,0,0.5)'
          }}
        >
          <div
            style={{
              width: 18,
              height: 18,
              borderRadius: 3,
              background: feedback.eyedropperPreviewHex,
              border: '1.5px solid #fff'
            }}
          />
          <span style={{ fontSize: 10.5, fontFamily: 'monospace', color: '#eee' }}>
            {feedback.eyedropperPreviewHex.toUpperCase()}
          </span>
        </div>
      )}

      {/* True Circular Brush Outline Cursor (GPU-composited, ZERO React re-renders!) */}
      {cursorState.showBrushRing && (
        <div
          ref={feedback.brushRingRef}
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            opacity: 0,
            width: cursorState.brushRingDiameter,
            height: cursorState.brushRingDiameter,
            borderRadius: '50%',
            border: '1px solid rgba(0, 0, 0, 0.85)',
            boxShadow: '0 0 0 1px rgba(255, 255, 255, 0.75)',
            pointerEvents: 'none',
            willChange: 'transform',
            zIndex: 60
          }}
        />
      )}
    </>
  );
}
