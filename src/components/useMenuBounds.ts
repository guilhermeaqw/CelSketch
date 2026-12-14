import { useLayoutEffect, useRef } from 'react';

export function useMenuBounds(x?: number, y?: number) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const menu = ref.current;
    if (!menu || x === undefined || y === undefined) return;
    const fit = () => {
      const parent = menu.offsetParent;
      const bounds = parent?.getBoundingClientRect();
      const width = bounds?.width ?? window.innerWidth;
      const height = bounds?.height ?? window.innerHeight;
      menu.style.maxHeight = Math.max(1, height - 16) + 'px';
      menu.style.overflowY = 'auto';
      menu.style.left = Math.max(8, Math.min(x, width - menu.offsetWidth - 8)) + 'px';
      menu.style.top = Math.max(8, Math.min(y, height - menu.offsetHeight - 8)) + 'px';
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(menu);
    if (menu.offsetParent) observer.observe(menu.offsetParent);
    window.addEventListener('resize', fit);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', fit);
    };
  }, [x, y]);
  return ref;
}
