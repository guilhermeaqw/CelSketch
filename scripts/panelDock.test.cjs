const { test } = require('node:test');
const assert = require('node:assert/strict');
const { registerHooks } = require('node:module');

const hook = registerHooks({
  resolve(spec, context, next) {
    return next(spec.startsWith('.') && !spec.endsWith('.ts') ? spec + '.ts' : spec, context);
  }
});
const {
  factoryLayout, isLegacyFactory, movePanel, normalizeLayout, redock,
  resolveDrop, sideColumns, dropHint,
} = require('../src/store/panelDock.ts');
hook.deregister();

const groupOf = (layout, id) => layout.groups.find(g => g.tabs.includes(id));

test('factory layout docks Propriedades/Pincéis left, beside the toolbar', () => {
  const layout = factoryLayout('illustration', { width: 1600 });
  const tools = groupOf(layout, 'tools');
  const properties = groupOf(layout, 'properties');
  const brushes = groupOf(layout, 'brushes');
  assert.equal(tools.side, 'left');
  assert.deepEqual(tools.tabs, ['tools']);
  // Separate stacked panels, Propriedades above Pincéis, never tabs.
  assert.equal(properties.side, 'left');
  assert.deepEqual(properties.tabs, ['properties']);
  assert.equal(brushes.side, 'left');
  assert.deepEqual(brushes.tabs, ['brushes']);
  assert.ok(layout.groups.indexOf(properties) < layout.groups.indexOf(brushes));
  assert.equal(layout.left, 46);
  assert.equal(layout.dockLeft, 285);
  for (const id of ['color', 'recent', 'layers']) assert.equal(groupOf(layout, id).side, 'right', id);
  assert.deepEqual(layout.hidden, ['timeline', 'post', 'navigator']);

  const animation = factoryLayout('animation', { width: 1600 });
  assert.equal(groupOf(animation, 'properties').side, 'left');
  assert.equal(groupOf(animation, 'timeline').side, 'bottom');
  assert.ok(animation.hidden.includes('recent'));
  assert.ok(!animation.hidden.includes('timeline'));
});

test('only the untouched old factory layout migrates', () => {
  // Independent fixture of the pre-change factory arrangement.
  const old = {
    groups: [
      { tabs: ['tools'], active: 'tools', side: 'left', x: 80, y: 100, w: 54, h: 400 },
      { tabs: ['color', 'properties', 'brushes'], active: 'color', side: 'right', x: 80, y: 100, w: 286, h: 390 },
      { tabs: ['recent'], active: 'recent', side: 'right', x: 80, y: 100, w: 286, h: 148 },
      { tabs: ['layers'], active: 'layers', side: 'right', x: 80, y: 100, w: 286, h: 400 },
      { tabs: ['timeline'], active: 'timeline', side: 'bottom', x: 80, y: 100, w: 780, h: 230 },
      { tabs: ['post'], active: 'post', side: 'float', x: 400, y: 85, w: 310, h: 510 },
      { tabs: ['navigator'], active: 'navigator', side: 'float', x: 900, y: 96, w: 280, h: 230 },
    ],
    hidden: ['timeline', 'post', 'navigator'],
    left: 46, right: 285, bottom: 225,
  };
  assert.equal(isLegacyFactory('illustration', structuredClone(old)), true);
  assert.equal(isLegacyFactory('illustration', factoryLayout('illustration')), false);
  const customized = structuredClone(old);
  customized.right = 320;
  assert.equal(isLegacyFactory('illustration', customized), false);
  const moved = structuredClone(old);
  moved.groups[1].side = 'left';
  assert.equal(isLegacyFactory('illustration', moved), false);
});

test('normalize repairs a saved left dock that stretched the toolbar', () => {
  const saved = factoryLayout('illustration');
  delete saved.dockLeft;
  saved.left = 285; // old shared rail: panel width, toolbar distorted inside
  const fixed = normalizeLayout(saved);
  assert.equal(fixed.dockLeft, 285);
  assert.equal(fixed.left, 46);

  // A deliberately widened two-column toolbar with no left panel is kept.
  const wideTools = factoryLayout('illustration');
  wideTools.groups = wideTools.groups.map(g =>
    g.tabs.includes('properties') ? { ...g, side: 'right' } : g);
  delete wideTools.dockLeft;
  wideTools.left = 84;
  const kept = normalizeLayout(wideTools);
  assert.equal(kept.left, 84);
  assert.equal(kept.dockLeft, undefined);

  // Tools merged as a tab are split back into their own group.
  const merged = factoryLayout('illustration');
  delete merged.stackedInspector;
  merged.groups = merged.groups.filter(g => !g.tabs.includes('tools') && !g.tabs.includes('brushes'));
  merged.groups[0].tabs = ['tools', 'properties', 'brushes'];
  merged.groups[0].active = 'tools';
  const split = normalizeLayout(merged);
  assert.deepEqual(groupOf(split, 'tools').tabs, ['tools']);
  assert.deepEqual(groupOf(split, 'properties').tabs, ['properties']);
  assert.deepEqual(groupOf(split, 'brushes').tabs, ['brushes']);
  assert.equal(groupOf(split, 'properties').active, 'properties');
});

test('docking a panel left gives it a column without touching the toolbar', () => {
  const layout = factoryLayout('illustration');
  // Start from the old arrangement: inspector on the right, no left column.
  const start = {
    ...layout, dockLeft: undefined,
    groups: layout.groups.map(g => g.tabs.includes('properties')||g.tabs.includes('brushes') ? { ...g, side: 'right' } : g),
  };
  const next = movePanel(start, 'properties', 'left', 0, 0, 'tools', 'after');
  assert.equal(groupOf(next, 'properties').side, 'left');
  assert.deepEqual(groupOf(next, 'tools').tabs, ['tools']);
  assert.equal(next.left, 46);
  assert.ok(next.dockLeft >= 246);

  // Tab-merging with the toolbar is refused in both directions.
  const tabbed = movePanel(layout, 'layers', 'left', 0, 0, 'tools');
  assert.deepEqual(groupOf(tabbed, 'tools').tabs, ['tools']);
  assert.deepEqual(groupOf(tabbed, 'layers').tabs, ['layers']);
  const toolsTabbed = movePanel(layout, 'tools', 'left', 0, 0, 'properties');
  assert.deepEqual(groupOf(toolsTabbed, 'tools').tabs, ['tools']);
  assert.deepEqual(groupOf(toolsTabbed, 'properties').tabs, ['properties']);

  // Reordering inside an existing column keeps its chosen width.
  const narrow = { ...factoryLayout('illustration'), dockLeft: 200 };
  const reordered = movePanel(narrow, 'properties', 'left', 0, 0, 'properties');
  assert.equal(reordered.dockLeft, 200);
  assert.equal(groupOf(reordered, 'properties').side, 'left');

  // Redock without a recorded home sends Propriedades/Pincéis left.
  const floating = movePanel(layout, 'brushes', 'float', 300, 200);
  delete floating.homes;
  assert.equal(groupOf(redock(floating, 'brushes'), 'brushes').side, 'left');
});

test('saved tabbed/floating inspector migrates to stacked left panels once', () => {
  const saved = factoryLayout('illustration');
  delete saved.stackedInspector;
  saved.groups = saved.groups.filter(g => !g.tabs.includes('properties') && !g.tabs.includes('brushes'));
  saved.groups.push({ tabs: ['properties', 'brushes'], active: 'brushes', side: 'float', x: 300, y: 200, w: 286, h: 490 });
  const fixed = normalizeLayout(structuredClone(saved));
  assert.deepEqual(groupOf(fixed, 'properties').tabs, ['properties']);
  assert.deepEqual(groupOf(fixed, 'brushes').tabs, ['brushes']);
  assert.equal(groupOf(fixed, 'properties').side, 'left');
  assert.equal(groupOf(fixed, 'brushes').side, 'left');
  assert.ok(fixed.groups.indexOf(groupOf(fixed, 'properties')) < fixed.groups.indexOf(groupOf(fixed, 'brushes')));
  assert.equal(fixed.left, 46);
  // A deliberate tab merge after migration is kept on the next load.
  const merged = structuredClone(fixed);
  merged.groups = merged.groups.filter(g => !g.tabs.includes('brushes'));
  groupOf(merged, 'properties').tabs = ['properties', 'brushes'];
  assert.deepEqual(groupOf(normalizeLayout(merged), 'properties').tabs, ['properties', 'brushes']);
});

test('side columns separate the toolbar from the panel stack', () => {
  const layout = factoryLayout('illustration');
  const left = sideColumns(layout.groups.filter(g => g.side === 'left'), 'left');
  assert.deepEqual(left.tools.map(g => g.active), ['tools']);
  assert.deepEqual(left.panels.map(g => g.active), ['properties', 'brushes']);
  const right = sideColumns(layout.groups.filter(g => g.side === 'right'), 'right');
  assert.deepEqual(right.tools, []);
  assert.deepEqual(right.panels.map(g => g.active), ['color', 'recent', 'layers']);
});

// Geometry of a 1600x900 window: toolbar 46px at x=5, left panel column
// 285px, right column 285px, workspace starting under the title bar.
const ctx = {
  viewport: { width: 1600, height: 900 },
  main: { left: 0, top: 60, width: 1600, height: 816 },
  columns: {
    leftTools: { left: 5, top: 65, width: 46, height: 806 },
    leftPanels: { left: 68, top: 65, width: 285, height: 806 },
    rightPanels: { left: 1305, top: 65, width: 285, height: 806 },
    bottom: undefined,
  },
  widths: { left: 46, dockLeft: 285, right: 285, bottom: 225 },
  ghost: { width: 286, height: 400, grabX: 60, grabY: 14 },
};
const hit = (id, side, tabs, rect) => ({ id, side, tabs, rect });

test('drop preview zones match the destination column, tab or insertion', () => {
  // Over the toolbar: placeholder is the panel column beside it, not the rail.
  const onTools = resolveDrop(28, 300, 'layers',
    hit('tools', 'left', ['tools'], ctx.columns.leftTools), ctx);
  assert.equal(onTools.side, 'left');
  assert.equal(onTools.kind, 'column');
  assert.deepEqual(onTools.zone, ctx.columns.leftPanels);
  assert.equal(dropHint(onTools, 'layers'), 'Esquerda');

  // No left panel column yet: placeholder is synthesized beside the toolbar.
  const bare = { ...ctx, columns: { ...ctx.columns, leftPanels: undefined } };
  const beside = resolveDrop(28, 300, 'properties',
    hit('tools', 'left', ['tools'], ctx.columns.leftTools), bare);
  assert.deepEqual(beside.zone, { left: 68, top: 65, width: 285, height: 806 });

  // Middle of another panel: tab merge, full rectangle.
  const colorRect = { left: 1305, top: 65, width: 285, height: 380 };
  const tab = resolveDrop(1440, 255, 'layers', hit('color', 'right', ['color'], colorRect), ctx);
  assert.equal(tab.kind, 'tab');
  assert.deepEqual(tab.zone, colorRect);
  assert.equal(dropHint(tab, 'layers'), 'Aba com Cor');

  // Top edge of another panel: insertion above, top half as placeholder.
  const insert = resolveDrop(1440, 90, 'layers', hit('color', 'right', ['color'], colorRect), ctx);
  assert.equal(insert.kind, 'insert');
  assert.equal(insert.position, 'before');
  assert.deepEqual(insert.zone, { ...colorRect, height: 190 });
  assert.equal(dropHint(insert, 'layers'), 'Acima de Cor');

  // Over the canvas: floating, ghost follows the cursor at drop size.
  const float = resolveDrop(800, 450, 'properties', undefined, ctx);
  assert.equal(float.kind, 'float');
  assert.deepEqual(float.zone, { left: 740, top: 436, width: 286, height: 400 });
  assert.deepEqual(float.ghost, float.zone);

  // Screen edges dock even without a column there.
  const bottom = resolveDrop(800, 880, 'layers', undefined, ctx);
  assert.equal(bottom.side, 'bottom');
  assert.equal(bottom.zone.height, 225);
});

test('dropping a panel back onto its own group keeps it in place', () => {
  const own = hit('properties', 'left', ['properties'], ctx.columns.leftPanels);
  const stay = resolveDrop(200, 468, 'brushes', own, ctx);
  assert.equal(stay.kind, 'tab');
  assert.equal(stay.target, 'properties');
  const layout = factoryLayout('illustration');
  const next = movePanel(layout, 'brushes', stay.side, 0, 0, stay.target, stay.position);
  assert.deepEqual(groupOf(next, 'brushes').tabs, ['properties', 'brushes']);
  assert.equal(groupOf(next, 'brushes').active, 'brushes');

  // A lone floating panel follows the cursor instead of tabbing into itself.
  const floatRect = { left: 300, top: 200, width: 286, height: 400 };
  const moving = resolveDrop(500, 300, 'properties',
    hit('properties', 'float', ['properties'], floatRect), ctx);
  assert.equal(moving.kind, 'float');
  assert.deepEqual(moving.zone, { left: 440, top: 286, width: 286, height: 400 });
});
