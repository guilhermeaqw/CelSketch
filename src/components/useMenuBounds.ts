import { useLayoutEffect, useRef } from 'react';

// Keep the whole menu open inside its bounds without ever scrolling: the
// width follows the content, and a menu taller than the available height
// spreads sideways into extra columns instead of hiding items behind a
// vertical scrollbar.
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
      const availableWidth = Math.max(1, width - 16);
      const availableHeight = Math.max(1, height - 16);

      menu.style.maxHeight = 'none';
      menu.style.overflow = 'visible';
      menu.style.display = '';
      menu.style.gridAutoFlow = '';
      menu.style.gridTemplateRows = '';
      menu.style.columnGap = '';

      if (menu.offsetHeight > availableHeight && menu.childElementCount > 1) {
        const items = menu.childElementCount;
        let columns = Math.min(items, Math.ceil(menu.offsetHeight / availableHeight));
        const spread = () => {
          menu.style.display = 'grid';
          menu.style.gridAutoFlow = 'column';
          menu.style.gridTemplateRows = `repeat(${Math.ceil(items / columns)}, auto)`;
          menu.style.columnGap = '4px';
        };
        spread();
        while (menu.offsetHeight > availableHeight && columns < items) {
          columns++;
          spread();
        }
        // Prefer fitting sideways; only give a column back when the menu
        // itself would run past the side of the window.
        while (columns > 1 && menu.offsetWidth > availableWidth) {
          columns--;
          spread();
        }
        if (columns === 1) {
          menu.style.display = '';
          menu.style.gridAutoFlow = '';
          menu.style.gridTemplateRows = '';
          menu.style.columnGap = '';
        }
      }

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
