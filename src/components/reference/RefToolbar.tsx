import { RefWindowHeading, type WindowHeadingProps } from './RefWindowHeading';
import React from 'react';
import {
  ImagePlus,
  FileInput, Images,
  Pipette,
  Trash2,
  FlipHorizontal2,
  RotateCcw,
  RotateCw,
  Type,
  Group,
  Ungroup,
  LayoutGrid,
  Maximize2,
  MousePointer2,
  Pencil, Eraser,
  Spline,
  ListChecks,
  Contrast
} from 'lucide-react';
import { NOTE_PALETTE, type RefItem } from './types';

type BoardTool = 'select' | 'draw' | 'erase' | 'connect';

const boardTools = [
  { id: 'select', label: 'Selecionar', Icon: MousePointer2 },
  { id: 'draw', label: 'Desenhar', Icon: Pencil },
  { id: 'erase', label: 'Apagar marcações', Icon: Eraser },
  { id: 'connect', label: 'Conectar', Icon: Spline }
] as const;

export interface RefToolbarProps extends WindowHeadingProps {
  onChecklist: () => void;
  boardTool: BoardTool;
  onBoardTool: (t: BoardTool) => void;
  selectedCount: number;
  selectedHasGrouped: boolean;
  selectedRotation: number | null;
  singleSelectedText: RefItem | null;
  dropperMode: boolean;
  grayscaleBoard: boolean;
  fileInputRef: React.RefObject<HTMLInputElement>;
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
    <RefWindowHeading
      standalone={standalone}
      sceneName={sceneName}
      winOpacity={winOpacity}
      alwaysOnTop={alwaysOnTop}
      onStartWindowDrag={onStartWindowDrag}
      onChangeOpacity={onChangeOpacity}
      onToggleAlwaysOnTop={onToggleAlwaysOnTop}
      onPopOut={onPopOut}
      onCloseDocked={onCloseDocked}
    />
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
          {([['.celsketch', 'CelSketch', FileInput], ['.pur', 'PureRef', Images]] as const)
            .map(([ext, format, Icon]) => (
              <button key={ext} type="button" className="icon-btn"
                title={`Importar referências de ${format} (${ext})`} aria-label={`Importar referências de ${format}`}
                onClick={() => {
                  const input = document.createElement('input');
                  input.type = 'file';
                  input.accept = ext;
                  input.onchange = () => { if (input.files) onReadFiles(input.files); };
                  input.click();
                }}><Icon size={16} /></button>
            ))}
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
