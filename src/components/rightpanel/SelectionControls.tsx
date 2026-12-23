import { useContext } from 'react';
import { CompactProperties } from './PropertyOptions';
import { useShallow } from 'zustand/react/shallow';
import { useHarmonyStore } from '../../store/useHarmonyStore';

export function SelectionControls() {
  const { activeTool, hasActiveSelection, activeSelectionInverted } = useHarmonyStore(useShallow(s => ({
    activeTool: s.activeTool,
    hasActiveSelection: Boolean(s.activeSelectionPoly && s.activeSelectionPoly.length >= 3),
    activeSelectionInverted: s.activeSelectionInverted
  })));
  const compact = useContext(CompactProperties);
  const selection = ['lasso', 'polylasso', 'rectselect', 'ellipseselect'].includes(activeTool);
  const { requestInvertSelection } = useHarmonyStore.getState();

  return (
    <div className="prop-group">
      <div style={{ fontSize: 11, fontWeight: 600, color: '#eee', marginBottom: 8, textTransform: 'uppercase' }}>
        {activeTool === 'lasso'
          ? 'Laço Livre'
          : activeTool === 'polylasso'
            ? 'Laço Poligonal'
            : activeTool === 'rectselect'
              ? 'Seleção Retangular'
              : activeTool === 'ellipseselect'
                ? 'Seleção Elipse'
                : activeTool === 'eyedropper'
                  ? 'Conta-gotas'
                  : activeTool === 'hand'
                    ? 'Mão (Pan)'
                    : 'Zoom'}
      </div>
      {!(compact && selection) && <div style={{ fontSize: 11, color: '#9ca3af', lineHeight: 1.55 }}>
        {activeTool === 'eyedropper'
          ? 'Clique ou arraste na tela para capturar cores. Você também pode segurar Alt com qualquer pincel.'
          : activeTool === 'hand'
          ? 'Arraste para mover a tela (ou segure Espaço com qualquer ferramenta). Aperte 5 para centralizar.'
          : activeTool === 'zoom'
          ? 'Clique para aproximar ou Alt+Clique para afastar. A roda do mouse dá zoom direto no cursor.'
          : 'Dicas da Seleção: Ctrl+Shift+I inverte • Ctrl+T transforma • Ctrl+U ajusta cor (HSV) • Delete apaga • Alt+Backspace preenche • Ctrl+D limpa.'}
      </div>}
      {selection && (
        <button
          className={`icon-btn ${hasActiveSelection ? 'active' : ''}`}
          disabled={!hasActiveSelection}
          onClick={() => requestInvertSelection()}
          style={{ width: '100%', justifyContent: 'center', marginTop: 10, height: 26, fontWeight: 600 }}
          title="Inverter a área selecionada (Ctrl+Shift+I)"
        >
          {compact ? 'Inverter seleção' : '⇄ Inverter Seleção (Ctrl+Shift+I)'}{activeSelectionInverted ? ' • Invertida' : ''}
        </button>
      )}
      {compact && selection && <details className="brush-pressure">
        <summary>Atalhos da seleção</summary>
        {[['Inverter','Ctrl+Shift+I'],['Transformar','Ctrl+T'],['Ajustar cor','Ctrl+U'],
          ['Apagar','Delete'],['Preencher','Alt+Backspace'],['Ocultar / mostrar','Ctrl+H'],['Desmarcar','Ctrl+D']].map(([action,key]) =>
          <div className="prop-label" key={key}>{action}<kbd>{key}</kbd></div>)}
      </details>}
    </div>
  );
}
