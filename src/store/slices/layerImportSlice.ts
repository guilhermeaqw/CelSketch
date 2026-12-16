import { pushHistory } from '../historyBudget';
import type { DrawingLayer, Stroke } from '../../types/harmony';
import type { HarmonySet, HarmonyState } from '../types';
import { makeSnapshot } from '../storeHelpers';
import { insertAboveActiveLayer } from '../layerInsertion';

export const createLayerImportSlice = (set: HarmonySet) => ({
  importImageLayer: (name, dataUrl, x, y, w, h, opacity = 1) =>
    set((s) => {
      const idx = s.layers.length + 1;
      const colors = ['#4f9cf9', '#f59e0b', '#10b981', '#ec4899', '#8b5cf6', '#06b6d4'];
      const imgStroke: Stroke = {
        id: `st-img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        tool: 'image',
        artLayer: 'LA',
        swatchId: 'sw-black',
        color: '#ffffff',
        size: 1,
        opacity: 1,
        smoothing: 0,
        points: [{ x, y }],
        imageDataUrl: dataUrl,
        imageX: x,
        imageY: y,
        imageW: w,
        imageH: h
      };
      const newLayer: DrawingLayer = {
        id: `layer-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        name: name || `Imported_${idx}`,
        type: 'drawing',
        visible: true,
        locked: false,
        solo: false,
        holdFrames: true,
        opacity,
        tagColor: colors[idx % colors.length],
        frames: { [s.currentFrame]: [imgStroke] },
        nodeX: 120 + (idx - 1) * 160,
        nodeY: 110
      };
      return {
        undoStack: pushHistory(s.undoStack, makeSnapshot(s)),
        redoStack: [],
        layers: insertAboveActiveLayer(s.layers, s.activeLayerId, newLayer),
        activeLayerId: newLayer.id,
        selectedLayerIds: [newLayer.id],
        isDirty: true
      };
    }),

  importArtworkLayersBatch: (items) =>
    set((s) => {
      if (!items || items.length === 0) return s;
      const colors = ['#4f9cf9', '#f59e0b', '#10b981', '#ec4899', '#8b5cf6', '#06b6d4'];
      const now = Date.now();
      const created: DrawingLayer[] = [];
      const folderIdByKey = new Map<string, string>();
      const folderIdByName = new Map<string, string>();
      items.forEach((item, i) => {
        const lid = `${item.type === 'folder' ? 'folder' : 'layer'}-${now}-${i}-${Math.random().toString(36).slice(2, 5)}`;
        const resolvedParentId = item.parentKey
          ? folderIdByKey.get(item.parentKey) || null
          : item.parentName
            ? folderIdByName.get(item.parentName) || null
            : null;
        if (item.type === 'folder') {
          if (item.folderKey) folderIdByKey.set(item.folderKey, lid);
          folderIdByName.set(item.name, lid);
          created.push({
            id: lid,
            name: item.name || `Group_${i + 1}`,
            type: 'folder',
            parentId: resolvedParentId,
            visible: item.visible ?? true,
            locked: false,
            solo: false,
            collapsed: false,
            opacity: item.opacity ?? 1,
            tagColor: '#eab308',
            frames: {},
            nodeX: 120,
            nodeY: 80
          });
        } else if (item.dataUrl) {
          const x = item.x ?? 0;
          const y = item.y ?? 0;
          const w = item.w ?? s.canvasWidth;
          const h = item.h ?? s.canvasHeight;
          const imgStroke: Stroke = {
            id: `st-img-${now}-${i}-${Math.random().toString(36).slice(2, 6)}`,
            tool: 'image',
            artLayer: 'LA',
            swatchId: 'sw-black',
            color: '#ffffff',
            size: 1,
            opacity: 1,
            smoothing: 0,
            points: [{ x, y }],
            imageDataUrl: item.dataUrl,
            imageX: x,
            imageY: y,
            imageW: w,
            imageH: h
          };
          created.push({
            id: lid,
            name: item.name || `Imported_${i + 1}`,
            type: 'drawing',
            parentId: resolvedParentId,
            visible: item.visible ?? true,
            locked: false,
            solo: false,
            holdFrames: true,
            opacity: item.opacity ?? 1,
            blendMode: item.blendMode,
            tagColor: colors[(s.layers.length + i) % colors.length],
            frames: { [s.currentFrame]: [imgStroke] },
            nodeX: 120 + i * 140,
            nodeY: 110
          });
        }
      });
      if (created.length === 0) return s;
      const firstDrawing = created.find((l) => l.type !== 'folder') || created[0];
      return {
        undoStack: pushHistory(s.undoStack, makeSnapshot(s)),
        redoStack: [],
        layers: [...created, ...s.layers],
        activeLayerId: firstDrawing.id,
        selectedLayerIds: [firstDrawing.id],
        isDirty: true
      };
    }),
} satisfies Partial<HarmonyState>);
