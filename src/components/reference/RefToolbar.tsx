import React from 'react';
import {
  ImagePlus,
  Pipette,
  Trash2,
  X,
  FlipHorizontal2,
  RotateCcw,
  RotateCw,
  Type,
  ExternalLink,
  Pin,
  PinOff,
  Group,
  Ungroup,
  LayoutGrid,
  Maximize2,
  Crosshair,
  Contrast,
  Minus,
  Square
} from 'lucide-react';
import { NOTE_PALETTE, type RefItem } from './types';

export interface RefToolbarProps {
  standalone: boolean;
  sceneName?: string;
  selectedCount: number;
  selectedHasGrouped: boolean;
  selectedRotation: number | null;
  singleSelectedText: RefItem | null;
  dropperMode: boolean;
  grayscaleBoard: boolean;
  winOpacity: number;
  alwaysOnTop: boolean;
  fileInputRef: React.RefObject<HTMLInputElement>;
  onStartWindowDrag: (e: React.PointerEvent) => void;
  onReadFiles: (files: FileList) => void;
  onAddTextNote: () => void;
  onToggleDropper: () => void;
  onToggleGrayscale: () => void;
  onGroupSelected: () => void;
  onUngroupSelected: () => void;
  onFlipSelected: () => void;
  onRotateSelected: (deltaDeg: number) => void;
  onResetRotationSelected: () => void;
  onDeleteSelected: () => void;
  onAutoPackGrid: () => void;
  onFitAll: () => void;
  onChangeOpacity: (v: number) => void;
  onToggleAlwaysOnTop: () => void;
  onPopOut: () => void;
  onCloseDocked: () => void;
  onUpdateTextNote: (id: string, patch: Partial<RefItem>) => void;
}

export const RefToolbar: React.FC<RefToolbarProps> = ({
  standalone,
  sceneName,
  selectedCount,
  selectedHasGrouped,
  selectedRotation,
  singleSelectedText,
  dropperMode,
  grayscaleBoard,
  winOpacity,
  alwaysOnTop,
  fileInputRef,
  onStartWindowDrag,
  onReadFiles,
  onAddTextNote,
  onToggleDropper,
  onToggleGrayscale,
  onGroupSelected,
  onUngroupSelected,
  onFlipSelected,
  onRotateSelected,
  onResetRotationSelected,
  onDeleteSelected,
  onAutoPackGrid,
  onFitAll,
  onChangeOpacity,
  onToggleAlwaysOnTop,
  onPopOut,
  onCloseDocked,
  onUpdateTextNote
}) => (
  <>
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
              onClick={() => window.harmonyAPI?.refOpenPopout?.()}
              title="Restaurar janela ao centro"
            >
              <Crosshair size={12} />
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
    <div className="ref-tools" role="group" aria-label="Ferramentas de referência">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,video/mp4,video/webm,video/quicktime,.gif,.mp4,.webm,.mov"
        multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          if (e.target.files) onReadFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <button
        className="icon-btn"
        onClick={() => fileInputRef.current?.click()}
        title="Adicionar Imagem, GIF ou Vídeo MP4 (ou arraste / Ctrl+V)"
      >
        <ImagePlus size={14} /> Adicionar
      </button>
      <button
        className="icon-btn"
        onClick={onAddTextNote}
        title="Adicionar Nota de Texto"
      >
        <Type size={12.5} />
      </button>
      <button
        className={`icon-btn ${dropperMode ? 'active' : ''}`}
        aria-pressed={dropperMode}
        onClick={onToggleDropper}
        title="Conta-gotas (I ou Alt+Clique em qualquer Imagem, GIF ou Vídeo)"
      >
        <Pipette size={12.5} />
      </button>
      <button
        className={`icon-btn ${grayscaleBoard ? 'active' : ''}`}
        aria-pressed={grayscaleBoard}
        onClick={onToggleGrayscale}
        title="Modo Preto & Branco (estudo de valores)"
      >
        <Contrast size={12.5} />
      </button>

      <i aria-hidden="true" />

      <button
        className="icon-btn"
        onClick={onAutoPackGrid}
        title={selectedCount > 1 ? "Organizar e enquadrar a seleção" : "Organizar referências em grade"}
      >
        <LayoutGrid size={14} /> Organizar
      </button>
      <button
        className="icon-btn"
        onClick={onFitAll}
        title="Enquadrar / Resetar Vista (5 ou F)"
      >
        <Maximize2 size={11.5} />
      </button>
    </div>
      {selectedCount > 0 && (
        <div className="ref-tools ref-selection" role="group" aria-label="Seleção">
          <span>{selectedCount} {selectedCount === 1 ? "item" : "itens"}</span>
          <button
            className="icon-btn"
            onClick={onGroupSelected}
            title="Agrupar selecionados (Ctrl+G)"
          >
            <Group size={12.5} />
          </button>
          {selectedHasGrouped && (
            <button
              className="icon-btn"
              onClick={onUngroupSelected}
              title="Desagrupar (Ctrl+Shift+G)"
            >
              <Ungroup size={12.5} />
            </button>
          )}
          <button
            className="icon-btn"
            onClick={onFlipSelected}
            title="Espelhar Horizontalmente (F1 ou H)"
          >
            <FlipHorizontal2 size={12.5} />
          </button>
          <button
            className="icon-btn"
            onClick={() => onRotateSelected(-15)}
            title="Girar -15° ([ ou segure R e arraste)"
          >
            <RotateCcw size={12} />
          </button>
          <button
            className="icon-btn"
            onClick={() => onRotateSelected(15)}
            title="Girar +15° (] ou segure R e arraste)"
          >
            <RotateCw size={12} />
          </button>
          {selectedRotation !== null && Math.abs(selectedRotation) >= 0.5 && (
            <button
              className="icon-btn active"
              onClick={onResetRotationSelected}
              title="Resetar rotação para 0° (Shift+R)"
              style={{ height: 22, padding: '0 5px', fontSize: 10, fontFamily: 'monospace' }}
            >
              {Math.round(selectedRotation)}°
            </button>
          )}
          <button
            className="icon-btn"
            onClick={onDeleteSelected}
            title="Remover selecionados (Delete)"
          >
            <Trash2 size={12.5} />
          </button>
        </div>
      )}

    {singleSelectedText && (
      <div className="ref-tools ref-note">
        <span>Nota</span>
        {NOTE_PALETTE.map((p) => (
          <button
            key={p.id}
            onClick={() => onUpdateTextNote(singleSelectedText.id, { noteColor: p.id })}
            title={p.label}
            style={{
              width: 14,
              height: 14,
              borderRadius: '50%',
              background: p.bg,
              border: `2px solid ${singleSelectedText.noteColor === p.id ? '#fff' : p.border}`,
              cursor: 'pointer',
              padding: 0
            }}
          />
        ))}
        <div style={{ width: 1, height: 12, background: '#333a4a', margin: '0 2px' }} />
        <button
          className="icon-btn"
          onClick={() =>
            onUpdateTextNote(singleSelectedText.id, {
              fontSize: Math.max(10, (singleSelectedText.fontSize || 13) - 2)
            })
          }
          style={{ height: 20, padding: '0 5px', fontSize: 10.5 }}
        >
          A-
        </button>
        <span style={{ fontFamily: 'monospace', color: '#d1d5db' }}>{singleSelectedText.fontSize || 13}px</span>
        <button
          className="icon-btn"
          onClick={() =>
            onUpdateTextNote(singleSelectedText.id, {
              fontSize: Math.min(36, (singleSelectedText.fontSize || 13) + 2)
            })
          }
          style={{ height: 20, padding: '0 5px', fontSize: 10.5 }}
        >
          A+
        </button>
      </div>
    )}
  </>
);
