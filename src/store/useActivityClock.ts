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
      const data = readActivity();
      const day = new Date(from);
      const midnight = new Date(day.getFullYear(),day.getMonth(),day.getDate()+1).getTime();
      const key = dayKey(day);
      data.days[key] = (data.days[key] || 0) + Math.min(end,midnight)-from;
      if (end>midnight) {
        const next = dayKey(new Date(end));
        data.days[next] = (data.days[next] || 0) + end-midnight;
      }
      const warmup = isWarmup(scene);
      const draft = 'draft:'+scene.activeSceneId;
      const id = scene.projectPath ? 'file:'+scene.projectPath : warmup ? 'warmup' : draft;
      const prior = scene.projectPath ? data.projects[draft]?.ms || 0 : 0;
      if (prior) delete data.projects[draft];
      data.projects[id] = {name:warmup ? 'Aquecimento' : scene.projectName || 'Sem título',
        ms:(data.projects[id]?.ms || 0)+end-from+prior};
      try { localStorage.setItem(activityKey,JSON.stringify(data)); } catch { /* Never interrupt editing. */ }
    }
    const stop = useHarmonyStore.subscribe(next => {
      if (scene.activeSceneId!==next.activeSceneId || scene.showWelcome!==next.showWelcome || scene.projectPath!==next.projectPath) {
        flush();
        // First save may close the window before the next clock tick.
        if (scene.activeSceneId===next.activeSceneId && !scene.projectPath && next.projectPath) {
          const data=readActivity();
          const draft='draft:'+scene.activeSceneId;
          const file='file:'+next.projectPath;
          if (data.projects[draft]) {
            data.projects[file]={name:next.projectName, ms:(data.projects[file]?.ms || 0)+data.projects[draft].ms};
            delete data.projects[draft];
            try { localStorage.setItem(activityKey,JSON.stringify(data)); } catch { /* Keep the draft entry. */ }
          }
        }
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
