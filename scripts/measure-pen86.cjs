'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { parse } = require('./compare-pen86.cjs');

const packaged = 'release-celsketch/win-unpacked/resources/app.asar';
// Three releases make p95 equal the maximum. Use the same 24 measured
// pairs for each package and keep the cold pair separate.
const rounds = 24;
const scenarios = [
  { layers: 200, flags: [] },
  { layers: 502, flags: ['--post', '--post-layer', '--masks', '--navigator'], cpu: true },
];

function schedule(builds) {
  return scenarios.flatMap((scenario, index) => {
    const order = index % 2 ? [...builds].reverse() : builds;
    return order.map(build => ({ ...scenario, ...build }));
  });
}

module.exports = { schedule };
if (require.main === module) {
  const builds = [
    { root: path.resolve(process.env.RUNNER_TEMP, 'pen-base', packaged), log: 'pen-base.log' },
    { root: path.resolve(packaged), log: 'pen.log' },
  ];
  for (const { root, log } of builds) {
    const file = fs.statSync(root);
    assert(file.isFile() && file.size > 0, 'Missing or empty package: ' + root);
    fs.writeFileSync(log, '');
  }

  for (const { root, log, layers, flags, cpu } of schedule(builds)) {
    const env = { ...process.env, QA_APP_ROOT: root };
    if (cpu) env.QA_CPU_ONLY = '1';
    else delete env.QA_CPU_ONLY;
    console.log(root, layers, ...flags);
    const result = spawnSync(process.execPath, [
      path.join(__dirname, 'qa-pen-latency86.cjs'),
      '--layers=' + layers, '--rounds=' + rounds, ...flags,
    ], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
    if (result.error) throw result.error;
    process.stdout.write(result.stdout);
    fs.appendFileSync(log, result.stdout + '\n');
    assert.equal(result.status, 0, 'Latency measurement failed: ' + log);
    const measured = parse(result.stdout, { requireQueue: true });
    assert.equal(measured.size, 1);
    assert([...measured.keys()][0].startsWith(layers + ' layers, ' + rounds + ' rounds,'), 'Unexpected scenario');
  }
}
