const fs = require('node:fs');
const assert = require('node:assert/strict');

function parse(log, { requireQueue = false } = {}) {
  const scenarios = new Map();
  for (const line of log.split(/\r?\n/)) {
    if (!line.trimStart().startsWith('{')) continue;
    const { result, layers, rounds, config, ms } = JSON.parse(line.trim());
    if (result === undefined) continue;
    assert.equal(result, 'PASS');
    const { moves, post, navigator } = config;
    assert([layers, rounds, moves].every(n => Number.isSafeInteger(n) && n > 0));
    assert.equal(rounds, config.rounds);
    assert.equal(typeof post, 'boolean');
    assert.equal(typeof navigator, 'boolean');
    const key = `${layers} layers, ${rounds} rounds, ${moves} moves, post=${post}, navigator=${navigator}` + (config.binary ? ", binary" : "") + (config.monitor ? ", F9" : "");
    assert(!scenarios.has(key), 'Duplicate scenario: ' + key);
    const metrics = new Map();
    // Older logs predate queue measurements. Reject partially recorded scenarios.
    const hasQueue = ['brush', 'eraser'].some(tool => 'queue' in ms[tool].pointermove);
    assert(!requireQueue || hasQueue, 'Missing input queue metrics');
    for (const tool of ['brush', 'eraser']) {
      for (const event of ['pointerdown', 'pointermove', 'pointerup']) {
        const moving = event === 'pointermove';
        const names = ['dispatch', 'raf2'];
        if (moving) names.push('gap');
        if (moving && hasQueue) names.push('queue');
        for (const metric of names) {
          const stats = ms[tool][event][metric];
          assert.equal(stats.count, rounds * (moving ? moves - Number(metric === 'gap') : 1));
          const fields = 'p99' in stats ? ['p50', 'p95', 'p99', 'max'] : ['p50', 'p95', 'max'];
          for (const field of fields) {
            const value = stats[field];
            assert(Number.isFinite(value) && value >= 0, 'Invalid latency: ' + field);
            metrics.set([tool, event, metric, field].join(' '), value);
          }
        }
      }
    }
    scenarios.set(key, metrics);
  }
  assert(scenarios.size, 'No pen latency results');
  return scenarios;
}

function compare(current, baseline) {
  const lines = ['## Pen latency (ms)', ''];
  let warnings = 0, queueWarnings = 0;
  if (!baseline) lines.push('No baseline available. Recording current measurements.');
  else lines.push('⚠ marks p95 increases of at least 20% and 2 ms. Input queue warnings are advisory.');
  for (const [key, metrics] of current) {
    const previous = baseline?.get(key);
    lines.push('', '### ' + key, '');
    if (baseline && !previous) lines.push('New scenario.', '');
    lines.push('| Metric | Base | Current | Δ ms | Δ % |', '|---|---:|---:|---:|---:|');
    for (const [name, value] of metrics) {
      const old = previous?.get(name);
      const delta = Math.round((value - old) * 100) / 100;
      const warn = name.endsWith(' p95') && delta >= 2 && delta * 5 >= old;
      if (warn) {
        if (name.endsWith(' queue p95')) queueWarnings++;
        else warnings++;
      }
      const percent = old ? (delta * 100 / old).toFixed(1) + '%' : '—';
      lines.push(`| ${warn ? '⚠ ' : ''}${name} | ${old ?? '—'} | ${value} | ${old !== undefined ? delta.toFixed(2) : '—'} | ${percent} |`);
    }
  }
  for (const key of baseline?.keys() ?? []) {
    if (!current.has(key)) lines.push('', 'Missing current scenario: ' + key);
  }
  return { report: lines.join('\n') + '\n', warnings, queueWarnings };
}

function releaseBlocker(current, baseline, warnings) {
  if (!baseline) return 'No verified latency baseline available';
  if (current.size !== baseline.size || [...baseline.keys()].some(key => !current.has(key)))
    return 'Latency scenarios differ from the successful baseline';
  if (warnings) return 'Pen latency regressed in ' + warnings + ' p95 metrics';
  return null;
}

module.exports = { parse, compare, releaseBlocker };
if (require.main === module) {
  const [, , current, base] = process.argv;
  const read = file => parse(fs.readFileSync(file, 'utf8'));
  const measured = read(current), previous = base && read(base);
  const { report, warnings, queueWarnings } = compare(measured, previous);
  console.log(report);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, report);
  if (queueWarnings) console.warn(`::warning::Input queue p95 increased for ${queueWarnings} metrics. See job summary.`);
  const reason = releaseBlocker(measured, previous, warnings);
  if (process.env.REQUIRE_PEN_GATE === '1' && reason) {
    console.error('::error::Release blocked. ' + reason + '. See job summary.');
    process.exitCode = 1;
  } else if (warnings) console.warn(`::warning::Pen latency increased for ${warnings} p95 metrics. See job summary.`);
}
