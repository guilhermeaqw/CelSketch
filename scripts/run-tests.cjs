const { spawnSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

const rootDir = path.resolve(__dirname, '..');

const suite = process.argv[2] ?? 'all';
if (!['all','unit','integration','e2e'].includes(suite)) throw Error('Unknown suite: '+suite);
const enabled = name => suite === 'all' || suite === name;

function run(binary, args, env = process.env) {
  const result = spawnSync(binary, args, { cwd: rootDir, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env, timeout: 600000 });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const all = (result.stdout || '') + (result.stderr || '');
    const lines = all.split(/\r?\n/).filter(l => /error|assert|fail|timeout|not ok/i.test(l)
      && !/listRecentProjects|bus\.cc|viz_main/.test(l));
    const tail = (lines.slice(-25).join('\n') || all.slice(-1500)).slice(0, 3500)
      .replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
    console.log('::error title=Test output::' + tail);
    throw new Error(args[0] + ' failed: ' + (result.signal ?? result.status));
  }
}

const tests = fs.readdirSync(__dirname).filter(name => name.endsWith('.test.cjs')).sort();
const requiresElectron = name => name === 'ribbonInk.test.cjs' || name.endsWith('.electron.test.cjs');
const nodeTests = tests.filter(name => !requiresElectron(name));
if (!nodeTests.length) throw new Error('No Node tests found');
if (enabled("unit")) run(process.execPath, ['--test', ...nodeTests.map(name => path.join(__dirname, name))]);

if (suite === 'unit') process.exit(0);
const electronExe = require('electron');

function runElectron(name, requireReport) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'celsketch-test-'));
  const reportPath = path.join(profile, 'result.json');
  try {
    run(electronExe, [path.join(__dirname, name), ...(requireReport ? ['--user-data-dir=' + profile] : [])], {
      ...process.env,
      CELSKETCH_TEST_PROFILE: profile,
      CELSKETCH_TEST_REPORT: reportPath
    });
    if (requireReport) {
      const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
      if (report.ok !== true) {
        const tail = JSON.stringify(report).slice(0, 3500)
          .replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
        console.log('::error title=E2E report::' + tail);
        throw new Error(name + ' reported failure');
      }
      console.log(JSON.stringify(report, null, 2));
    }
  } catch (error) {
    if (fs.existsSync(reportPath)) {
      const raw = fs.readFileSync(reportPath, 'utf8');
      console.error(raw);
      let summary = raw;
      try { const r = JSON.parse(raw); summary = JSON.stringify({ failed: r.failed, errors: r.errors }); } catch {}
      console.log('::error title=E2E report::' + summary.slice(0, 3500)
        .replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A'));
    }
    throw error;
  } finally {
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
  }
}

if (enabled('integration')) {
  const integrations = tests.filter(requiresElectron);
  if (!integrations.length) throw Error('No integration tests found');
  for (const name of integrations) {
    console.log('::notice title=Integration::' + name);
    try { runElectron(name, false); }
    catch (error) {
      console.log('::error title=Integration failed::' + name + ' ' + error.message);
      throw error;
    }
  }
}
if (enabled('e2e')) {
runElectron('test-e2e.cjs', true);
console.log('CelSketch E2E test suite PASSED!');
}
