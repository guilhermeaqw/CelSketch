import { useContext } from 'react';
import { CompactProperties, PropertyOptions } from './PropertyOptions';
import { useShallow } from 'zustand/react/shallow';
import { useHarmonyStore } from '../../store/useHarmonyStore';
import { Sparkles } from 'lucide-react';

function LineSource({ enclose = false }: { enclose?: boolean }) {
  const layers = useHarmonyStore(s => s.layers);
  const bucketReference = useHarmonyStore(s => s.bucketReference);
  const { setBucketReference } = useHarmonyStore.getState();
  return (
    <select
      data-fill-line-source={enclose ? "true" : undefined}
      className="harmony-input"
      value={
        bucketReference === 'all' ||
        bucketReference === 'active' ||
        layers.some((l) => l.id === bucketReference && l.type === 'drawing')
          ? bucketReference
          : 'all'
      }
      onChange={(e) => {
        setBucketReference(e.target.value);
        e.currentTarget.blur();
      }}
      style={{ width: '100%', height: 26, fontSize: 11.5, marginBottom: 10, padding: '0 6px' }}
    >
      <option value="all">Todas as camadas visíveis</option>
      <option value="active">Camada atual</option>
      {layers
        .filter((l) => l.type === 'drawing')
        .map((l) => (
          <option key={l.id} value={l.id}>
            Camada: {l.name}
          </option>
        ))}
    </select>
  );
}

export function EncloseFillControls() {
  const { bucketCloseGap, bucketBehind, encloseMode } = useHarmonyStore(useShallow(s => ({
    bucketCloseGap: s.bucketCloseGap,
    bucketBehind: s.bucketBehind,
    encloseMode: s.encloseMode
  })));
  const { setBucketCloseGap, setBucketBehind, setEncloseMode } = useHarmonyStore.getState();

  return (
    <div className="prop-group">
      <div style={{ fontSize: 11, fontWeight: 600, color: '#eee', marginBottom: 8 }}>
        Preenchimento Inteligente (Shift+F)
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 4, marginBottom: 8 }}>
        <button
          data-enclose-mode="silhouette"
          onClick={() => setEncloseMode('silhouette')}
          className={`icon-btn ${encloseMode === 'silhouette' ? 'active' : ''}`}
          style={{ justifyContent: 'center', fontSize: 10.5, padding: '4px 2px' }}
          title="Clique fora do desenho para preencher a silhueta inteira (ou dentro de uma área fechada)"
        >
          Clicar Fora
        </button>
        <button
          data-enclose-mode="lasso"
          onClick={() => setEncloseMode('lasso')}
          className={`icon-btn ${encloseMode === 'lasso' ? 'active' : ''}`}
          style={{ justifyContent: 'center', fontSize: 10.5, padding: '4px 2px' }}
          title="Circule solto em volta do desenho ou de uma parte"
        >
          Circular
        </button>
        <button
          data-enclose-mode="brush"
          onClick={() => setEncloseMode('brush')}
          className={`icon-btn ${encloseMode === 'brush' ? 'active' : ''}`}
          style={{ justifyContent: 'center', fontSize: 10.5, padding: '4px 2px' }}
          title="Passe o risco por cima das áreas fechadas sem vazar para o fundo"
        >
          Pincel
        </button>
      </div>

      <div style={{ fontSize: 10.5, color: '#9ca3af', lineHeight: 1.45, marginBottom: 12 }}>
        {encloseMode === 'silhouette'
          ? 'Clique fora do desenho (no fundo vazio) para preencher a silhueta inteira de uma vez — ou clique dentro de uma parte para preencher só ela.'
          : encloseMode === 'lasso'
            ? 'Circule solto em volta do desenho ou de uma parte para preencher o interior automaticamente.'
            : 'Passe o pincel por cima das áreas (mechas, roupas, dobras) — preenche tudo sem vazar para fora.'}
      </div>

      <div className="prop-label">
        <span>Usar linhas de</span>
      </div>
      <LineSource enclose />

      <div className="prop-label">
        <span>Fechar Lacunas</span>
        <span>{bucketCloseGap === 0 ? 'Off' : `${bucketCloseGap} px`}</span>
      </div>
      <input
        type="range"
        min={0}
        max={48}
        value={bucketCloseGap}
        onChange={(e) => setBucketCloseGap(Number(e.target.value))}
        className="harmony-slider"
      />

      <label
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginTop: 10,
          fontSize: 11,
          color: '#bbb',
          cursor: 'pointer'
        }}
      >
        <span>Pintar por Trás da Linha</span>
        <input
          type="checkbox"
          checked={bucketBehind}
          onChange={(e) => setBucketBehind(e.target.checked)}
        />
      </label>
    </div>
  );
}

export function BucketControls() {
  const compact = useContext(CompactProperties);
  const {
    activeTool,
    bucketTolerance,
    bucketExpand,
    bucketCloseGap,
    bucketBehind,
    hasActiveSelection,
    activeSelectionInverted,
    bucketProbe
  } = useHarmonyStore(useShallow(s => ({
    activeTool: s.activeTool,
    bucketTolerance: s.bucketTolerance,
    bucketExpand: s.activeTool === 'magicwand' ? s.wandExpand : s.bucketExpand,
    bucketCloseGap: s.activeTool === 'magicwand' ? s.wandCloseGap : s.bucketCloseGap,
    bucketBehind: s.bucketBehind,
    hasActiveSelection: Boolean(s.activeSelectionPoly && s.activeSelectionPoly.length >= 3),
    activeSelectionInverted: s.activeSelectionInverted,
    bucketProbe: s.bucketProbe
  })));
  const {
    setBucketTolerance,
    setBucketExpand, setWandExpand,
    setBucketCloseGap, setWandCloseGap,
    setBucketBehind,
    requestAutoFillSilhouette,
    requestInvertSelection,
    setBucketProbe
  } = useHarmonyStore.getState();
  const activeLayerObj = useHarmonyStore(s => s.layers.find(layer => layer.id === s.activeLayerId));

  const underpaint = activeTool === 'paint' && <button className="harmony-input" disabled={activeLayerObj?.type !== 'drawing'} onClick={useHarmonyStore.getState().prepareUnderpaint}>Preencher sob o traço</button>;
  return (
    <div className="prop-group">
      <div className="fill-heading" style={{ fontSize: 11, fontWeight: 600, color: '#eee', marginBottom: 8 }}>
        {activeTool === 'magicwand' ? 'Varinha Mágica (W)' : 'Balde de Tinta (G)'}
        {!compact && underpaint}
      </div>

      <div className="prop-label">
        <span>Usar linhas de</span>
      </div>
      <LineSource />

      <div className="prop-label">
        <span>Tolerância</span>
        <span>{bucketTolerance}</span>
      </div>
      <input
        type="range"
        min={0}
        max={150}
        value={bucketTolerance}
        onChange={(e) => setBucketTolerance(Number(e.target.value))}
        className="harmony-slider"
      />

      <div className="prop-label" style={{ marginTop: 8 }}>
        <span>Fechar Lacunas</span>
        <span>{bucketCloseGap === 0 ? 'Off' : `${bucketCloseGap} px`}</span>
      </div>
      <input
        type="range"
        min={0}
        max={48}
        value={bucketCloseGap}
        onChange={(e) => (activeTool === 'magicwand' ? setWandCloseGap : setBucketCloseGap)(Number(e.target.value))}
        className="harmony-slider"
      />

      <PropertyOptions title="Mais opções">
      <div className="prop-label" style={{ marginTop: 8 }}>
        <span>{activeTool === 'magicwand' ? 'Expandir Seleção' : 'Expandir Borda'}</span>
        <span>{bucketExpand} px</span>
      </div>
      <input
        type="range"
        min={0}
        max={4}
        value={bucketExpand}
        onChange={(e) => (activeTool === 'magicwand' ? setWandExpand : setBucketExpand)(Number(e.target.value))}
        className="harmony-slider"
      />

      {activeTool === 'paint' ? (
        <>
          <label className="bucket-probe-option">
            <input type="checkbox" checked={bucketProbe !== null} onChange={e => setBucketProbe(e.target.checked ? 'pick' : null)} />
            Prévia por toque
          </label>
          {bucketProbe !== null && <p className="bucket-probe-hint">Toque na área, ajuste as lacunas e confirme.</p>}
          {bucketProbe && bucketProbe !== 'pick' && <button className="icon-btn" onClick={() => window.dispatchEvent(new Event('celsketch:apply-bucket-preview'))}>Aplicar preenchimento</button>}
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginTop: 10,
              fontSize: 11,
              color: '#bbb',
              cursor: 'pointer'
            }}
          >
            <span>Pintar por Trás da Linha</span>
            <input
              type="checkbox"
              checked={bucketBehind}
              onChange={(e) => setBucketBehind(e.target.checked)}
            />
          </label>
          <button
            data-auto-fill-silhouette="true"
            className="icon-btn active"
            onClick={() => requestAutoFillSilhouette()}
            style={{
              width: '100%',
              justifyContent: 'center',
              marginTop: 10,
              height: 28,
              fontWeight: 600,
              gap: 6
            }}
            title="Preenche automaticamente toda a silhueta fechada do frame em 1 clique!"
          >
            <Sparkles size={13} />
            <span>Preencher Silhueta (1 Clique)</span>
          </button>
        </>
      ) : (
        <>
          <button
            className={`icon-btn ${hasActiveSelection ? 'active' : ''}`}
            disabled={!hasActiveSelection}
            onClick={() => requestInvertSelection()}
            style={{ width: '100%', justifyContent: 'center', marginTop: 10, height: 26, fontWeight: 600 }}
            title="Inverter a área selecionada (Ctrl+Shift+I)"
          >
            ⇄ Inverter Seleção (Ctrl+Shift+I){activeSelectionInverted ? ' • Invertida' : ''}
          </button>
          <div style={{ marginTop: 8, fontSize: 10.5, color: '#9ca3af', lineHeight: 1.45 }}>
            Dicas: <b>Ctrl+Shift+I</b> inverte • <b>Alt+Backspace</b> preenche • <b>Delete</b> apaga • <b>Ctrl+D</b> limpa
          </div>
        </>
      )}
        {compact && underpaint}
      </PropertyOptions>
    </div>
  );
}
