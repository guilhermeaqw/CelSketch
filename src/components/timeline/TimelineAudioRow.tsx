import { memo, type Ref } from 'react';
import { Volume2 } from 'lucide-react';
import { useHarmonyStore, type HarmonyState } from '../../store/useHarmonyStore';

interface AudioRowProps {
  audioRef: Ref<HTMLAudioElement>;
  audioTrack: NonNullable<HarmonyState['audioTrack']>;
  layerColumnWidth: number;
  gridWidth: number;
  timelineCellWidth: number;
  fps: number;
}

// Memoized: the waveform peaks are many divs and none of them follow playback.
export const TimelineAudioRow = memo(function TimelineAudioRow({
  audioRef, audioTrack, layerColumnWidth, gridWidth, timelineCellWidth, fps
}: AudioRowProps) {
  const { setAudioTrack } = useHarmonyStore.getState();
  return (
    <div
      style={{
        display: 'flex',
        height: 34,
        width: layerColumnWidth + gridWidth,
        background: 'var(--bg-panel-header)',
        borderTop: '1px solid var(--studio-line)',
        borderBottom: '1px solid var(--studio-line)'
      }}
    >
      <audio ref={audioRef} src={audioTrack.objectUrl} />
      <div
        style={{
          width: layerColumnWidth,
          height: 34,
          flexShrink: 0,
          position: 'sticky',
          left: 0,
          zIndex: 15,
          background: 'var(--bg-panel-header)',
          borderRight: '1px solid var(--studio-line)',
          display: 'flex',
          alignItems: 'center',
          padding: '0 8px',
          gap: 6,
          fontSize: 11,
          color: 'var(--tl-ink)'
        }}
      >
        <Volume2 size={13} />
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>
          {audioTrack.name}
        </span>
        <button
          className="icon-btn"
          onClick={() => setAudioTrack(null)}
          title="Remover Áudio"
          style={{ height: 18, minWidth: 18 }}
        >
          ×
        </button>
      </div>
      <div
        style={{
          position: 'relative',
          width: gridWidth,
          height: 34,
          display: 'flex',
          alignItems: 'center',
          overflow: 'hidden'
        }}
      >
        <div
          style={{
            width: Math.max(timelineCellWidth, Math.round(audioTrack.duration * fps * timelineCellWidth)),
            height: 26,
            display: 'flex',
            alignItems: 'center',
            gap: 1,
            background: 'rgba(56, 189, 248, 0.08)',
            borderRight: '1px solid rgba(56, 189, 248, 0.4)'
          }}
        >
          {audioTrack.peaks.map((pk, idx) => (
            <div
              key={idx}
              style={{
                flex: 1,
                height: `${Math.max(8, Math.round(pk * 100))}%`,
                background: '#38bdf8',
                borderRadius: 1
              }}
            />
          ))}
        </div>
      </div>
    </div>
  );
});
