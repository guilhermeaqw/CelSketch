type Step = 'Cena' | 'Composição' | 'Pincel' | 'Borracha' | 'Reprodução de traços' | 'Sobreposições';
type Entry = { step:Step; peak:number; total:number; count:number };

// Only synchronous CPU time. Nested work belongs to the child, never to both.
export function createMeter(clock:()=>number = () => performance.now()) {
  let depth = 0;
  let accumulated = 0;
  const entries = new Map<Step,Entry>();
  function begin(step:Step) {
    depth++;
    const start = clock(), prior = accumulated;
    return () => {
      depth--;
      const ms = Math.max(0,clock()-start-(accumulated-prior));
      accumulated += ms;
      const entry = entries.get(step) ?? { step, peak:0, total:0, count:0 };
      entry.peak = Math.max(entry.peak,ms);
      entry.total += ms;
      entry.count++;
      entries.set(step,entry);
    };
  }
  function take() {
    const result = [...entries.values()].sort((a,b)=>b.total-a.total);
    entries.clear();
    accumulated = 0;
    return result;
  }
  return { begin, take, get inScene() { return depth>0; } };
}

export let stageMeter:ReturnType<typeof createMeter>|undefined;
export function observeStage() {
  const meter = createMeter();
  stageMeter = meter;
  return { take:meter.take, stop:()=>{ if (stageMeter === meter) stageMeter = undefined; } };
}
