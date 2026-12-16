import { app, shell } from 'electron';
import * as https from 'https';
import * as http from 'http';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { spawn } from 'child_process';

// Use Electron's built-in 'original-fs' so .asar files are treated as ordinary files on disk
// (Node's patched fs in Electron intercepts .asar paths as virtual read-only directories and throws EPERM!)
const rawFs: typeof fs = (() => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    return require('original-fs');
  } catch {
    return fs;
  }
})();
const fsp = rawFs.promises;

export const GITHUB_OWNER = 'guilhermeaqw';
export const GITHUB_REPO = 'CelSketch';
export const RELEASES_PAGE_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;
const LATEST_MANIFEST_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest/download/latest.json`;
const API_LATEST_URL = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;

export type InstallMode = 'installed' | 'portable' | 'unpacked' | 'dev';

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string;
  updateAvailable: boolean;
  installMode: InstallMode;
  releaseName: string;
  releaseNotes: string;
  publishedAt: string;
  htmlUrl: string;
  assetName: string | null;
  assetUrl: string | null;
  assetSize: number;
  assetSha256: string | null;
  error?: string;
}

export interface DownloadProgress {
  percent: number;
  downloadedBytes: number;
  totalBytes: number;
  speedBytesPerSec: number;
  stage: 'downloading' | 'verifying';
}

export interface DownloadResult {
  ok: boolean;
  canceled?: boolean;
  filePath?: string;
  sha256Verified?: boolean;
  error?: string;
}

export function detectInstallMode(): InstallMode {
  if (!app.isPackaged) return 'dev';
  if (process.env.PORTABLE_EXECUTABLE_FILE) return 'portable';
  const exeDir = path.dirname(process.execPath);
  // electron-builder NSIS places "Uninstall CelSketch.exe" in the installation root
  try {
    const entries = rawFs.readdirSync(exeDir);
    if (entries.some((name) => /^uninstall.*\.exe$/i.test(name))) {
      return 'installed';
    }
  } catch {
    // ignore
  }
  return 'unpacked';
}

function parseSemver(raw: string): { major: number; minor: number; patch: number; pre: string } {
  const cleaned = (raw || '').trim().replace(/^v/i, '');
  const [core, ...preParts] = cleaned.split('-');
  const nums = core.split('.').map((n) => parseInt(n, 10) || 0);
  return {
    major: nums[0] || 0,
    minor: nums[1] || 0,
    patch: nums[2] || 0,
    pre: preParts.join('-')
  };
}

/** Returns > 0 if a > b, < 0 if a < b, 0 if equal */
export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (pa.major !== pb.major) return pa.major - pb.major;
  if (pa.minor !== pb.minor) return pa.minor - pb.minor;
  if (pa.patch !== pb.patch) return pa.patch - pb.patch;
  // Release version > prerelease version (e.g. 1.2.0 > 1.2.0-beta.1)
  if (!pa.pre && pb.pre) return 1;
  if (pa.pre && !pb.pre) return -1;
  return pa.pre.localeCompare(pb.pre);
}

function isAllowedGithubHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return (
    h === 'github.com' ||
    h === 'api.github.com' ||
    h.endsWith('.githubusercontent.com') ||
    h === 'githubusercontent.com'
  );
}

function sanitizeAssetFilename(name: string): string {
  const base = path.basename(name || 'CelSketch-Update.exe');
  return base.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_') || 'CelSketch-Update.exe';
}

function fetchJson(urlStr: string, timeoutMs = 12000, redirectsLeft = 6): Promise<any> {
  return new Promise((resolve, reject) => {
    let parsed: URL;
    try {
      parsed = new URL(urlStr);
    } catch {
      reject(new Error('URL inválida'));
      return;
    }
    if (parsed.protocol !== 'https:' || !isAllowedGithubHost(parsed.hostname)) {
      reject(new Error('Host não permitido'));
      return;
    }

    const isApi = parsed.hostname.toLowerCase() === 'api.github.com';
    const headers: Record<string, string> = {
      'User-Agent': `CelSketch-Launcher/${app.getVersion()}`,
      Accept: isApi ? 'application/vnd.github+json' : 'application/json, */*'
    };
    if (isApi) headers['X-GitHub-Api-Version'] = '2022-11-28';

    const req = https.get(
      parsed,
      {
        headers,
        timeout: timeoutMs
      },
      (res) => {
        const status = res.statusCode || 0;
        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume();
          if (redirectsLeft <= 0) {
            reject(new Error('Muitos redirecionamentos ao verificar atualizações.'));
            return;
          }
          const nextUrl = new URL(res.headers.location, parsed).toString();
          fetchJson(nextUrl, timeoutMs, redirectsLeft - 1).then(resolve, reject);
          return;
        }
        let body = '';
        res.setEncoding('utf-8');
        res.on('data', (chunk) => {
          body += chunk;
          if (body.length > 2 * 1024 * 1024) {
            req.destroy(new Error('Resposta muito grande'));
          }
        });
        res.on('end', () => {
          if (status === 403 && res.headers['x-ratelimit-remaining'] === '0') {
            reject(new Error('Limite de consultas da API do GitHub atingido. Tente novamente em alguns minutos.'));
            return;
          }
          if (status === 404) {
            reject(new Error('Nenhuma release publicada encontrada no GitHub.'));
            return;
          }
          if (status < 200 || status >= 300) {
            reject(new Error(`Erro HTTP ${status} ao verificar atualizações.`));
            return;
          }
          try {
            resolve(JSON.parse(body));
          } catch {
            reject(new Error('Resposta inválida do GitHub.'));
          }
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error('Tempo limite excedido ao conectar ao GitHub.'));
    });
    req.on('error', (err) => {
      reject(err);
    });
  });
}

/**
 * Resolves the latest release tag via GitHub web redirect (`github.com/.../releases/latest` -> `.../releases/tag/vX.Y.Z`).
 * Completely immune to the 60/hour `api.github.com` unauthenticated rate limit!
 */
function fetchLatestTagViaRedirect(timeoutMs = 10000): Promise<string> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(RELEASES_PAGE_URL);
    const req = https.request(
      parsed,
      {
        method: 'HEAD',
        headers: {
          'User-Agent': `CelSketch-Launcher/${app.getVersion()}`
        },
        timeout: timeoutMs
      },
      (res) => {
        res.resume();
        const loc = res.headers.location || '';
        const match = /\/releases\/tag\/([^/?#]+)/i.exec(loc);
        if (match && match[1]) {
          resolve(decodeURIComponent(match[1]));
          return;
        }
        reject(new Error(`Redirecionamento inesperado (${res.statusCode || 0})`));
      }
    );
    req.on('timeout', () => req.destroy(new Error('Tempo limite excedido ao conectar ao GitHub.')));
    req.on('error', (err) => reject(err));
    req.end();
  });
}

interface GithubAsset {
  name: string;
  browser_download_url: string;
  size: number;
  digest?: string | null;
}

function pickBestAsset(assets: GithubAsset[], installMode: InstallMode): GithubAsset | null {
  if (!Array.isArray(assets) || assets.length === 0) return null;

  if (process.platform === 'win32') {
    // Prefer ultra-fast 1.4MB hot app.asar update for installed/unpacked apps (ZERO setup wizard, ~1s update!)
    if (installMode === 'installed' || installMode === 'unpacked') {
      const localAsar = path.join(path.dirname(process.execPath), 'resources', 'app.asar');
      if (rawFs.existsSync(localAsar)) {
        const asarAsset = assets.find((a) => /\.asar$/i.test(a.name) && a.browser_download_url);
        if (asarAsset) return asarAsset;
      }
    }

    const exeAssets = assets.filter((a) => /\.exe$/i.test(a.name) && a.browser_download_url);
    if (exeAssets.length === 0) return null;
    const setupAsset = exeAssets.find((a) => /setup/i.test(a.name));
    const portableAsset = exeAssets.find((a) => !/setup/i.test(a.name));
    if (installMode === 'portable') {
      return portableAsset || setupAsset || exeAssets[0];
    }
    return setupAsset || portableAsset || exeAssets[0];
  }

  // Linux fallback
  const appImage = assets.find((a) => /\.appimage$/i.test(a.name));
  const deb = assets.find((a) => /\.deb$/i.test(a.name));
  return appImage || deb || null;
}

function buildReleaseResult(
  data: any,
  currentVersion: string,
  installMode: InstallMode
): UpdateCheckResult {
  const tagName = String(data.tag_name || data.tag || '').trim();
  const latestVersion = String(data.version || tagName.replace(/^v/i, '') || currentVersion).replace(/^v/i, '');
  const updateAvailable = compareSemver(latestVersion, currentVersion) > 0;
  const asset = pickBestAsset(data.assets || [], installMode);

  let assetSha256: string | null = null;
  if (asset?.digest && typeof asset.digest === 'string') {
    const m = /^sha256:([a-f0-9]{64})$/i.exec(asset.digest.trim());
    if (m) assetSha256 = m[1].toLowerCase();
  }

  return {
    currentVersion,
    latestVersion,
    updateAvailable,
    installMode,
    releaseName: String(data.name || `CelSketch v${latestVersion}`),
    releaseNotes: String(data.body || data.notes || ''),
    publishedAt: String(data.published_at || data.publishedAt || ''),
    htmlUrl: String(data.html_url || data.htmlUrl || `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases/tag/v${latestVersion}`),
    assetName: asset?.name || null,
    assetUrl: assetSha256 ? asset?.browser_download_url || null : null,
    assetSize: Number(asset?.size) || 0,
    assetSha256
  };
}

// Only the main process can associate a release asset with its expected digest.
let checkedAsset: Pick<UpdateCheckResult, 'assetUrl' | 'assetName' | 'assetSha256'> | null = null;
let verifiedFile: { path: string; digest: string } | null = null;

export async function checkForUpdates(): Promise<UpdateCheckResult> {
  const result = await resolveRelease();
  checkedAsset = result.updateAvailable && result.assetSha256 ? {
    assetUrl: result.assetUrl, assetName: result.assetName, assetSha256: result.assetSha256
  } : null;
  return result;
}

async function resolveRelease(): Promise<UpdateCheckResult> {
  const currentVersion = app.getVersion();
  const installMode = detectInstallMode();

  let legacy: UpdateCheckResult | undefined;
  try {
    const manifest = await fetchJson(LATEST_MANIFEST_URL, 10000);
    if (manifest && (manifest.version || manifest.tag_name || manifest.tag)) {
      legacy = buildReleaseResult(manifest, currentVersion, installMode);
      if (!legacy.updateAvailable || legacy.assetSha256) return legacy;
    }
  } catch {
    // Older releases may have no manifest.
  }

  // Fetch a complete asset from GitHub. Never attach a digest to a guessed URL.
  try {
    const data = await fetchJson(API_LATEST_URL, 12000);
    const api = buildReleaseResult(data, currentVersion, installMode);
    if (legacy && compareSemver(api.latestVersion, legacy.latestVersion) < 0) return legacy;
    return api;
  } catch (err: any) {
    if (legacy) return legacy;
    try {
      const tag = await fetchLatestTagViaRedirect(10000);
      return buildReleaseResult({ tag_name: tag, assets: [] }, currentVersion, installMode);
    } catch {
      // Preserve the API error if the notification-only fallback also failed.
    }
    const msg =
      err?.code === 'ENOTFOUND' || err?.code === 'EAI_AGAIN' || err?.code === 'ENETUNREACH'
        ? 'Sem conexão com a internet. Você pode abrir o CelSketch normalmente.'
        : err?.message || 'Não foi possível verificar atualizações.';
    return {
      currentVersion,
      latestVersion: currentVersion,
      updateAvailable: false,
      installMode,
      releaseName: `CelSketch v${currentVersion}`,
      releaseNotes: '',
      publishedAt: '',
      htmlUrl: RELEASES_PAGE_URL,
      assetName: null,
      assetUrl: null,
      assetSize: 0,
      assetSha256: null,
      error: msg
    };
  }
}

let activeDownloadReq: http.ClientRequest | null = null;
let activeDownloadToken = 0;

export function cancelActiveDownload(): void {
  activeDownloadToken += 1;
  if (activeDownloadReq) {
    try {
      activeDownloadReq.destroy();
    } catch {
      // ignore
    }
    activeDownloadReq = null;
  }
}

export async function downloadUpdate(
  assetUrl: string,
  assetName: string,
  expectedSha256: string | null,
  onProgress: (p: DownloadProgress) => void
): Promise<DownloadResult> {
  const digest = checkedAsset?.assetSha256;
  if (!digest || !checkedAsset || checkedAsset.assetUrl !== assetUrl || checkedAsset.assetName !== assetName ||
      typeof expectedSha256 !== 'string' || expectedSha256.toLowerCase() !== digest) {
    return { ok: false, error: 'SHA-256 ausente ou diferente do publicado. Verifique as atualizações novamente.' };
  }
  cancelActiveDownload();
  verifiedFile = null;
  const myToken = ++activeDownloadToken;
  const isCanceled = () => myToken !== activeDownloadToken;

  const updatesDir = path.join(app.getPath('temp'), 'CelSketch-Updates');
  await fsp.mkdir(updatesDir, { recursive: true });
  const rawSafeName = sanitizeAssetFilename(assetName);
  // Never store downloaded temp file ending with '.asar' so nothing in Electron or AV hooks intercepts it
  const safeName = /\.asar$/i.test(rawSafeName) ? `${rawSafeName}-pkg` : rawSafeName;
  const finalPath = path.join(updatesDir, safeName);
  const partPath = `${finalPath}.${myToken}.part`;
  const verified = (): DownloadResult => {
    if (isCanceled()) return { ok: false, canceled: true };
    verifiedFile = { path: finalPath, digest };
    return { ok: true, filePath: finalPath, sha256Verified: true };
  };

  // If already downloaded and SHA-256 matches, reuse immediately!
  if (rawFs.existsSync(finalPath)) {
    try {
      const existingHash = await computeFileSha256(finalPath);
      if (existingHash === digest) {
        const stat = await fsp.stat(finalPath);
        onProgress({
          percent: 100,
          downloadedBytes: stat.size,
          totalBytes: stat.size,
          speedBytesPerSec: 0,
          stage: 'verifying'
        });
        return verified();
      }
    } catch {
      // proceed with fresh download
    }
  }

  return new Promise<DownloadResult>((resolve) => {
    const startRequest = (urlStr: string, redirectDepth: number) => {
      if (isCanceled()) {
        resolve({ ok: false, canceled: true });
        return;
      }
      if (redirectDepth > 6) {
        resolve({ ok: false, error: 'Muitos redirecionamentos durante o download.' });
        return;
      }

      let parsed: URL;
      try {
        parsed = new URL(urlStr);
      } catch {
        resolve({ ok: false, error: 'URL de download inválida.' });
        return;
      }
      if (parsed.protocol !== 'https:' || !isAllowedGithubHost(parsed.hostname)) {
        resolve({ ok: false, error: `Origem de download não permitida: ${parsed.hostname}` });
        return;
      }

      const req = https.get(
        parsed,
        {
          headers: {
            'User-Agent': `CelSketch-Launcher/${app.getVersion()}`,
            Accept: 'application/octet-stream'
          },
          timeout: 30000
        },
        (res) => {
          const status = res.statusCode || 0;
          if (status >= 300 && status < 400 && res.headers.location) {
            res.resume();
            const nextUrl = new URL(res.headers.location, parsed).toString();
            startRequest(nextUrl, redirectDepth + 1);
            return;
          }
          if (status < 200 || status >= 300) {
            res.resume();
            resolve({ ok: false, error: `Falha no download (HTTP ${status}).` });
            return;
          }

          const totalBytes = parseInt(String(res.headers['content-length'] || '0'), 10) || 0;
          let downloadedBytes = 0;
          const hash = crypto.createHash('sha256');
          const fileStream = rawFs.createWriteStream(partPath);

          let lastEmitTime = Date.now();
          let lastSampleTime = Date.now();
          let lastSampleBytes = 0;
          let speedBytesPerSec = 0;
          let finished = false;
          let streamErrored = false;

          const cleanupPart = () => {
            try {
              fileStream.close();
            } catch {
              // ignore
            }
            try {
              if (rawFs.existsSync(partPath)) rawFs.unlinkSync(partPath);
            } catch {
              // ignore
            }
          };

          const finishWith = (result: DownloadResult) => {
            if (finished) return;
            finished = true;
            activeDownloadReq = null;
            resolve(result);
          };

          res.on('data', (chunk: Buffer) => {
            if (isCanceled()) {
              req.destroy();
              cleanupPart();
              finishWith({ ok: false, canceled: true });
              return;
            }
            downloadedBytes += chunk.length;
            hash.update(chunk);

            const now = Date.now();
            const dtSample = now - lastSampleTime;
            if (dtSample >= 400) {
              speedBytesPerSec = Math.round(((downloadedBytes - lastSampleBytes) * 1000) / dtSample);
              lastSampleTime = now;
              lastSampleBytes = downloadedBytes;
            }

            if (now - lastEmitTime >= 80 || (totalBytes > 0 && downloadedBytes >= totalBytes)) {
              lastEmitTime = now;
              const percent = totalBytes > 0 ? Math.min(99, Math.round((downloadedBytes / totalBytes) * 100)) : 0;
              onProgress({
                percent,
                downloadedBytes,
                totalBytes,
                speedBytesPerSec,
                stage: 'downloading'
              });
            }
          });

          res.pipe(fileStream);

          // Wait for 'close' (not 'finish') so Windows has 100% released the file handle before rename!
          fileStream.on('close', async () => {
            if (streamErrored || finished) return;
            if (isCanceled()) {
              cleanupPart();
              finishWith({ ok: false, canceled: true });
              return;
            }
            // Reject truncated/incomplete responses before ever overwriting app.asar!
            if (!res.complete || downloadedBytes <= 0 || (totalBytes > 0 && downloadedBytes !== totalBytes)) {
              cleanupPart();
              finishWith({
                ok: false,
                error: 'Download incompleto ou interrompido. Tente novamente.'
              });
              return;
            }
            try {
              onProgress({
                percent: 100,
                downloadedBytes,
                totalBytes: totalBytes || downloadedBytes,
                speedBytesPerSec: 0,
                stage: 'verifying'
              });
              const digestHex = hash.digest('hex').toLowerCase();
              if (digestHex !== digest) {
                cleanupPart();
                finishWith({
                  ok: false,
                  error: 'Falha na verificação de integridade (SHA-256). Tente baixar novamente.'
                });
                return;
              }
              try {
                if (rawFs.existsSync(finalPath)) await fsp.unlink(finalPath);
              } catch {
                // ignore
              }
              // Retry rename briefly in case Windows Defender scans the newly closed .part file
              let renamed = false;
              for (let attempt = 0; attempt < 6; attempt++) {
                try {
                  await fsp.rename(partPath, finalPath);
                  renamed = true;
                  break;
                } catch {
                  await new Promise((r) => setTimeout(r, 120));
                }
              }
              if (!renamed) {
                await fsp.copyFile(partPath, finalPath);
                try {
                  await fsp.unlink(partPath);
                } catch {
                  // ignore
                }
              }
              finishWith(verified());
            } catch (err: any) {
              cleanupPart();
              finishWith({ ok: false, error: err?.message || 'Erro ao finalizar arquivo baixado.' });
            }
          });

          fileStream.on('error', (err) => {
            streamErrored = true;
            cleanupPart();
            finishWith({ ok: false, error: err?.message || 'Erro ao gravar atualização no disco.' });
          });

          res.on('error', (err) => {
            streamErrored = true;
            cleanupPart();
            if (isCanceled()) {
              finishWith({ ok: false, canceled: true });
            } else {
              finishWith({ ok: false, error: err?.message || 'Conexão interrompida durante o download.' });
            }
          });
        }
      );

      activeDownloadReq = req;
      req.on('timeout', () => {
        req.destroy(new Error('Tempo limite excedido durante o download.'));
      });
      req.on('error', (err) => {
        if (activeDownloadReq === req) activeDownloadReq = null;
        if (isCanceled()) {
          resolve({ ok: false, canceled: true });
        } else {
          resolve({ ok: false, error: err?.message || 'Erro de rede durante o download.' });
        }
      });
    };

    startRequest(assetUrl, 0);
  });
}

function computeFileSha256(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = rawFs.createReadStream(filePath);
    stream.on('data', (d) => hash.update(d));
    stream.on('end', () => resolve(hash.digest('hex').toLowerCase()));
    stream.on('error', reject);
  });
}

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

export async function installDownloadedUpdate(
  downloadedFilePath: string,
  installMode: InstallMode
): Promise<{ ok: boolean; error?: string }> {
  if (!downloadedFilePath || !rawFs.existsSync(downloadedFilePath)) {
    return { ok: false, error: 'Arquivo de atualização não encontrado.' };
  }
  // The editor may remain open for hours between download and installation.
  const file = verifiedFile;
  if (!file || file.path !== downloadedFilePath ||
      await computeFileSha256(downloadedFilePath).catch(() => null) !== file.digest ||
      verifiedFile !== file) {
    return { ok: false, error: 'Integridade do arquivo não confirmada (SHA-256). Baixe a atualização novamente.' };
  }

  if (process.platform !== 'win32') {
    await shell.openPath(downloadedFilePath);
    return { ok: true };
  }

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
