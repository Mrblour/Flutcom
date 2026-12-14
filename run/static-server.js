/**
 * run/static-server.js — Servidor HTTP estático nativo de Node.js para Flutcom (dev & preview)
 *
 * Ventajas frente a `npx serve -s`:
 *   · Arranque instantáneo (~5 ms, 0 dependencias externas)
 *   · Sirve archivos reales (.html, .js, .css, .json, .svg, etc.) con MIME types exactos
 *     SIN `cleanUrls` (nunca rompe fetch('/resources/views/.../home.html'))
 *   · Soporta directorios pre-renderizados SSG (`/ejemplos/` → `dist/ejemplos/index.html`)
 *   · SPA fallback a `index.html` únicamente para rutas limpias sin extensión (en modo dev)
 *   · Bloquea path traversal (`..`), dotfiles (`/.git`, `/.env`, `/.npmrc`) y métodos no GET/HEAD
 */

const http = require('http');
const fs   = require('fs');
const path = require('path');
const { DEV_ISLAND_ENDPOINT, getDevIslandScript } = require('./dev-island');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js'  : 'application/javascript; charset=utf-8',
  '.mjs' : 'application/javascript; charset=utf-8',
  '.css' : 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg' : 'image/svg+xml',
  '.png' : 'image/png',
  '.jpg' : 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif' : 'image/gif',
  '.ico' : 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf' : 'font/ttf',
  '.xml' : 'application/xml; charset=utf-8',
  '.txt' : 'text/plain; charset=utf-8',
};

const BLOCKED_FILES = new Set([
  'package.json',
  'package-lock.json',
  'update.md',
  'update-security.md',
  'croquis.md',
  'alert.gpt.md',
]);

/**
 * Crea e inicia un servidor HTTP estático.
 * @param {{ rootDir: string, port: number, spaFallback?: boolean, devIsland?: boolean }} options
 * @returns {Promise<http.Server>}
 */
function startStaticServer({ rootDir, port, spaFallback = true, devIsland = false }) {
  const resolvedRoot = path.resolve(rootDir);
  const rootPrefix = process.platform === 'win32'
    ? (resolvedRoot + path.sep).toLowerCase()
    : (resolvedRoot + path.sep);
  const rootExact = process.platform === 'win32'
    ? resolvedRoot.toLowerCase()
    : resolvedRoot;

  const server = http.createServer((req, res) => {
    // Solo permitir métodos de lectura
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8', 'Allow': 'GET, HEAD' });
      res.end('Method Not Allowed');
      return;
    }

    const rawUrl = req.url || '/';
    let pathname = '/';
    try {
      pathname = decodeURIComponent(rawUrl.split('?')[0]);
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Bad Request');
      return;
    }

    // Endpoint virtual de la Dev Island (exclusivo de npm run dev)
    if (devIsland && pathname === DEV_ISLAND_ENDPOINT) {
      const script = getDevIslandScript();
      res.writeHead(200, {
        'Content-Type': 'application/javascript; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      if (req.method === 'HEAD') res.end();
      else res.end(script);
      return;
    }

    // Bloquear segmentos ocultos (dotfiles como /.git, /.env, /.npmrc) salvo /.well-known
    const segments = pathname.split('/').filter(Boolean);
    const hasBlockedDotSegment = segments.some((seg, idx) =>
      seg.startsWith('.') && !(idx === 0 && seg === '.well-known')
    );
    if (hasBlockedDotSegment || (segments.length === 1 && BLOCKED_FILES.has(segments[0].toLowerCase()))) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }

    // Normalizar y prevenir path traversal fuera de resolvedRoot
    const relPath = pathname.replace(/^\/+/, '');
    let filePath = path.resolve(resolvedRoot, relPath);
    const checkPath = process.platform === 'win32' ? filePath.toLowerCase() : filePath;
    if (checkPath !== rootExact && !checkPath.startsWith(rootPrefix)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }

    // Si es directorio, buscar index.html dentro (soporta SSG: /ejemplos/ → dist/ejemplos/index.html)
    if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
      filePath = path.join(filePath, 'index.html');
    }

    const rootIndexPath = path.join(resolvedRoot, 'index.html');
    const isRootShell = (target) =>
      (process.platform === 'win32'
        ? target.toLowerCase() === rootIndexPath.toLowerCase()
        : target === rootIndexPath);

    if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      sendFile(res, filePath, req.method === 'HEAD', devIsland && isRootShell(filePath));
      return;
    }

    // SPA fallback solo para rutas limpias sin extensión de archivo (ej. /ejemplos o /ejemplos/ en dev)
    const hasExtension = path.extname(pathname) !== '';
    if (spaFallback && !hasExtension) {
      if (fs.existsSync(rootIndexPath)) {
        const depth = Math.max(0, pathname.replace(/^\/+/, '').split('/').length - 1);
        sendFile(res, rootIndexPath, req.method === 'HEAD', devIsland, depth);
        return;
      }
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
  });

  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(port, () => resolve(server));
  });
}

function sendFile(res, filePath, headOnly, injectDevIsland = false, fallbackDepth = 0) {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  res.writeHead(200, {
    'Content-Type': contentType,
    'Cache-Control': 'no-cache',
    'X-Content-Type-Options': 'nosniff',
  });
  if (headOnly) {
    res.end();
    return;
  }
  if (ext === '.html' && (injectDevIsland || fallbackDepth > 0)) {
    let html = fs.readFileSync(filePath, 'utf8');
    if (fallbackDepth > 0) {
      const prefix = '../'.repeat(fallbackDepth);
      html = html.replace(
        /\b(href|src)="(assets\/|flutcom\/|plugins\/|resources\/)/gi,
        `$1="${prefix}$2`
      );
    }
    if (injectDevIsland) {
      const tag = `  <script src="${DEV_ISLAND_ENDPOINT}" defer></script>\n`;
      html = html.includes('</body>') ? html.replace('</body>', `${tag}</body>`) : (html + tag);
    }
    res.end(html);
    return;
  }
  fs.createReadStream(filePath).pipe(res);
}

module.exports = { startStaticServer };
