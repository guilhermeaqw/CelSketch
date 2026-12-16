import { useCallback, useRef } from 'react';
import type { createReferenceVideos } from './referenceVideos';
import { GROUP_COLORS, type RefGroup, type RefItem } from './types';

interface SelectionOptions {
  itemsRef: React.MutableRefObject<RefItem[]>;
  selectedIdsRef: React.MutableRefObject<string[]>;
  setItems: React.Dispatch<React.SetStateAction<RefItem[]>>;
  setSelectedIds: (ids: string[]) => void;
  showToast: (message: string) => void;
  groupsRef: React.MutableRefObject<RefGroup[]>;
  setGroups: React.Dispatch<React.SetStateAction<RefGroup[]>>;
  videos: ReturnType<typeof createReferenceVideos>;
}

export function useReferenceSelection({
  itemsRef, selectedIdsRef, setItems, setSelectedIds, showToast, groupsRef, setGroups, videos
}: SelectionOptions) {
  const internalClipboardRef = useRef<{
    items: RefItem[]; groups: RefGroup[]; files: Map<string, File>
  } | null>(null);

  const groupSelected = useCallback(() => {
    const sel = selectedIdsRef.current;
    if (sel.length === 0) return;
    const newGroup: RefGroup = {
      id: `grp-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      name: `Grupo ${groupsRef.current.length + 1}`,
      color: GROUP_COLORS[groupsRef.current.length % GROUP_COLORS.length]
    };
    const selSet = new Set(sel);
    setGroups((prev) => [...prev, newGroup]);
    setItems((prev) => prev.map((it) => (selSet.has(it.id) ? { ...it, groupId: newGroup.id } : it)));
    showToast(`Grupo criado (${sel.length} ${sel.length === 1 ? 'item' : 'itens'})`);
  }, [showToast]);

  const ungroupSelected = useCallback(() => {
    const selSet = new Set(selectedIdsRef.current);
    if (selSet.size === 0) return;
    const nextItems = itemsRef.current.map((it) => (selSet.has(it.id) ? { ...it, groupId: null } : it));
    const remainingGroupIds = new Set(nextItems.map((it) => it.groupId).filter(Boolean));
    setItems(nextItems);
    setGroups((prev) => prev.filter((g) => remainingGroupIds.has(g.id)));
    showToast('Itens desagrupados');
  }, [showToast]);

  const copySelectedItems = useCallback(() => {
    const selSet = new Set(selectedIdsRef.current);
    const chosen = itemsRef.current.filter((it) => selSet.has(it.id));
    if (chosen.length === 0) return;
    const usedGroupIds = new Set(chosen.map((it) => it.groupId).filter(Boolean));
    const chosenGroups = groupsRef.current.filter((g) => usedGroupIds.has(g.id));
    internalClipboardRef.current = {
      files: videos.copy(chosen),
      items: chosen.map((it) => ({ ...it })),
      groups: chosenGroups.map((g) => ({ ...g }))
    };
    showToast(`Copiado (${chosen.length} ${chosen.length === 1 ? 'item' : 'itens'})`);
  }, [showToast, videos]);

  const pasteInternalItems = useCallback(() => {
    const clip = internalClipboardRef.current;
    if (!clip || clip.items.length === 0) return false;
    const groupIdMap = new Map<string, string>();
    const clonedGroups: RefGroup[] = clip.groups.map((g, idx) => {
      const nid = `grp-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`;
      groupIdMap.set(g.id, nid);
      return { ...g, id: nid, name: `${g.name} (cópia)` };
    });
    const clonedItems: RefItem[] = clip.items.map((it, idx) => ({
      ...it,
      id: `ref-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
      x: Math.round(it.x + 26),
      y: Math.round(it.y + 26),
      groupId: it.groupId ? groupIdMap.get(it.groupId) || null : null
    }));
    videos.paste(clonedItems, clip.files);
    const ids=new Map(clip.items.map((it,i)=>[it.id,clonedItems[i].id]));
    for(const it of clonedItems)if(it.links)it.links=it.links.map(id=>ids.get(id)).filter((id):id is string=>!!id);
    internalClipboardRef.current = {
      files: videos.copy(clonedItems),
      items: clonedItems.map((it) => ({ ...it })),
      groups: clonedGroups.map((g) => ({ ...g }))
    };
    if (clonedGroups.length > 0) setGroups((prev) => [...prev, ...clonedGroups]);
    setItems((prev) => [...prev, ...clonedItems]);
    setSelectedIds(clonedItems.map((it) => it.id));
    showToast(`Colado (${clonedItems.length} ${clonedItems.length === 1 ? 'item' : 'itens'})`);
    return true;
  }, [showToast, videos]);

  const flipActiveOrAll = useCallback(() => {
    const sel = selectedIdsRef.current;
    const targets = sel.length > 0 ? new Set(sel) : new Set(itemsRef.current.map((it) => it.id));
    if (targets.size === 0) return;
    setItems((prev) => prev.map((it) => (targets.has(it.id) ? { ...it, flipX: !it.flipX } : it)));
    showToast(sel.length > 0 ? 'Espelhado horizontalmente (F1)' : 'Referências espelhadas (F1)');
  }, [showToast]);

  const rotateSelectedBy = useCallback(
    (deltaDeg: number) => {
      const sel = selectedIdsRef.current;
      const targets = sel.length > 0 ? new Set(sel) : itemsRef.current.length === 1 ? new Set([itemsRef.current[0].id]) : null;
      if (!targets || targets.size === 0) return;
      let nextAngle = 0;
      setItems((prev) =>
        prev.map((it) => {
          if (!targets.has(it.id)) return it;
          const raw = ((it.rotation || 0) + deltaDeg) % 360;
          const norm = raw > 180 ? raw - 360 : raw <= -180 ? raw + 360 : raw;
          nextAngle = Math.round(norm);
          return { ...it, rotation: norm };
        })
      );
      showToast(`Rotação: ${nextAngle}°`);
    },
    [showToast]
  );

  const resetRotationSelected = useCallback(() => {
    const sel = selectedIdsRef.current;
    const targets = sel.length > 0 ? new Set(sel) : new Set(itemsRef.current.map((it) => it.id));
    if (targets.size === 0) return;
    setItems((prev) => prev.map((it) => (targets.has(it.id) ? { ...it, rotation: 0 } : it)));
    showToast('Rotação resetada (0°)');
  }, [showToast]);

  return {
    groupSelected, ungroupSelected, copySelectedItems, pasteInternalItems,
    internalClipboardRef, flipActiveOrAll, rotateSelectedBy, resetRotationSelected
  };
}
