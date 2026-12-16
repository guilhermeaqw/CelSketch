import React, { useState } from 'react';
import { useHarmonyStore } from '../../store/useHarmonyStore';

type CameraInputProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange'> & {
  value: number;
  onEdit: (value: number, pushUndo: boolean) => void;
};

// Record only the first actual change of a drag, held key or numeric edit.
// A different history stack (including undo/redo) always starts a new edit.
export function CameraInput({ onEdit, ...props }: CameraInputProps) {
  const history = React.useRef<ReturnType<typeof useHarmonyStore.getState>['undoStack'] | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const end = () => { history.current = null; };
  // Locking a focused field may not deliver blur. Never revive an uncommitted edit.
  React.useLayoutEffect(() => {
    if (props.disabled) {
      history.current = null;
      setDraft(null);
    }
  }, [props.disabled]);
  const adjustmentKey = (key: string) =>
    key.startsWith('Arrow') || ['Home', 'End', 'PageUp', 'PageDown'].includes(key);

  function apply(raw: number) {
    if (props.disabled || !Number.isFinite(raw)) return;
    const value = props.type === 'number' && props.min === 1
      ? Math.min(Number(props.max ?? Infinity), Math.max(1, Math.round(raw)))
      : raw;
    if (value === props.value) return;
    const before = useHarmonyStore.getState().undoStack;
    onEdit(value, history.current !== before);
    history.current = useHarmonyStore.getState().undoStack;
  }

  return <input {...props} value={draft ?? props.value}
    onPointerDown={end}
    onPointerUp={end}
    onPointerCancel={end}
    onLostPointerCapture={end}
    onBlur={e => {
      if (draft !== null && !props.disabled) apply(e.currentTarget.valueAsNumber);
      setDraft(null);
      end();
    }}
    onKeyDown={e => {
      if (props.type === 'number' && e.key === 'Enter') {
        e.preventDefault();
        e.currentTarget.blur();
        return;
      }
      if (draft !== null && e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setDraft(null);
      }
      if ((!e.repeat && adjustmentKey(e.key)) || e.key === 'Enter' || e.key === 'Escape') end();
    }}
    onKeyUp={e => { if (adjustmentKey(e.key)) end(); }}
    onChange={e => {
      // A lone minus is temporarily empty in Chromium. Keep the native edit
      // buffer until confirmation, while steppers and sliders stay live.
      if (props.type === 'number' && (e.nativeEvent as InputEvent).inputType) {
        setDraft(e.currentTarget.value);
        return;
      }
      setDraft(null);
      apply(e.currentTarget.valueAsNumber);
    }}
  />;
}
