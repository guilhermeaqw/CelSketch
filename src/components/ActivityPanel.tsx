import { useEffect, useRef, useMemo, useState } from 'react';
import { ArrowLeft, ChevronRight, X, Search } from 'lucide-react';
import { activityKey, dayKey, duration, readActivity } from '../utils/activity';
import './ActivityPanel.css';

const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function recentWeek(days: Record<string, number>) {
  const today = new Date();
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(today);
    date.setDate(today.getDate() + index - 6);
    return { date, ms: days[dayKey(date)] || 0 };
  });
}

function WeeklyActivity({ week }: { week: ReturnType<typeof recentWeek> }) {
  const peak = Math.max(1, ...week.map(day => day.ms));
  return (
    <section className="activity-week">
      <header>
        <h2>Atividade geral · últimos 7 dias</h2>
        <strong>{duration(week.reduce((sum, day) => sum + day.ms, 0))}</strong>
      </header>
      <div className="activity-chart">
        {week.map(({ date, ms }, index) => (
          <div key={dayKey(date)} title={date.toLocaleDateString('pt-BR')}>
            <span>{duration(ms)}</span>
            <i aria-hidden="true" style={{ height: ms ? Math.max(3, ms / peak * 48) : 2 }} data-empty={!ms} />
            {index === 6 ? 'Hoje' : date.toLocaleDateString('pt-BR', { weekday: 'short' })}
          </div>
        ))}
      </div>
    </section>
  );
}

function ProjectDates({ path }: { path: string }) {
  const [dates, setDates] = useState<Awaited<ReturnType<NonNullable<Window['harmonyAPI']>['projectDates']>>>();
  useEffect(() => {
    let active = true;
    async function load() {
      const result = await window.harmonyAPI?.projectDates?.(path);
      if (active) setDates(result ?? null);
    }
    load().catch(() => { if (active) setDates(null); });
    return () => { active = false; };
  }, [path]);

  function format(ms?: number | null) {
    if (dates === undefined) return '…';
    return ms == null ? 'Indisponível' : new Date(ms).toLocaleString('pt-BR');
  }
  return (
    <dl className="activity-dates">
      <dt>Criação</dt><dd>{format(dates?.created)}</dd>
      <dt>Última modificação</dt><dd>{format(dates?.modified)}</dd>
    </dl>
  );
}

export function ProjectActivity({ current, total }: {
  current: [string, { name: string; ms: number }];
  total: number;
}) {
  const share = total ? current[1].ms / total : 0;
  const percentage = share.toLocaleString('pt-BR', { style: 'percent', maximumSignificantDigits: 3 });

  return (
    <section className="activity-card">
      <div className="activity-stats">
        <div>Tempo no projeto<strong>{duration(current[1].ms)}</strong></div>
        <div>Participação no tempo dos projetos<strong>{total ? percentage : '—'}</strong></div>
      </div>
      <div className="activity-meter" aria-hidden="true"><i style={{ width: share * 100 + '%' }} /></div>
      {!current[1].ms && <p>Sem atividade registrada para este projeto.</p>}
      {current[0].startsWith('file:')
        ? <ProjectDates key={current[0]} path={current[0].slice(5)} />
        : <p>Rascunho</p>}
    </section>
  );
}

export function ActivityPanel() {
  const [data, setData] = useState(readActivity);
  const [showAll, setShowAll] = useState(false);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    const refresh = (event: StorageEvent) => {
      if (event.key === activityKey || event.key === null) setData(readActivity());
    };
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, []);

  const projects = useMemo(() => Object.entries(data.projects)
    .filter(([id]) => id !== 'warmup')
    .sort((a, b) => b[1].ms - a[1].ms), [data]);
  const total = projects.reduce((sum, [, project]) => sum + project.ms, 0);
  const term = normalize(query.trim());
  const visible = showAll
    ? projects.filter(([, project]) => normalize(project.name).includes(term))
    : projects.slice(0, 3);
  const week = recentWeek(data.days);
  const details = useRef<HTMLDialogElement>(null);
  const current = projects.find(([id]) => id === selected);
  return (
    <section className="library-activity" aria-label="Atividade">
      <button type="button" className="activity-summary" aria-haspopup="dialog"
        onClick={() => details.current?.showModal()}>
        <span>Hoje <strong>{duration(week[6].ms)}</strong></span>
        <span>Últimos 7 dias <strong>{duration(week.reduce((sum,d) => sum+d.ms,0))}</strong></span>
        <span title="Tempo acumulado nos projetos salvos">Projetos salvos <strong>{duration(total)}</strong></span>
        <span>Detalhes <ChevronRight size={14} aria-hidden /></span>
      </button>
      <dialog ref={details} className="activity-dialog" aria-labelledby="activity-heading"
        onClose={()=>{setSelected(null);setShowAll(false);setQuery('')}}>
      <div className="activity-view">
      <div className="activity-heading">
        <h2 id="activity-heading">Atividade</h2>
        <button type="button" aria-label="Fechar detalhes" onClick={()=>details.current?.close()}><X size={17}/></button>
      </div>
      {(current || showAll) && (
        <button className="activity-link" onClick={() => current ? setSelected(null) : setShowAll(false)}>
          <ArrowLeft size={15} /> {current && showAll ? 'Todos os projetos' : 'Resumo'}
        </button>
      )}
      {(current || showAll) && <h2>{current ? current[1].name : 'Todos os projetos'}</h2>}
      {current ? (
        <ProjectActivity current={current} total={total} />
      ) : (
        <section className="activity-card">
          {showAll ? (
            <label className="activity-search">
              <Search size={16} />
              <input autoFocus type="search" placeholder="Buscar projeto" aria-label="Buscar projeto"
                value={query} onChange={event => setQuery(event.target.value)} />
            </label>
          ) : (
            <>
              <p>Aquecimento · {duration(data.projects.warmup?.ms ?? 0)}</p>
              <header>
                <h2>Tempo por projeto{projects.length>0 && <small className="project-average">Média de {duration(total/projects.length)}</small>}</h2>
                {projects.length > 0 && (
                  <button className="activity-link" onClick={() => { setQuery(''); setShowAll(true); }}>
                    Ver todos <ChevronRight size={15} />
                  </button>
                )}
              </header>
            </>
          )}
          {!visible.length && <p role="status">{projects.length ? 'Nenhum projeto encontrado.' :
            'A contagem começa quando você salva o projeto pela primeira vez.'}</p>}
          {visible.map(([id, project]) => (
            <button key={id} className="activity-row" onClick={() => setSelected(id)}
              title={project.name}>
              <span>{project.name}</span>
              <strong>{duration(project.ms)}</strong>
              <ChevronRight size={15} />
            </button>
          ))}
        </section>
      )}
      {(current || !showAll) && (
        <>
          <WeeklyActivity week={week} />
          <p>            Pausa automática após 1 min 30 s sem interação ou ao sair do editor.</p>
        </>
      )}
      </div>
      </dialog>
    </section>
  );
}
