import { useEffect } from 'react';
import { useHarmonyStore } from './useHarmonyStore';
import { activityKey, dayKey, readActivity } from '../utils/activity';
import { isWarmup } from './isWarmup';

export function useActivityClock() {
  useEffect(() => {
    const idle = 90000;
    let scene = useHarmonyStore.getState();
    let start = Date.now();
    let last = start;
    let focused = document.hasFocus() && !document.hidden;
    function flush(now = Date.now()) {
      const from = start;
      start = now;
      const end = Math.min(now,last+idle);
      if (!focused || scene.showWelcome || !scene.activeSceneId || end<=from || now-from>30000) return;
      const warmup = isWarmup(scene);
      if (!warmup && !scene.projectPath) return;
      const id = warmup ? 'warmup' : 'file:' + scene.projectPath;
      const data = readActivity();
      const day = new Date(from);
      const midnight = new Date(day.getFullYear(),day.getMonth(),day.getDate()+1).getTime();
      const key = dayKey(day);
      data.days[key] = (data.days[key] || 0) + Math.min(end,midnight)-from;
      if (end>midnight) {
        const next = dayKey(new Date(end));
        data.days[next] = (data.days[next] || 0) + end-midnight;
      }
      data.projects[id] = {name:warmup ? 'Aquecimento' : scene.projectName || 'Sem título',
        ms:(data.projects[id]?.ms || 0)+end-from};
      try { localStorage.setItem(activityKey,JSON.stringify(data)); } catch { /* Never interrupt editing. */ }
    }
    const stop = useHarmonyStore.subscribe(next => {
      if (scene.activeSceneId!==next.activeSceneId || scene.showWelcome!==next.showWelcome || scene.projectPath!==next.projectPath) {
        flush();
      }
      scene=next;
    });
    function interact() {
      const now=Date.now();
      if (now-last>idle) flush(now);
      last=now;
    }
    function focus() {
      flush();
      focused=document.hasFocus() && !document.hidden;
      if (focused) last=start;
    }
    const exit=()=>flush();
    const events=['pointerdown','pointermove','keydown','wheel'];
    events.forEach(name=>window.addEventListener(name,interact,true));
    window.addEventListener('focus',focus);
    window.addEventListener('blur',focus);
    document.addEventListener('visibilitychange',focus);
    window.addEventListener('pagehide',exit);
    const timer=window.setInterval(exit,10000);
    return ()=>{
      stop(); clearInterval(timer); flush();
      events.forEach(name=>window.removeEventListener(name,interact,true));
      window.removeEventListener('focus',focus);
      window.removeEventListener('blur',focus);
      document.removeEventListener('visibilitychange',focus);
      window.removeEventListener('pagehide',exit);
    };
  },[]);
}
