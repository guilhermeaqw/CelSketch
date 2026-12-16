import { pushHistory } from '../historyBudget';
import { CAMERA_EFFECT_PRESETS, getInterpolatedCamera } from '../../utils/cameraUtils';
import type { CameraEffect, CameraKeyframe, DrawingLayer, KeyframeEasing } from '../../types/harmony';
import type { HarmonySet, HarmonyState } from '../types';
import { makeSnapshot } from '../storeHelpers';

export const createCameraSlice = (set: HarmonySet) => ({
  addCameraLayer: (name) =>
    set((s) => {
      const existing = s.layers.find((l) => l.type === 'camera');
      if (existing) {
        return {
          activeLayerId: existing.id,
          selectedLayerIds: [existing.id],
          rightTab: 'properties',
          showCameraFrame: true
        };
      }
      const cam: DrawingLayer = {
        id: `camera-${Date.now()}`,
        name: name || 'Camera_2D',
        type: 'camera',
        visible: true,
        locked: false,
        solo: false,
        opacity: 1,
        tagColor: '#38bdf8',
        frames: {},
        cameraKeyframes: {
          1: { x: 0, y: 0, zoom: 1, rotation: 0, easing: 'ease-in-out' }
        },
        nodeX: 120,
        nodeY: 40
      };
      return {
        undoStack: pushHistory(s.undoStack, makeSnapshot(s)),
        redoStack: [],
        layers: [cam, ...s.layers],
        activeLayerId: cam.id,
        selectedLayerIds: [cam.id],
        rightTab: 'properties',
        showCameraFrame: true,
        isDirty: true
      };
    }),

  setCameraKeyframe: (id, frame, kf, pushUndo = true) =>
    set((s) => {
      const target = s.layers.find((l) => l.id === id && l.type === 'camera');
      if (!target || target.locked) return s;
      const safeFrame = Math.max(1, Math.round(frame));
      const cur = getInterpolatedCamera(target, safeFrame, false);
      const nextKf: CameraKeyframe = {
        x: Math.round((kf.x ?? cur.x) * 10) / 10,
        y: Math.round((kf.y ?? cur.y) * 10) / 10,
        zoom: Math.max(0.2, Math.min(8, Math.round((kf.zoom ?? cur.zoom) * 1000) / 1000)),
        rotation: Math.max(-360, Math.min(360, Math.round((kf.rotation ?? cur.rotation) * 10) / 10)),
        easing: (kf.easing ?? cur.easing ?? 'ease-in-out') as KeyframeEasing
      };
      const layers = s.layers.map((l) =>
        l.id === id
          ? {
              ...l,
              cameraKeyframes: {
                ...(l.cameraKeyframes || {}),
                [safeFrame]: nextKf
              }
            }
          : l
      );
      return {
        ...(pushUndo ? { undoStack: pushHistory(s.undoStack, makeSnapshot(s)), redoStack: [] } : {}),
        layers,
        isDirty: true
      };
    }),

  deleteCameraKeyframe: (id, frame) =>
    set((s) => {
      const target = s.layers.find((l) => l.id === id && l.type === 'camera');
      if (!target || target.locked || !target.cameraKeyframes?.[frame]) return s;
      const nextKfs = { ...target.cameraKeyframes };
      delete nextKfs[frame];
      return {
        undoStack: pushHistory(s.undoStack, makeSnapshot(s)),
        redoStack: [],
        layers: s.layers.map((l) => (l.id === id ? { ...l, cameraKeyframes: nextKfs } : l)),
        isDirty: true
      };
    }),

  moveCameraKeyframe: (id, fromFrame, toFrame) =>
    set((s) => {
      if (fromFrame === toFrame || toFrame < 1 || toFrame > s.totalFrames) return s;
      const target = s.layers.find((l) => l.id === id && l.type === 'camera');
      if (!target || target.locked || !target.cameraKeyframes?.[fromFrame]) return s;
      const nextKfs = { ...target.cameraKeyframes };
      const data = nextKfs[fromFrame];
      delete nextKfs[fromFrame];
      nextKfs[toFrame] = data;
      return {
        undoStack: pushHistory(s.undoStack, makeSnapshot(s)),
        redoStack: [],
        layers: s.layers.map((l) => (l.id === id ? { ...l, cameraKeyframes: nextKfs } : l)),
        isDirty: true
      };
    }),

  applyCameraShake: (id, startFrame, durationFrames, intensityPx) =>
    set((s) => {
      const target = s.layers.find((l) => l.id === id && l.type === 'camera');
      if (!target || target.locked) return s;
      const dur = Math.max(2, Math.min(48, Math.round(durationFrames)));
      const amp = Math.max(2, Math.min(200, intensityPx));
      const base = getInterpolatedCamera(target, startFrame, false);
      const nextKfs = { ...(target.cameraKeyframes || {}) };
      // Deterministic damped impact shake returning cleanly to exact baseline!
      for (let i = 0; i <= dur; i++) {
        const f = startFrame + i;
        if (f > s.totalFrames) break;
        if (i === dur) {
          nextKfs[f] = {
            x: Math.round(base.x * 10) / 10,
            y: Math.round(base.y * 10) / 10,
            zoom: base.zoom,
            rotation: base.rotation,
            easing: 'ease-out'
          };
        } else {
          const decay = Math.pow(1 - i / dur, 1.45);
          const signX = i % 2 === 0 ? 1 : -1;
          const signY = (i + 1) % 3 === 0 ? -1 : 1;
          const jitterX = Math.sin(i * 2.7 + 0.5) * 0.45 + 0.55;
          const jitterY = Math.cos(i * 3.1 + 1.1) * 0.5 + 0.5;
          nextKfs[f] = {
            x: Math.round((base.x + signX * amp * decay * jitterX) * 10) / 10,
            y: Math.round((base.y + signY * amp * 0.72 * decay * jitterY) * 10) / 10,
            zoom: base.zoom,
            rotation: Math.round((base.rotation + signX * Math.min(3.5, amp * 0.04) * decay) * 10) / 10,
            easing: 'linear'
          };
        }
      }
      return {
        undoStack: pushHistory(s.undoStack, makeSnapshot(s)),
        redoStack: [],
        layers: s.layers.map((l) => (l.id === id ? { ...l, cameraKeyframes: nextKfs } : l)),
        isDirty: true
      };
    }),

  addCameraEffect: (layerId, type, startFrame) =>
    set((s) => {
      const target = s.layers.find((l) => l.id === layerId && l.type === 'camera');
      if (!target || target.locked) return s;
      const meta = CAMERA_EFFECT_PRESETS.find((p) => p.type === type) || CAMERA_EFFECT_PRESETS[0];
      const fx: CameraEffect = {
        id: `camfx-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        type: meta.type,
        name: meta.label,
        enabled: true,
        startFrame: Math.max(1, Math.min(s.totalFrames, startFrame ?? s.currentFrame)),
        duration: meta.defaultDuration,
        wholeScene: meta.defaultWholeScene,
        intensity: meta.defaultIntensity,
        speed: meta.defaultSpeed,
        seed: Math.floor(Math.random() * 1000) + 1
      };
      return {
        undoStack: pushHistory(s.undoStack, makeSnapshot(s)),
        redoStack: [],
        layers: s.layers.map((l) =>
          l.id === layerId ? { ...l, cameraEffects: [...(l.cameraEffects || []), fx] } : l
        ),
        isDirty: true
      };
    }),

  updateCameraEffect: (layerId, effectId, patch, pushUndo = false) =>
    set((s) => {
      const target = s.layers.find((l) => l.id === layerId && l.type === 'camera');
      if (!target || target.locked) return s;
      const safePatch = {
        ...patch,
        ...(typeof patch.startFrame === 'number' ? { startFrame: Math.max(1, Math.round(patch.startFrame)) } : {}),
        ...(typeof patch.duration === 'number' ? { duration: Math.max(1, Math.round(patch.duration)) } : {})
      };
      return {
        ...(pushUndo ? { undoStack: pushHistory(s.undoStack, makeSnapshot(s)), redoStack: [] } : {}),
        layers: s.layers.map((l) =>
          l.id === layerId
            ? {
                ...l,
                cameraEffects: (l.cameraEffects || []).map((fx) =>
                  fx.id === effectId ? { ...fx, ...safePatch } : fx
                )
              }
            : l
        ),
        isDirty: true
      };
    }),

  removeCameraEffect: (layerId, effectId) =>
    set((s) => {
      const target = s.layers.find((l) => l.id === layerId && l.type === 'camera');
      if (!target || target.locked) return s;
      return {
        undoStack: pushHistory(s.undoStack, makeSnapshot(s)),
        redoStack: [],
        layers: s.layers.map((l) =>
          l.id === layerId
            ? { ...l, cameraEffects: (l.cameraEffects || []).filter((fx) => fx.id !== effectId) }
            : l
        ),
        isDirty: true
      };
    }),

  toggleCameraEffect: (layerId, effectId) =>
    set((s) => {
      const target = s.layers.find((l) => l.id === layerId && l.type === 'camera');
      if (!target || target.locked) return s;
      return {
        undoStack: pushHistory(s.undoStack, makeSnapshot(s)),
        redoStack: [],
        layers: s.layers.map((l) =>
          l.id === layerId
            ? {
                ...l,
                cameraEffects: (l.cameraEffects || []).map((fx) =>
                  fx.id === effectId ? { ...fx, enabled: !fx.enabled } : fx
                )
              }
            : l
        ),
        isDirty: true
      };
    }),
} satisfies Partial<HarmonyState>);
