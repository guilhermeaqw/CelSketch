import { useState } from 'react';
import { Expand, PaintBucket, Shrink, Trash2, X } from 'lucide-react';
import { useHarmonyStore } from '../../store/useHarmonyStore';
import { useLayerSelectionReady } from '../useLayerSelection';
import { SelectionResizeDialog } from '../SelectionResizeDialog';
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
  const [resizing, setResizing] = useState<boolean | null>(null);

  return (<>
    {resizing !== null && <SelectionResizeDialog expand={resizing} close={() => setResizing(null)} />}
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
        aria-label="Excluir conteúdo da seleção nas camadas selecionadas"
        aria-keyshortcuts="Delete"
        title="Excluir conteúdo da seleção nas camadas selecionadas (Delete)"
        onClick={onDeleteSelection}
      >
        <Trash2 aria-hidden="true" />
      </button>
      <span aria-hidden="true" />
      <button
        type="button"
        aria-label="Expandir seleção…"
        aria-haspopup="dialog"
        title="Expandir seleção…"
        disabled={!ready || !canResize}
        onClick={() => setResizing(true)}
      >
        <Expand aria-hidden="true" />
      </button>
      <button
        type="button"
        aria-label="Contrair seleção…"
        aria-haspopup="dialog"
        title="Contrair seleção…"
        disabled={!ready || !canResize}
        onClick={() => setResizing(false)}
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
  </>);
}
