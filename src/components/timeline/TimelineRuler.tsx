import type { Ref } from 'react';

export const RULER_HEIGHT = 40;

interface TimelineRulerProps {
  rulerRef: Ref<HTMLDivElement>;
  gridWidth: number;
  timelineCellWidth: number;
  leftSpacerPx: number;
  visibleFrames: readonly number[];
  currentFrame: number;
  totalFrames: number;
  playStart: number;
  playEnd: number;
  onionSkin: boolean;
  onionPrev: number;
  onionNext: number;
  timelineMarkers: Record<number, string>;
  frameFromClientX: (x: number) => number;
  setCurrentFrame: (frame: number) => void;
  triggerAudioScrub: (frame: number) => void;
  setHoverPreview: (preview: null) => void;
  setIsScrubbing: (active: boolean) => void;
  setDraggingPlayRange: (handle: 'start' | 'end') => void;
  setDraggingOnion: (handle: 'prev' | 'next') => void;
}

export function TimelineRuler({
  rulerRef,
  gridWidth,
  timelineCellWidth,
  leftSpacerPx,
  visibleFrames,
  currentFrame,
  totalFrames,
  playStart,
  playEnd,
  onionSkin,
  onionPrev,
  onionNext,
  timelineMarkers,
  frameFromClientX,
  setCurrentFrame,
  triggerAudioScrub,
  setHoverPreview,
  setIsScrubbing,
  setDraggingPlayRange,
  setDraggingOnion
}: TimelineRulerProps) {
  return (
    <div
      ref={rulerRef}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        setHoverPreview(null);
        const f = frameFromClientX(e.clientX);
        setCurrentFrame(f);
        triggerAudioScrub(f);
        setIsScrubbing(true);
      }}
      style={{
        display: 'flex',
        height: RULER_HEIGHT,
        width: gridWidth,
        position: 'relative',
        cursor: 'ew-resize',
        touchAction: 'none',
        userSelect: 'none'
      }}
    >
      {/* Draggable Play Range In / Out Handles on Top of the Ruler */}
      <div
        onPointerDown={(e) => {
          e.stopPropagation();
          e.preventDefault();
          setHoverPreview(null);
          setDraggingPlayRange('start');
        }}
        title={`Início do Playback: Frame ${playStart} (arraste na régua!)`}
        style={{
          position: 'absolute',
          left: Math.max(0, (playStart - 1) * timelineCellWidth),
          top: 0,
          width: 10,
          height: 11,
          background: 'var(--accent-blue)',
          borderRadius: '0 0 3px 0',
          cursor: 'ew-resize',
          zIndex: 16,
          touchAction: 'none',
          userSelect: 'none',
          boxShadow: '0 1px 3px rgba(0,0,0,0.5)'
        }}
      />
      <div
        onPointerDown={(e) => {
          e.stopPropagation();
          e.preventDefault();
          setHoverPreview(null);
          setDraggingPlayRange('end');
        }}
        title={`Fim do Playback: Frame ${playEnd} (arraste na régua!)`}
        style={{
          position: 'absolute',
          left: Math.max(0, playEnd * timelineCellWidth - 10),
          top: 0,
          width: 10,
          height: 11,
          background: 'var(--accent-blue)',
          borderRadius: '0 0 0 3px',
          cursor: 'ew-resize',
          zIndex: 16,
          touchAction: 'none',
          userSelect: 'none',
          boxShadow: '0 1px 3px rgba(0,0,0,0.5)'
        }}
      />

      {/* Draggable Onion Skin Brackets on the Ruler (Pen-friendly PointerEvents + Grab Handles) */}
      {onionSkin && currentFrame > 1 && (
        <div
          className="timeline-onion-range prev"
          data-empty={onionPrev === 0}
          onPointerDown={(e) => {
            e.stopPropagation();
            e.preventDefault();
            setHoverPreview(null);
            setDraggingOnion('prev');
          }}
          title={`Onion Skin Anterior: ${onionPrev} frames (arraste na régua!)`}
          style={{
            position: 'absolute',
            left: Math.max(0, (currentFrame - 1 - onionPrev) * timelineCellWidth - (onionPrev === 0 ? 8 : 0)),
            width: Math.max(10, Math.min(currentFrame - 1, onionPrev) * timelineCellWidth),
            bottom: 0,
            height: 11,
            cursor: 'ew-resize',
            zIndex: 14,
            touchAction: 'none',
            userSelect: 'none'
          }}
        />
      )}
      {onionSkin && currentFrame < totalFrames && (
        <div
          className="timeline-onion-range next"
          data-empty={onionNext === 0}
          onPointerDown={(e) => {
            e.stopPropagation();
            e.preventDefault();
            setHoverPreview(null);
            setDraggingOnion('next');
          }}
          title={`Onion Skin Posterior: ${onionNext} frames (arraste na régua!)`}
          style={{
            position: 'absolute',
            left: currentFrame * timelineCellWidth,
            width: Math.max(10, Math.min(totalFrames - currentFrame, onionNext) * timelineCellWidth),
            bottom: 0,
            height: 11,
            cursor: 'ew-resize',
            zIndex: 14,
            touchAction: 'none',
            userSelect: 'none'
          }}
        />
      )}

      {leftSpacerPx > 0 && <div style={{ width: leftSpacerPx, height: RULER_HEIGHT, flexShrink: 0 }} />}
      {visibleFrames.map((f) => {
        const isCurr = f === currentFrame;
        const inPlayRange = f >= playStart && f <= playEnd;
        const marker = timelineMarkers[f];
        return (
          <div
            key={f}
            title={marker ? `Frame ${f}: ${marker}` : `Frame ${f}`}
            style={{
              width: timelineCellWidth,
              height: RULER_HEIGHT,
              flexShrink: 0,
              position: 'relative',
              borderTop: inPlayRange ? '2px solid var(--accent-blue)' : '2px solid transparent'
            }}
            className="timeline-ruler-cell"
            data-major={f === 1 || f % 5 === 0}
            data-current={isCurr}
          >
            <span className="timeline-ruler-number">{f % 5 === 0 || f === 1 || isCurr ? f : ''}</span>
            {marker && (
              <span
                style={{
                  position: 'absolute',
                  top: -1,
                  lineHeight: '10px',
                  left: 2,
                  fontSize: 8.5,
                  color: '#facc15',
                  whiteSpace: 'nowrap',
                  pointerEvents: 'none',
                  zIndex: 15
                }}
              >
                ⚑ {marker}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}
