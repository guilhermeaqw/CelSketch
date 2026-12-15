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
  MousePointer2,
  Pencil,
  Spline,
  ListChecks,
  Contrast,
  Minus,
  Square
} from 'lucide-react';
import { NOTE_PALETTE, type RefItem } from './types';

type BoardTool = 'select' | 'draw' | 'connect';

const boardTools = [
  { id: 'select', label: 'Selecionar', Icon: MousePointer2 },
  { id: 'draw', label: 'Desenhar', Icon: Pencil },
  { id: 'connect', label: 'Conectar', Icon: Spline }
] as const;

export interface RefToolbarProps {
  onChecklist: () => void;
  boardTool: BoardTool;
  onBoardTool: (t: BoardTool) => void;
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
  onChecklist,
  boardTool,
  onBoardTool,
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
    <div className="ref-rail no-drag" role="group" aria-label="Ferramentas de referência">
      <div className="ref-rail-scroll">
        <div className="ref-tools" role="group" aria-label="Modos do quadro">
          {boardTools.map(({ id, label, Icon }) => (
            <button key={id} type="button" className="icon-btn" title={label}
              aria-label={label} aria-pressed={boardTool === id} onClick={() => onBoardTool(id)}>
              <Icon size={16} />
            </button>
          ))}
        </div>
        <div className="ref-tools" role="group" aria-label="Adicionar ao quadro">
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
            aria-label="Adicionar mídia"
            onClick={() => fileInputRef.current?.click()}
            title="Adicionar Imagem, GIF ou Vídeo MP4 (ou arraste / Ctrl+V)"
          >
            <ImagePlus size={16} />
          </button>
          <button
            className="icon-btn"
            onClick={onAddTextNote}
            title="Adicionar Nota de Texto"
          >
            <Type size={16} />
          </button>
          <button type="button" className="icon-btn" onClick={onChecklist}
            aria-label="Lista de tarefas" title="Lista de tarefas">
            <ListChecks size={16} />
          </button>
        </div>
        <div className="ref-tools" role="group" aria-label="Cor e visualização">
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

          <button
            className="icon-btn"
            onClick={onAutoPackGrid}
            title={selectedCount > 1 ? "Organizar e enquadrar a seleção" : "Organizar referências em grade"}
          >
            <LayoutGrid size={16} />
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
            <span title="Itens selecionados">{selectedCount}</span>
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
                aria-label="Zerar rotação"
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
          <div className="ref-tools ref-note" role="group" aria-label="Formatação da nota">
            <span>Nota</span>
            {NOTE_PALETTE.map((p) => (
              <button
                key={p.id}
                aria-pressed={singleSelectedText.noteColor === p.id}
                onClick={() => onUpdateTextNote(singleSelectedText.id, { noteColor: p.id })}
                title={p.label}
                style={{
                  width: 19,
                  height: 19,
                  borderRadius: '50%',
                  background: p.bg,
                  border: `2px solid ${singleSelectedText.noteColor === p.id ? '#fff' : p.border}`,
                  cursor: 'pointer',
                  padding: 0
                }}
              />
            ))}
            <button
              className="icon-btn"
              onClick={() =>
                onUpdateTextNote(singleSelectedText.id, {
                  fontSize: Math.max(10, (singleSelectedText.fontSize || 13) - 2)
                })
              }
            >
              A-
            </button>
            <span>{singleSelectedText.fontSize || 13}px</span>
            <button
              className="icon-btn"
              onClick={() =>
                onUpdateTextNote(singleSelectedText.id, {
                  fontSize: Math.min(36, (singleSelectedText.fontSize || 13) + 2)
                })
              }
            >
              A+
            </button>
          </div>
        )}
      </div>
    </div>
  </>
);
