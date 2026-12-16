import { app } from 'electron';
import * as https from 'https';

export function isAllowedGithubHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return (
    h === 'github.com' ||
    h === 'api.github.com' ||
    h.endsWith('.githubusercontent.com') ||
    h === 'githubusercontent.com'
  );
}

export function fetchJson(urlStr: string, timeoutMs = 12000, redirectsLeft = 6): Promise<any> {
  return new Promise((resolve, reject) => {
    let parsed: URL;
    try {
      parsed = new URL(urlStr);
    } catch {
      reject(new Error('URL inválida'));
      return;
    }
    if (parsed.protocol !== 'https:' || !isAllowedGithubHost(parsed.hostname)) {
      reject(new Error('Host não permitido'));
      return;
    }

    const isApi = parsed.hostname.toLowerCase() === 'api.github.com';
    const headers: Record<string, string> = {
      'User-Agent': `CelSketch-Launcher/${app.getVersion()}`,
      Accept: isApi ? 'application/vnd.github+json' : 'application/json, */*'
    };
    if (isApi) headers['X-GitHub-Api-Version'] = '2022-11-28';

    const req = https.get(
      parsed,
      {
        headers,
        timeout: timeoutMs
      },
      (res) => {
        const status = res.statusCode || 0;
        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume();
          if (redirectsLeft <= 0) {
            reject(new Error('Muitos redirecionamentos ao verificar atualizações.'));
            return;
          }
          const nextUrl = new URL(res.headers.location, parsed).toString();
          fetchJson(nextUrl, timeoutMs, redirectsLeft - 1).then(resolve, reject);
          return;
        }
        let body = '';
        res.setEncoding('utf-8');
        res.on('data', (chunk) => {
          body += chunk;
          if (body.length > 2 * 1024 * 1024) {
            req.destroy(new Error('Resposta muito grande'));
          }
        });
        res.on('end', () => {
          if (status === 403 && res.headers['x-ratelimit-remaining'] === '0') {
            reject(new Error('Limite de consultas da API do GitHub atingido. Tente novamente em alguns minutos.'));
            return;
          }
          if (status === 404) {
            reject(new Error('Nenhuma release publicada encontrada no GitHub.'));
            return;
          }
          if (status < 200 || status >= 300) {
            reject(new Error(`Erro HTTP ${status} ao verificar atualizações.`));
            return;
          }
          try {
            resolve(JSON.parse(body));
          } catch {
            reject(new Error('Resposta inválida do GitHub.'));
          }
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error('Tempo limite excedido ao conectar ao GitHub.'));
    });
    req.on('error', (err) => {
      reject(err);
    });
  });
}

/**
 * Resolves the latest release tag via GitHub web redirect (`github.com/.../releases/latest` -> `.../releases/tag/vX.Y.Z`).
 * Completely immune to the 60/hour `api.github.com` unauthenticated rate limit!
 */
export function fetchLatestTagViaRedirect(releaseUrl: string, timeoutMs = 10000): Promise<string> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(releaseUrl);
    const req = https.request(
      parsed,
      {
        method: 'HEAD',
        headers: {
          'User-Agent': `CelSketch-Launcher/${app.getVersion()}`
        },
        timeout: timeoutMs
      },
      (res) => {
        res.resume();
        const loc = res.headers.location || '';
        const match = /\/releases\/tag\/([^/?#]+)/i.exec(loc);
        if (match && match[1]) {
          resolve(decodeURIComponent(match[1]));
          return;
        }
        reject(new Error(`Redirecionamento inesperado (${res.statusCode || 0})`));
      }
    );
    req.on('timeout', () => req.destroy(new Error('Tempo limite excedido ao conectar ao GitHub.')));
    req.on('error', (err) => reject(err));
    req.end();
  });
}
