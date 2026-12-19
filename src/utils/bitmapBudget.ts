import { memoryProfile, memorySliceBytes, type MemorySliceId } from './memoryGovernor.ts';

const MIB = 1024 * 1024;

// A single working bitmap is necessary even when its dimensions exceed the cache budget.
function bitmapCapacity(width: number, height: number, budgetMiB: number, limit: number) {
  const bytesPerBitmap = Math.max(1, width * height * 4);
  return Math.max(1, Math.min(limit, Math.floor(budgetMiB * MIB / bytesPerBitmap)));
}

// As fatias vêm do governador (eco/normal iguais aos valores históricos;
// alto amplia). Estes caches já nascem limitados pela fatia, sem despejo.
function sliceMiB(id: MemorySliceId, eco: boolean) {
  const profile = eco ? 'eco' : memoryProfile() === 'alto' ? 'alto' : 'normal';
  return memorySliceBytes(id, profile) / MIB;
}

export function layerCacheCapacity(width: number, height: number, eco: boolean) {
  return bitmapCapacity(width, height, sliceMiB('layerBitmaps', eco), eco ? 8 : 32);
}

export function playbackCacheLayout(width: number, height: number, eco: boolean) {
  const scale = Math.min(1, (eco ? 960 : 1280) / Math.max(width, height));
  const cw = Math.max(1, Math.round(width * scale));
  const ch = Math.max(1, Math.round(height * scale));
  return { cw, ch, maxPlaybackFrames: bitmapCapacity(cw, ch, sliceMiB('playback', eco), 120) };
}

export function studyPreviewSize(size: number, eco: boolean) {
  // Limit the temporary RGBA surface to 4 MiB in Eco, 9 MiB otherwise.
  return Math.min(eco ? 1024 : 1536, Math.max(384, Math.ceil(size)));
}
