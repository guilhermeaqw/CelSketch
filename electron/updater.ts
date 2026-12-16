import { app, shell } from 'electron';
import * as https from 'https';
import * as http from 'http';
import * as path from 'path';
import * as crypto from 'crypto';
import { rawFs } from './updateFs';
import { resolveRelease, isAllowedGithubHost, type InstallMode, type UpdateCheckResult } from './updateRelease';
import { installWindowsUpdate } from './windowsUpdateInstaller';
import { receiveUpdate, type DownloadProgress, type DownloadResult } from './updateTransfer';

export type { DownloadProgress, DownloadResult };

export {
  GITHUB_OWNER, GITHUB_REPO, RELEASES_PAGE_URL, compareSemver, detectInstallMode,
  type InstallMode, type UpdateCheckResult
} from './updateRelease';

const fsp = rawFs.promises;
function sanitizeAssetFilename(name: string): string {
  const base = path.basename(name || 'CelSketch-Update.exe');
  return base.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_') || 'CelSketch-Update.exe';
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

          receiveUpdate(req, res, {
            partPath,
            finalPath,
            digest,
            isCanceled,
            onProgress,
            verified,
            complete(result) {
              activeDownloadReq = null;
              resolve(result);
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

  return installWindowsUpdate(downloadedFilePath, installMode);
}
