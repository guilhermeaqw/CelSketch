import { useCallback, useEffect, useRef } from 'react';
import { useHarmonyStore, type HarmonyState } from '../../store/useHarmonyStore';
import { preloadFrameImages } from '../../utils/canvasRenderer';

type Playback = Pick<HarmonyState, 'audioTrack' | 'currentFrame' | 'fps' | 'isPlaying'>;

export function useTimelinePlayback({ audioTrack, currentFrame, fps, isPlaying }: Playback) {
  const { setIsPlaying } = useHarmonyStore.getState();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const scrubTimeoutRef = useRef<number | null>(null);
  const prevPlayFrameRef = useRef<number>(1);
  // Audio scrub snippet (plays 75ms slice when scrubbing the playhead)
  const triggerAudioScrub = useCallback(
    (frame: number) => {
      const audio = audioRef.current;
      if (!audio || !audioTrack || isPlaying) return;
      const t = Math.max(0, (frame - 1) / fps);
      if (t >= audioTrack.duration) return;
      audio.currentTime = t;
      audio.play().catch(() => {});
      if (scrubTimeoutRef.current) window.clearTimeout(scrubTimeoutRef.current);
      scrubTimeoutRef.current = window.setTimeout(() => {
        audio.pause();
      }, 75);
    },
    [audioTrack, isPlaying, fps]
  );

  // Cleanup audio scrub timer on unmount
  useEffect(() => {
    return () => {
      if (scrubTimeoutRef.current) window.clearTimeout(scrubTimeoutRef.current);
    };
  }, []);

  // Sync Audio Track with Timeline Play / Pause AND resync on Loop wrap!
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !audioTrack) return;
    if (isPlaying) {
      // Cancel any pending 75ms scrub pause timer so playback audio is never muted!
      if (scrubTimeoutRef.current) {
        window.clearTimeout(scrubTimeoutRef.current);
        scrubTimeoutRef.current = null;
      }
      const targetSec = Math.max(0, (currentFrame - 1) / fps);
      if (targetSec < audioTrack.duration) {
        audio.currentTime = targetSec;
        audio.play().catch(() => {});
      } else {
        audio.pause();
      }
      prevPlayFrameRef.current = currentFrame;
    } else {
      audio.pause();
    }
  }, [isPlaying, audioTrack, fps]);

  // Resync audio whenever playback loops back, seeks, or drifts > 80ms from video frames
  useEffect(() => {
    if (!isPlaying) return;
    const audio = audioRef.current;
    if (audio && audioTrack) {
      const targetSec = Math.max(0, (currentFrame - 1) / fps);
      const jumped = currentFrame < prevPlayFrameRef.current || Math.abs(currentFrame - prevPlayFrameRef.current) > 2;
      const drifted = targetSec < audioTrack.duration && Math.abs(audio.currentTime - targetSec) > 0.08;
      if (jumped || drifted) {
        if (targetSec < audioTrack.duration) {
          audio.currentTime = targetSec;
          if (audio.paused) audio.play().catch(() => {});
        } else {
          audio.pause();
        }
      }
    }
    prevPlayFrameRef.current = currentFrame;
  }, [currentFrame, isPlaying, audioTrack, fps]);

  // High-precision VSync-synced playback loop (requestAnimationFrame + drift clamp — eliminates setInterval stutter!)
  useEffect(() => {
    if (!isPlaying) return;
    const initState = useHarmonyStore.getState();
    preloadFrameImages(initState.layers, initState.playStart, initState.playEnd).catch(() => {});

    const frameMs = 1000 / Math.max(1, fps);
    let lastTime = performance.now();
    let acc = 0;
    let rafId = 0;

    const tick = (now: number) => {
      const dt = Math.min(frameMs * 6, Math.max(0, now - lastTime));
      lastTime = now;
      acc += dt;

      if (acc >= frameMs) {
        const steps = Math.max(1, Math.min(4, Math.floor(acc / frameMs)));
        acc -= steps * frameMs;
        const state = useHarmonyStore.getState();
        if (!state.isPlaying) return;
        const span = Math.max(1, state.playEnd - state.playStart + 1);
        let nextF = state.currentFrame + steps;
        if (nextF > state.playEnd) {
          if (!state.loopPlayback) {
            state.setCurrentFrame(state.playEnd);
            setIsPlaying(false);
            return;
          }
          nextF = state.playStart + ((nextF - state.playStart) % span);
        }
        state.setCurrentFrame(nextF);
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isPlaying, fps, setIsPlaying]);
  return { audioRef, triggerAudioScrub };
}
