// Inject with js(`(${zoomBurst.toString()})(${JSON.stringify(options)})`).
// Frames measure rAF cadence, not distinct canvas paints.
async function zoomBurst({
  selector = '[data-drawing-canvas]', count = 24, intervalMs = 8,
  deltaY = -10, x, y, settleMs = 500, stallMs = 50,
} = {}) {
  if (!Number.isSafeInteger(count) || count < 1 ||
      ![intervalMs, settleMs, stallMs, deltaY].every(Number.isFinite) ||
      intervalMs < 0 || settleMs < 0 || stallMs <= 0) {
    throw new RangeError('Invalid wheel benchmark parameters');
  }
  const target = document.querySelector(selector);
  if (!target) throw new Error('Missing wheel target: ' + selector);
  const rect = target.getBoundingClientRect();
  const init = {
    bubbles: true, cancelable: true, deltaY,
    clientX: x ?? rect.left + rect.width / 2,
    clientY: y ?? rect.top + rect.height / 2,
  };

  const burst = { frames: 0, stalls: 0, maxGapMs: 0 };
  const final = { frames: 0, stalls: 0, maxGapMs: 0 };
  // wheelPreview removes its inline transform on commit. settleMs caps
  // the wait for reset. Both timings are relative to the last wheel.
  let lastWheel, frameId, transformSettledMs = null, framesAfterReset = 0;
  await new Promise(resolve => requestAnimationFrame(() => resolve()));
  const start = performance.now();
  let previous = start;
  const finished = new Promise(resolve => {
    function sample() {
      const now = performance.now();
      const gap = now - previous;
      previous = now;
      // Include the gap spanning the last dispatch and any delayed commit.
      const phase = lastWheel === undefined ? burst : final;
      phase.frames++;
      phase.maxGapMs = Math.max(phase.maxGapMs, gap);
      if (gap >= stallMs) phase.stalls++;
      if (lastWheel !== undefined) {
        const transform = target.style.transform;
        if (transform && transform !== 'none') {
          transformSettledMs = null;
          framesAfterReset = 0;
          if (now - lastWheel >= settleMs) return resolve(now);
        } else if (transformSettledMs === null) {
          transformSettledMs = now - lastWheel;
        } else if (++framesAfterReset === 2) {
          return resolve(now);
        }
      }
      frameId = requestAnimationFrame(sample);
    }
    frameId = requestAnimationFrame(sample);
  });

  try {
    // Pace input independently so a slow frame can contain multiple events.
    for (let i = 0; i < count; i++) {
      if (i) await new Promise(resolve => setTimeout(resolve, intervalMs));
      if (i === count - 1) lastWheel = performance.now();
      target.dispatchEvent(new WheelEvent('wheel', init));
    }
    const end = await finished;
    return { count, burstMs: lastWheel - start, finalMs: end - lastWheel,
      transformSettledMs, twoFramesAfterMs: framesAfterReset === 2 ? end - lastWheel : null,
      frames: burst.frames + final.frames, burst, final };
  } finally {
    cancelAnimationFrame(frameId);
  }
}

module.exports = { zoomBurst };
