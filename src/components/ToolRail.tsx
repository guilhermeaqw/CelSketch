import { RailShape } from './RailShape';
import { useLayoutEffect, useRef, type ReactNode } from 'react';
import type { ToolId } from '../types/harmony';

export function ToolRail({ activeTool, children }: { activeTool: ToolId; children: ReactNode }) {
  const railRef = useRef<HTMLDivElement>(null);
  const indicatorRef = useRef<SVGSVGElement>(null);
  useLayoutEffect(() => {
    const rail = railRef.current!;
    const indicator = indicatorRef.current!;
    const target = rail.querySelector<HTMLButtonElement>('button.tool-btn.active');
    if (!target) {
      indicator.style.visibility = 'hidden';
      return;
    }
    const sync = () => {
      const bounds = rail.getBoundingClientRect();
      const rect = target.getBoundingClientRect();
      const x = rect.left - bounds.left + rail.scrollLeft;
      const y = rect.top - bounds.top + rail.scrollTop;
      indicator.style.transform = 'translate(' + x + 'px,' + y + 'px)';
      indicator.style.visibility = 'visible';
    };
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(rail);
    return () => observer.disconnect();
  }, [activeTool]);

  return <div className="tools-rail" role="group" aria-label="Ferramentas de desenho" ref={railRef}>
    <svg ref={indicatorRef} className="tool-rail-indicator" width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
      <RailShape/>
    </svg>
    {children}
  </div>;
}
