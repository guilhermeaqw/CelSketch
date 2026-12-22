import { memoryProfile, memorySliceBytes } from './memoryGovernor.ts';

function bitmapProfile(eco: boolean) {
  return eco ? 'eco' : memoryProfile();
}

// A single working bitmap is necessary even when its dimensions exceed the cache budget.
function bitmapCapacity(width: number, height: number, budgetBytes: number, limit: number) {
  const bytesPerBitmap = Math.max(1, width * height * 4);
  return Math.max(1, Math.min(limit, Math.floor(budgetBytes / bytesPerBitmap)));
}

export function layerCacheCapacity(width: number, height: number, eco: boolean) {
  const profile = bitmapProfile(eco);
  return bitmapCapacity(width, height, memorySliceBytes('layerBitmaps', profile), profile === 'eco' ? 8 : 32);
}

// In a still composition, a clip group and the layers that blend into it
// must coexist. Borrow only idle playback space, at most one layer slice.
export function paintingCapacity(width:number, height:number, eco:boolean, playbackBytes:number) {
  const profile = bitmapProfile(eco);
  const base = layerCacheCapacity(width,height,eco);
  if (profile === 'eco' || base >= 12 || !(playbackBytes >= 0)) return base;
  const layer = memorySliceBytes('layerBitmaps',profile);
  const spare = Math.max(0,memorySliceBytes('playback',profile)-playbackBytes);
  return bitmapCapacity(width,height,layer+Math.min(layer,spare),12);
}

export function playbackCacheLayout(width: number, height: number, eco: boolean) {
  const profile = bitmapProfile(eco);
  const scale = Math.min(1, (profile === 'eco' ? 960 : 1280) / Math.max(width, height));
  const cw = Math.max(1, Math.round(width * scale));
  const ch = Math.max(1, Math.round(height * scale));
  return { cw, ch, maxPlaybackFrames: bitmapCapacity(cw, ch, memorySliceBytes('playback', profile), 120) };
}

export function studyPreviewSize(size: number, eco: boolean) {
  // Limit the temporary RGBA surface to 4 MiB in Eco, 9 MiB otherwise.
  return Math.min(bitmapProfile(eco) === 'eco' ? 1024 : 1536, Math.max(384, Math.ceil(size)));
}
