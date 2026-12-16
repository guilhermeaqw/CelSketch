import { CAMERA_EFFECT_PRESETS } from '../../utils/cameraUtils';
import type { DrawingLayer } from '../../types/harmony';

interface CameraRangesProps {
  layer: DrawingLayer;
  timelineCellWidth: number;
  totalFrames: number;
}

export function TimelineCameraRanges({ layer, timelineCellWidth, totalFrames }: CameraRangesProps) {
  return (
    <>
      {/* Continuous Cyan Span Bar between Camera Keyframes */}
      {layer.cameraKeyframes &&
        (() => {
          const keys = Object.keys(layer.cameraKeyframes)
            .map(Number)
            .filter((n) => Number.isFinite(n))
            .sort((a, b) => a - b);
          if (keys.length < 2) return null;
          const firstK = keys[0];
          const lastK = keys[keys.length - 1];
          return (
            <div
              style={{
                position: 'absolute',
                left: (firstK - 1) * timelineCellWidth + timelineCellWidth / 2,
                width: Math.max(2, (lastK - firstK) * timelineCellWidth),
                top: 11,
                height: 4,
                background: 'rgba(56, 189, 248, 0.45)',
                borderRadius: 2,
                pointerEvents: 'none',
                zIndex: 4
              }}
            />
          );
        })()}

      {/* Colored Effect Range Bars on Camera Track */}
      {layer.cameraEffects &&
        layer.cameraEffects
          .filter((fx) => fx.enabled)
          .map((fx, idx) => {
            const meta = CAMERA_EFFECT_PRESETS.find((p) => p.type === fx.type);
            const color = meta?.color || '#f59e0b';
            const startF = fx.wholeScene ? 1 : Math.max(1, fx.startFrame);
            const endF = fx.wholeScene
              ? totalFrames
              : Math.min(totalFrames, fx.startFrame + Math.max(1, fx.duration));
            const leftPx = (startF - 1) * timelineCellWidth;
            const widthPx = Math.max(timelineCellWidth, (endF - startF + 1) * timelineCellWidth);
            return (
              <div
                key={fx.id}
                title={`Efeito: ${fx.name} (${fx.wholeScene ? 'Cena toda' : `Q${startF}→Q${endF}`} • ${Math.round(fx.intensity)}%)`}
                style={{
                  position: 'absolute',
                  left: leftPx,
                  width: widthPx,
                  bottom: 2 + (idx % 2) * 4,
                  height: 3,
                  background: color,
                  borderRadius: 2,
                  opacity: 0.85,
                  pointerEvents: 'none',
                  zIndex: 5
                }}
              />
            );
          })}
    </>
  );
}
