import { freemem } from 'node:os';
import { installActivityLog } from './activityLog';
import { app, ipcMain } from 'electron';
import { spawn, type ChildProcess } from 'node:child_process';
import { join } from 'node:path';

let worker: ChildProcess | undefined;
let lastGpu: { pid: number; at: number; value: number } | undefined;
let expires: NodeJS.Timeout | undefined;
let activePid = 0;

function stop() {
  clearTimeout(expires);
  worker?.kill();
  worker = undefined;
  lastGpu = undefined;
}

// Read the busiest engine of Chromium's GPU process. Missing counters are not zero usage.
function gpuLoad(pid: number) {
  if (!pid || process.platform !== 'win32' || !process.env.SystemRoot) return null;
  if (pid !== activePid) stop();
  activePid = pid;
  clearTimeout(expires);
  expires = setTimeout(stop, 5000);
  if (!worker) {
    const shell = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const command = "$ErrorActionPreference='Stop';while($true){" +
      "$v=Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine " +
      "-Filter \"Name LIKE 'pid_" + pid + "_%'\" | Where-Object { $_.Name.StartsWith('pid_" + pid + "_') } " +
      "| Measure-Object -Property UtilizationPercentage -Maximum;" +
      "if($v.Count){[Console]::WriteLine($v.Maximum)};Start-Sleep -Seconds 2}";
    const proc = spawn(shell, ['-NoProfile','-NonInteractive','-Command',command],
      { windowsHide:true, stdio:['ignore','pipe','ignore'] });
    worker = proc;
    let buffer = '';
    proc.stdout.setEncoding('utf8').on('data', chunk => {
      const lines = (buffer + chunk).split(/\r?\n/);
      buffer = lines.pop() ?? '';
      for (const line of lines) if (worker === proc && /^\d+$/.test(line))
        lastGpu = { pid, at: Date.now(), value: Math.min(100, Number(line)) };
    });
    const closed = () => { if (worker === proc) worker = undefined; };
    proc.once('error', closed);
    proc.once('exit', closed);
  }
  return lastGpu?.pid === pid && Date.now() - lastGpu.at < 5000 ? lastGpu.value : null;
}

export function registerMonitor() {
  const sample = installActivityLog();
  app.once('will-quit', stop);
  ipcMain.handle('monitor:sample', event => {
    const all = app.getAppMetrics();
    const editor = all.find(p => p.pid === event.sender.getOSProcessId());
    const gpu = all.find(p => p.type === 'GPU');
    const features = app.getGPUFeatureStatus() as { canvas?:string; '2d_canvas'?:string };
    const metrics = {
      availableRam:Math.round(freemem()/1048576),
      cpu: all.reduce((sum, p) => sum + p.cpu.percentCPUUsage, 0),
      ram: editor ? Math.round(editor.memory.workingSetSize / 1024) : null,
      gpu: gpuLoad(gpu?.pid ?? 0),
      accelerated: (features.canvas ?? features['2d_canvas']) === 'enabled'
    };
    return {...metrics,totalRam:sample(event.sender,metrics)};
  });
}
