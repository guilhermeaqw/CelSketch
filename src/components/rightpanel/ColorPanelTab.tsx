import { Contrast } from 'lucide-react';
import { useHarmonyStore } from '../../store/useHarmonyStore';
import React from 'react';
import { ColorSliders } from './ColorSliders';
import { ColorWheel } from '../ColorWheel';

function ValuesButton(){
  const active=useHarmonyStore(s=>s.grayscaleMode);
  return <button className="icon-btn" aria-pressed={active} aria-label="Conferir valores em cinza"
    title="Conferir valores · Ctrl+Y" style={{color:active?'var(--accent-blue)':undefined}}
    onClick={()=>useHarmonyStore.getState().toggleGrayscaleMode()}><Contrast size={16}/></button>;
}

export interface ColorPanelTabProps {
  activeColor: string;
  secondaryColor: string;
  onChangeColor: (hex: string) => void;
  onPushRecentColor: (hex: string) => void;
  onSwapColors: () => void;
}

export const ColorPanelTab: React.FC<ColorPanelTabProps> = ({
  activeColor,
  secondaryColor,
  onChangeColor,
  onPushRecentColor,
  onSwapColors
}) => (
  <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflowY: 'auto' }}>
    <ColorWheel
      hex={activeColor}
      onChange={onChangeColor}
      onCommit={onPushRecentColor}
    />
    <ColorSliders hex={activeColor} onChange={onChangeColor} onCommit={onPushRecentColor} />

    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 12,
        padding: '4px 12px 10px 12px'
      }}
    >
      <div style={{ position: 'relative', width: 42, height: 34 }}>
        <div
          onClick={onSwapColors}
          title={`Cor Secundária (${secondaryColor.toUpperCase()}) — Clique ou aperte X para alternar`}
          style={{
            position: 'absolute',
            right: 0,
            bottom: 0,
            width: 24,
            height: 24,
            borderRadius: 3,
            background: secondaryColor,
            border: '1.5px solid #666',
            cursor: 'pointer'
          }}
        />
        <div
          title={`Cor Principal (${activeColor.toUpperCase()})`}
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            width: 24,
            height: 24,
            borderRadius: 3,
            background: activeColor,
            border: '2px solid #ffffff',
            boxShadow: '0 2px 6px rgba(0,0,0,0.6)'
          }}
        />
      </div>
      <button
        className="icon-btn"
        onClick={onSwapColors}
        title="Alternar Cor Principal e Secundária (X)"
        style={{ fontSize: 11, padding: '2px 8px' }}
      >
        ⇄ Alternar (X)
      </button>
      <ValuesButton/>
    </div>

  </div>
);
