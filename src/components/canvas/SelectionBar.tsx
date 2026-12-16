import { Expand, PaintBucket, Shrink, Trash2, X } from 'lucide-react';
import { useHarmonyStore } from '../../store/useHarmonyStore';
import { selectPixels, useLayerSelectionReady } from '../useLayerSelection';
import './SelectionBar.css';

export interface SelectionActions {
  onFillSelection: () => void;
  onDeleteSelection: () => void;
  onClearSelection: () => void;
}

interface SelectionBarProps extends SelectionActions {
  belowCamera: boolean;
}

export function SelectionBar({
  belowCamera, onFillSelection, onDeleteSelection, onClearSelection
}: SelectionBarProps) {
  const ready = useLayerSelectionReady();
  const canResize = useHarmonyStore(s => !s.isPlaying && !!s.activeSelectionPolys?.length);

  return (
    <div
      className="selection-bar"
      data-below-camera={belowCamera}
      role="group"
      aria-label="Ações da seleção"
      onMouseDown={event => {
        // Pointer clicks leave keyboard shortcuts with the canvas.
        if (event.button === 0) event.preventDefault();
      }}
      onKeyDown={event => {
        // Let Space activate the focused button without starting a canvas pan.
        if (event.code === 'Space') event.stopPropagation();
      }}
    >
      <button
        type="button"
        aria-label="Preencher seleção"
        aria-keyshortcuts="Alt+Backspace"
        title="Preencher seleção (Alt+Backspace)"
        onClick={onFillSelection}
      >
        <PaintBucket aria-hidden="true" />
      </button>
      <button
        type="button"
        className="selection-delete"
        aria-label="Excluir conteúdo da seleção na camada ativa"
        aria-keyshortcuts="Delete"
        title="Excluir conteúdo da seleção na camada ativa (Delete)"
        onClick={onDeleteSelection}
      >
        <Trash2 aria-hidden="true" />
      </button>
      <span aria-hidden="true" />
      <button
        type="button"
        aria-label="Expandir seleção em 1 px"
        title="Expandir seleção em 1 px"
        disabled={!ready || !canResize}
        onClick={() => void selectPixels({ expand: true })}
      >
        <Expand aria-hidden="true" />
      </button>
      <button
        type="button"
        aria-label="Contrair seleção em 1 px"
        title="Contrair seleção em 1 px"
        disabled={!ready || !canResize}
        onClick={() => void selectPixels({ expand: false })}
      >
        <Shrink aria-hidden="true" />
      </button>
      <span aria-hidden="true" />
      <button
        type="button"
        aria-label="Desmarcar seleção"
        aria-keyshortcuts="Control+D Meta+D"
        title="Desmarcar seleção (Ctrl+D)"
        onClick={onClearSelection}
      >
        <X aria-hidden="true" />
      </button>
    </div>
  );
}
