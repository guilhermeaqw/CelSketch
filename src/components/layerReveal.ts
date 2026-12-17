import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { toggleDisclosure } from '../store/layerPresentation';
import type { DrawingLayer } from '../types/harmony';

// Use the document stack, since artworkLayers deliberately ignores disclosure.
export function expandPickedPath(layers: DrawingLayer[], id: string) {
  let parent = layers.find(layer => layer.id === id)?.parentId;
  if (!parent) return layers;
  const folders = new Map<string, number>();
  let duplicateIds = false;
  for (let i = 0; i < layers.length; i++) {
    const layer = layers[i];
    if (layer.type !== 'folder') continue;
    if (folders.has(layer.id)) duplicateIds = true;
    folders.set(layer.id, i);
  }
  let next = layers;
  while (parent) {
    const index = folders.get(parent);
    if (index === undefined) break;
    const folder: DrawingLayer = layers[index];
    folders.delete(parent); // Imported projects can have cyclic parent links.
    if (folder.collapsed) {
      // The first toggle creates a private copy linked to the original artwork.
      // Keep first-match toggle semantics for malformed imports with duplicate IDs.
      if (next === layers || duplicateIds) next = toggleDisclosure(next, parent);
      else next[index] = { ...folder, collapsed: false };
    }
    parent = folder.parentId;
  }
  return next;
}

type Reveal = { id: string };
const listeners = new Set<(request: Reveal) => void>();

// A pick is an interaction, even when the active ID did not change.
export function requestLayerReveal(id: string) {
  const request = { id };
  for (const notify of listeners) notify(request);
}

type Timeline = {
  rows: readonly { id: string }[];
  rulerHeight: number;
  hidden: boolean;
  sync: () => void;
};

export function revealRow(list: HTMLElement, id: string, timeline?: Timeline) {
  if (!list.clientHeight || timeline?.hidden) return null;
  if (timeline) {
    const index = timeline.rows.findIndex(row => row.id === id);
    if (index < 0) return null;
    const top = index * 26;
    const height = Math.max(26, list.clientHeight - timeline.rulerHeight);
    const next = Math.min(top, Math.max(list.scrollTop, top + 26 - height));
    if (next !== list.scrollTop) {
      list.scrollTop = next;
      timeline.sync();
    }
  }
  const row = list.querySelector<HTMLElement>(`[data-move-layer="${CSS.escape(id)}"]:not([hidden])`);
  if (!row) return timeline ? undefined : null; // Wait for the virtual window to mount.
  if (!timeline) {
    const top = list.getBoundingClientRect().top + list.clientTop;
    const rect = row.getBoundingClientRect();
    if (rect.top < top) list.scrollTop += rect.top - top;
    else if (rect.bottom > top + list.clientHeight) list.scrollTop += rect.bottom - top - list.clientHeight;
  }
  return row;
}

export function useLayerReveal(ref: RefObject<HTMLDivElement | null>, timeline?: Timeline) {
  const [request, notify] = useState<Reveal | null>(null);
  const handled = useRef<Reveal | null>(null);
  const flash = useRef<Animation | null>(null);
  useLayoutEffect(() => {
    listeners.add(notify);
    return () => {
      listeners.delete(notify);
      flash.current?.cancel();
    };
  }, []);

  // Retry after the virtualized timeline commits its new row window.
  useLayoutEffect(() => {
    if (!request || request === handled.current || !ref.current) return;
    const row = revealRow(ref.current, request.id, timeline);
    if (row === undefined) return;
    handled.current = request;
    flash.current?.cancel();
    flash.current = row?.animate([
      { boxShadow: 'inset 0 0 0 2px var(--signal)' },
      { boxShadow: 'inset 0 0 0 2px transparent' }
    ], { duration: 650, easing: 'ease-out' }) ?? null;
  });
}
