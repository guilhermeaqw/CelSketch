import { useEffect, useRef } from 'react';
import type { PostProcessSettings } from '../types/harmony';
import { DEFAULT_POST_PROCESS, POST_PROCESS_PRESETS } from '../utils/postPresets';
import { applyPostProcessToCanvas } from '../utils/postProcessUtils';
import './PostGallery.css';

const factoryLabels: Record<string, [string, string]> = {
  anime_bloom: ['Brilho de anime', 'Luzes difusas e vinheta leve'],
  impact_rgb: ['Impacto cromático', 'Separação intensa de cores e brilho forte'],
  speed_action: ['Ação e velocidade', 'Desfoque horizontal e leve separação de cores'],
  cinema_90s: ['Anime dos anos 90', 'Brilho suave, grão de filme e vinheta']
};

const keys = Object.keys(DEFAULT_POST_PROCESS) as (keyof PostProcessSettings)[];
const styles = POST_PROCESS_PRESETS.map(preset => {
  const [label, description] = factoryLabels[preset.id] ?? [preset.label, preset.desc];
  return { id: preset.id, label, description, values: { ...DEFAULT_POST_PROCESS, ...preset.settings } };
});

function capture() {
  const source = document.querySelector<HTMLCanvasElement>('canvas[data-drawing-canvas]');
  if (!source?.width || !source.height) return null;
  const scale = Math.min(1, 176 / source.width, 112 / source.height);
  const sample = document.createElement('canvas');
  sample.width = Math.max(1, Math.round(source.width * scale));
  sample.height = Math.max(1, Math.round(source.height * scale));
  const ctx = sample.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(source, 0, 0, sample.width, sample.height);
  return { sample, scale };
}

function previewSettings(p: PostProcessSettings, scale: number): PostProcessSettings {
  // Keep small displacements visible even on high-DPI stages.
  const pixels = (value = 0) => value ? Math.max(1, value * Math.max(scale, 0.22)) : 0;
  return {
    ...p,
    bloomRadius: pixels(p.bloomRadius),
    chromaticAberration: pixels(p.chromaticAberration),
    motionBlur: pixels(p.motionBlur),
    focusBlur: pixels(p.focusBlur),
    creativeSize: Math.max(3, pixels(p.creativeSize)),
    glitchShift: pixels(p.glitchShift),
    glitchSize: pixels(p.glitchSize)
  };
}

export function PostGallery({ settings, update }: {
  settings: PostProcessSettings;
  update: (patch: Partial<PostProcessSettings>) => void;
}) {
  const grid = useRef<HTMLDivElement>(null);
  const snapshot = useRef<ReturnType<typeof capture>>();

  useEffect(() => {
    if (snapshot.current === undefined) snapshot.current = capture();
    if (!snapshot.current || !grid.current) return;
    const { sample, scale } = snapshot.current;
    const targets = grid.current.querySelectorAll('canvas');
    const pending = new Map<HTMLCanvasElement, number>();
    let frame = 0;

    function renderNext() {
      frame = 0;
      const next = pending.entries().next();
      if (next.done) return;
      const [canvas, index] = next.value;
      pending.delete(canvas);
      observer?.unobserve(canvas);
      canvas.width = sample.width;
      canvas.height = sample.height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (ctx) {
        ctx.drawImage(sample, 0, 0);
        applyPostProcessToCanvas(canvas, previewSettings(styles[index].values, scale),
          { revision: {}, cpuOnly: true, write: undefined });
      }
      if (pending.size) frame = requestAnimationFrame(renderNext);
    }

    const observer = typeof IntersectionObserver === 'undefined' ? null :
      new IntersectionObserver(entries => {
        for (const entry of entries) {
          const canvas = entry.target as HTMLCanvasElement;
          if (entry.isIntersecting) pending.set(canvas, Number(canvas.dataset.index));
          else pending.delete(canvas);
        }
        if (!frame && pending.size) frame = requestAnimationFrame(renderNext);
      });
    targets.forEach((canvas, index) => {
      if (observer) observer.observe(canvas);
      else pending.set(canvas, index);
    });
    if (!observer) frame = requestAnimationFrame(renderNext);
    return () => {
      observer?.disconnect();
      cancelAnimationFrame(frame);
      pending.clear();
      targets.forEach(canvas => { canvas.width = canvas.height = 0; });
    };
  }, []);

  return (
    <div className="cs-post-factory" role="group" aria-label="Estilos de fábrica">
      <h3>Estilos de fábrica</h3>
      <div className="post-gallery" ref={grid}>
        {styles.map(({ id, label, description, values }, index) => (
          <button type="button" key={id} title={description} aria-description={description}
            aria-pressed={settings.enabled && keys.every(key =>
              (settings[key] ?? DEFAULT_POST_PROCESS[key]) === values[key])}
            onClick={() => update({ ...values })}>
            <canvas aria-hidden="true" data-index={index} width={0} height={0} />
            <span>{label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
