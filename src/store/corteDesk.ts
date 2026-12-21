import { factoryLayout, group, type Layout } from './panelDock';

export function corteDesk(): Layout {
  const base = factoryLayout('illustration', { width: window.innerWidth });
  const small = window.innerHeight < 900;
  return {
    ...base,
    left: 56,
    right: small ? 286 : 316,
    bottom: small ? 76 : 86,
    hidden: ['timeline', 'post'],
    groups: [
      group('tools', 'left'),
      { ...group('properties', 'right'), tabs: ['properties', 'navigator'], h: 290 },
      { ...group('color', 'right'), tabs: ['color', 'recent'], h: 365 },
      { ...group('layers', 'right'), h: 245 },
      group('brushes', 'bottom'),
      ...base.groups.filter(g => g.active === 'timeline' || g.active === 'post')
    ]
  };
}
