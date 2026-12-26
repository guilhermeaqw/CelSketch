import {effectEditable,maskTool} from '../../store/effectMask';
import type { useStageScene } from './useStageScene';
import React, { useEffect, useState } from 'react';
import { isLayerEffectivelyVisible } from '../../utils/canvasRenderer';
type Inputs = { scene: Pick<ReturnType<typeof useStageScene>, 'layers' | 'activeLayerId' | 'activeTool' | 'eraseIds' | 'currentFrame'> };

export function usePaintGuard({ scene }: Inputs) {
  const { layers, activeLayerId, activeTool } = scene;

  const eraseBlock = scene.eraseIds && !scene.eraseIds.size
    ? 'Nenhuma camada visível com conteúdo disponível para apagar.' : null;
  const paintBlock = React.useMemo(() => {
    if (scene.eraseIds) return activeTool === 'eraser' ? eraseBlock :
      'Selecione uma única camada para desenhar. Em grupos, use a borracha.';
    const layer = layers.find((item) => item.id === activeLayerId);
    if(layer?.adjustment && maskTool(activeTool)){
      if(layer.locked)return 'Camada bloqueada. Desbloqueie em Camadas.';
      return effectEditable(layer,layers,scene.currentFrame)?null:'Verifique a visibilidade do efeito, o quadro e o bloqueio da máscara.';
    }
    if (!layer || layer.type !== 'drawing' || layer.adjustment) return 'Selecione uma camada de desenho.';
    if (layer.locked) return 'Camada bloqueada. Desbloqueie em Camadas.';
    if (layer.paintMask && !layer.visible && layers.some(l=>l.maskLayerId===layer.id && isLayerEffectivelyVisible(l,layers)))
      return null;
    if (!layer.visible) return 'Camada oculta. Ative o olho em Camadas.';
    if (!isLayerEffectivelyVisible(layer, layers)) return 'Camada oculta. Verifique a pasta e o modo Solo.';
    return null;
  }, [layers, activeLayerId, activeTool, scene.eraseIds, scene.currentFrame, eraseBlock]);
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
