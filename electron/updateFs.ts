import * as fs from 'fs';

// Use Electron's built-in 'original-fs' so .asar files are treated as ordinary files on disk
// (Node's patched fs in Electron intercepts .asar paths as virtual read-only directories and throws EPERM!)
export const rawFs: typeof fs = (() => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    return require('original-fs');
  } catch {
    return fs;
  }
})();
