import { useBatchProjects, type Destination } from './BatchProjects';
import { projectDrop } from './projectImageDrop';
import {recordingDefault} from '../store/recordings';
import { useLayoutStore } from '../store/panelLayout';
import React, { useLayoutEffect, useRef, useMemo, useState } from 'react';
import { Flame, ArrowLeftRight, ChevronDown, ChevronRight, Infinity as Infinite, Frame, PenTool, Film, PanelsTopLeft } from 'lucide-react';
import { useHarmonyStore } from '../store/useHarmonyStore';

import { useStudio, type Workspace } from '../store/illustration';
import './NewProjectModal.css';

import type { NewSceneSettings } from '../../electron/libraryAction';

type PresetCategory = 'animation' | 'social' | 'illustration';

interface CanvasPreset {
  id: string;
  label: string;
  w: number;
  h: number;
  fps: number;
  frames: number;
  ratio: string;
}

const PRESETS_BY_CATEGORY: Record<PresetCategory, CanvasPreset[]> = {
  animation: [
    { id: 'fhd-24', label: 'Full HD', w: 1920, h: 1080, fps: 24, frames: 60, ratio: '16:9' },
    { id: 'hd-24', label: 'HD 720p', w: 1280, h: 720, fps: 24, frames: 60, ratio: '16:9' },
    { id: 'uhd-24', label: '4K UHD', w: 3840, h: 2160, fps: 24, frames: 60, ratio: '16:9' },
    { id: 'cinema', label: 'Cinema', w: 2560, h: 1080, fps: 24, frames: 72, ratio: '21:9' },
    { id: 'tv-43', label: 'Clássico 4:3', w: 1440, h: 1080, fps: 24, frames: 60, ratio: '4:3' },
    { id: 'sakuga-12', label: 'On Twos', w: 1920, h: 1080, fps: 12, frames: 48, ratio: '16:9' }
  ],
  social: [
    { id: 'reels', label: 'Reels / Shorts', w: 1080, h: 1920, fps: 24, frames: 72, ratio: '9:16' },
    { id: 'tiktok-60', label: 'Vertical 60fps', w: 1080, h: 1920, fps: 60, frames: 120, ratio: '9:16' },
    { id: 'square', label: 'Quadrado', w: 1080, h: 1080, fps: 24, frames: 48, ratio: '1:1' },
    { id: 'portrait-45', label: 'Feed 4:5', w: 1080, h: 1350, fps: 24, frames: 48, ratio: '4:5' },
    { id: 'yt-30', label: 'YouTube 30fps', w: 1920, h: 1080, fps: 30, frames: 90, ratio: '16:9' },
    { id: 'gif-sticker', label: 'GIF / Sticker', w: 512, h: 512, fps: 12, frames: 24, ratio: '1:1' }
  ],
  illustration: [
    { id: 'qhd', label: 'Tela 2K', w: 2560, h: 1440, fps: 24, frames: 24, ratio: '16:9' },
    { id: 'a4-p', label: 'A4 Retrato', w: 2480, h: 3508, fps: 24, frames: 24, ratio: '5:7' },
    { id: 'a4-l', label: 'A4 Paisagem', w: 3508, h: 2480, fps: 24, frames: 24, ratio: '7:5' },
    { id: 'sq-2k', label: 'Quadrado 2K', w: 2048, h: 2048, fps: 24, frames: 24, ratio: '1:1' },
    { id: 'manga', label: 'Página HQ', w: 2000, h: 2800, fps: 24, frames: 24, ratio: '5:7' },
    { id: 'banner', label: 'Banner', w: 2560, h: 1080, fps: 24, frames: 24, ratio: '21:9' }
  ]
};

function suggestSceneName(existingNames: string[]): string {
  const used = new Set(existingNames.map((n) => n.trim().toLowerCase()));
  for (let i = 1; i <= 999; i++) {
    const candidate = `Cena_${String(i).padStart(2, '0')}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
  return `Cena_${existingNames.length + 1}`;
}

const categories = [
  { id: 'illustration', label: 'Ilustração', icon: PenTool, preset: PRESETS_BY_CATEGORY.animation[0] },
  { id: 'animation', label: 'Animação', icon: Film, preset: PRESETS_BY_CATEGORY.animation[0] },
  { id: 'storyboard', label: 'Storyboard', icon: PanelsTopLeft, preset: PRESETS_BY_CATEGORY.animation.find(p => p.id === 'sakuga-12')! }
] as const;
type Category = typeof categories[number]['id'];
type Props = { folder?:Destination; onCreate?: (action: 'warmup' | (NewSceneSettings & { workspace?: Workspace })) => void };
const presets = Object.values(PRESETS_BY_CATEGORY).flat();

export function NewProjectModal(props: Props) {
  const isOpen = useHarmonyStore(s => s.newProjectModalOpen);
  return isOpen ? <ProjectForm {...props} /> : null;
}

function ProjectForm({ onCreate,folder }: Props) {
  const batch=useBatchProjects(folder);
  const setNewProjectModalOpen = useHarmonyStore(s => s.setNewProjectModalOpen);
  const createNewScene = useHarmonyStore(s => s.createNewScene);
  const [category, setCategory] = useState<Category>(() => useStudio.getState().workspace);
  const categoryPreset = categories.find(c => c.id === category)!.preset;
  const [defaultName] = useState(() => suggestSceneName(useHarmonyStore.getState().openScenes.map(sc => sc.name)));
  const [sceneName, setSceneName] = useState(defaultName);
  const [infiniteCanvas, setInfiniteCanvas] = useState(false);
  const [dpi,setDpi] = useState('96');
  const [widthStr, setWidthStr] = useState(String(categoryPreset.w));
  const [heightStr, setHeightStr] = useState(String(categoryPreset.h));
  const [fpsStr, setFpsStr] = useState(String(categoryPreset.fps));
  const [framesStr, setFramesStr] = useState(String(categoryPreset.frames));
  const timing = useRef<HTMLDetailsElement>(null);
  const lastValidTiming = useRef({ fpsStr, framesStr });
  // Store the pair together. While typing 133, neither 1 nor 13 is a committed FPS.
  const rememberTiming = () => {
    if (timing.current && !timing.current.querySelector('input:invalid')) {
      lastValidTiming.current = { fpsStr, framesStr };
    }
  };
  useLayoutEffect(() => {
    if (!timing.current?.contains(document.activeElement)) rememberTiming();
  }, [fpsStr, framesStr]);
  const dialog = useRef<HTMLDialogElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    nameInput.current?.focus();
    nameInput.current?.select();
    return () => modal.close();
  }, []);

  const parsedWidth = useMemo(() => {
    const n = Math.round(Number(widthStr));
    return Number.isFinite(n) && n > 0 ? Math.max(64, Math.min(10240, n)) : 1920;
  }, [widthStr]);

  const parsedHeight = useMemo(() => {
    const n = Math.round(Number(heightStr));
    return Number.isFinite(n) && n > 0 ? Math.max(64, Math.min(10240, n)) : 1080;
  }, [heightStr]);

  const parsedFps = useMemo(() => {
    const n = Math.round(Number(fpsStr));
    return Number.isFinite(n) && n > 0 ? Math.max(1, Math.min(120, n)) : 24;
  }, [fpsStr]);

  const parsedFrames = useMemo(() => {
    const n = Math.round(Number(framesStr));
    return Number.isFinite(n) && n > 0 ? Math.max(1, Math.min(1000, n)) : 60;
  }, [framesStr]);

  const durationSec = (parsedFrames / parsedFps).toLocaleString('pt-BR', { maximumFractionDigits: 3 });
  const selected = presets.find(p => p.w === parsedWidth && p.h === parsedHeight && (category === 'illustration' || (p.fps === parsedFps && p.frames === parsedFrames)));

  const handleApplyPreset = (p: CanvasPreset) => {
    setWidthStr(String(p.w));
    setHeightStr(String(p.h));
    setFpsStr(String(p.fps));
    setFramesStr(String(p.frames));
  };

  const handleSwapOrientation = () => {
    setWidthStr(String(parsedHeight));
    setHeightStr(String(parsedWidth));
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const name = sceneName.trim() || defaultName;
    const workspace: Workspace = category === 'illustration' ? 'illustration' : 'animation';
    const settings = {
      name,
      width: infiniteCanvas ? 1920 : parsedWidth,
      height: infiniteCanvas ? 1080 : parsedHeight,
      fps: parsedFps,
      frames: parsedFrames,
      dpi: infiniteCanvas ? 96 : Number(dpi),
      infiniteCanvas,
      workspace
    };
    if(folder){
      if(await batch.create(settings))setNewProjectModalOpen(false);
      return;
    }
    if (onCreate) onCreate(settings);
    else {
      createNewScene(name, settings.width, settings.height, parsedFps, parsedFrames, infiniteCanvas, settings.dpi);
      if(recordingDefault()) useHarmonyStore.setState({timelapseRecording:true});
      if (useStudio.getState().workspace !== workspace) useLayoutStore.getState().select(workspace);
    }
    setNewProjectModalOpen(false);
  };

  const ratio = parsedWidth / parsedHeight;
  return (
    <dialog {...projectDrop(onCreate,()=>setNewProjectModalOpen(false),batch.busy)} ref={dialog} className="new-project" aria-labelledby="project-title"
      data-new-project-modal="true" onCancel={e=>batch.busy?e.preventDefault():setNewProjectModalOpen(false)}>
      <form className="project-form" onSubmit={handleSubmit}
        onInvalid={e => { if (timing.current && e.target instanceof Node && timing.current.contains(e.target)) timing.current.open = true; }}>
        <div className="project-body" ref={node=>{if(node)node.inert=batch.busy}}>
          <div className="project-heading">
            <h2 id="project-title">Novo projeto</h2>
            <button type="button" data-new-project-warmup="true" onClick={() => {
              if (onCreate) onCreate('warmup');
              else useHarmonyStore.getState().createWarmupScene();
              setNewProjectModalOpen(false);
            }}>
              <Flame size={16} aria-hidden />Aquecimento
            </button>
          </div>
          <div className="project-categories" role="radiogroup" aria-label="Categoria do projeto">
            {categories.map(({id, label, icon: Icon, preset}) => (
              <label key={id}>
                <input type="radio" name="category" value={id} data-new-project-category={id}
                  checked={category === id} onChange={() => {
                    // Keep custom values when changing the intended workspace.
                    if (id === 'illustration') {
                      if (timing.current?.querySelector('input:invalid')) {
                        setFpsStr(lastValidTiming.current.fpsStr);
                        setFramesStr(lastValidTiming.current.framesStr);
                      }
                    } else if (selected === categoryPreset && parsedFps === categoryPreset.fps && parsedFrames === categoryPreset.frames) handleApplyPreset(preset);
                    setCategory(id);
                  }} />
                <Icon size={16} aria-hidden />{label}
              </label>
            ))}
          </div>
          {batch.field||<label>Nome
            <input ref={nameInput} data-new-project-name="true" placeholder={defaultName} value={sceneName}
              onFocus={e => e.target.select()} onChange={e => setSceneName(e.target.value)} />
          </label>}
          <div className="project-modes" role="radiogroup" aria-label="Tipo de tela">
            <label>
              <input type="radio" name="canvas" data-new-project-fixed="true" checked={!infiniteCanvas}
                onChange={() => setInfiniteCanvas(false)} />
              <Frame size={15} aria-hidden />Tamanho fixo
            </label>
            <label>
              <input type="radio" name="canvas" data-new-project-infinite="true" checked={infiniteCanvas}
                onChange={() => setInfiniteCanvas(true)} />
              <Infinite size={18} aria-hidden />Tela infinita
            </label>
          </div>
          {infiniteCanvas ? (
            <p role="status">Desenhe em qualquer direção, sem definir o tamanho da tela.</p>
          ) : (
            <>
              <label>Predefinição
                <span className="project-format">
                  <span aria-hidden="true"><i style={{width:Math.min(19,15*ratio),height:Math.min(15,19/ratio)}} /></span>
                  <select data-new-project-preset="true" value={selected?.id || ''} onChange={e => {
                    const preset = presets.find(p => p.id === e.target.value);
                    if (!preset) return;
                    if (category === 'illustration') {
                      setWidthStr(String(preset.w));
                      setHeightStr(String(preset.h));
                    } else handleApplyPreset(preset);
                  }}>
                    {!selected && <option value="">Personalizado · {parsedWidth} × {parsedHeight} px</option>}
                    {Object.entries(PRESETS_BY_CATEGORY).map(([key, group]) => (
                      <optgroup key={key} label={{ animation: 'Animação', social: 'Redes sociais', illustration: 'Ilustração' }[key]}>
                        {group.map(p => <option key={p.id} value={p.id}>{p.label} · {p.w} × {p.h} px</option>)}
                      </optgroup>
                    ))}
                  </select>
                  <ChevronDown size={15} aria-hidden />
                </span>
              </label>
              <div className="project-fields">
                <label>Largura (px)<input required type="number" min="64" max="10240" data-new-project-width="true" value={widthStr} onChange={e => setWidthStr(e.target.value)} /></label>
                <button type="button" onClick={handleSwapOrientation} title="Trocar largura e altura" aria-label="Trocar largura e altura"><ArrowLeftRight size={15} /></button>
                <label>Altura (px)<input required type="number" min="64" max="10240" data-new-project-height="true" value={heightStr} onChange={e => setHeightStr(e.target.value)} /></label>
              </div>
              <label>Resolução (DPI)<input required type="number" min="1" max="2400" data-new-project-dpi="true" value={dpi} onChange={e=>setDpi(e.target.value)} /></label>
            </>
          )}
          <label style={{display:'flex',flexDirection:'row',alignItems:'center',gap:7}}>
            <input type="checkbox" defaultChecked={recordingDefault()} style={{width:14,height:14,accentColor:'var(--signal)'}}
              onChange={e=>localStorage.setItem('celsketch.rec.new',String(e.target.checked))}/>
            Iniciar gravando timelapse
          </label>
          {category !== 'illustration' && (
            <details key={category} ref={timing} open onBlur={rememberTiming}>
              <summary>
                <ChevronRight size={14} aria-hidden />Tempo
                <span>{parsedFps} fps · {parsedFrames} {parsedFrames === 1 ? 'quadro' : 'quadros'} · {durationSec} s</span>
              </summary>
              <div className="project-fields project-timing">
                <label>FPS<input required type="number" min="1" max="120" data-new-project-fps="true" value={fpsStr} onChange={e => setFpsStr(e.target.value)} /></label>
                <label>Quadros<input required type="number" min="1" max="1000" data-new-project-frames="true" value={framesStr} onChange={e => setFramesStr(e.target.value)} /></label>
              </div>
            </details>
          )}
        </div>
        <footer>
          <button type="button" disabled={batch.busy} onClick={() => setNewProjectModalOpen(false)}>Cancelar</button>
          <button type="submit" disabled={batch.disabled} data-new-project-create="true">{folder?batch.caption:"Criar projeto"}</button>
        </footer>
      </form>
    </dialog>
  );
};
