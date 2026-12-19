import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Expand, Shrink } from 'lucide-react';
import { selectPixels } from './useLayerSelection';
import { MAX_SELECTION_RESIZE_PIXELS } from '../utils/layerSelectionMask';
import './SelectionResizeDialog.css';

const storageKey = 'celsketch.selectionResizePixels';

function lastPixels() {
  const saved = Number(localStorage.getItem(storageKey));
  return Number.isInteger(saved) && saved >= 1 && saved <= MAX_SELECTION_RESIZE_PIXELS ? saved : 1;
}

// Ask how many pixels, then grow/shrink the whole selection in one apply
// (one mask pass, one selection change) instead of 1 px per click.
export function SelectionResizeDialog({ expand, close }: { expand: boolean; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(() => String(lastPixels()));
  const pixels = Number(value);
  const valid = Number.isInteger(pixels) && pixels >= 1 && pixels <= MAX_SELECTION_RESIZE_PIXELS;
  const title = expand ? 'Expandir seleção' : 'Contrair seleção';

  function finish() {
    ref.current?.close();
    close();
  }
  function apply() {
    if (!valid) return;
    localStorage.setItem(storageKey, String(pixels));
    finish();
    void selectPixels({ expand, pixels });
  }

  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    input.current?.focus();
    input.current?.select();
    return () => dialog.close();
  }, []);

  return createPortal(
    <dialog className="selection-resize-dialog no-drag" ref={ref} aria-labelledby="selection-resize-title"
      onCancel={event => { event.preventDefault(); finish(); }}
      onClick={event => { if (event.target === ref.current) finish(); }}
      onKeyDown={event => {
        // Keep editor shortcuts (and canvas pan) out while the window is open.
        event.stopPropagation();
        if (event.key === 'Enter') { event.preventDefault(); apply(); }
      }}>
      <form method="dialog" onSubmit={event => { event.preventDefault(); apply(); }}>
        <h2 id="selection-resize-title">
          {expand ? <Expand size={18} aria-hidden="true" /> : <Shrink size={18} aria-hidden="true" />}
          {title}
        </h2>
        <label>
          Quantos pixels?
          <span>
            <input ref={input} type="number" inputMode="numeric" min={1} max={MAX_SELECTION_RESIZE_PIXELS}
              step={1} value={value} aria-invalid={!valid}
              onChange={event => setValue(event.target.value)} />
            px
          </span>
        </label>
        {!valid && <p role="alert">Use um número inteiro de 1 a {MAX_SELECTION_RESIZE_PIXELS}.</p>}
        <footer>
          <button type="button" onClick={finish}>Cancelar</button>
          <button type="submit" className="selection-resize-ok" disabled={!valid}>OK</button>
        </footer>
      </form>
    </dialog>, document.body);
}
