const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { transformSync } = require('esbuild');

const bloom = { enabled: true, bloomIntensity: 55 };

// Each case has its own renderer singleton and synthetic WebGL context.
function fixture() {
  const queries = [];
  const textures = new Set();
  const framebuffers = new Set();
  const copies = [];
  const bindings = new Map();
  const stale = [];
  const fault = {};
  let framebufferCount = 0;
  let unit;
  let error = 0;
  const noop = () => {};
  const gl = {
    TEXTURE0: 0, TEXTURE1: 1, NO_ERROR: 0, FRAMEBUFFER_COMPLETE: 0x8cd5,
    get drawingBufferWidth() { return gpu.width; },
    get drawingBufferHeight() { return gpu.height; },
    isContextLost: () => !!fault.lost,
    getError() {
      const value = error;
      error = 0;
      return value;
    },
    createShader: () => ({}), shaderSource: noop, compileShader: noop,
    getShaderParameter: () => true, deleteShader: noop,
    createProgram: () => ({}), attachShader: noop, linkProgram: noop,
    getProgramParameter: () => true, useProgram: noop,
    createVertexArray: () => ({}), bindVertexArray: noop,
    createTexture() {
      if (fault.texture) return null;
      const texture = {};
      textures.add(texture);
      return texture;
    },
    deleteTexture: texture => textures.delete(texture),
    activeTexture: value => { unit = value; },
    bindTexture(_, texture) {
      if (texture && !textures.has(texture)) stale.push(texture);
      bindings.set(unit, texture);
    },
    texParameteri: noop, pixelStorei: noop,
    texImage2D(...args) {
      if (args.length === 9 && fault.storage) throw Error('allocation failed');
    },
    texSubImage2D: noop,
    createFramebuffer() {
      if (++framebufferCount === fault.framebuffer) return null;
      const fbo = {};
      framebuffers.add(fbo);
      return fbo;
    },
    deleteFramebuffer: fbo => framebuffers.delete(fbo),
    bindFramebuffer(_, fbo) {
      if (fbo && !framebuffers.has(fbo)) stale.push(fbo);
    },
    framebufferTexture2D: noop,
    checkFramebufferStatus: () => fault.incomplete ? 0 : gl.FRAMEBUFFER_COMPLETE,
    viewport: noop, getUniformLocation(program, name) { queries.push({program, name}); return {program, name}; }, uniform1i: noop, uniform1f: noop, uniform2f: noop,
    drawArrays() {
      if (fault.draw) error = 0x0505;
    }
  };
  let gpu;
  const document = {
    createElement() {
      return {
        addEventListener: noop,
        getContext(kind) {
          if (kind === 'webgl2') {
            gpu = this;
            return gl;
          }
          return {
            save: noop, restore: noop, setTransform: noop, clearRect: noop, drawImage: noop, putImageData: noop,
            getImageData: () => ({ data: new Uint8ClampedArray(64) })
          };
        }
      };
    }
  };
  const ctx = {
    save: noop, restore: noop, setTransform: noop,
    drawImage(source) { copies.push(source === gpu ? 'GPU' : 'CPU'); }
  };
  const target = { width: 8, height: 8, getContext: () => ctx };
  const modules = new Map();
  function load(id) {
    if (modules.has(id)) return modules.get(id);
    const file = path.resolve(__dirname, '../src/utils', id + '.ts');
    const { code } = transformSync(readFileSync(file, 'utf8'), { loader: 'ts', format: 'cjs' });
    const mod = { exports: {} };
    new Function('module', 'exports', 'require', 'document', code)(mod, mod.exports, load, document);
    modules.set(id, mod.exports);
    return mod.exports;
  }
  const { applyPostProcessWebGL } = load('./webglPostProcess');
  const { applyPostProcessToCanvas } = load('./postProcessUtils');
  return {
    queries, applyPostProcessToCanvas, copies, bindings, fault, textures, framebuffers, stale,
    apply(size = 8, settings = { motionBlur: 1 }) {
      target.width = target.height = size;
      return applyPostProcessWebGL(target, settings);
    },
    renderBloom: () => applyPostProcessToCanvas(target, bloom)
  };
}

test('a failed resize cannot resurrect deleted GPU handles at the old size', () => {
  const f = fixture();
  assert.equal(f.apply(8), true);
  f.fault.framebuffer = 2;
  assert.equal(f.apply(16), false);
  assert.equal(f.apply(8), true);
  assert.deepEqual(f.stale, []);
  assert.equal(f.textures.size, 2);
  assert.equal(f.framebuffers.size, 1);
  assert.deepEqual(f.copies, ['GPU', 'GPU']);
});

for (const slot of [1, 2]) {
  test('failed bloom framebuffer ' + slot + ' uses the CPU once and recovers', () => {
    const f = fixture();
    f.fault.framebuffer = slot;
    f.renderBloom();
    assert.deepEqual(f.copies, ['CPU']);
    assert.equal(f.textures.size, f.framebuffers.size + 1);
    f.renderBloom();
    assert.deepEqual(f.copies, ['CPU', 'GPU']);
    assert.notEqual(f.bindings.get(0), f.bindings.get(1));
    assert.equal(f.framebuffers.size, 2);
    assert.equal(f.textures.size, 3);
  });
}

for (const mode of ['texture', 'storage', 'incomplete']) {
  test(mode + ' failure leaves only the source texture and permits retry', () => {
    const f = fixture();
    assert.equal(f.apply(), true);
    f.fault[mode] = true;
    assert.equal(f.apply(16), false);
    assert.equal(f.framebuffers.size, 0);
    assert.equal(f.textures.size, 1);
    assert.deepEqual(f.copies, ['GPU']);
    f.fault[mode] = false;
    assert.equal(f.apply(16), true);
    assert.deepEqual(f.stale, []);
  });
}

test('successful bloom reuses both targets and a failed draw never overwrites the input', () => {
  const f = fixture();
  assert.equal(f.apply(8, bloom), true);
  const originals = [...f.framebuffers];
  assert.equal(originals.length, 2);
  f.fault.draw = true;
  assert.equal(f.apply(8, bloom), false);
  assert.deepEqual(f.copies, ['GPU']);
  f.fault.draw = false;
  assert.equal(f.apply(8, bloom), true);
  originals.forEach(target => assert.ok(f.framebuffers.has(target)));
  f.fault.lost = true;
  assert.equal(f.apply(), false);
  assert.deepEqual(f.copies, ['GPU', 'GPU']);
});

test('identity offsets skip the full-size target, including bloom', () => {
  const f = fixture();
  assert.equal(f.apply(8, { motionBlur: 0.5, chromaticAberration: 0.49 }), true);
  assert.equal(f.framebuffers.size, 0);
  assert.equal(f.apply(8, { bloomIntensity: 55 }), true);
  assert.equal(f.framebuffers.size, 2);
  assert.equal(f.apply(8, { chromaticAberration: 0.5 }), true);
  assert.equal(f.framebuffers.size, 1); // Bloom buffers were released.
});

test('switching to a local effect releases unused motion and bloom targets', () => {
  const f=fixture();
  assert.ok(f.apply(8,{...bloom,motionBlur:12}));
  assert.equal(f.framebuffers.size,3);
  assert.ok(f.apply(8,{vignette:12}));
  assert.equal(f.framebuffers.size,0);
  assert.equal(f.textures.size,1);
  assert.ok(f.apply(8,bloom));
  assert.equal(f.framebuffers.size,2);
});

test('all post passes reuse uniform locations across resizes and parameter changes', () => {
  const f = fixture();
  assert.ok(f.apply(8, {...bloom, motionBlur: 12}));
  assert.equal(f.queries.length, 11);
  for (let i = 1; i <= 20; i++) {
    assert.ok(f.apply(8 + i, {...bloom, motionBlur: i, chromaticAberration: i, vignette: i}));
  }
  assert.equal(f.queries.length, 11);
});

test('CPU chromatic split matches immutable input with transparency and clamped edges', () => {
  const f = fixture();
  f.fault.lost = true;
  for (const width of [1, 2, 7, 33, 127]) {
    for (const amount of [0.5, 2.6, 24, 40]) {
      const height = 5;
      const shift = Math.min(24, Math.round(amount));
      const src = Uint8ClampedArray.from({length: width * height * 4},
        (_, i) => i % 12 === 3 ? 0 : (i * 73) % 256);
      const expected = src.slice();
      for (let i = 0; i < src.length; i += 4) {
        if (!src[i + 3]) continue;
        const x = (i / 4) % width;
        expected[i] = src[i - 4 * Math.min(x, shift)];
        expected[i + 2] = src[i + 2 + 4 * Math.min(width - x - 1, shift)];
      }
      let output, reads = 0;
      const ctx = {
        getImageData: () => { reads++; return {data: src.slice()}; },
        putImageData: img => { output = img.data; }
      };
      f.applyPostProcessToCanvas({width, height, getContext: () => ctx},
        {enabled: true, chromaticAberration: amount});
      assert.equal(reads, 1);
      assert.deepEqual(output, expected);
    }
  }
});
