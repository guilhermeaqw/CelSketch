import {
  Play, Pause, SkipBack, SkipForward, Repeat, Plus, Layers, Trash2, CopyPlus, Eraser, ZoomIn, ZoomOut, Flag
} from 'lucide-react';
import { memo, useState } from 'react';
import { TimelinePopover } from './TimelinePopover';
import { SafeNumInput, formatTimecode } from './TimelineHelpers';
import type { useTimelineSelection } from './useTimelineSelection';
import { useHarmonyStore, type HarmonyState } from '../../store/useHarmonyStore';

interface ToolbarProps extends Pick<HarmonyState,
  'activeLayerId' | 'timelineCellWidth' | 'totalFrames' |
  'fps' | 'isPlaying' | 'loopPlayback' | 'onionSkin' | 'onionPrev' | 'onionNext'> {
  selRange: ReturnType<typeof useTimelineSelection>['selRange'];
  playStart: number;
  playEnd: number;
}

// Only the counter follows the current frame; it subscribes on its own so
// playback ticks do not rebuild the whole toolbar (popovers included).
function FrameCounter({ fps }: { fps: number }) {
  const currentFrame = useHarmonyStore(s => s.currentFrame);
  const [showTimecode, setShowTimecode] = useState(false);
  return (
    <button
      type="button"
      className="timeline-counter"
      title={showTimecode ? 'Mostrar número do quadro' : 'Mostrar timecode'}
      onClick={() => setShowTimecode(value => !value)}
    >
      {showTimecode ? formatTimecode(currentFrame, fps) : `Quadro ${currentFrame}`}
    </button>
  );
}

export const TimelineToolbar = memo(function TimelineToolbar({
  activeLayerId, timelineCellWidth, totalFrames, fps, isPlaying,
  loopPlayback, onionSkin, onionPrev, onionNext, selRange, playStart, playEnd
}: ToolbarProps) {
  const {
    nextFrame, prevFrame, setFps, setTotalFrames, setPlayRange, togglePlay,
    toggleLoop, toggleOnionSkin, setTimelineMarker, setTimelineCellWidth,
    deleteFrameRange, duplicateFrameToNext, insertFrameAfterCurrent, clearCurrentFrame
  } = useHarmonyStore.getState();

  return (
    <div className="timeline-controls" role="group" aria-label="Linha do tempo">
      <div className="timeline-control-group">
        <button className="icon-btn" onClick={insertFrameAfterCurrent} title="Inserir Frame (+ Frame)">
          <Plus size={12} />
          <span>Frame</span>
        </button>
        <button className="icon-btn" onClick={duplicateFrameToNext} title="Duplicar Frame para Próximo (F6)">
          <CopyPlus size={12} />
        </button>
        <TimelinePopover label="Mais">
          <button
            className="icon-btn"
            onClick={() => {
              if (selRange && selRange.layerId === activeLayerId) {
                deleteFrameRange(selRange.layerId, selRange.start, selRange.end);
              } else {
                const { currentFrame } = useHarmonyStore.getState();
                deleteFrameRange(activeLayerId, currentFrame, currentFrame);
              }
            }}
            title="Deletar Frame Selecionado (Delete)"
          >
            <Trash2 size={12} /> Excluir quadro
          </button>
          <button className="icon-btn" onClick={clearCurrentFrame} title="Limpar Frame Atual">
            <Eraser size={12} /> Limpar quadro
          </button>
          <button className="icon-btn" title="Adicionar marcador" onClick={() => {
            const { currentFrame, timelineMarkers } = useHarmonyStore.getState();
            const text = window.prompt(`Marcador no quadro ${currentFrame} (deixe vazio para remover):`, timelineMarkers[currentFrame] || '');
            if (text !== null) setTimelineMarker(currentFrame, text);
          }}>
            <Flag size={12} /> Marcador
          </button>
        </TimelinePopover>
      </div>
      <div className="timeline-control-group timeline-transport" role="group" aria-label="Reprodução">
        <button className="icon-btn" onClick={prevFrame} title="Frame Anterior (←)">
          <SkipBack size={13} />
        </button>
        <button
          className={`icon-btn timeline-play ${isPlaying ? 'active' : ''}`}
          aria-label={isPlaying ? "Pausar" : "Reproduzir"}
          onClick={togglePlay}
          title="Play / Pause (Shift+Space)"
        >
          {isPlaying ? <Pause size={13} /> : <Play size={13} />}
        </button>
        <button className="icon-btn" onClick={nextFrame} title="Próximo Frame (→)">
          <SkipForward size={13} />
        </button>
        <button
          className={`icon-btn ${loopPlayback ? 'active' : ''}`}
          aria-pressed={loopPlayback}
          onClick={toggleLoop}
          title="Loop"
        >
          <Repeat size={12} />
        </button>
        <div style={{ width: 1, height: 14, background: 'var(--studio-line)', margin: '0 2px' }} />
        <button
          className={`icon-btn ${onionSkin ? 'active' : ''}`}
          aria-pressed={onionSkin}
          onClick={toggleOnionSkin}
          title={`Onion Skin: ${onionSkin ? 'ATIVO' : 'DESATIVADO'} (${onionPrev} ant / ${onionNext} post)`}
          style={{ gap: 4 }}
        >
          <Layers size={12} />
          <span style={{ fontSize: 10.5 }}>Onion</span>
        </button>
        <FrameCounter fps={fps} />
      </div>
      <div className="timeline-control-group">
        <TimelinePopover label={`${fps} fps`}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 3 }} title="Frame de Início do Playback">
              <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>Início</span>
              <SafeNumInput
                value={playStart}
                min={1}
                max={totalFrames}
                width={42}
                onCommit={(v) => setPlayRange(v, Math.max(v, playEnd))}
              />
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 3 }} title="Frame de Fim do Playback">
              <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>Fim</span>
              <SafeNumInput
                value={playEnd}
                min={playStart}
                max={totalFrames}
                width={42}
                onCommit={(v) => setPlayRange(playStart, v)}
              />
            </label>
            <div style={{ width: 1, height: 14, background: 'var(--studio-line)' }} />
            <label style={{ display: 'flex', alignItems: 'center', gap: 3 }} title="Total de Frames da Cena">
              <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>Frames</span>
              <SafeNumInput
                value={totalFrames}
                min={1}
                max={1000}
                width={46}
                onCommit={(v) => setTotalFrames(v)}
              />
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 3 }} title="Quadros por Segundo (FPS)">
              <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>FPS</span>
              <SafeNumInput
                value={fps}
                min={1}
                max={120}
                width={38}
                onCommit={(v) => setFps(v)}
              />
            </label>
        </TimelinePopover>
        <button
          className="icon-btn"
          onClick={() => setTimelineCellWidth(timelineCellWidth - 4)}
          title="Diminuir Zoom da Timeline"
        >
          <ZoomOut size={12} />
        </button>
        <button
          className="icon-btn"
          onClick={() => setTimelineCellWidth(timelineCellWidth + 4)}
          title="Aumentar Zoom da Timeline"
        >
          <ZoomIn size={12} />
        </button>
      </div>
    </div>
  );
});
