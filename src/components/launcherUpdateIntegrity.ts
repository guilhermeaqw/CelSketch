import type { UpdateCheckResult } from '../types/harmony';

export function hasVerifiedSource(info?: UpdateCheckResult | null) {
  return Boolean(info?.assetUrl && info.assetName && typeof info.assetSha256 === 'string' &&
    /^[a-f0-9]{64}$/i.test(info.assetSha256));
}

// Older IPC implementations may omit sha256Verified even on a successful transfer.
export function verifiedDownloadPath(result: {ok: boolean; filePath?: string; sha256Verified?: boolean}) {
  return result.ok && result.sha256Verified === true && result.filePath ? result.filePath : null;
}
