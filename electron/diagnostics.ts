import { appendFileSync, existsSync, renameSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { App } from 'electron';

// Local diagnostics only. Never write URLs, file names, artwork, input events or exception text.
export function installDiagnostics(app: App) {
  const file = join(app.getPath('userData'), 'incidentes.txt');
  function record(event:string, processType:string, reason:string, exitCode?:number) {
    try {
      const label = ({stall:'Sem resposta', recovery:'Recuperado', exit:'Encerramento inesperado',
        fatal:'Erro fatal'} as Record<string,string>)[event] ?? event;
      const line = '['+new Date().toLocaleString('pt-BR')+'] CelSketch '+app.getVersion()+
        ' | '+processType+' | '+label+' | '+reason+(exitCode==null?'':' | Código '+exitCode)+'\r\n';
      if (existsSync(file) && statSync(file).size + Buffer.byteLength(line) > 256 * 1024)
        renameSync(file,join(app.getPath('userData'),'incidentes-anterior.txt'));
      appendFileSync(file,line,{mode:0o600});
    } catch {
      console.warn('Could not write local incident report');
    }
  }
  app.on('render-process-gone', (_event, _contents, info) => {
    if (info.reason !== 'clean-exit') record('exit','renderer',info.reason,info.exitCode);
  });
  app.on('child-process-gone', (_event,info) => {
    if (info.reason !== 'clean-exit') record('exit',info.type,info.reason,info.exitCode);
  });
  app.on('browser-window-created', (_event,win) => {
    let stalled = false;
    win.on('unresponsive', () => {
      if (!stalled) record('stall','renderer','unresponsive');
      stalled = true;
    });
    win.on('responsive', () => {
      if (stalled) record('recovery','renderer','responsive');
      stalled = false;
    });
  });
  // Observing a fatal exception must not suppress the normal crash handler.
  process.on('uncaughtExceptionMonitor', (_error,origin) => record('fatal','main',origin));
}
