import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { copyrightFrame, saveCopyright } from '../utils/copyrightFrame';
import { stampCopyright } from '../utils/watermark';
import './CopyrightDialog.css';

const sliders = [
  ['size', 'Tamanho', 5, 55], ['spacing', 'Espaçamento', 2, 40],
  ['opacity', 'Opacidade', 1, 100], ['angle', 'Rotação', -90, 90]
] as const;
const message = (e: unknown) => e instanceof Error ? e.message : 'Não foi possível gerar a imagem.';

export default function CopyrightDialog({close}: {close: () => void}) {
  const [scene] = useState(() => useHarmonyStore.getState());
  const [settings, set] = useState({text:'', color:'#ffffff', size:21, spacing:8, opacity:32, angle:-30});
  const [imageMode, selectImage] = useState(false);
  const [logo, setLogo] = useState<ImageBitmap>();
  const [base, setBase] = useState<HTMLCanvasElement>();
  const [error, report] = useState('');
  const [busy, pending] = useState(false);
  const [loading, decoding] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const valid = imageMode ? !!logo : !!settings.text.trim();
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  useEffect(() => {
    let live = true;
    const id = requestAnimationFrame(() => {
      copyrightFrame(scene, true).then(frame => {
        if (live) setBase(frame);
      }).catch(e => { if (live) report(message(e)); });
    });
    return () => { live = false; cancelAnimationFrame(id); };
  }, [scene]);
  useEffect(() => () => logo?.close(), [logo]);

  useLayoutEffect(() => {
    if (!base) return;
    const target = canvas.current!;
    target.width = base.width;
    target.height = base.height;
    target.getContext('2d')!.drawImage(base, 0, 0);
    if (valid) stampCopyright(target, {...settings, logo: imageMode ? logo : undefined});
  }, [base, settings, logo, imageMode, valid]);

  async function pick(file: File) {
    decoding(true);
    report('');
    setLogo(undefined);
    try {
      const bitmap = await createImageBitmap(file);
      if (dialog.current) setLogo(bitmap);
      else bitmap.close();
    } catch { report('Use uma imagem PNG, JPEG ou WebP válida.'); }
    finally { decoding(false); }
  }
  async function save() {
    if (busy || !base || !valid || loading) return;
    pending(true);
    report('');
    try {
      if (await saveCopyright(scene, {...settings, logo: imageMode ? logo : undefined})) close();
    } catch (e) { report(message(e)); }
    finally { pending(false); }
  }
  return <dialog ref={dialog} className="cs-copyright" aria-labelledby="copyright-label"
    onKeyDown={e => e.stopPropagation()} onCancel={e => { e.preventDefault(); if (!busy) close(); }}>
    <header><strong id="copyright-label">Copyright · Marca-d’água</strong>
      <button className="icon-btn" aria-label="Fechar" disabled={busy} onClick={close}><X size={16}/></button>
    </header>
    <div className="copyright-body">
      <div className="copyright-view">
        {!base && !error && 'Preparando prévia…'}
        <canvas hidden={!base} ref={canvas} aria-label="Prévia da marca-d’água"/>
      </div>
      <fieldset disabled={busy || !base}>
        <div className="copyright-mode">
          <button aria-pressed={!imageMode} onClick={()=>{selectImage(false);report('');}}>Nome</button>
          <button aria-pressed={imageMode} onClick={()=>{selectImage(true);report('');}}>Logo</button>
        </div>
        {imageMode ? <label className="copyright-file">{loading ? 'Carregando…' : logo ? 'Trocar imagem…' : 'Escolher imagem…'}
          <input type="file" disabled={loading} accept="image/png,image/jpeg,image/webp" onChange={e=>{
            const file=e.target.files?.[0];
            e.target.value='';
            if (file) void pick(file);
          }}/>
        </label> : <div className="copyright-name">
          <input type="text" placeholder="Seu nome ou @perfil" aria-label="Nome do artista" maxLength={80}
            value={settings.text} onChange={e=>set({...settings,text:e.target.value})}/>
          <input type="color" aria-label="Cor do texto" title="Cor do texto" value={settings.color}
            onChange={e=>set({...settings,color:e.target.value})}/>
        </div>}
        {sliders.map(([key,label,min,max]) => <label key={key}>
          <span>{label}<output>{settings[key]}{key==='angle'?'°':'%'}</output></span>
          <input aria-label={label} type="range" min={min} max={max} value={settings[key]}
            onChange={e=>set({...settings,[key]:e.target.valueAsNumber})}/>
        </label>)}
      </fieldset>
    </div>
    {error && <div role="alert">{error}</div>}
    <footer><span>{scene.infiniteCanvas ? 'Área visível' : 'Quadro atual'} · O original será preservado.</span>
      <button className="copyright-save" disabled={busy || loading || !base || !valid} onClick={save}>
        {busy ? 'Exportando…' : 'Salvar cópia PNG'}
      </button>
    </footer>
  </dialog>;
}
