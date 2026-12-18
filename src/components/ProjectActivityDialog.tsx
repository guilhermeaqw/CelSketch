import { useLayoutEffect, useRef, useState } from 'react';
import { readActivity } from '../utils/activity';
import { ProjectActivity } from './ActivityPanel';
import './ProjectActivityDialog.css';

interface Props {
  path: string;
  title: string;
  busy?: boolean;
  open: () => void;
  close: () => void;
}

export function ProjectActivityDialog({ path, title, busy, open, close }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [{ projects }] = useState(readActivity);
  const id = 'file:' + path;
  const total = Object.entries(projects).reduce((sum, [key, project]) =>
    key === 'warmup' ? sum : sum + project.ms, 0);

  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  return (
    <dialog className="recent-activity" ref={dialog} aria-labelledby="recent-title"
      onCancel={close} onClick={event => {
        if (event.target === event.currentTarget) close();
      }}>
      <div className="activity-view">
        <h2>Atividade do projeto</h2>
        <h1 id="recent-title">{title}</h1>
        <ProjectActivity current={[id, projects[id] ?? { name: title, ms: 0 }]} total={total} />
        <footer>
          <button onClick={close}>Fechar</button>
          <button autoFocus disabled={busy} onClick={() => {
            close();
            open();
          }}>Abrir projeto</button>
        </footer>
      </div>
    </dialog>
  );
}
