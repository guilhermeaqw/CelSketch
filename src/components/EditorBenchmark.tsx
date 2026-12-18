import { useEffect, useRef, useState } from 'react';
import { rounds, runBenchmark, type Score } from '../utils/editorBenchmark';

export function EditorBenchmark() {
  const cancel = useRef<(()=>void)|undefined>(undefined);
  const [results,setResults] = useState<Score[]|null>();
  const [round,setRound] = useState<number>();
  useEffect(()=>()=>cancel.current?.(),[]);
  function toggle() {
    if (cancel.current) {
      cancel.current();
      cancel.current = undefined;
      setRound(undefined);
      return;
    }
    setResults(undefined);
    setRound(0);
    cancel.current = runBenchmark(setRound, scores=>{
      cancel.current = undefined;
      setRound(undefined);
      setResults(scores);
    });
  }
  return <section className="editor-benchmark">
    <button type="button" onClick={toggle}>
      {round!==undefined ? 'Cancelar teste · '+round+'/'+rounds : results ? 'Repetir benchmark' : 'Iniciar benchmark'}
    </button>
    <small>Teste isolado · 512 × 512 · 30 rodadas · 8 sobreposições</small>
    {round!==undefined && <progress aria-label="Rodadas" max={rounds} value={round}/>}
    {results===null && <small role="alert">O teste falhou ao conferir os pixels. Tente novamente.</small>}
    {results && <table aria-label="Resultados do benchmark em milissegundos">
      <thead><tr><th>Etapa (ms)</th><th>Mediana</th><th title="95% das amostras ficaram até este valor">P95</th><th>Pico</th></tr></thead>
      <tbody>{results.map(row=><tr key={row.task}><td>{row.task}</td>
        {[row.median,row.p95,row.max].map((v,i)=><td key={i}>{v.toFixed(2).replace('.',',')}</td>)}
      </tr>)}</tbody>
    </table>}
  </section>;
}
