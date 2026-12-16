import type { useStageScene } from './useStageScene';
import React, { useEffect, useState } from 'react';
import { isLayerEffectivelyVisible } from '../../utils/canvasRenderer';
type Inputs = { scene: Pick<ReturnType<typeof useStageScene>, 'layers' | 'activeLayerId' | 'activeTool'> };

export function usePaintGuard({ scene }: Inputs) {
  const { layers, activeLayerId, activeTool } = scene;

  const paintBlock = React.useMemo(() => {
    const layer = layers.find((item) => item.id === activeLayerId);
    if (!layer || layer.type !== 'drawing' || layer.adjustment) return 'Selecione uma camada de desenho.';
    if (layer.locked) return 'Camada bloqueada. Desbloqueie em Camadas.';
    if (!layer.visible) return 'Camada oculta. Ative o olho em Camadas.';
    if (!isLayerEffectivelyVisible(layer, layers)) return 'Camada oculta. Verifique a pasta e o modo Solo.';
    return null;
  }, [layers, activeLayerId]);
  const [blockedHint, setBlockedHint] = useState(false);
  useEffect(() => {
    setBlockedHint(false);
  }, [activeLayerId, paintBlock, activeTool]);
  useEffect(() => {
    if (!blockedHint) return;
    const timer = window.setTimeout(() => setBlockedHint(false), 2200);
    return () => window.clearTimeout(timer);
  }, [blockedHint]);

  return { paintBlock, setBlockedHint, blockedHint };
}
