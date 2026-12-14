import { RailShape } from './RailShape';
import { useLayoutEffect, useRef } from 'react';

// One independent highlight per group so it never travels across empty sidebar space.
export function SidebarHighlight() {

  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const light = ref.current!;
    const group = light.parentElement!;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let current: HTMLButtonElement | null = null;
    let y = 0, target = 0, velocity = 0, last = 0, frame = 0;

    function paint() {
      const stretch = reduced.matches ? 0 : Math.min(.12, Math.abs(velocity) / 4100);
      light.style.transform = 'translate3d(0,' + y + 'px,0) scaleY(' + (1 + stretch) + ')';
    }
    function tick(now: number) {
      // Exact critically damped spring. Retarget without resetting the velocity.
      const dt = Math.max(0, now - last) / 1000;
      last = now;
      const rate = reduced.matches ? 30 : 23;
      const gap = y - target;
      const impulse = velocity + rate * gap;
      const decay = Math.exp(-rate * dt);
      y = target + (gap + impulse * dt) * decay;
      velocity = (velocity - rate * impulse * dt) * decay;
      if (Math.abs(y - target) < .1 && Math.abs(velocity) < 4) {
        y = target;
        velocity = frame = 0;
      } else frame = requestAnimationFrame(tick);
      paint();
    }
    function move(button: HTMLButtonElement | null) {
      if (button === current) return;
      const entering = !current;
      current = button;
      light.dataset.visible = String(!!button);
      if (!button) {
        cancelAnimationFrame(frame);
        frame = velocity = 0;
        paint();
        return;
      }
      target = button.offsetTop + button.offsetHeight / 2 - 16;

      if (entering) {
        y = target;
        paint();
      } else if (!frame) {
        last = performance.now();
        frame = requestAnimationFrame(tick);
      }
    }
    function follow(e: Event) {
      const button = e.target instanceof Element ? e.target.closest<HTMLButtonElement>('button:enabled') : null;
      if (button && (e.type !== 'focusin' || button.matches(':focus-visible'))) move(button);
    }
    function leave() { move(group.querySelector('button:focus-visible')); }
    function blur() { move(group.querySelector('button:enabled:hover')); }
    group.addEventListener('pointerover', follow);
    group.addEventListener('pointerleave', leave);
    group.addEventListener('focusin', follow);
    group.addEventListener('focusout', blur);
    return () => {
      cancelAnimationFrame(frame);
      group.removeEventListener('pointerover', follow);
      group.removeEventListener('pointerleave', leave);
      group.removeEventListener('focusin', follow);
      group.removeEventListener('focusout', blur);
    };
  }, []);
  return <i ref={ref} className="sidebar-light" aria-hidden="true">
    <svg viewBox="0 0 32 32"><RailShape/></svg>
  </i>;
}
