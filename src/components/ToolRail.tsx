import { useLayoutEffect, useRef, type ReactNode } from 'react';
import type { ToolId } from '../types/harmony';

export function ToolRail({ activeTool, children }: { activeTool: ToolId; children: ReactNode }) {
  const railRef = useRef<HTMLDivElement>(null);
  const indicatorRef = useRef<SVGSVGElement>(null);
  const preview = useRef<HTMLButtonElement | null>(null);
  const syncRef = useRef<() => void>();

  useLayoutEffect(() => {
    const rail = railRef.current!;
    const indicator = indicatorRef.current!;
    let marked: HTMLButtonElement | null = null;

    function buttonAt(node: EventTarget | null) {
      const button = node instanceof Element ? node.closest<HTMLButtonElement>('button.tool-btn') : null;
      return button && rail.contains(button) ? button : null;
    }
    function sync() {
      const target = preview.current ?? rail.querySelector<HTMLButtonElement>('button.tool-btn.active');
      if (marked !== target) {
        marked?.removeAttribute('data-preview');
        target?.setAttribute('data-preview', '');
        marked = target;
      }
      indicator.style.visibility = target ? 'visible' : 'hidden';
      if (!target || !rail.clientWidth) return;
      const bounds = rail.getBoundingClientRect();
      const rect = target.getBoundingClientRect();
      const x = rect.left - bounds.left + rail.scrollLeft;
      const y = rect.top - bounds.top + rail.scrollTop;
      indicator.style.transform = 'translate(' + x + 'px,' + y + 'px)';
    }
    function pointTo(node: EventTarget | null) {
      const next = buttonAt(node);
      if (next === preview.current) return;
      preview.current = next;
      sync();
    }
    function over(e: PointerEvent) { if (e.pointerType !== 'touch') pointTo(e.target); }
    function leave() { pointTo(rail.querySelector(':focus-visible')); }
    function focus(e: FocusEvent) { pointTo(e.target); }
    function blur(e: FocusEvent) { pointTo(e.relatedTarget ?? rail.querySelector('button.tool-btn:hover')); }

    syncRef.current = sync;
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(rail);
    rail.addEventListener('pointerover', over);
    rail.addEventListener('pointerleave', leave);
    rail.addEventListener('focusin', focus);
    rail.addEventListener('focusout', blur);
    return () => {
      observer.disconnect();
      rail.removeEventListener('pointerover', over);
      rail.removeEventListener('pointerleave', leave);
      rail.removeEventListener('focusin', focus);
      rail.removeEventListener('focusout', blur);
      marked?.removeAttribute('data-preview');
      preview.current = null;
      syncRef.current = undefined;
    };
  }, []);
  useLayoutEffect(() => { syncRef.current?.(); }, [activeTool]);

  return <div className="tools-rail" role="group" aria-label="Ferramentas de desenho" ref={railRef}>
    <svg ref={indicatorRef} className="tool-rail-indicator" width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
      <path d="M34 -9 C34 -3 32 0 25 1 C8 3 4 8 4 16 C4 24 8 29 25 31 C32 32 34 35 34 41 Z" />
      <circle cx="18" cy="16" r="13.5" />
    </svg>
    {children}
  </div>;
}
