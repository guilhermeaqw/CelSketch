// Package B adoption pixel stages for penUpAdoption.electron.test.cjs.
// Stringified into the test page, so this function must stay self-contained
// apart from the api bundle and the ctx helpers it is handed.
function packageBStage(api, name, ctx) {
  const { W, H, mk, flush, points, stroke, diff } = ctx;
  // Package B adoption cases: live pixels (held-back points, symmetry copy
  // tails, dab eraser destination-out, held-cel target key) must equal the
  // committed render exactly, or adoption would seal wrong pixels.
  const paintBase = ctx => {
    ctx.fillStyle = '#274b73'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(220,120,40,0.75)';
    ctx.beginPath(); ctx.arc(430, 260, 190, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(40,200,160,0.6)'; ctx.fillRect(120, 90, 520, 300);
  };
  const hookedPoints = n => {
    const curve = points(n);
    const start = { ...curve[0], x: curve[0].x + 1.5, y: curve[0].y + 0.75 };
    const prev = curve[n - 2], last = curve[n - 1];
    const dx = last.x - prev.x, dy = last.y - prev.y, len = Math.hypot(dx, dy) || 1;
    const end = { ...last, x: last.x - dx / len * 2, y: last.y - dy / len * 2 };
    return [start, ...curve, end];
  };
  // Simulate paintLiveDraft batches + pen-up finalize for one dab stroke.
  const liveDab = (full, baseCanvas, symmetry) => {
    const live = mk(), lctx = live.getContext('2d');
    if (baseCanvas) lctx.drawImage(baseCanvas, 0, 0); else paintBase(lctx);
    const scratch = api.liveIncrementalUsesScratch(full);
    const state = api.createLiveDabState();
    const symStates = [];
    const target = scratch ? mk() : live, tctx = target.getContext('2d');
    const draft = { ...full, points: [] };
    let rendered = 0;
    for (let end = 1500; end <= full.points.length + 1500; end += 1500) {
      draft.points.push(...full.points.slice(draft.points.length, Math.min(end, full.points.length)));
      const held = { ...draft, points: api.liveDabPoints(draft.points) };
      if (draft.points.length > rendered) {
        api.renderLiveStrokeIncremental(tctx, held, state, scratch);
        if (symmetry && !scratch)
          api.paintSymmetricDabs(tctx, held, symmetry, W, H, symStates);
        rendered = draft.points.length;
      }
      if (scratch) {
        // Recomposite over the restored base, as paintLiveDraft does.
        lctx.clearRect(0, 0, W, H);
        if (baseCanvas) lctx.drawImage(baseCanvas, 0, 0); else paintBase(lctx);
        lctx.save();
        lctx.globalAlpha = full.opacity;
        lctx.globalCompositeOperation = full.tool === 'eraser' ? 'destination-out' : 'source-over';
        if (full.preset === 'sai_binary') lctx.imageSmoothingEnabled = false;
        lctx.drawImage(target, 0, 0);
        lctx.restore();
      }
      if (draft.points.length >= full.points.length) break;
    }
    api.renderLiveStrokeIncremental(tctx, full, state, scratch, true);
    if (symmetry && !scratch)
      api.paintSymmetricDabs(tctx, full, symmetry, W, H, symStates, true);
    if (scratch) {
      // Finalize rect composite over the restored base (wrapper/finalize).
      const bounds = api.pointsBounds(full.points, Math.max(0, rendered - 2), full.size * 2 + 8);
      const rect = bounds && api.tileRect(bounds, W, H);
      if (rect) {
        const base = baseCanvas || (() => { const c = mk(); paintBase(c.getContext('2d')); return c; })();
        api.restoreDraftRect(lctx, rect, base);
        lctx.save();
        lctx.globalAlpha = full.opacity;
        lctx.globalCompositeOperation = full.tool === 'eraser' ? 'destination-out' : 'source-over';
        if (full.preset === 'sai_binary') lctx.imageSmoothingEnabled = false;
        lctx.drawImage(target, rect.x, rect.y, rect.width, rect.height,
          rect.x, rect.y, rect.width, rect.height);
        lctx.restore();
      }
    }
    flush(lctx);
    return live;
  };
  if (name.startsWith('hook:') || name.startsWith('eraser:')) {
    const [, preset, op] = name.split(':');
    const full = {
      ...stroke(12000, preset, Number(op)), points: hookedPoints(12000),
      ...(name.startsWith('eraser:') ? { tool: 'eraser', dabErase: true } : {})
    };
    const committed = mk(), cctx = committed.getContext('2d');
    paintBase(cctx);
    api.renderStroke(cctx, full);
    flush(cctx);
    return diff(liveDab(full, null, null), committed);
  }
  if (name.startsWith('symmetry:')) {
    const [, mode, preset, op, tool] = name.split(':');
    const settings = { mode, x: null, y: null, sectors: 6 };
    // One quadrant only: adoption requires disjoint batch footprints.
    const quadrant = hookedPoints(12000).map(p => ({
      ...p, x: 300 + (p.x - 480) * 0.35, y: 150 + (p.y - 270) * 0.35
    }));
    const full = {
      ...stroke(12000, preset, Number(op)), points: quadrant,
      ...(tool === 'eraser' ? { tool: 'eraser', dabErase: true } : {})
    };
    if (!api.symmetryFootprintsDisjoint(full, settings, W, H))
      throw Error('symmetry stage footprints overlap');
    const committed = mk(), cctx = committed.getContext('2d');
    paintBase(cctx);
    api.renderStroke(cctx, full);
    for (const copy of api.symmetryCopies(full, settings, W, H)) api.renderStroke(cctx, copy);
    flush(cctx);
    return diff(liveDab(full, null, settings), committed);
  }
  if (name === 'held') {
    const base = Array.from({ length: 12 }, (_, i) => ({ ...stroke(300, 'sai_pen'), id: 'hb' + i }));
    const draft = { ...stroke(8000, 'sai_airbrush', 0.8), points: hookedPoints(8000) };
    const cache = new Map();
    const source = api.cachedLayer(cache, 'ink:2:base', base, W, H, 0, 32, true,
      (t, s) => api.renderStroke(t, s));
    const liveBuffer = liveDab(draft, source, null);
    const offer = api.adoptionOffer({
      layerId: 'ink', currentFrame: 5, celSourceFrame: 2, baseKey: 'ink:2:base',
      tool: 'brush', holdFrames: true, baseCount: base.length
    });
    let swapped = null;
    api.offerLiveAdoption(cache, {
      key: offer.key, strokeId: draft.id, baseCount: base.length,
      baseLastPoints: base[base.length - 1].points, canvas: liveBuffer,
      width: W, height: H, imgTick: 0, ready: true,
      swap: replacement => { swapped = replacement; }
    });
    const committedStrokes = api.appendCel(api.materializeHeld(base), [draft]);
    const bmp = api.cachedLayer(cache, 'ink:5:base', committedStrokes, W, H, 0, 32, true,
      (t, s) => api.renderStroke(t, s));
    const expected = mk(), ectx = expected.getContext('2d');
    for (const s of committedStrokes) api.renderStroke(ectx, s);
    flush(ectx);
    return { ...diff(bmp, expected), adopted: bmp === liveBuffer && !!swapped ? 1 : 0 };
  }
}
module.exports = { packageBStage };
