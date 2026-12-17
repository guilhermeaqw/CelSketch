import { useCallback, useLayoutEffect, useRef } from 'react';
import { droppedImageSources } from '../droppedImageSources';
import { embeddedVideoLimit, type createReferenceVideos } from './referenceVideos';
import type { RefGroup, RefItem } from './types';
import { readPureRef } from '../../utils/importPureRef';
import { appendBoard, readBoardFile } from './importBoard';

interface ReferenceImport {
  boardVersion: React.MutableRefObject<number>;
  items: RefItem[];
  videos: ReturnType<typeof createReferenceVideos>;
  getSpawnPos: (offset?: number) => { x: number; y: number };
  showToast: (message: string) => void;
  setItems: React.Dispatch<React.SetStateAction<RefItem[]>>;
  setGroups: React.Dispatch<React.SetStateAction<RefGroup[]>>;
  fitAllItems: () => void;
  setSelectedIds: (ids: string[]) => void;
}

export function useReferenceImport({
  boardVersion, videos, getSpawnPos, showToast, items: currentItems, setItems, setGroups, setSelectedIds, fitAllItems
}: ReferenceImport) {
  const pendingFit = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!pendingFit.current) return;
    if (currentItems.some(item => item.id === pendingFit.current)) fitAllItems();
    pendingFit.current = null;
  }, [currentItems, fitAllItems]);

  const addMediaDataUrl = useCallback(
    (dataUrl: string, kind: 'image' | 'gif', name?: string, version = boardVersion.current) => {
      const img = new Image();
      img.onerror = () => {
        if (version === boardVersion.current) showToast('Não foi possível abrir a imagem');
      };
      img.onload = () => {
        if (version !== boardVersion.current) return;
        const maxDim = 300;
        const scale = Math.min(1, maxDim / Math.max(1, img.naturalWidth, img.naturalHeight));
        const w = Math.max(64, Math.round(img.naturalWidth * scale));
        const h = Math.max(64, Math.round(img.naturalHeight * scale));
        setItems((prev) => {
          const pos = getSpawnPos(prev.length);
          const item: RefItem = {
            id: `ref-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            kind,
            src: dataUrl,
            name,
            x: pos.x,
            y: pos.y,
            w,
            h
          };
          setSelectedIds([item.id]);
          return [...prev, item];
        });
      };
      img.src = dataUrl;
    },
    [getSpawnPos, showToast]
  );

  async function importDrop(data: DataTransfer) {
    const files = Array.from(data.files).filter(file => file.size &&
      (/^(image|video)\//.test(file.type) || /\.(gif|mp4|webm|mov|m4v|pur|celsketch)$/i.test(file.name)));
    if (files.length) return readFiles(files);
    const version = boardVersion.current;
    const sources = droppedImageSources(data);
    if (sources.length) showToast('Importando imagem…');
    for (const source of sources) {
      const src = /^data:/i.test(source) ? source :
        await window.harmonyAPI?.refImportImage?.(source).catch(() => null);
      if (version !== boardVersion.current) return;
      if (src) {
        addMediaDataUrl(src, /^data:image\/gif;/i.test(src) ? 'gif' : 'image', 'Imagem da web', version);
        showToast('Imagem recebida');
        return;
      }
    }
    showToast('Imagem indisponível. Tente copiar e colar com Ctrl+V.');
  }

  const addVideo = useCallback((file: File) => {
    const version = boardVersion.current;
    videos.load(file, ({ src, width, height }) => {
      const scale = Math.min(1, 340 / Math.max(width, height));
      const id = `ref-vid-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setItems(prev => version !== boardVersion.current ? prev : [...prev, {
        id, kind: 'video', src, name: file.name, ...getSpawnPos(prev.length),
        w: Math.max(140, Math.round(width * scale)),
        h: Math.max(96, Math.round(height * scale))
      }]);
      setSelectedIds([id]);
    }, () => showToast('Formato de vídeo não suportado'));
  }, [videos, getSpawnPos, showToast]);

  const importBoard = useCallback(async (file: File) => {
    const version = boardVersion.current;
    showToast('Importando referências…');
    try {
      const { items, groups } = await readBoardFile(file, readPureRef);
      if (version !== boardVersion.current) return;
      if (!items.length) return showToast('Nenhuma referência encontrada no arquivo');
      pendingFit.current = items[0].id;
      setItems(prev => appendBoard(prev, items));
      setGroups(prev => [...prev, ...groups]);
      setSelectedIds(items.map(item => item.id));
      showToast(items.length === 1 ? '1 referência importada' : `${items.length} referências importadas`);
    } catch (error) {
      if (version === boardVersion.current) showToast(error instanceof Error && error.message.startsWith('PureRef:')
        ? error.message : 'Não foi possível importar as referências de ' + file.name);
    }
  }, [boardVersion, showToast, setItems, setGroups, setSelectedIds]);

  const readFiles = useCallback(
    (files: FileList | File[]) => {
      for (const file of Array.from(files)) {
        const lower = (file.name || '').toLowerCase();
        const isVideo =
          file.type.startsWith('video/') ||
          lower.endsWith('.mp4') ||
          lower.endsWith('.webm') ||
          lower.endsWith('.mov') ||
          lower.endsWith('.m4v');
        const isGif = file.type === 'image/gif' || lower.endsWith('.gif');
        const isImage = file.type.startsWith('image/');

        if (/\.(pur|celsketch)$/.test(lower)) {
          void importBoard(file);
        } else if (isVideo) {
          addVideo(file);
          if (file.size > embeddedVideoLimit) {
            showToast('Vídeo acima de 14 MB · disponível apenas nesta sessão');
          }
        } else if (isGif) {
          const reader = new FileReader();
          reader.onload = () => {
            if (typeof reader.result === 'string') addMediaDataUrl(reader.result, 'gif', file.name);
          };
          reader.readAsDataURL(file);
        } else if (isImage) {
          const reader = new FileReader();
          reader.onload = () => {
            if (typeof reader.result === 'string') addMediaDataUrl(reader.result, 'image', file.name);
          };
          reader.readAsDataURL(file);
        }
      }
    },
    [addMediaDataUrl, addVideo, showToast, importBoard]
  );

  return { readFiles, importDrop };
}
