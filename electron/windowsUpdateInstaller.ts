import { app } from 'electron';
import * as path from 'path';
import { spawn } from 'child_process';
import { rawFs } from './updateFs';
import type { InstallMode } from './updateRelease';

const fsp = rawFs.promises;

function escapePsSingleQuote(s: string): string {
  return s.replace(/'/g, "''");
}

/**
 * Spawns a PowerShell script 100% detached from Electron's process tree and 100% invisible (zero console flash).
 * Uses Windows Script Host (wscript.exe -> WshShell.Run(..., 0, False)) with full absolute System32 paths
 * because spawning powershell.exe directly with detached+windowsHide from a packaged GUI Electron app
 * gets terminated on app.quit() on Windows 10/11 before PowerShell finishes initializing.
 */
async function launchDetachedHiddenPs1(scriptPath: string): Promise<void> {
  const sysRoot = process.env.SystemRoot || 'C:\\Windows';
  const psExe = path.join(sysRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const wscriptExe = path.join(sysRoot, 'System32', 'wscript.exe');
  const vbsPath = scriptPath.replace(/\.ps1$/i, '.vbs');

  const psCmd = `"${psExe}" -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "${scriptPath}"`;
  const vbsContent = [
    'On Error Resume Next',
    'Set sh = CreateObject("WScript.Shell")',
    `sh.Run "${psCmd.replace(/"/g, '""')}", 0, False`,
    'Set fso = CreateObject("Scripting.FileSystemObject")',
    'fso.DeleteFile WScript.ScriptFullName, True'
  ].join('\r\n');

  await fsp.writeFile(vbsPath, vbsContent, 'utf-8');

  if (rawFs.existsSync(wscriptExe)) {
    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      };
      const child = spawn(wscriptExe, ['//B', '//Nologo', vbsPath], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true
      });
      child.on('error', () => done());
      child.on('spawn', () => {
        // Give wscript 350ms to fire WshShell.Run before Electron quits!
        setTimeout(done, 350);
      });
      child.unref();
      setTimeout(done, 600);
    });
    return;
  }

  // Fallback via cmd.exe start if wscript is disabled by policy
  const cmdExe = path.join(sysRoot, 'System32', 'cmd.exe');
  const child = spawn(
    cmdExe,
    ['/c', 'start', '/b', '""', psExe, '-NoProfile', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-File', scriptPath],
    { detached: true, stdio: 'ignore', windowsHide: true }
  );
  child.unref();
  await new Promise((r) => setTimeout(r, 350));
}

export async function installWindowsUpdate(
  downloadedFilePath: string,
  installMode: InstallMode
): Promise<{ ok: boolean; error?: string }> {
  const updatesDir = path.join(app.getPath('temp'), 'CelSketch-Updates');
  await fsp.mkdir(updatesDir, { recursive: true });
  const scriptPath = path.join(updatesDir, `apply_update_${Date.now()}.ps1`);
  const logPath = path.join(updatesDir, 'last_update.log');
  const pid = process.pid;

  // 1. Ultra-fast hot app.asar swap (1.4MB, ZERO setup wizard, ~1s relaunch — only asks UAC if in Program Files!)
  if (/\.asar(-pkg)?$/i.test(path.basename(downloadedFilePath))) {
    const currentExe = process.execPath;
    const resourcesDir = path.join(path.dirname(currentExe), 'resources');
    const targetAsar = path.join(resourcesDir, 'app.asar');

    const psScript = `
$ErrorActionPreference = 'SilentlyContinue'
$log = '${escapePsSingleQuote(logPath)}'
function Log($m) { Add-Content -LiteralPath $log -Value ("[" + (Get-Date -Format 'HH:mm:ss.fff') + "] " + $m) -ErrorAction SilentlyContinue }
Set-Content -LiteralPath $log -Value ("--- CelSketch Update Start " + (Get-Date -Format 's') + " ---") -ErrorAction SilentlyContinue
$parentPid = ${pid}
$exePath = '${escapePsSingleQuote(currentExe)}'
$resourcesDir = '${escapePsSingleQuote(resourcesDir)}'
$srcAsar = '${escapePsSingleQuote(downloadedFilePath)}'
$dstAsar = '${escapePsSingleQuote(targetAsar)}'

Log "Waiting for PID $parentPid and sibling processes at $exePath"
for ($i = 0; $i -lt 50; $i++) {
  $aliveMain = Get-Process -Id $parentPid -ErrorAction SilentlyContinue
  $aliveSame = Get-Process -Name 'CelSketch' -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exePath }
  if (-not $aliveMain -and -not $aliveSame) { break }
  if ($i -eq 15) {
    Log "Force-stopping lingering child processes"
    $aliveSame | Stop-Process -Force -ErrorAction SilentlyContinue
  }
  Start-Sleep -Milliseconds 150
}
Start-Sleep -Milliseconds 250

$needsAdmin = $false
try {
  $probe = Join-Path $resourcesDir ('.cs_write_test_' + [guid]::NewGuid().ToString('N'))
  [System.IO.File]::WriteAllText($probe, 'ok')
  Remove-Item -LiteralPath $probe -Force -ErrorAction SilentlyContinue
} catch {
  $needsAdmin = $true
}
Log "needsAdmin=$needsAdmin"

$swapped = $false
if ($needsAdmin) {
  $srcEsc = $srcAsar.Replace("'", "''")
  $dstEsc = $dstAsar.Replace("'", "''")
  $copyCmd = "Copy-Item -LiteralPath '$srcEsc' -Destination '$dstEsc' -Force -ErrorAction Stop"
  try {
    $proc = Start-Process -FilePath '${escapePsSingleQuote(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'))}' -ArgumentList @('-NoProfile','-WindowStyle','Hidden','-Command',$copyCmd) -Verb RunAs -Wait -PassThru -ErrorAction Stop
    if ($proc -and $proc.ExitCode -eq 0) {
      $swapped = $true
    }
  } catch {
    $swapped = $false
  }
} else {
  for ($i = 0; $i -lt 30; $i++) {
    try {
      Copy-Item -LiteralPath $srcAsar -Destination $dstAsar -Force -ErrorAction Stop
      $swapped = $true
      break
    } catch {
      Start-Sleep -Milliseconds 250
    }
  }
}
Log "swapped=$swapped"

if ($swapped) {
  Remove-Item -LiteralPath $srcAsar -Force -ErrorAction SilentlyContinue
}
if (Test-Path -LiteralPath $exePath) {
  Log "Relaunching $exePath"
  Start-Process -FilePath $exePath
}
Remove-Item -LiteralPath $MyInvocation.MyCommand.Path -Force -ErrorAction SilentlyContinue
`;
    await fsp.writeFile(scriptPath, psScript, 'utf-8');
    await launchDetachedHiddenPs1(scriptPath);
    return { ok: true };
  }

  if (installMode === 'portable' && process.env.PORTABLE_EXECUTABLE_FILE) {
    const targetExe = process.env.PORTABLE_EXECUTABLE_FILE;
    const psScript = `
$ErrorActionPreference = 'SilentlyContinue'
$parentPid = ${pid}
for ($i = 0; $i -lt 60; $i++) {
  if (-not (Get-Process -Id $parentPid -ErrorAction SilentlyContinue)) { break }
  Start-Sleep -Milliseconds 300
}
$src = '${escapePsSingleQuote(downloadedFilePath)}'
$dst = '${escapePsSingleQuote(targetExe)}'
$copied = $false
for ($i = 0; $i -lt 30; $i++) {
  try {
    Copy-Item -LiteralPath $src -Destination $dst -Force -ErrorAction Stop
    $copied = $true
    break
  } catch {
    Start-Sleep -Milliseconds 350
  }
}
if ($copied) {
  Start-Process -FilePath $dst
} else {
  Start-Process -FilePath $src
}
Remove-Item -LiteralPath $MyInvocation.MyCommand.Path -Force -ErrorAction SilentlyContinue
`;
    await fsp.writeFile(scriptPath, psScript, 'utf-8');
    await launchDetachedHiddenPs1(scriptPath);
    return { ok: true };
  }

  if (/setup/i.test(path.basename(downloadedFilePath))) {
    const currentExe = process.execPath;
    const installDir = path.dirname(currentExe);
    const defaultInstalledExe = path.join(
      process.env.LOCALAPPDATA || '',
      'Programs',
      'celsketch',
      'CelSketch.exe'
    );
    const targetDir = installMode === 'dev' ? path.dirname(defaultInstalledExe) : installDir;
    const targetExe = installMode === 'dev' ? defaultInstalledExe : currentExe;

    const psScript = `
$ErrorActionPreference = 'SilentlyContinue'
$parentPid = ${pid}
$exePath = '${escapePsSingleQuote(targetExe)}'
$targetDir = '${escapePsSingleQuote(targetDir)}'
$installer = '${escapePsSingleQuote(downloadedFilePath)}'
$fallbackExe = '${escapePsSingleQuote(defaultInstalledExe)}'

for ($i = 0; $i -lt 50; $i++) {
  $aliveMain = Get-Process -Id $parentPid -ErrorAction SilentlyContinue
  $aliveSame = Get-Process -Name 'CelSketch' -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exePath }
  if (-not $aliveMain -and -not $aliveSame) { break }
  if ($i -eq 15) {
    $aliveSame | Stop-Process -Force -ErrorAction SilentlyContinue
  }
  Start-Sleep -Milliseconds 200
}
Start-Sleep -Milliseconds 300

$needsAdmin = $false
try {
  if (Test-Path -LiteralPath $targetDir) {
    $probe = Join-Path $targetDir ('.cs_write_test_' + [guid]::NewGuid().ToString('N'))
    [System.IO.File]::WriteAllText($probe, 'ok')
    Remove-Item -LiteralPath $probe -Force -ErrorAction SilentlyContinue
  }
} catch {
  $needsAdmin = $true
}

$nsArgs = "/S /D=$targetDir"
if ($needsAdmin) {
  $proc = Start-Process -FilePath $installer -ArgumentList $nsArgs -Verb RunAs -Wait -PassThru
} else {
  $proc = Start-Process -FilePath $installer -ArgumentList $nsArgs -Wait -PassThru
  if ($proc -and $null -ne $proc.ExitCode -and $proc.ExitCode -ne 0) {
    $proc = Start-Process -FilePath $installer -ArgumentList $nsArgs -Verb RunAs -Wait -PassThru
  }
}

Start-Sleep -Milliseconds 500
if (Test-Path -LiteralPath $exePath) {
  Start-Process -FilePath $exePath
} elseif (Test-Path -LiteralPath $fallbackExe) {
  Start-Process -FilePath $fallbackExe
}
Remove-Item -LiteralPath $MyInvocation.MyCommand.Path -Force -ErrorAction SilentlyContinue
`;
    await fsp.writeFile(scriptPath, psScript, 'utf-8');
    await launchDetachedHiddenPs1(scriptPath);
    return { ok: true };
  }

  // Fallback for non-setup single executable
  const child = spawn(downloadedFilePath, [], {
    detached: true,
    stdio: 'ignore'
  });
  child.unref();
  return { ok: true };
}
