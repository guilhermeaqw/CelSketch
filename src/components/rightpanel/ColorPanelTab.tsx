import { attentionLabel } from '../../utils/visualAttention';
import { useRef, useState } from 'react';
import { ArrowLeftRight, Contrast, ScanEye, Settings } from 'lucide-react';
import { useHarmonyStore } from '../../store/useHarmonyStore';
import { ColorSliders } from './ColorSliders';
import { ColorWheel } from '../ColorWheel';
import './ColorPanelTab.css';

export interface ColorPanelTabProps {
  activeColor: string;
  secondaryColor: string;
  onChangeColor: (hex: string) => void;
  onPushRecentColor: (hex: string) => void;
  onSwapColors: () => void;
}

export function ColorPanelTab({
  activeColor,
  secondaryColor,
  onChangeColor,
  onPushRecentColor,
  onSwapColors
}: ColorPanelTabProps) {
  const attention = useHarmonyStore(s => s.attentionMode);
  const grayscale = useHarmonyStore(s => s.grayscaleMode);
  const [expanded, setExpanded] = useState(false);
  const settings = useRef<HTMLButtonElement>(null);

  return (
    <section className="cs-color-panel" aria-label="Cor" data-expanded={expanded}
      onKeyDown={event => {
        if (event.key !== 'Escape' || !expanded) return;
        event.stopPropagation();
        setExpanded(false);
        settings.current?.focus();
      }}>
      <button type="button" className="cs-color-action cs-color-swap"
        aria-label="Alternar cor principal e secundária (X)" aria-keyshortcuts="X"
        title={`Alternar cores (X) · ${activeColor.toUpperCase()} / ${secondaryColor.toUpperCase()}`}
        onClick={onSwapColors}>
        <i style={{ backgroundColor: secondaryColor }} />
        <i style={{ backgroundColor: activeColor }} />
        <ArrowLeftRight size={13} aria-hidden="true" />
      </button>
      <button type="button" className="cs-color-action cs-color-values"
        aria-pressed={grayscale} aria-label="Conferir valores em cinza"
        title="Conferir valores · Ctrl+Y"
        onClick={() => useHarmonyStore.getState().toggleGrayscaleMode()}>
        <Contrast size={15} />
      </button>
      <button type="button" className="cs-color-action cs-color-attention"
        aria-pressed={attention} aria-label={attentionLabel} aria-keyshortcuts="Control+Shift+Y"
        title="Mapa de calor · Ctrl+Shift+Y"
        onClick={() => useHarmonyStore.getState().toggleAttentionMode()}>
        <ScanEye size={15} aria-hidden="true" />
      </button>
      <button type="button" ref={settings} className="cs-color-action cs-color-settings"
        aria-expanded={expanded} aria-label="Configurar seletor de cores"
        title="Modelo de cor e formato do seletor" onClick={() => setExpanded(open => !open)}>
        <Settings size={15} />
      </button>
      <div className="cs-color-wheel">
        <ColorWheel hex={activeColor} onChange={onChangeColor} onCommit={onPushRecentColor} />
      </div>
      <ColorSliders hex={activeColor} onChange={onChangeColor} onCommit={onPushRecentColor} />
    </section>
  );
}
