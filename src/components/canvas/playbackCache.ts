type PlaybackKey = {
  layersRef: unknown;
  postProcessRef: unknown;
  cameraViewMode: boolean;
  width: number;
  height: number;
  imageTick: number;
  lightTable: boolean;
  activeLayerId: string;
};

function matches(a: PlaybackKey, b: PlaybackKey) {
  return a.layersRef === b.layersRef && a.postProcessRef === b.postProcessRef &&
    a.cameraViewMode === b.cameraViewMode && a.width === b.width && a.height === b.height &&
    a.imageTick === b.imageTick && a.lightTable === b.lightTable &&
    (!a.lightTable || a.activeLayerId === b.activeLayerId);
}

export function createPlaybackCache() {
  const frames = new Map<number, HTMLCanvasElement>();
  let key: PlaybackKey | null = null;

  function release(frame: HTMLCanvasElement) {
    frame.width = 0;
    frame.height = 0;
  }

  function clear() {
    frames.forEach(release);
    frames.clear();
    key = null;
  }

  function prepare(next: PlaybackKey) {
    if (key && matches(key, next)) return;
    clear();
    key = next;
  }

  function capture(index: number, source: HTMLCanvasElement, width: number, height: number, capacity: number) {
    if (capacity < 1 || frames.has(index)) return;
    while (frames.size >= capacity) {
      const oldest = frames.entries().next().value;
      if (!oldest) break;
      frames.delete(oldest[0]);
      release(oldest[1]);
    }
    const snap = document.createElement('canvas');
    snap.width = width;
    snap.height = height;
    const context = snap.getContext('2d');
    if (!context) return;
    context.drawImage(source, 0, 0, width, height);
    frames.set(index, snap);
  }

  function canWarm(index: number, capacity: number) {
    return !frames.has(index) && frames.size < capacity;
  }

  function storeWarm(index: number, frame: HTMLCanvasElement, capacity: number) {
    if (canWarm(index, capacity)) frames.set(index, frame);
    else release(frame);
  }

  return { clear, prepare, capture, canWarm, storeWarm, get: (index: number) => frames.get(index) };
}
