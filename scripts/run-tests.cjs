const { spawnSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

const rootDir = path.resolve(__dirname, '..');
const isolated = spawnSync(process.execPath, [
  '--test',
  'scripts/updateResume.test.cjs',
  'scripts/infiniteView.test.cjs',
  'scripts/layer-cache.test.cjs',
  'scripts/layerResolverPerf.test.cjs',
  'scripts/ref-layout.test.cjs',
  'scripts/clip.test.cjs',
  'scripts/history-budget.test.cjs',
  'scripts/radial-shapes.test.cjs',
  'scripts/perspectiveTransform.test.cjs',
  'scripts/activity.test.cjs',
  'scripts/brushProgram.test.cjs',
  'scripts/colorChannels.test.cjs',
  'scripts/tonalCurve.test.cjs',
  'scripts/stampTiming.test.cjs',
  'scripts/layerMove.test.cjs',
  'scripts/bitmapBudget.test.cjs',
  'scripts/graphicsProfiles.test.cjs',
  'scripts/recovery.test.cjs',
  'scripts/persistence.test.cjs',
  'scripts/saveCopy.test.cjs',
  'scripts/editorCommands.test.cjs',
  'scripts/windowIpc.test.cjs'
], { cwd: rootDir, stdio: 'inherit' });
if (isolated.error) throw isolated.error;
if (isolated.status !== 0) process.exit(isolated.status ?? 1);

const electronExe =
  process.platform === 'win32'
    ? path.join(rootDir, 'node_modules', 'electron', 'dist', 'electron.exe')
    : path.join(rootDir, 'node_modules', '.bin', 'electron');
const testEntry = path.join(__dirname, 'test-e2e.cjs');
const reportPath = path.join(os.tmpdir(), `celsketch-e2e-${Date.now()}.json`);

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'celsketch-e2e-profile-'));
const res = spawnSync(electronExe, [testEntry, '--user-data-dir=' + profile], {
  env: { ...process.env, CELSKETCH_TEST_REPORT: reportPath },
  stdio: 'inherit'
});

fs.rmSync(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });

if (!fs.existsSync(reportPath)) {
  console.error('E2E test failed: no report written (exit code ' + res.status + ')');
  process.exit(1);
}

const report = JSON.parse(fs.readFileSync(reportPath, 'utf-8'));
try {
  fs.unlinkSync(reportPath);
} catch {
  // ignore cleanup
}

console.log(JSON.stringify(report, null, 2));
if (!report.ok) {
  console.error('CelSketch E2E test suite FAILED.');
  process.exit(1);
}
console.log('CelSketch E2E test suite PASSED!');
process.exit(0);
