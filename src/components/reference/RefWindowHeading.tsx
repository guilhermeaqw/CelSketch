import { ExternalLink, Minus, Pin, PinOff, Square, X } from 'lucide-react';

export interface WindowHeadingProps {
  standalone: boolean;
  sceneName?: string;
  winOpacity: number;
  alwaysOnTop: boolean;
  onStartWindowDrag: (e: React.PointerEvent) => void;
  onChangeOpacity: (v: number) => void;
  onToggleAlwaysOnTop: () => void;
  onPopOut: () => void;
  onCloseDocked: () => void;
}

export function RefWindowHeading({
  standalone, sceneName, winOpacity, alwaysOnTop, onStartWindowDrag,
  onChangeOpacity, onToggleAlwaysOnTop, onPopOut, onCloseDocked
}: WindowHeadingProps) {
  return (
    <div
      className={standalone ? 'ref-heading drag-region' : 'ref-heading'}
      onPointerDown={onStartWindowDrag}
    >
      <strong>Referências</strong>
      {sceneName && <span className="ref-scene" title={sceneName}>{sceneName}</span>}
      <div className="ref-window-actions no-drag" onPointerDown={e => e.stopPropagation()}>
        <input
          type="range"
          min={25}
          max={100}
          value={Math.round(winOpacity * 100)}
          onChange={(e) => onChangeOpacity(Number(e.target.value) / 100)}
          title={`Opacidade da Janela: ${Math.round(winOpacity * 100)}%`}
          aria-label="Opacidade da janela"
        />

        {standalone ? (
          <>
            <button
              className={`icon-btn ${alwaysOnTop ? 'active' : ''}`}
              onClick={onToggleAlwaysOnTop}
              title={alwaysOnTop ? 'Sempre no topo: ATIVO' : 'Sempre no topo: OFF'}
            >
              {alwaysOnTop ? <Pin size={12} /> : <PinOff size={12} />}
            </button>
            <button
              className="icon-btn"
              onClick={() => window.harmonyAPI?.minimize()}
              title="Minimizar"
            >
              <Minus size={12} />
            </button>
            <button
              className="icon-btn"
              onClick={() => window.harmonyAPI?.maximize()}
              title="Maximizar"
            >
              <Square size={10} />
            </button>
            <button
              className="icon-btn"
              onClick={() => window.harmonyAPI?.close()}
              title="Fechar janela de referência"
            >
              <X size={13} />
            </button>
          </>
        ) : (
          <>
            <button
              className="icon-btn"
              onClick={onPopOut}
              title="Destacar para janela livre (arraste até para outro monitor!)"
            >
              <ExternalLink size={12} />
            </button>
            <button
              className="icon-btn"
              onClick={onCloseDocked}
              title="Fechar Janela de Referência"
            >
              <X size={13} />
            </button>
          </>
        )}
      </div>
    </div>
  );
}
