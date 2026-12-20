import { unpackProjectPayload } from '../../utils/projectCodec.ts';
import { usedGroups, remapParents } from './groupTree.ts';
import { bounds } from './layout.ts';
import type { PersistedBoardState, RefItem } from './types';

type PureImage = { src: string; x: number; y: number; width: number; height: number };

function validItem(item: RefItem) {
  if (!item || typeof item.id !== 'string' || !item.id ||
      ![item.x, item.y, item.w, item.h, item.rotation ?? 0].every(Number.isFinite) ||
      item.w <= 0 || item.h <= 0 ||
      (item.links != null && !Array.isArray(item.links)) ||
      (item.name != null && typeof item.name !== 'string') ||
      (item.src != null && typeof item.src !== 'string')) return false;
  if (item.marks != null && (!Array.isArray(item.marks) || !item.marks.every(path =>
    Array.isArray(path) && path.every(point => Array.isArray(point) && point.length===2 && point.every(Number.isFinite))))) return false;
  switch (item.kind) {
    case 'text': return item.text == null || typeof item.text === 'string';
    case 'drawing': return typeof item.ink === 'string';
    case 'checklist': return Array.isArray(item.tasks) &&
      item.tasks.every(task => typeof task?.text === 'string');
    case 'image':
    case 'gif':
    case 'video': return /^data:(image\/|video\/|application\/octet-stream;)/i.test(item.src ?? '');
    default: return false;
  }
}

export async function readBoardFile(file: File, readPureRef: (data: ArrayBuffer) => Promise<PureImage[]>) {
  if (/\.pur$/i.test(file.name) && file.size > 128*1024*1024)
    throw Error('PureRef: arquivo excede 128 MiB');
  const buffer = await file.arrayBuffer();
  let board: PersistedBoardState | undefined;
  if (/\.pur$/i.test(file.name)) {
    const images = await readPureRef(buffer);
    board = {
      groups: [],
      items: images.map(({ src, x, y, width, height }, index) => ({
        id: String(index), kind: /^data:image\/gif;/i.test(src) ? 'gif' : 'image',
        src, x, y, w: width, h: height
      }))
    };
  } else {
    const project = await unpackProjectPayload({ bytes: new Uint8Array(buffer) });
    board = project.referenceBoard;
  }
  return cloneBoard(board);
}

export function cloneBoard(board?:PersistedBoardState) {
  if (!board) return { items: [], groups: [] };
  if (!Array.isArray(board.items) || !board.items.every(validItem) ||
      new Set(board.items.map(item => item.id)).size !== board.items.length) {
    throw new Error('Referências inválidas');
  }

  const ids = new Map(board.items.map(item => [item.id, crypto.randomUUID()]));
  const groupIds = new Map<string, string>();
  const groups = usedGroups(board.groups ?? [],board.items).map(group => {
    if (typeof group.name !== 'string' || typeof group.color !== 'string') throw new Error('Grupo inválido');
    const id = crypto.randomUUID();
    groupIds.set(group.id, id);
    return { ...group, id };
  });
  const items = board.items.map(item => ({
    ...item, id: ids.get(item.id)!,
    groupId: item.groupId ? groupIds.get(item.groupId) : undefined,
    links: item.links?.filter(id => ids.has(id)).map(id => ids.get(id)!)
  }));
  return { items, groups:remapParents(groups,groupIds) };
}

export function appendBoard(current: RefItem[], imported: RefItem[]) {
  if (!imported.length) return current;
  const existing = bounds(current);
  const incoming = bounds(imported);
  const dx = (current.length ? existing.maxX + 48 : 0) - incoming.minX;
  const dy = existing.minY - incoming.minY;
  return [...current, ...imported.map(item => ({ ...item, x: item.x + dx, y: item.y + dy }))];
}
