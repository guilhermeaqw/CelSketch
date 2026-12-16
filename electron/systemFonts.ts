import { execFile } from 'child_process';

// List installed system font families on the user's PC (cached!)
let cachedSystemFonts: string[] | null = null;
export async function listSystemFonts(): Promise<string[]> {
  if (cachedSystemFonts) return cachedSystemFonts;
  const fallback = [
    'Segoe UI',
    'Arial',
    'Calibri',
    'Cambria',
    'Comic Sans MS',
    'Consolas',
    'Courier New',
    'Georgia',
    'Impact',
    'Tahoma',
    'Times New Roman',
    'Trebuchet MS',
    'Verdana'
  ];
  if (process.platform !== 'win32') {
    cachedSystemFonts = fallback;
    return cachedSystemFonts;
  }
  return new Promise<string[]>((resolve) => {
    execFile(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        'Add-Type -AssemblyName System.Drawing; (New-Object System.Drawing.Text.InstalledFontCollection).Families | ForEach-Object { $_.Name }'
      ],
      { timeout: 6000, maxBuffer: 1024 * 1024 },
      (err, stdout) => {
        if (err || !stdout) {
          cachedSystemFonts = fallback;
          resolve(fallback);
          return;
        }
        const list = Array.from(
          new Set(
            stdout
              .split(/\r?\n/)
              .map((s) => s.trim())
              .filter(Boolean)
          )
        ).sort((a, b) => a.localeCompare(b));
        cachedSystemFonts = list.length > 0 ? list : fallback;
        resolve(cachedSystemFonts);
      }
    );
  });
}
