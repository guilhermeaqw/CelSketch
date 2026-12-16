import type { ClientRequest, IncomingMessage } from 'http';
import * as crypto from 'crypto';
import { rawFs } from './updateFs';

const fsp = rawFs.promises;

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

interface Transfer {
  partPath: string;
  finalPath: string;
  digest: string;
  isCanceled: () => boolean;
  onProgress: (progress: DownloadProgress) => void;
  verified: () => DownloadResult;
  complete: (result: DownloadResult) => void;
}

export function receiveUpdate(req: ClientRequest, res: IncomingMessage, transfer: Transfer) {
  const { partPath, finalPath, digest, isCanceled, onProgress, verified, complete } = transfer;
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
    complete(result);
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
