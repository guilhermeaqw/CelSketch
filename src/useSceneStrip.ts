import { useLayoutEffect, useRef } from 'react';

export function useSceneStrip(
  activeSceneId: string,
  focused: boolean,
  sceneCount: number,
  showWelcome: boolean
) {
  const sceneStrip = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const strip = sceneStrip.current;
    const active = strip?.querySelector<HTMLElement>('.panel-tab.active');
    if (!strip || !active || focused) return;

    const position = () => {
      strip.style.setProperty('--scene-x', active.offsetLeft + 'px');
      strip.style.setProperty('--scene-width', active.offsetWidth + 'px');
      active.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    };
    position();
    const observer = new ResizeObserver(position);
    observer.observe(strip);
    strip.querySelectorAll('.panel-tab').forEach(tab => observer.observe(tab));
    return () => observer.disconnect();
  }, [activeSceneId, focused, sceneCount, showWelcome]);

  return sceneStrip;
}
