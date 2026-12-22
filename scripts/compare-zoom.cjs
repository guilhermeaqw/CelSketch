// node scripts/compare-zoom.cjs [base.asar current.asar]
// CI: after downloading main to RUNNER_TEMP/pen-base, run without arguments.
// Archive zoom.json (raw pairs) and zoom.md. Only measurement errors fail the job.
// rAF after transform reset is a proxy, not verification of sharp pixels.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { config } = require('./qa-zoom-latency.cjs');

function parse(log) {
  const results = log.split(/\r?\n/).filter(line => line.trimStart().startsWith('{'))
    .map(line => JSON.parse(line)).filter(row => row.result === 'ZOOM_PASS');
  assert.equal(results.length, 1, 'Expected one completed zoom run');
  const [run] = results;
  assert.deepEqual(run.config, config);
  assert.equal(run.samples.length, config.pairs);
  for (const pair of run.samples) {
    for (const sample of [pair.in, pair.out]) {
      assert.equal(sample.count, config.wheel.count);
      const { transformSettledMs, twoFramesAfterMs, burst, final } = sample;
      assert([transformSettledMs, twoFramesAfterMs].every(Number.isFinite) &&
        transformSettledMs >= 0 && twoFramesAfterMs >= transformSettledMs, 'Invalid zoom timing');
      for (const phase of [burst, final]) {
        assert(Number.isFinite(phase.maxGapMs) && phase.maxGapMs >= 0, 'Invalid frame gap');
        assert(Number.isSafeInteger(phase.stalls) && phase.stalls >= 0 &&
          Number.isSafeInteger(phase.frames) && phase.frames >= phase.stalls);
        assert.equal(phase.maxGapMs >= config.wheel.stallMs, phase.stalls > 0);
      }
      assert(final.frames >= 3);
    }
    assert(pair.in.before > 0 && pair.in.before < pair.in.after &&
      pair.in.after === pair.out.before && pair.out.after === pair.in.before);
  }
  return run;
}

function stats(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const percentile = p => sorted[Math.ceil(sorted.length * p) - 1];
  return { p50: percentile(.50), p95: percentile(.95), p99: percentile(.99), max: sorted.at(-1) };
}

function compare({ base, current }) {
  const reference = base[0];
  for (const runs of [base, current]) {
    assert.equal(runs.length, 3);
    for (const run of runs) {
      assert.equal(run.version, runs[0].version);
      assert.equal(run.electron, reference.electron);
      assert.equal(run.gpu, reference.gpu);
      for (const { in: sample } of run.samples) {
        assert.equal(sample.before, reference.samples[0].in.before);
        assert.equal(sample.after, reference.samples[0].in.after);
      }
    }
  }
  const lines = ['## Zoom 4K · 502 camadas · CPU · máscaras e pós-produção',
    '', 'Base ' + reference.version + ' → atual ' + current[0].version +
    '. Três rodadas de ' + config.pairs + ' pares, sem aquecimento nas estatísticas.',
    '⚠ indica aumento do P95 ≥ 20% e ≥ 2 ms. Apenas informativo.',
    'Tempos em ms. A pausa é o maior intervalo de rAF por gesto, incluindo a fase final.'];
  let warnings = 0;
  for (const direction of ['in', 'out']) {
    const [a, b] = [base, current].map(runs => runs.flatMap(run => run.samples.map(pair => pair[direction])));
    const stalls = samples => samples.reduce((n, s) => n + s.burst.stalls + s.final.stalls, 0);
    lines.push('', direction === 'in' ? '### Aproximar' : '### Afastar', '',
      'Intervalos ≥ 50 ms (base → atual) ' + stalls(a) + ' → ' + stalls(b), '',
      '| Métrica | Base P50 | Atual P50 | Base P95 | Atual P95 | Δ P95 | Base P99 | Atual P99 | Máx. base | Máx. atual |',
      '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
    for (const [name, read] of [
      ['Último evento até remover transformação', s => s.transformSettledMs],
      ['Último evento até mais dois quadros', s => s.twoFramesAfterMs],
      ['Maior pausa', s => Math.max(s.burst.maxGapMs, s.final.maxGapMs)],
    ]) {
      const old = stats(a.map(read)), now = stats(b.map(read));
      const delta = now.p95 - old.p95;
      const warn = delta >= 2 && now.p95 >= old.p95 * 1.2;
      if (warn) warnings++;
      const values = [old.p50, now.p50, old.p95, now.p95, delta, old.p99, now.p99, old.max, now.max];
      lines.push('| ' + (warn ? '⚠ ' : '') + name + ' | ' + values.map(n => n.toFixed(2)).join(' | ') + ' |');
    }
  }
  return { report: lines.join('\n') + '\n', warnings };
}

function measure(roots, execute) {
  const runs = { base: [], current: [] };
  for (let round = 0; round < 3; round++) {
    for (const key of round % 2 ? ['current', 'base'] : ['base', 'current']) {
      runs[key].push(parse(execute(roots[key])));
    }
  }
  return runs;
}

function execute(root) {
  console.error('Zoom', root);
  const child = spawnSync(process.execPath, [require.resolve('./qa-zoom-latency.cjs')], {
    env: { ...process.env, QA_APP_ROOT: root }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'],
  });
  if (child.error) throw child.error;
  assert.equal(child.status, 0, 'Zoom failed: ' + child.stdout);
  return child.stdout;
}

module.exports = { parse, stats, compare, measure };
if (require.main === module) {
  const packaged = 'release-celsketch/win-unpacked/resources/app.asar';
  const [, , base, current = packaged] = process.argv;
  const previous = base || path.join(process.env.RUNNER_TEMP || '.', 'pen-base', packaged);
  const roots = { base: fs.realpathSync(previous), current: fs.realpathSync(current) };
  assert.notEqual(roots.base, roots.current, 'Expected two distinct builds');
  const runs = measure(roots, execute);
  fs.writeFileSync('zoom.json', JSON.stringify({ roots, ...runs }) + '\n');
  const { report, warnings } = compare(runs);
  fs.writeFileSync('zoom.md', report);
  process.stdout.write(report);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, report);
  if (warnings) console.warn('::warning::Zoom P95 increased in ' + warnings + ' metrics');
}
