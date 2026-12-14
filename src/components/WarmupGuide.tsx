import { ArrowLeft, ArrowRight } from 'lucide-react';
import { useHarmonyStore } from '../store/useHarmonyStore';
import './WarmupGuide.css';

const exercises = ['Visão geral', 'Linhas retas', 'Pontos', 'Elipses', 'Curvas em S'];

export function WarmupGuide() {
  const frame = useHarmonyStore(s => s.currentFrame);
  const total = useHarmonyStore(s => s.totalFrames);
  const go = useHarmonyStore(s => s.setCurrentFrame);
  return <nav className="warmup-guide" aria-label="Guia de aquecimento">
    <button type="button" title="Exercício anterior (←)" aria-label="Exercício anterior" disabled={frame <= 1}
      onClick={() => go(frame - 1)}><ArrowLeft size={15}/></button>
    <strong aria-live="polite">{exercises[frame-1] ?? 'Exercício'} <span>{frame}/{total}</span></strong>
    <button type="button" title="Próximo exercício (→)" aria-label="Próximo exercício" disabled={frame >= total}
      onClick={() => go(frame + 1)}><ArrowRight size={15}/></button>
    <small>Use ← e → para voltar ou avançar</small>
  </nav>;
}
