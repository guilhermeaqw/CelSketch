// Run just the hidden launcher scenario with the same desktop IPC fixtures.
process.argv.push('--library-only');
require('./qa-new-project.cjs');
