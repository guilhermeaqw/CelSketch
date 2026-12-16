// Size is a review signal. Generated files and dependencies are excluded.
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const files = [];

function visit(dir) {
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, item.name);
    if (item.isDirectory() && (dir === root ? ['src','electron','scripts'].includes(item.name) : item.name !== 'node_modules')) visit(file);
    if (!item.isFile() || !/\.(?:[cm]?[jt]sx?|css|cpp|html|ps1|cmd)$/i.test(file)) continue;
    const lines = fs.readFileSync(file, 'utf8').trimEnd().split('\n').length;
    files.push({ file: path.relative(root, file).split(path.sep).join('/'), lines });
  }
}

visit(root);
files.sort((a, b) => b.lines - a.lines);
for (const {file, lines} of files) {
  if (lines < 300) break;
  const level = lines > 1000 ? 'priority' : lines >= 500 ? 'review' : 'check';
  console.log(level.padEnd(9), String(lines).padStart(5), file);
}
console.log(files.length, 'files checked');
