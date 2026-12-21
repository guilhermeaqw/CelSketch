import { app } from 'electron';
import { fetchJson, fetchLatestTagViaRedirect } from './releaseRequests';
import * as path from 'path';
import { rawFs } from './updateFs';

export { isAllowedGithubHost } from './releaseRequests';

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

// The install mode cannot change while the app runs, but this used to do a
// synchronous directory listing on the main process for every update check.
let cachedInstallMode: InstallMode | undefined;
export function detectInstallMode(): InstallMode {
  if (cachedInstallMode) return cachedInstallMode;
  cachedInstallMode = ((): InstallMode => {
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
  })();
  return cachedInstallMode;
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

export async function resolveRelease(): Promise<UpdateCheckResult> {
  const currentVersion = app.getVersion();
  const installMode = detectInstallMode();

  let legacy: UpdateCheckResult | undefined;
  try {
    const manifest = await fetchJson(LATEST_MANIFEST_URL+'?t='+Math.floor(Date.now()/60000), 10000);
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
      const tag = await fetchLatestTagViaRedirect(RELEASES_PAGE_URL, 10000);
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
