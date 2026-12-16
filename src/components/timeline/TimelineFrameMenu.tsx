import { resolveEffectiveStrokes } from '../../store/storeHelpers';
import { useHarmonyStore } from '../../store/useHarmonyStore';
import type { DrawingLayer } from '../../types/harmony';
import type { useTimelineSelection } from './useTimelineSelection';
import { stopTimelineActivation } from './timelineKeyboard';
import type { useTimelineMenus } from './useTimelineMenus';

interface FrameMenuProps {
  menus: Pick<ReturnType<typeof useTimelineMenus>, 'frameMenu' | 'setFrameMenu' | 'frameMenuRef'>;
  selection: Pick<ReturnType<typeof useTimelineSelection>, 'selRange' | 'setSelRange'>;
  layers: DrawingLayer[];
  totalFrames: number;
}

export function TimelineFrameMenu({ menus, selection, layers, totalFrames }: FrameMenuProps) {
  const { frameMenu, setFrameMenu, frameMenuRef } = menus;
  if (!frameMenu) return null;
  const { selRange, setSelRange } = selection;
  const {
    copyCurrentFrame, pasteToCurrentFrame, insertFrameAfterCurrent, duplicateFrameToNext,
    moveFrameRange, reverseFrameRange, deleteFrameRange, setFrameTag, substituteCel,
    clearCurrentFrame, reduceExposureShiftF5
  } = useHarmonyStore.getState();
  // Existing drawn frames on the menu layer (for Drawing Substitution)
  const menuLayer = layers.find((l) => l.id === frameMenu.layerId);
  const canSplit = menuLayer?.type === 'drawing' && !menuLayer.locked &&
    menuLayer.frames[frameMenu.frame] === undefined && resolveEffectiveStrokes(menuLayer, frameMenu.frame).length > 0;
  const availableCels = menuLayer
    ? Object.entries(menuLayer.frames)
        .filter(([, strokes]) => strokes && strokes.length > 0)
        .map(([k]) => Number(k))
        .sort((a, b) => a - b)
    : [];

  return (
    <div
      ref={frameMenuRef}
      className="dropdown-menu"
      style={{
        position: 'fixed',
        left: Math.min(frameMenu.x, window.innerWidth - 220),
        top: Math.min(frameMenu.y, window.innerHeight - 320),
        zIndex: 1200,
        minWidth: 210
      }}
    >
      <button className="dropdown-item" onClick={() => { copyCurrentFrame(); setFrameMenu(null); }}>
        <span>Copiar Frame</span><span style={{ color: 'var(--text-muted)' }}>Ctrl+C</span>
      </button>
      <button className="dropdown-item" onClick={() => { pasteToCurrentFrame(); setFrameMenu(null); }}>
        <span>Colar Frame</span><span style={{ color: 'var(--text-muted)' }}>Ctrl+V</span>
      </button>
      <div className="dropdown-sep" />
      <button className="dropdown-item" onClick={() => { insertFrameAfterCurrent(); setFrameMenu(null); }}>
        <span>Inserir Frame (+ Frame)</span>
      </button>
      <button className="dropdown-item" onClick={() => { duplicateFrameToNext(); setFrameMenu(null); }}>
        <span>Duplicar para Próximo</span><span style={{ color: 'var(--text-muted)' }}>F6</span>
      </button>

      {canSplit && (
        <button className="dropdown-item" onClick={() => {
          useHarmonyStore.getState().splitExposure(frameMenu.layerId, frameMenu.frame);
          setFrameMenu(null);
        }}>Dividir exposição neste quadro</button>
      )}

      {/* Batch operations when a multi-frame range is selected */}
      {selRange && selRange.layerId === frameMenu.layerId && selRange.start !== selRange.end && (
        <>
          <div className="dropdown-sep" />
          <button
            className="dropdown-item"
            onClick={() => {
              moveFrameRange(selRange.layerId, selRange.start, selRange.end, 1);
              if (selRange.end + 1 <= totalFrames) {
                setSelRange({ ...selRange, start: selRange.start + 1, end: selRange.end + 1 });
              }
              setFrameMenu(null);
            }}
          >
            <span>Mover Seleção (+1 frame)</span>
          </button>
          <button
            className="dropdown-item"
            onClick={() => {
              reverseFrameRange(selRange.layerId, selRange.start, selRange.end);
              setFrameMenu(null);
            }}
          >
            <span>Inverter Ordem (Reverse)</span>
          </button>
          <button
            className="dropdown-item"
            onClick={() => {
              deleteFrameRange(selRange.layerId, selRange.start, selRange.end);
              setSelRange(null);
              setFrameMenu(null);
            }}
          >
            <span>Apagar Frames Selecionados</span>
          </button>
        </>
      )}

      <div className="dropdown-sep" />
      <div style={{ padding: '2px 12px', fontSize: 10, color: 'var(--text-muted)' }}>ETIQUETA DE POSE</div>
      <div style={{ display: 'flex', gap: 4, padding: '4px 10px' }}>
        <button
          type="button"
          className="timeline-key"
          aria-pressed={menuLayer?.frameTags?.[frameMenu.frame] === 'key'}
          onKeyDown={stopTimelineActivation}
          onClick={() => { setFrameTag(frameMenu.layerId, frameMenu.frame, 'key'); setFrameMenu(null); }}
        >
          Key
        </button>
        <button
          className="icon-btn"
          style={{ flex: 1, background: '#f59e0b', color: '#111', fontSize: 10 }}
          onClick={() => { setFrameTag(frameMenu.layerId, frameMenu.frame, 'breakdown'); setFrameMenu(null); }}
        >
          Brk
        </button>
        <button
          className="icon-btn"
          style={{ flex: 1, background: 'var(--accent-gradient)', color: 'var(--bg-app)', fontSize: 10 }}
          onClick={() => { setFrameTag(frameMenu.layerId, frameMenu.frame, 'inbetween'); setFrameMenu(null); }}
        >
          Inb
        </button>
        <button
          className="icon-btn"
          style={{ fontSize: 10 }}
          onClick={() => { setFrameTag(frameMenu.layerId, frameMenu.frame, null); setFrameMenu(null); }}
          title="Limpar Etiqueta"
        >
          ×
        </button>
      </div>

      {availableCels.length > 0 && (
        <>
          <div className="dropdown-sep" />
          <div style={{ padding: '2px 12px', fontSize: 10, color: 'var(--text-muted)' }}>REUTILIZAR CEL (SUBSTITUTION)</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, padding: '4px 10px', maxHeight: 88, overflowY: 'auto' }}>
            {availableCels.map((srcF) => (
              <button
                key={srcF}
                className="icon-btn"
                style={{ fontSize: 10, height: 20, background: 'var(--studio-line)' }}
                onClick={() => {
                  substituteCel(frameMenu.layerId, frameMenu.frame, srcF);
                  setFrameMenu(null);
                }}
              >
                Cel F{srcF}
              </button>
            ))}
          </div>
        </>
      )}

      <div className="dropdown-sep" />
      <button className="dropdown-item" onClick={() => { clearCurrentFrame(); setFrameMenu(null); }}>
        <span>Limpar Frame</span>
      </button>
      <button className="dropdown-item" onClick={() => { reduceExposureShiftF5(); setFrameMenu(null); }}>
        <span>Remover Frame</span><span style={{ color: 'var(--text-muted)' }}>Shift+F5</span>
      </button>
    </div>
  );
}
