import { shapeFio } from '../../utils/fioNib';
import { scheduleSample } from './sampleQueue';
import { isDabPreset } from '../../utils/dabEligibility';
import { CorteSample } from './CorteSample';
import { useOutputCurve } from '../../store/pressureCurves';
import { response } from '../../utils/responseCurve';
import React, { useEffect, useRef, useState } from 'react';
import { lineSutImg, sketchSutImg, sketchPaperImg } from '../../utils/brushSurfaces';
import { renderStroke } from '../../utils/canvasRenderer';
import type { BrushPresetId, Stroke, ToolId } from '../../types/harmony';

import { useStudio } from '../../store/illustration';

import { DEFAULT_BRUSHES, OLD_BRUSHES, PAINT_BRUSHES, BLUR_BRUSHES, brushCategoryFor, isSmudge, createSmudge, type BrushCategory } from '../../utils/brushCatalog';
export { brushLabel } from '../../utils/brushCatalog';

// Repaint sharp source pixels before each stroke so edits never accumulate.
function paintBlurSample(ctx: CanvasRenderingContext2D, smudge: boolean) {
  const { width, height } = ctx.canvas;
  const colors = ['#24478c', '#83def2', '#f6b35d', '#d45c72'];
  const band = smudge ? 22 : 12;
  ctx.save();
  for (let x = 0; x < width; x += band) {
    ctx.fillStyle = colors[(x / band) % colors.length];
    ctx.fillRect(x, 0, band, height);
    // Fine edges reveal softening, wider bands show pigment carried sideways.
    ctx.fillStyle = 'rgba(255,255,255,.82)';
    ctx.fillRect(x + 2, 0, smudge ? 3 : 1, height);
    ctx.fillStyle = 'rgba(13,22,49,.55)';
    for (let y = 3; y < height; y += 8) {
      ctx.fillRect(x + band / 2, y, band / 2, 4);
    }
  }
  ctx.restore();
}

export const BrushStrokeThumbnail: React.FC<{
  listPreview?: boolean;
  preset: BrushPresetId;
  color?: string;
  pressureEnabled?: boolean;
  tool?: 'brush' | 'pencil' | 'eraser';
  size: number;
  minRatio: number;
  opacity: number;
}> = ({ listPreview, preset, size, minRatio, opacity, color = '#f0f0f0', pressureEnabled = true, tool = 'brush' }) => {
  const {curve}=useOutputCurve(preset,tool==='eraser');
  const alpha=useOutputCurve(preset,tool==='eraser',true);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [imgTick, setImgTick] = useState(0);

  useEffect(() => {
    const onImgLoaded = () => setImgTick((t) => t + 1);
    if (listPreview && !alpha.programs?.stamp) {
      const images = preset === 'csp_line' ? [lineSutImg]
        : preset === 'csp_sketch' ? [sketchSutImg, sketchPaperImg] : [];
      for (const image of images) image.addEventListener('load', onImgLoaded);
      return () => {
        for (const image of images) image.removeEventListener('load', onImgLoaded);
      };
    }
    // Imported stamps resolve their frames through the shared image cache.
    window.addEventListener('celsketch:image-loaded', onImgLoaded);
    return () => window.removeEventListener('celsketch:image-loaded', onImgLoaded);
  }, [listPreview, preset, alpha.programs?.stamp]);

  useEffect(() => {
    // Slider ticks can outrun the refresh rate; coalesce redraws to at
    // most one renderStroke per frame, always with the latest values
    // (same rAF pattern as the QuickBrush sample). DPR backing stays
    // 220x38 for now: smudgeRegion reads ctx.canvas in device pixels,
    // so scaling the context would corrupt blur/smudge previews.
    return scheduleSample(!!listPreview, () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const blur = preset === 'blur_soft' || isSmudge(preset);
    if (blur) {
      paintBlurSample(ctx, isSmudge(preset));
    } else if (tool === 'eraser') {
      ctx.fillStyle = '#414559';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    const points = [];
    const steps = 28;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = 16 + t * (canvas.width - 32);
      const y = canvas.height / 2 + Math.sin(t * Math.PI * 2) * (blur ? 5 : 10);
      const pressure = Math.sin(t * Math.PI);
      points.push({ x, y, elapsedMs:t*1000, pressure: pressureEnabled ? alpha.enabled ? Math.max(.08,pressure) : response(Math.max(0.08, pressure),curve) : 1 });
    }

    if(preset==='fio_ink'&&tool==='brush'&&pressureEnabled&&!alpha.enabled)shapeFio(points,1,size);
    const demoStroke: Stroke = {
      pressureMapping:(pressureEnabled||alpha.programs)&&alpha.enabled?{...alpha.programs,size:curve,opacity:alpha.curve}:undefined,
      id: `preview-${preset}`,
      tool,
      dabErase:tool==='eraser' && isDabPreset(preset),
      preset,
      artLayer: 'LA',
      swatchId: 'preview',
      color,
      size,
      minSizeRatio: minRatio,
      opacity,
      smoothing: 40,
      points
    };
    renderStroke(ctx, demoStroke);
    if (tool==='eraser' && !blur) {
      ctx.globalCompositeOperation='destination-over';
      ctx.fillStyle='#f4f2ea';
      ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.globalCompositeOperation='source-over';
    }
    if (listPreview) canvas.dispatchEvent(new Event('sample-ready'));
    });
  }, [listPreview, preset, size, minRatio, opacity, imgTick, color, pressureEnabled, tool, curve, alpha.enabled, alpha.curve, alpha.programs]);

  return <canvas ref={canvasRef} width={220} height={38} style={{ display: 'block', width: '100%', height: 38 }} />;
};

const ListThumbnail = React.memo(BrushStrokeThumbnail);

export interface BrushGalleryTabProps {
  activeTool: ToolId;
  activeBrushPreset: BrushPresetId;
  eraserPreset: BrushPresetId;
  onSelectBrush: (id: BrushPresetId) => void;
  onSelectEraser: (id: BrushPresetId) => void;
}

export const BrushGalleryTab: React.FC<BrushGalleryTabProps> = ({
  activeTool,
  activeBrushPreset,
  eraserPreset,
  onSelectBrush,
  onSelectEraser
}) => {
  const favorites = useStudio(s => s.favorites);
  const [draft,setDraft]=useState<string|null>(null);
  const [failure,setFailure]=useState('');
  const [paintCategory, setPaintCategory] = useState<BrushCategory>(() => brushCategoryFor(activeBrushPreset));
  const [tipCategory, setTipCategory] = useState<BrushCategory>(() =>
    brushCategoryFor(eraserPreset) === 'antigos' ? 'antigos' : 'padrao');
  const [brushCategory, setBrushCategory] = activeTool === 'eraser'
    ? [tipCategory, setTipCategory] as const : [paintCategory, setPaintCategory] as const;
  const [onlyPinned, setOnlyPinned] = useState(false);
  const pinned = (brushCategory === 'borrar' ? BLUR_BRUSHES : PAINT_BRUSHES).filter(b=>favorites.includes(b.id));
  const filtered = onlyPinned && pinned.length > 0;
  useEffect(()=>setOnlyPinned(false),[activeTool,brushCategory]);
  useEffect(()=>{if (!pinned.length) setOnlyPinned(false)},[pinned.length]);
  // B mostra a pasta Padrão; Q mostra os pincéis de borrar (sem pasta própria).
  useEffect(() => {
    const show = (e: Event) => {
      setOnlyPinned(false);
      const category = (e as CustomEvent<BrushCategory>).detail;
      if (category === 'padrao' || category === 'borrar') setPaintCategory(category);
    };
    window.addEventListener('celsketch:brush-gallery', show);
    return () => window.removeEventListener('celsketch:brush-gallery', show);
  }, []);

  return (
    <div className="brush-gallery-list" style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      {brushCategory !== 'borrar' && <div style={{ display: 'flex', gap: 4, padding: '8px 8px 4px 8px' }}>
        <button
          onClick={() => {setOnlyPinned(false);setBrushCategory('padrao')}}
          className={`icon-btn ${!filtered && brushCategory === 'padrao' ? 'active' : ''}`}
          style={{ flex: 1, justifyContent: 'center', height: 24 }}
        >
          Padrão
        </button>
        <button
          onClick={() => {setOnlyPinned(false);setBrushCategory('antigos')}}
          className={`icon-btn ${!filtered && brushCategory === 'antigos' ? 'active' : ''}`}
          style={{ flex: 1, justifyContent: 'center', height: 24 }}
        >
          Antigos
        </button>
      </div>}

      {activeTool === 'eraser' && (
        <div style={{ padding: '4px 10px 0 10px', fontSize: 10.5, color: 'var(--signal)', fontWeight: 600 }}>
          Escolha a ponta da borracha
        </div>
      )}

      {!!pinned.length && <button className="icon-btn brush-favorites" aria-pressed={filtered}
        title={filtered?'Mostrar todos os pincéis':'Mostrar apenas favoritos'}
        aria-label={`Pincéis favoritos (${pinned.length})`} onClick={()=>setOnlyPinned(!filtered)}>★ {pinned.length}</button>}
      <div onWheel={event=>{
        const el=event.currentTarget;
        if(!event.deltaY || event.deltaX || event.ctrlKey || el.scrollWidth<=el.clientWidth ||
           !el.closest('[data-concept=corte] .rail-bottom [data-group=brushes]')) return;
        el.scrollLeft+=event.deltaY*(event.deltaMode===1?20:1);
      }} style={{ flex: 1, overflowY: 'auto', padding: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
        {!filtered&&brushCategory==='borrar'&&activeTool!=='eraser'&&(draft===null?
          <button className="icon-btn" data-new-smudge onClick={()=>{setDraft('');setFailure('')}}>+ Novo pincel de borrar</button>:
          <form onSubmit={e=>{
            e.preventDefault();
            const name=draft.trim();
            if(!name)return;
            if([...PAINT_BRUSHES,...BLUR_BRUSHES].some(b=>b.label.toLowerCase()===name.toLowerCase())){
              setFailure('Esse nome já está em uso.');return;
            }
            try{onSelectBrush(createSmudge(name))}
            catch{setFailure('Não foi possível salvar o pincel.')}
          }}>
            <input autoFocus className="harmony-input" aria-label="Nome do pincel de borrar" placeholder="Nome do pincel"
              maxLength={48} style={{width:'100%'}} value={draft} onChange={e=>setDraft(e.target.value)}
              onKeyDown={e=>{if(e.key==='Escape')setDraft(null)}}/>
            <div style={{display:'flex',justifyContent:'flex-end',gap:6,marginTop:5}}>
              <button type="button" className="icon-btn" onClick={()=>setDraft(null)}>Cancelar</button>
              <button className="icon-btn" disabled={!draft.trim()}>Criar</button>
            </div>
            {failure&&<small role="alert">{failure}</small>}
          </form>)}
        {(filtered ? pinned : brushCategory === 'padrao' ? DEFAULT_BRUSHES : brushCategory === 'antigos' ? OLD_BRUSHES : BLUR_BRUSHES).map((brush) => {
          const active = activeTool === 'eraser' ? eraserPreset === brush.id : activeBrushPreset === brush.id;
          return (
            <div key={brush.id} className="preset-row">
            <CorteSample
              onClick={() => (activeTool === 'eraser' ? onSelectEraser(brush.id) : onSelectBrush(brush.id))}
              title={brush.label}
              className="preset-sample"
              data-ink={activeTool !== 'eraser' && brush.id !== 'blur_soft' && !isSmudge(brush.id)}
              aria-pressed={active}
            >
              <div>
                {brush.label}
              </div>
              <ListThumbnail listPreview
                preset={brush.id}
                tool={activeTool === 'eraser' || activeTool === 'pencil' ? activeTool : 'brush'}
                size={brush.previewSize}
                minRatio={brush.minRatio}
                opacity={brush.opacity}
              />
            </CorteSample>
            <button className="icon-btn preset-pin" aria-pressed={favorites.includes(brush.id)} title={favorites.includes(brush.id)?'Remover dos favoritos · '+brush.label:favorites.length>=6?'Limite de 6 favoritos · desmarque uma estrela':'Favoritar '+brush.label} disabled={!favorites.includes(brush.id) && favorites.length >= 6} onClick={() => useStudio.getState().pin(brush.id)}>{favorites.includes(brush.id) ? '★' : '☆'}</button>
            </div>
          );
        })}
      </div>
    </div>
  );
};
