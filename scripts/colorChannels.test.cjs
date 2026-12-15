const test = require('node:test');
const assert = require('node:assert/strict');
const { modes, fromHex, toHex } = require('../src/components/rightpanel/colorChannels.ts');

test('RGB and shorthand hex', () => {
  assert.deepEqual(fromHex('#Fa0', 'RGB'), [255,170,0]);
  assert.equal(toHex([-1,127.5,280], 'RGB'), '#0080ff');
});

test('HSL and HSV distinguish lightness from value and wrap hue', () => {
  assert.deepEqual(fromHex('#008000', 'HSL'), [120,100,64/255*100]);
  assert.deepEqual(fromHex('#008000', 'HSV'), [120,100,128/255*100]);
  assert.equal(toHex([360,100,50], 'HSL'), '#ff0000');
  assert.equal(toHex([300,100,100], 'HSV'), '#ff00ff');
});

test('achromatic colors retain the selected hue', () => {
  for (const mode of ['HSL','HSV']) {
    for (const hex of ['#000','#888','#fff']) {
      assert.deepEqual(fromHex(hex, mode, 37).slice(0,2), [37,0]);
    }
  }
});

test('CIELAB D65 reference colors and sRGB clipping', () => {
  for (const [hex, lab] of [
    ['#000000',[0,0,0]], ['#ffffff',[100,0,0]],
    ['#ff0000',[53.241,80.092,67.203]], ['#0000ff',[32.297,79.188,-107.86]]
  ]) {
    fromHex(hex, 'Lab').forEach((v,i) => assert.ok(Math.abs(v-lab[i]) < 0.002));
    assert.equal(toHex(lab, 'Lab'), hex);
  }
  assert.equal(toHex([50,127,127], 'Lab'), '#ff0000');
});

for (const mode of modes) {
  test(mode + ' round trip on 4096 sRGB colors', () => {
    for (let i=0; i<4096; i++) {
      const hex = '#' + i.toString(16).padStart(3,'0').replace(/./g,'$&$&');
      assert.equal(toHex(fromHex(hex, mode), mode), hex);
    }
  });
}
