import { ChevronDown } from 'lucide-react';
import React, { useRef, useEffect } from 'react';

export function TimelinePopover({ label, children }: { label: string; children: React.ReactNode }) {
  const id = React.useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const trigger = triggerRef.current;
    const panel = panelRef.current;
    if (!trigger || !panel) return;
    const position = () => {
      if (!panel.matches(':popover-open')) return;
      const rect = trigger.getBoundingClientRect();
      const gap = 4;
      const above = rect.top - gap - panel.offsetHeight;
      const top = above >= gap ? above : Math.min(rect.bottom + gap, window.innerHeight - panel.offsetHeight - gap);
      panel.style.top = Math.max(gap, top) + 'px';
      panel.style.left = Math.max(gap, Math.min(rect.left, window.innerWidth - panel.offsetWidth - gap)) + 'px';
    };
    const observer = new ResizeObserver(position);
    observer.observe(panel);
    panel.addEventListener('toggle', position);
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    return () => {
      observer.disconnect();
      panel.removeEventListener('toggle', position);
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
    };
  }, []);
  return (
    <>
      <button ref={triggerRef} className="icon-btn" {...{ popovertarget: id }}>
        {label}<ChevronDown size={12} />
      </button>
      <div ref={panelRef} id={id} {...{ popover: 'auto' }} className="timeline-popover" onClick={(event) => {
        if ((event.target as Element).closest('button')) event.currentTarget.hidePopover();
      }}>
        {children}
      </div>
    </>
  );
}
