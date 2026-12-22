import { clampTip } from './brushSize';

export function tapSize(size:number, direction:number) {
  const large = direction > 0 ? size >= 20 : size > 20;
  return clampTip(size, size + direction * (large ? 4 : 2));
}

// Use our own cadence so the OS keyboard delay and repeat rate don't set
// the speed. Keep fractional progress between updates, even for tiny tips.
export function createTipHold() {
  let timer:ReturnType<typeof setTimeout> | undefined;
  let key = '';
  function stop() {
    clearTimeout(timer);
    timer = undefined;
    key = '';
  }
  function start(code:string, direction:number, initial:number,
    apply:(size:number, previous:number)=>boolean) {
    stop();
    key = code;
    let size = tapSize(initial,direction);
    if (!apply(size,initial) || size === initial) return stop();
    let steps = 0;
    function tick() {
      const rate = Math.min(.16, .035 + .006 * steps++);
      const next = clampTip(size, (size + 24) * Math.exp(direction * rate) - 24);
      if (next === size || !apply(Math.round(next),Math.round(size))) return stop();
      size = next;
      timer = setTimeout(tick,32);
    }
    timer = setTimeout(tick,200);
  }
  function release(e:KeyboardEvent) {
    if ((e.code || e.key) === key || ['Shift','Control','Alt','Meta'].includes(e.key)) stop();
  }
  return {start,stop,release};
}
