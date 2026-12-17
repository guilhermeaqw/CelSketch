import { useCallback, useLayoutEffect, useRef } from 'react';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { hasActivePostProcess } from '../utils/postProcessUtils';
import { getLayerEffectiveOpacity, isLayerEffectivelyVisible } from '../utils/layerResolver';
import type { DrawingLayer, PostProcessSettings } from '../types/harmony';
import { Eye } from 'lucide-react';
import { holdOriginal, releaseOriginal, usePostComparison } from './canvas/postComparison';
import './ComparePost.css';

type Hold = { pointer: number; button: HTMLButtonElement } | { key: string };

function isPostLayer(layer: DrawingLayer) {
  return layer.adjustment && layer.postProcess != null;
}

export function originalLayers(layers: DrawingLayer[]) {
  return layers.some(isPostLayer) ? layers.filter(layer => !isPostLayer(layer)) : layers;
}

type PostScene = { layers: DrawingLayer[]; postProcess: PostProcessSettings; currentFrame: number };

export function hasScenePost({ layers, postProcess, currentFrame }: PostScene) {
  return hasActivePostProcess(postProcess) || layers.some(layer =>
    isPostLayer(layer) && hasActivePostProcess(layer.postProcess) &&
    isLayerEffectivelyVisible(layer, layers) && getLayerEffectiveOpacity(layer, layers, currentFrame) > 0
  );
}

export function ComparePost() {
  const enabled = useHarmonyStore(hasScenePost);
  const scene = useHarmonyStore(s => s.activeSceneId);
  const owner = useRef(Symbol('post comparison')).current;
  const input = useRef<Hold | null>(null);
  const original = usePostComparison(s => s.owner === owner);

  const cancel = useCallback(() => {
    const held = input.current;
    input.current = null;
    releaseOriginal(owner);
    if (held && 'pointer' in held && held.button.hasPointerCapture(held.pointer)) {
      held.button.releasePointerCapture(held.pointer);
    }
  }, [owner]);

  useLayoutEffect(() => {
    if (!enabled) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') cancel();
    };
    const endPointer = (event: PointerEvent) => {
      const held = input.current;
      if (held && 'pointer' in held && held.pointer === event.pointerId) cancel();
    };
    window.addEventListener('pointerup', endPointer, true);
    window.addEventListener('pointercancel', endPointer, true);
    window.addEventListener('keydown', escape, true);
    window.addEventListener('blur', cancel);
    window.addEventListener('pagehide', cancel);
    document.addEventListener('visibilitychange', cancel);
    return () => {
      window.removeEventListener('pointerup', endPointer, true);
      window.removeEventListener('pointercancel', endPointer, true);
      window.removeEventListener('keydown', escape, true);
      window.removeEventListener('blur', cancel);
      window.removeEventListener('pagehide', cancel);
      document.removeEventListener('visibilitychange', cancel);
      cancel();
    };
  }, [cancel, enabled, scene]);

  return (
    <button
      type="button"
      disabled={!enabled}
      className="compare-post"
      aria-label="Segure para ver o original sem pós-processamento"
      aria-pressed={original}
      aria-keyshortcuts="Space Enter"
      title={enabled ? "Segure com o ponteiro, Espaço ou Enter. Solte para voltar aos efeitos." : "Ative um efeito para comparar."}
      onPointerDown={event => {
        if (input.current || !event.isPrimary || event.button !== 0) return;
        event.stopPropagation();
        const button = event.currentTarget;
        button.focus({ preventScroll: true });
        try {
          button.setPointerCapture(event.pointerId);
        } catch {
          return;
        }
        input.current = { pointer: event.pointerId, button };
        holdOriginal(owner);
      }}
      onLostPointerCapture={event => {
        const held = input.current;
        if (held && 'pointer' in held && held.pointer === event.pointerId) cancel();
      }}
      onContextMenu={event => { event.preventDefault(); cancel(); }}
      onBlur={cancel}
      onKeyDown={event => {
        if (event.key !== ' ' && event.key !== 'Enter') return;
        event.preventDefault();
        event.stopPropagation();
        if (event.repeat || input.current || event.altKey || event.ctrlKey || event.metaKey) return;
        input.current = { key: event.key };
        holdOriginal(owner);
      }}
      onKeyUp={event => {
        if (event.key !== ' ' && event.key !== 'Enter') return;
        event.preventDefault();
        event.stopPropagation();
        const held = input.current;
        if (held && 'key' in held && held.key === event.key) cancel();
      }}
    >
      <Eye size={15} aria-hidden="true" />
      <span>{original ? 'Original · solte para voltar' : 'Segure para ver o original'}</span>
    </button>
  );
}
