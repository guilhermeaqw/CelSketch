import type { useStrokeSession } from './useStrokeSession';
import type { useStageFeedback } from './useStageFeedback';
import { useEffect } from 'react';
import { useHarmonyStore } from '../../store/useHarmonyStore';
import { hasAnyBlockingModal } from '../../store/storeHelpers';
import { altHeldFromSignal, reconcileAltHeld, type AltSignal } from './altPickState';
import { createHeldKey } from './heldKey';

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
    // Alt state is repaired by every signal that proves it, not only by its
    // own keydown/keyup: that keyup is lost on Alt+Tab, focus changes and
    // pointer capture, which left the temporary eyedropper stuck on.
    const applyAlt = (signal: AltSignal) => {
      const proven = altHeldFromSignal(signal);
      if (proven === null) return;
      reconcileAltHeld(!proven, signal, setAltHeld, () => setEyedropperPreviewHex(null));
    };
    const dKey = createHeldKey(setDHeld);
    const onKeyDown = (e: KeyboardEvent) => {
      applyAlt({ type: 'keydown', key: e.key, altKey: e.altKey });
      if (e.target instanceof Element && e.target.closest('.wheel-dialog, .cs-history, .cs-art-tool')) return;
      if (hasAnyBlockingModal(useHarmonyStore.getState())) return;
      if (isTextEditingTarget(e.target)) return;
      if (e.code === 'Space' && !e.shiftKey) {
        e.preventDefault();
        setSpaceHeld(true);
      } else if (e.key.toLowerCase() === 'r' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        setRHeld(true);
      } else if (e.key.toLowerCase() === 'd' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        dKey.down(e.repeat);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      applyAlt({ type: 'keyup', key: e.key, altKey: e.altKey });
      if (e.code === 'Space') {
        setSpaceHeld(false);
        setIsPanning(false);
      } else if (e.key.toLowerCase() === 'r') {
        setRHeld(false);
        setIsRotating(false);
      } else if (e.key.toLowerCase() === 'd') {
        dKey.up();
      }
    };
    const releaseAll = (signal: AltSignal) => {
      setSpaceHeld(false);
      setIsPanning(false);
      setRHeld(false);
      setIsRotating(false);
      dKey.release();
      applyAlt(signal);
    };
    const onBlur = () => releaseAll({ type: 'blur' });
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') releaseAll({ type: 'hidden' });
    };
    const onPageHide = () => releaseAll({ type: 'pagehide' });
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisibility);
      dKey.dispose();
    };
  }, []);
}
