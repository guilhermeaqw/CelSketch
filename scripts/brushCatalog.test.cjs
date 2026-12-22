const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { registerHooks } = require('node:module');

const hook = registerHooks({
  resolve(spec, context, next) {
    return next(spec.startsWith('.') && !spec.endsWith('.ts') ? spec + '.ts' : spec, context);
  }
});
const {
  DEFAULT_BRUSHES, OLD_BRUSHES, PAINT_BRUSHES, BLUR_BRUSHES,
  brushCategoryFor, brushLabel
} = require('../src/utils/brushCatalog.ts');
const {createToolSlice}=require('../src/store/slices/toolSlice.ts');
hook.deregister();

test('paint presets start at full opacity without changing smudge strength',()=>{
  const state={activeBrushPreset:'sai_pen'};
  const tools=createToolSlice(patch=>Object.assign(state,patch),()=>state);
  for(const id of [...PAINT_BRUSHES.map(b=>b.id),'sai_airbrush','sketch_graphite','sai_marker','sai_brush']){
    tools.setBrushOpacity(.45);
    assert.equal(state.brushOpacity,.45);
    tools.selectBrushPreset(id);
    assert.equal(state.brushOpacity,1,id);
  }
  tools.selectBrushPreset('blur_drag');
  assert.equal(state.brushOpacity,.3);
  tools.selectBrushPreset('air_soft');
  assert.equal(state.brushOpacity,1);
});

test('Padrão inclui G-Pen Lineart, Fio de Nanquim e Aerógrafo Suave', () => {
  assert.deepEqual(DEFAULT_BRUSHES.map(b => b.id), ['sai_pen', 'fio_ink', 'air_soft']);
  assert.ok(!PAINT_BRUSHES.some(b => b.id === 'sai_airbrush'));
  assert.equal(brushLabel('sai_airbrush'), 'Aerógrafo Suave');
  assert.deepEqual(DEFAULT_BRUSHES.map(b => b.label), ['G-Pen Lineart', 'Fio de Nanquim', 'Aerógrafo Suave']);
});

test('Antigos guarda todo o restante, sem repetir nem perder pincel', () => {
  assert.equal(OLD_BRUSHES.length, 11);
  const ids = PAINT_BRUSHES.map(b => b.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ['node_kuro', 'csp_line', 'csp_sketch', 'sai_pencil', 'sai_water', 'sai_binary'])
    assert.ok(OLD_BRUSHES.some(b => b.id === id), id);
  assert.ok(!OLD_BRUSHES.some(b => b.id === 'sai_pen' || b.id === 'sai_airbrush'));
});

test('categoria de cada pincel: padrão, antigos ou borrar', () => {
  assert.equal(brushCategoryFor('sai_pen'), 'padrao');
  assert.equal(brushCategoryFor('air_soft'), 'padrao');
  assert.equal(brushCategoryFor('sai_airbrush'), 'padrao');
  assert.equal(brushCategoryFor('node_kuro'), 'antigos');
  assert.equal(brushCategoryFor('csp_sketch'), 'antigos');
  assert.equal(brushCategoryFor('blur_soft'), 'borrar');
  assert.equal(brushCategoryFor('blur_smudge'), 'borrar');
  assert.equal(brushLabel('node_kuro'), 'Kuro · Mangá');
  assert.ok(BLUR_BRUSHES.length >= 2);
});

test('borrar oferece Arrasto e Nuvem e reconhece o nome legado', () => {
  assert.deepEqual(BLUR_BRUSHES.slice(0,2).map(b=>[b.id,b.label]),
    [['blur_drag','Arrasto'],['blur_smudge','Nuvem']]);
  assert.equal(brushCategoryFor('blur_drag'),'borrar');
  assert.ok(!BLUR_BRUSHES.some(b=>b.id==='blur_soft'));
  assert.equal(brushLabel('blur_soft'),'Esfumar Suave');
});

test('galeria tem abas Padrão e Antigos, sem pasta Borrar; B/Q trocam a lista', () => {
  const gallery = fs.readFileSync(path.join(__dirname, '../src/components/rightpanel/BrushGalleryTab.tsx'), 'utf8');
  assert.match(gallery, />\s*Padrão\s*</);
  assert.match(gallery, />\s*Antigos\s*</);
  assert.doesNotMatch(gallery, />\s*Borrar\s*</);
  assert.match(gallery, /celsketch:brush-gallery/);
  const slice = fs.readFileSync(path.join(__dirname, '../src/store/slices/toolSlice.ts'), 'utf8');
  assert.match(slice, /detail:smudge\?'borrar':'padrao'/);
});
