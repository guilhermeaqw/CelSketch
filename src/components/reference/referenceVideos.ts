import type { RefItem } from './types';

type Source = Pick<RefItem, 'src'>;
type VideoInfo = { src: string; width: number; height: number };
export const embeddedVideoLimit = 14 * 1024 * 1024;

export function detachVideo(video: HTMLVideoElement) {
  video.pause();
  video.removeAttribute('src');
  video.load();
}

// One owner per ReferenceWindow. Cards share URLs, but never own them.
export function createReferenceVideos() {
  const owned = new Map<string, File>();
  const pending = new Set<() => void>();
  let displayed = new Set<string>();

  function create(file: File) {
    const src = URL.createObjectURL(file);
    owned.set(src, file);
    return src;
  }

  function release(src: string) {
    if (owned.delete(src)) URL.revokeObjectURL(src);
  }

  function load(file: File, ready: (info: VideoInfo) => void, failed: () => void) {
    const probe = document.createElement('video');
    let reader: FileReader | undefined;
    let src = '';
    function finish(success: boolean) {
      if (!pending.delete(cancel)) return;
      if (reader) {
        reader.onload = reader.onerror = reader.onabort = null;
        if (reader.readyState === FileReader.LOADING) reader.abort();
      }
      probe.onloadedmetadata = probe.onerror = null;
      if (src) detachVideo(probe);
      if (!success) release(src);
    }
    function cancel() { finish(false); }
    function fail() {
      if (!pending.has(cancel)) return;
      cancel();
      failed();
    }
    function inspect(value: string) {
      if (!pending.has(cancel)) return;
      if (!value) return fail();
      src = value;
      probe.preload = 'metadata';
      probe.onloadedmetadata = () => {
        if (!pending.has(cancel)) return;
        const info = { src, width: probe.videoWidth || 320, height: probe.videoHeight || 180 };
        finish(true);
        ready(info);
      };
      probe.onerror = fail;
      probe.src = src;
    }
    pending.add(cancel);
    try {
      if (file.size > embeddedVideoLimit) {
        inspect(create(file));
      } else {
        reader = new FileReader();
        reader.onload = () => inspect(typeof reader?.result === 'string' ? reader.result : '');
        reader.onerror = reader.onabort = fail;
        reader.readAsDataURL(file);
      }
    } catch {
      fail();
    }
  }

  function sync(items: readonly Source[]) {
    if (!owned.size) return;
    // An unrelated render can precede the first commit of an imported card.
    const next = new Set<string>();
    for (const { src } of items) if (src && owned.has(src)) next.add(src);
    for (const src of displayed) if (!next.has(src)) release(src);
    displayed = next;
  }

  // Clipboard lifetime is independent of the board. Recreate a URL only if
  // the original was removed, sharing the replacement across pasted copies.
  function copy(items: readonly Source[]) {
    const files = new Map<string, File>();
    for (const { src } of items) {
      const file = src && owned.get(src);
      if (src && file) files.set(src, file);
    }
    return files;
  }

  function paste(items: Source[], files: ReadonlyMap<string, File>) {
    const replacements = new Map<string, string>();
    for (const item of items) {
      const src = item.src;
      if (!src || owned.has(src)) continue;
      const file = files.get(src);
      if (!file) continue;
      if (!replacements.has(src)) replacements.set(src, create(file));
      item.src = replacements.get(src);
    }
  }

  function reset() {
    for (const cancel of pending) cancel();
    for (const src of owned.keys()) release(src);
    displayed.clear();
  }

  return { load, sync, copy, paste, reset };
}
