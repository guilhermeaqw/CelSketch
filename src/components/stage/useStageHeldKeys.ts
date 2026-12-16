import type { useStrokeSession } from './useStrokeSession';
import type { useStageFeedback } from './useStageFeedback';
import { useEffect } from 'react';
import { useHarmonyStore } from '../../store/useHarmonyStore';
import { hasAnyBlockingModal } from '../../store/storeHelpers';

export function isTextEditingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  if (target instanceof HTMLInputElement) {
    const t = (target.type || 'text').toLowerCase();
    return t !== 'range' && t !== 'checkbox' && t !== 'radio' && t !== 'button' && t !== 'color';
  }
  return false;
}

type Inputs = {
  gesture: Pick<
    ReturnType<typeof useStrokeSession>,
    'setSpaceHeld' | 'setRHeld' | 'setDHeld' | 'setAltHeld' | 'setIsPanning' | 'setIsRotating'
  >;
  feedback: Pick<ReturnType<typeof useStageFeedback>, 'setEyedropperPreviewHex'>;
};

export function useStageHeldKeys({ gesture, feedback }: Inputs) {
  const { setSpaceHeld, setRHeld, setDHeld, setAltHeld, setIsPanning, setIsRotating } = gesture;
  const { setEyedropperPreviewHex } = feedback;

  // Hold Space to pan, Hold R to rotate canvas
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof Element && e.target.closest('.wheel-dialog')) return;
      if (hasAnyBlockingModal(useHarmonyStore.getState())) return;
      if (isTextEditingTarget(e.target)) return;
      if (e.code === 'Space' && !e.shiftKey) {
        e.preventDefault();
        setSpaceHeld(true);
      } else if (e.key.toLowerCase() === 'r' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        setRHeld(true);
      } else if (e.key.toLowerCase() === 'd' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        setDHeld(true);
      } else if (e.key === 'Alt') {
        setAltHeld(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setSpaceHeld(false);
        setIsPanning(false);
      } else if (e.key.toLowerCase() === 'r') {
        setRHeld(false);
        setIsRotating(false);
      } else if (e.key.toLowerCase() === 'd') {
        setDHeld(false);
      } else if (e.key === 'Alt') {
        setAltHeld(false);
        setEyedropperPreviewHex(null);
      }
    };
    const onBlur = () => {
      setSpaceHeld(false);
      setIsPanning(false);
      setRHeld(false);
      setIsRotating(false);
      setDHeld(false);
      setAltHeld(false);
      setEyedropperPreviewHex(null);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);
}
