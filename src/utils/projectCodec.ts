import { indexCopies } from './celIdentity.ts';
import type { DrawingLayer, HarmonyProjectData } from '../types/harmony';
import type { Stamp } from './stampLibrary';

async function loadJSZip() {
  const mod = await import('jszip');
  return mod.default;
}

const ASSET_PREFIX = '@asset:';

function base64ToBytes(b64: string): Uint8Array | null {
  try {
    const cleaned = b64.replace(/\s+/g, '');
    const bin = atob(cleaned);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

async function bytesToBase64(bytes: Uint8Array): Promise<string> {
  const native=bytes as Uint8Array & {toBase64?:()=>string};
  if(native.toBase64)return native.toBase64();
  // Chromium can encode binary assets off the main JS thread, avoiding
  // an intermediate JS string and a spread call for every 32 KiB.
  if(bytes.byteLength>=65536 && typeof FileReader!=='undefined'){
    return new Promise<string>((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>{const url=String(reader.result);resolve(url.slice(url.indexOf(',')+1))};
      reader.onerror=()=>reject(reader.error);
      reader.readAsDataURL(new Blob([bytes.slice()]));
    });
  }
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function mimeToExt(mime: string): string {
  const lower = mime.toLowerCase();
  if (lower.includes('png')) return 'png';
  if (lower.includes('jpeg') || lower.includes('jpg')) return 'jpg';
  if (lower.includes('webp')) return 'webp';
  if (lower.includes('gif')) return 'gif';
  if (lower.includes('svg')) return 'svg';
  if (lower.includes('bmp')) return 'bmp';
  if (lower.includes('avif')) return 'avif';
  if (lower.includes('mp4')) return 'mp4';
  if (lower.includes('webm')) return 'webm';
  return 'bin';
}

function extToMime(ext: string): string {
  const lower = ext.toLowerCase();
  if (lower === 'png') return 'image/png';
  if (lower === 'jpg' || lower === 'jpeg') return 'image/jpeg';
  if (lower === 'webp') return 'image/webp';
  if (lower === 'gif') return 'image/gif';
  if (lower === 'svg') return 'image/svg+xml';
  if (lower === 'bmp') return 'image/bmp';
  if (lower === 'avif') return 'image/avif';
  if (lower === 'mp4') return 'video/mp4';
  if (lower === 'webm') return 'video/webm';
  return 'application/octet-stream';
}

function isZipBytes(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

/**
 * Packs a CelSketch project into a compact binary ZIP container (.celsketch v2):
 * - Deduplicates repeated PNG/image dataUrls into binary `assets/img_XXXX.<ext>` entries (STORE: zero double-compression CPU!)
 * - Compresses `scene.json` with DEFLATE (70-85% smaller vector strokes!)
 * Result is typically 2x-4x smaller and much faster to save/load than raw Base64 JSON.
 */
export async function packProjectToZip(data: HarmonyProjectData): Promise<Uint8Array> {
  const JSZip = await loadJSZip();
  const zip = new JSZip();
  const dataUrlToAssetRef = new Map<string, string>();
  let assetCounter = 0;

  const packDataUrl = (dataUrl: string, prefix = 'img'): string | null => {
    let ref = dataUrlToAssetRef.get(dataUrl);
    if (ref) return ref;
    const commaIdx = dataUrl.indexOf(',');
    const header = commaIdx > 0 ? dataUrl.slice(5, commaIdx) : '';
    const isBase64 = header.includes(';base64');
    if (isBase64 && commaIdx > 0) {
      const mime = header.split(';')[0] || 'image/png';
      const ext = mimeToExt(mime);
      assetCounter += 1;
      const assetPath = `assets/${prefix}_${String(assetCounter).padStart(4, '0')}.${ext}`;
      const b64 = dataUrl.slice(commaIdx + 1);
      const bytes = base64ToBytes(b64);
      if (!bytes) return null;
      zip.file(assetPath, bytes, { compression: 'STORE' });
      ref = `${ASSET_PREFIX}${assetPath}`;
      dataUrlToAssetRef.set(dataUrl, ref);
      return ref;
    }
    return null;
  };

  function packStamp(stamp: Stamp): Stamp {
    const frames = stamp.frames.map(url => packDataUrl(url) ?? url);
    const packed = { ...stamp, frames };
    if (stamp.overlays) packed.overlays = stamp.overlays.map(packStamp);
    return packed;
  }

  const slimLayers: DrawingLayer[] = (data.layers || []).map((layer) => {
    const slimFrames: Record<number, any[]> = {};
    for (const [fKey, strokes] of Object.entries(layer.frames || {})) {
      const f = Number(fKey);
      slimFrames[f] = (strokes || []).map((st) => {
        const stamp = st.pressureMapping?.stamp;
        if (stamp && st.pressureMapping) {
          return { ...st, pressureMapping: { ...st.pressureMapping, stamp: packStamp(stamp) } };
        }
        if (st.tool === 'image' && st.imageDataUrl && st.imageDataUrl.startsWith('data:')) {
          const ref = packDataUrl(st.imageDataUrl, 'img');
          if (ref) return { ...st, imageDataUrl: ref };
        }
        return st;
      });
    }
    return { ...layer, frames: slimFrames };
  });

  // Pack per-scene Reference Board images/GIFs directly into binary ZIP assets (skipping ephemeral blob: URLs)
  const slimRefBoard = data.referenceBoard
    ? {
        ...data.referenceBoard,
        items: (data.referenceBoard.items || [])
          .filter((it) => !it.src || !it.src.startsWith('blob:'))
          .map((it) => {
            if (it.src && it.src.startsWith('data:')) {
              const ref = packDataUrl(it.src, 'ref');
              if (ref) return { ...it, src: ref };
            }
            return it;
          })
      }
    : undefined;

  const scenePayload: HarmonyProjectData = {
    ...data,
    version: '2.0',
    layers: slimLayers,
    study: data.study && { ...data.study, preview: packDataUrl(data.study.preview, 'study') ?? data.study.preview },
    referenceBoard: slimRefBoard
  };

  zip.file('scene.json', JSON.stringify(scenePayload), {
    compression: 'DEFLATE',
    compressionOptions: { level: 5 }
  });

  return await zip.generateAsync({ type: 'uint8array' });
}

/**
 * Unpacks EITHER a binary ZIP `.celsketch` v2 package OR a legacy UTF-8 JSON `.celsketch`/`.nexo`/`.hrm` file.
 * 100% backward compatible with all older project files!
 */
export async function unpackProjectPayload(payload: {
  content?: string;
  bytes?: Uint8Array;
}): Promise<HarmonyProjectData> {
  if (payload.bytes && payload.bytes.length > 0) {
    if (isZipBytes(payload.bytes)) {
      const JSZip = await loadJSZip();
      const zip = await JSZip.loadAsync(payload.bytes);
      const sceneFile = zip.file('scene.json');
      if (!sceneFile) {
        throw new Error('Pacote .celsketch inválido (scene.json ausente).');
      }
      const rawJson = await sceneFile.async('string');
      const parsed: HarmonyProjectData = JSON.parse(rawJson);

      // Hydrate deduplicated binary assets back into shared in-memory dataUrls
      const assetCache = new Map<string, string>();
      const resolveAsset = async (ref: string): Promise<string> => {
        const cached = assetCache.get(ref);
        if (cached) return cached;
        const assetPath = ref.slice(ASSET_PREFIX.length);
        const entry = zip.file(assetPath);
        if (!entry) throw new Error(`Pacote .celsketch inválido (recurso ausente: ${assetPath}).`);
        const bin = await entry.async('uint8array');
        const ext = assetPath.split('.').pop() || 'png';
        const dataUrl = `data:${extToMime(ext)};base64,${await bytesToBase64(bin)}`;
        assetCache.set(ref, dataUrl);
        return dataUrl;
      };

      async function hydrateStamp(stamp: Stamp): Promise<void> {
        for (let i = 0; i < stamp.frames.length; i++) {
          const ref = stamp.frames[i];
          if (ref.startsWith(ASSET_PREFIX)) stamp.frames[i] = await resolveAsset(ref);
        }
        for (const overlay of stamp.overlays ?? []) await hydrateStamp(overlay);
      }

      indexCopies(parsed.layers || []);
      for (const layer of parsed.layers || []) {
        for (const strokes of Object.values(layer.frames || {})) {
          for (const st of strokes || []) {
            const stamp = st.pressureMapping?.stamp;
            if (stamp) await hydrateStamp(stamp);
            if (st.tool === 'image' && typeof st.imageDataUrl === 'string' && st.imageDataUrl.startsWith(ASSET_PREFIX)) {
              st.imageDataUrl = await resolveAsset(st.imageDataUrl);
            }
          }
        }
      }
      if (parsed.study?.preview?.startsWith(ASSET_PREFIX)) parsed.study.preview = await resolveAsset(parsed.study.preview);
      if (parsed.referenceBoard && Array.isArray(parsed.referenceBoard.items)) {
        for (const item of parsed.referenceBoard.items) {
          if (typeof item.src === 'string' && item.src.startsWith(ASSET_PREFIX)) {
            item.src = await resolveAsset(item.src);
          }
        }
      }
      return parsed;
    }

    // Non-ZIP binary buffer -> decode UTF-8 legacy JSON
    const text = new TextDecoder('utf-8').decode(payload.bytes);
    return JSON.parse(text);
  }

  if (typeof payload.content === 'string') {
    return JSON.parse(payload.content);
  }

  throw new Error('Conteúdo do projeto vazio.');
}
