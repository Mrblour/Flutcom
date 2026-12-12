/**
 * flutcom/runtime/router.js — Resolución de rutas (hash & history),
 * detección de basePath (raíz o subcarpeta), caché LRU de vistas,
 * prefetch al hover/focus y View Transitions API con fallback.
 */

import { isSafeLocalPath } from './security.js';

/**
 * Normaliza un prefijo de ruta base para que siempre empiece y termine con `/`.
 * @param {string} raw
 * @returns {string}
 */
export function normalizeBasePath(raw) {
  if (!raw || raw === '/') return '/';
  let p = String(raw).trim();
  if (!p.startsWith('/')) p = '/' + p;
  if (!p.endsWith('/')) p = p + '/';
  return p;
}

/**
 * Detecta el basePath real del despliegue (ej. `/` en Vercel/localhost o `/Flutcom/` en GitHub Pages)
 * usando `site.basePath` o resolviendo la ubicación del script `flutcom/main.js`.
 * @param {any} cfg
 * @returns {string}
 */
export function detectBasePath(cfg) {
  if (cfg?.basePath) return normalizeBasePath(cfg.basePath);

  if (typeof document !== 'undefined' && typeof window !== 'undefined') {
    const scripts = document.querySelectorAll('script[src]');
    for (const s of scripts) {
      const rawSrc = s.getAttribute('src') || '';
      if (rawSrc.includes('flutcom/main.js')) {
        try {
          const resolved = new URL(s.src || rawSrc, window.location.href);
          const idx = resolved.pathname.lastIndexOf('flutcom/main.js');
          if (idx !== -1) {
            return normalizeBasePath(resolved.pathname.slice(0, idx));
          }
        } catch { /* fallback */ }
      }
    }
  }

  return '/';
}

/**
 * Obtiene la clave de ruta actual según el modo (`history` o `hash`).
 * En modo `history`, soporta subpaths (`/Flutcom/ejemplos/`) y conserva
 * compatibilidad con hashes antiguos (`#ejemplos`).
 * @param {'hash'|'history'} routing
 * @param {string} basePath
 * @param {string} defaultView
 * @param {Record<string, any>} routes
 * @returns {string}
 */
export function getCurrentRouteKey(routing, basePath, defaultView, routes) {
  const hashKey = (window.location.hash || '').replace(/^#/, '').trim();

  if (routing !== 'history') {
    return hashKey || defaultView;
  }

  // Retrocompatibilidad: si llegan enlaces viejos con #ruta válida
  if (hashKey && Object.prototype.hasOwnProperty.call(routes, hashKey)) {
    return hashKey;
  }

  let pathname = window.location.pathname || '/';
  const base = normalizeBasePath(basePath);

  if (base !== '/' && pathname.startsWith(base)) {
    pathname = pathname.slice(base.length);
  } else if (base !== '/' && pathname + '/' === base) {
    pathname = '';
  }

  // Limpiar barras iniciales/finales e `index.html`
  const clean = pathname
    .replace(/^\/+/, '')
    .replace(/\/?index\.html$/i, '')
    .replace(/\/+$/, '');

  return clean || defaultView;
}

/**
 * Construye la URL pública para una clave de ruta según el modo de routing.
 * @param {string} routeKey
 * @param {'hash'|'history'} routing
 * @param {string} basePath
 * @param {string} defaultView
 * @returns {string}
 */
export function buildRouteUrl(routeKey, routing, basePath, defaultView) {
  const clean = (routeKey || '').replace(/^#/, '').trim();
  if (routing !== 'history') {
    return `#${clean || defaultView}`;
  }
  const base = normalizeBasePath(basePath);
  if (!clean || clean === defaultView) return base;
  return `${base}${clean}/`;
}

/**
 * Resuelve una ruta a partir de su clave, preservando todos los campos SEO
 * y protegiendo contra Prototype Pollution.
 * @param {Record<string, any>} routes
 * @param {any} cfg
 * @param {string} hash
 */
export function resolveRoute(routes, cfg, hash) {
  if (!hash || !Object.prototype.hasOwnProperty.call(routes, hash)) return null;
  const r = routes[hash];
  if (!r) return null;
  if (typeof r === 'string') {
    return {
      path: r,
      title: hash.charAt(0).toUpperCase() + hash.slice(1),
      description: cfg?.descripcion || '',
    };
  }
  return {
    ...r,
    path: r.view || r.path || '',
    title: r.title || hash,
    description: r.description || cfg?.descripcion || '',
  };
}

/**
 * Normaliza atributos `src` relativos de imágenes/media dentro de un contenedor
 * cuando se inyecta HTML dinámicamente en una subruta limpia (`/ejemplos/`).
 * @param {Element} rootEl
 * @param {string} basePath
 */
export function normalizeRelativeMedia(rootEl, basePath) {
  if (!rootEl) return;
  const base = normalizeBasePath(basePath);
  rootEl.querySelectorAll('img[src], source[src], video[src], audio[src]').forEach(el => {
    const src = el.getAttribute('src');
    if (!src) return;
    if (src.startsWith('/') || src.startsWith('http://') || src.startsWith('https://') || src.startsWith('data:') || src.startsWith('../') || src.startsWith('//')) {
      return;
    }
    el.setAttribute('src', `${base}${src.replace(/^\.\//, '')}`);
  });
}

/**
 * Caché LRU ligera en memoria para vistas HTML (evita re-fetch en navegación SPA).
 * @param {number} [maxSize=20]
 */
export function createViewCache(maxSize = 20) {
  const cache = new Map();
  return {
    get(key) {
      if (!cache.has(key)) return undefined;
      const val = cache.get(key);
      cache.delete(key);
      cache.set(key, val);
      return val;
    },
    set(key, html) {
      if (cache.has(key)) cache.delete(key);
      cache.set(key, html);
      if (cache.size > maxSize) {
        const oldestKey = cache.keys().next().value;
        cache.delete(oldestKey);
      }
    },
    has(key) {
      return cache.has(key);
    },
    clear() {
      cache.clear();
    },
    get size() {
      return cache.size;
    },
  };
}

/**
 * Pre-carga el HTML de una ruta registrada en memoria antes de que el usuario haga clic.
 * @param {any} app
 * @param {string} routeName
 */
export async function prefetchView(app, routeName) {
  const clean = (routeName || '').replace(/^#/, '');
  const route = app._resolveRoute(clean);
  if (!route || !route.path || !isSafeLocalPath(route.path)) return;

  if (app._viewCache.has(route.path) || app._inflightViews.has(route.path)) return;

  const task = (async () => {
    try {
      const url = typeof app._resolveUrl === 'function'
        ? app._resolveUrl(route.path)
        : app._versionUrl(route.path);
      const res = await fetch(url);
      if (res.ok) {
        app._viewCache.set(route.path, await res.text());
      }
    } catch {
      /* fallo silencioso en prefetch */
    } finally {
      app._inflightViews.delete(route.path);
    }
  })();

  app._inflightViews.set(route.path, task);
  return task;
}

/**
 * Registra listeners de prefetch al pasar el cursor (mouseenter) o enfocar (focusin)
 * sobre enlaces internos de navegación SPA.
 * @param {any} app
 * @param {Document | Element} [root=document]
 */
export function bindPrefetchLinks(app, root = document) {
  const links = root.querySelectorAll('a[data-view], a[href^="#"]');
  links.forEach(link => {
    if (link.hasAttribute('data-fc-prefetch')) return;

    const target = link.getAttribute('data-view') || (link.getAttribute('href') || '').slice(1);
    if (!target || !Object.prototype.hasOwnProperty.call(app._routes, target)) return;

    const trigger = () => app.prefetch(target);
    link.addEventListener('mouseenter', trigger, { once: true });
    link.addEventListener('focusin', trigger, { once: true });
    link.setAttribute('data-fc-prefetch', 'true');
  });
}

/**
 * Ejecuta una actualización del DOM usando View Transitions API cuando está
 * disponible y el usuario no prefiere movimiento reducido.
 * @param {() => Promise<void> | void} updateFn
 */
export async function runWithViewTransition(updateFn) {
  const reduced =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (!reduced && typeof document !== 'undefined' && typeof document.startViewTransition === 'function') {
    const transition = document.startViewTransition(async () => {
      await updateFn();
    });
    await transition.finished.catch(() => {});
    return true;
  }

  await updateFn();
  return false;
}
