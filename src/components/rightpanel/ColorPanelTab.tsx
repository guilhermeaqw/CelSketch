import React from 'react';
import { ColorWheel } from '../ColorWheel';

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
    </div>

  </div>
);
