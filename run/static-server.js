/**
 * run/static-server.js — Servidor HTTP estático nativo de Node.js para Flutcom (dev & preview)
 *
 * Ventajas frente a `npx serve -s`:
 *   · Arranque instantáneo (~5 ms, 0 dependencias externas)
 *   · Sirve archivos reales (.html, .js, .css, .json, .svg, etc.) con MIME types exactos
 *     SIN `cleanUrls` (nunca rompe fetch('/resources/views/.../home.html'))
 *   · Soporta directorios pre-renderizados SSG (`/ejemplos/` → `dist/ejemplos/index.html`)
 *   · SPA fallback a `index.html` únicamente para rutas limpias sin extensión (en modo dev)
 *   · Bloquea path traversal (`..`) fuera del rootDir
 */

const http = require('http');
const fs   = require('fs');
const path = require('path');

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

/**
 * Crea e inicia un servidor HTTP estático.
 * @param {{ rootDir: string, port: number, spaFallback?: boolean }} options
 * @returns {Promise<http.Server>}
 */
function startStaticServer({ rootDir, port, spaFallback = true }) {
  const resolvedRoot = path.resolve(rootDir);

  const server = http.createServer((req, res) => {
    const rawUrl = req.url || '/';
    let pathname = '/';
    try {
      pathname = decodeURIComponent(rawUrl.split('?')[0]);
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Bad Request');
      return;
    }

    // Normalizar y prevenir path traversal fuera de resolvedRoot
    const relPath = pathname.replace(/^\/+/, '');
    let filePath = path.resolve(resolvedRoot, relPath);
    if (filePath !== resolvedRoot && !filePath.startsWith(resolvedRoot + path.sep)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }

    // Si es directorio, buscar index.html dentro (soporta SSG: /ejemplos/ → dist/ejemplos/index.html)
    if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
      filePath = path.join(filePath, 'index.html');
    }

    if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      sendFile(res, filePath);
      return;
    }

    // SPA fallback solo para rutas limpias sin extensión de archivo (ej. /ejemplos en dev)
    const hasExtension = path.extname(pathname) !== '';
    if (spaFallback && !hasExtension) {
      const indexFile = path.join(resolvedRoot, 'index.html');
      if (fs.existsSync(indexFile)) {
        sendFile(res, indexFile);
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

function sendFile(res, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  res.writeHead(200, {
    'Content-Type': contentType,
    'Cache-Control': 'no-cache',
  });
  fs.createReadStream(filePath).pipe(res);
}

module.exports = { startStaticServer };
