import React, { useLayoutEffect, useRef, useState } from 'react';
import './TitleMenu.css';
import './CorteMenus.css';

type Props = {
  label: string;
  name?: string;
  openMenu?: string | null;
  setOpenMenu?: (value: string | null) => void;
  width?: number;
  children: React.ReactNode;
};

function items(panel: HTMLElement) {
  return Array.from(panel.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
    .filter(button => button.closest('.dropdown-menu') === panel);
}

const Branch = React.createContext<{ active: string | null; select: (value: string | null) => void }>({
  active: null, select: () => {},
});

function focusItem(menu: HTMLElement, index: number) {
  const list = items(menu);
  list[index < 0 ? list.length - 1 : index]?.focus();
}

export function TitleMenu({ label, name, openMenu, setOpenMenu, width, children }: Props) {
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [branch, setBranch] = useState<string | null>(null);
  const parentMenu = React.useContext(Branch);
  const side = !name;
  const open = side ? parentMenu.active === label : openMenu === name;
  const pending = useRef<number | null>(null);

  function show(index?: number) {
    if (index !== undefined) {
      if (panel.current) focusItem(panel.current, index);
      else pending.current = index;
    }
    if (name) setOpenMenu?.(name);
    else parentMenu.select(label);
  }

  function close() {
    if (side) parentMenu.select(null);
    else setOpenMenu?.(null);
    trigger.current?.focus();
  }

  useLayoutEffect(() => {
    const menu = panel.current;
    const button = trigger.current;
    if (!menu || !button) {
      setBranch(null);
      return;
    }
    function position() {
      if (!menu || !button) return;
      const rect = button.getBoundingClientRect();
      const parent = button.closest('.dropdown-menu')?.getBoundingClientRect();
      const w = menu.offsetWidth;
      const right = window.innerWidth - 4;
      const x = parent ? (parent.right + w <= right ? parent.right - 1 : parent.left - w + 1) : rect.left;
      const y = parent ? rect.top - 5 : rect.bottom;
      menu.style.left = Math.max(4, Math.min(x, right - w)) + 'px';
      menu.style.top = Math.max(4, Math.min(y, window.innerHeight - menu.offsetHeight - 4)) + 'px';
    }
    position();
    if (pending.current !== null) {
      focusItem(menu, pending.current);
      pending.current = null;
    }
    const observer = new ResizeObserver(position);
    observer.observe(menu);
    window.addEventListener('resize', position);
    const parent = button.closest('.dropdown-menu');
    parent?.addEventListener('scroll', position);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', position);
      parent?.removeEventListener('scroll', position);
    };
  }, [open]);

  function highlight(target: EventTarget) {
    const menu = panel.current;
    const item = target instanceof Element ? target.closest('button') : null;
    if (!menu || !item || item.disabled || item.closest('.dropdown-menu') !== menu) return;
    const offset = item.getBoundingClientRect().top - menu.getBoundingClientRect().top + menu.scrollTop;
    menu.style.setProperty('--item-offset', (offset - menu.clientTop) + 'px');
    menu.style.setProperty('--item-height', item.offsetHeight + 'px');
    menu.dataset.tracking = 'true';
  }

  function onKeyDown(event: React.KeyboardEvent) {
    const { key, target } = event;
    if (key === 'Tab') {
      if (name && open) close();
      return;
    }
    const atTrigger = target === trigger.current;
    if (side && atTrigger && key !== 'ArrowRight' && key !== 'Enter' && key !== ' ' && !(open && (key === 'Escape' || key === 'ArrowLeft'))) return;
    if (!open && !atTrigger) return;
    if (atTrigger && ['Enter', ' ', 'ArrowDown', 'ArrowUp', ...(side ? ['ArrowRight'] : [])].includes(key)) {
      show(key === 'ArrowUp' ? -1 : 0);
    } else if (open && (key === 'Escape' || (side && key === 'ArrowLeft'))) {
      close();
    } else if (!side && (key === 'ArrowRight' || key === 'ArrowLeft')) {
      const buttons = Array.from(trigger.current!.closest('.title-bar')!.querySelectorAll<HTMLButtonElement>('.menu-btn'));
      const next = buttons[(buttons.indexOf(trigger.current!) + (key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length];
      next.focus();
      if (open) next.click();
    } else if (panel.current && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(key)) {
      const list = items(panel.current);
      const index = list.indexOf(target as HTMLButtonElement);
      setBranch(null);
      list[key === 'Home' ? 0 : key === 'End' ? list.length - 1 :
        (index + (key === 'ArrowDown' ? 1 : -1) + list.length) % list.length]?.focus();
    } else return;
    event.preventDefault();
    event.stopPropagation();
  }

  return (
    <div className="title-menu" onKeyDown={onKeyDown}>
      <button ref={trigger} className={side ? 'dropdown-item' : 'menu-btn'}
        data-action={name === 'view' || name === 'layout' ? name : undefined}
        role={side ? 'menuitem' : undefined} aria-haspopup="menu" aria-expanded={open}
        onMouseEnter={() => {
          if (!open && (side || openMenu)) {
            trigger.current?.focus({ preventScroll: true });
            show();
          }
        }}
        onClick={() => open && !side ? close() : show(0)}>
        {side ? <><span>{label}</span><span aria-hidden="true">›</span></> : label}
      </button>
      {open && (
        <div ref={panel} className="dropdown-menu" role="menu" aria-label={label}
          style={{ minWidth: `min(${width ?? 195}px, 100vw - 8px)` }}
          onFocus={event => highlight(event.target)}
          onMouseLeave={event => { delete event.currentTarget.dataset.tracking; }}
          onMouseOver={event => {
            highlight(event.target);
            const item = (event.target as HTMLElement).closest('button');
            if (item?.closest('.dropdown-menu') === panel.current) {
              if (!item.hasAttribute('aria-haspopup')) {
                if (branch) item.focus({ preventScroll: true });
                setBranch(null);
              }
            }
          }}>
          <Branch.Provider value={{ active: branch, select: setBranch }}>{children}</Branch.Provider>
        </div>
      )}
    </div>
  );
}
