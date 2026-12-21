import { useShallow } from 'zustand/react/shallow';
import { useHarmonyStore } from '../../store/useHarmonyStore';
import { CompactProperties } from './PropertyOptions';
import { useContext, useEffect, useState } from 'react';

export function useFontBrowser() {
  const [systemFonts, setSystemFonts] = useState<string[]>(['Segoe UI', 'Arial', 'Georgia', 'Impact', 'Times New Roman', 'Verdana']);
  const [fontFilter, setFontFilter] = useState('');

  useEffect(() => {
    let active = true;
    window.harmonyAPI?.listFonts?.().then((fonts) => {
      if (active && Array.isArray(fonts) && fonts.length > 0) setSystemFonts(fonts);
    }).catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  return { systemFonts, fontFilter, setFontFilter };
}

export function TextControls({ systemFonts, fontFilter, setFontFilter }: ReturnType<typeof useFontBrowser>) {
  const compact = useContext(CompactProperties);
  const { textFontFamily, textFontSize, textBold, textItalic } = useHarmonyStore(useShallow(s => ({
    textFontFamily: s.textFontFamily,
    textFontSize: s.textFontSize,
    textBold: s.textBold,
    textItalic: s.textItalic
  })));
  const { setTextFontFamily, setTextFontSize, setTextBold, setTextItalic } = useHarmonyStore.getState();

  return (
    <div className="prop-group">
      {!compact && <div style={{ fontSize: 11, fontWeight: 600, color: '#eee', marginBottom: 8 }}>
        Texto — Fontes do PC ({systemFonts.length})
      </div>}

      <input
        type="text"
        aria-label="Buscar fonte instalada" placeholder="Buscar fonte instalada..."
        value={fontFilter}
        onChange={(e) => setFontFilter(e.target.value)}
        className="harmony-input"
        style={{ width: '100%', marginBottom: 6, height: 24, fontSize: 11 }}
      />

      <select
        value={textFontFamily}
        onChange={(e) => { setTextFontFamily(e.target.value); if (compact) setFontFilter(''); }}
        className="harmony-input"
        aria-label="Fonte" size={compact && !fontFilter.trim() ? 1 : 6}
        style={{ width: '100%', fontSize: 11.5, marginBottom: 10, padding: 2 }}
      >
        {systemFonts
          .filter((f) => !fontFilter.trim() || f.toLowerCase().includes(fontFilter.trim().toLowerCase()))
          .map((font) => (
            <option key={font} value={font} style={{ fontFamily: `"${font}", sans-serif` }}>
              {font}
            </option>
          ))}
      </select>

      <div className="prop-label">
        <span>Tamanho da Fonte</span>
        <span>{textFontSize} px</span>
      </div>
      <input
        type="range"
        min={10}
        max={200}
        value={textFontSize}
        onChange={(e) => setTextFontSize(Number(e.target.value))}
        className="harmony-slider"
      />

      <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
        <button
          onClick={() => setTextBold(!textBold)}
          className={`icon-btn ${textBold ? 'active' : ''}`}
          style={{ flex: 1, justifyContent: 'center', fontWeight: 800 }}
        >
          Negrito
        </button>
        <button
          onClick={() => setTextItalic(!textItalic)}
          className={`icon-btn ${textItalic ? 'active' : ''}`}
          style={{ flex: 1, justifyContent: 'center', fontStyle: 'italic' }}
        >
          Itálico
        </button>
      </div>
      <div className="typing-hint" style={{ marginTop: 8, fontSize: 10.5, color: '#9ca3af' }}>
        Clique na tela para digitar • <b>Enter</b> aplica • <b>Shift+Enter</b> nova linha
      </div>
    </div>
  );
}
