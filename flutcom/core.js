/**
 * ╔══════════════════════════════════════════════════════════╗
 * ║              FLUTCOM CORE  v2.1                          ║
 * ║  Framework SPA ligero para archivos estáticos            ║
 * ║                                                          ║
 * ║  ⚠️  NO MODIFICAR ESTE ARCHIVO                           ║
 * ║  Toda la configuración va en flutcom.config.js (raíz)    ║
 * ║                                                          ║
 * ║  Arquitectura modular (flutcom/runtime/):                ║
 * ║    · security.js   → escapeHtml, strictMode, rutas       ║
 * ║    · store.js      → Store reactivo O(1) por clave       ║
 * ║    · router.js     → Rutas, caché LRU, prefetch, VT API  ║
 * ║    · components.js → Motor v2 en paralelo + slots        ║
 * ║    · directives.js → Directivas declarativas fc-*        ║
 * ║    · plugins.js    → Cargador paralelo de plugins        ║
 * ║    · progress.js   → Barra de progreso cacheada #fc-bar  ║
 * ╚══════════════════════════════════════════════════════════╝
 */

import {
  HTML_ESCAPE_MAP,
  HTML_ESCAPE_RE,
  escapeHtml,
  isSafeLocalPath,
  execStrictFlutCall,
  executeScripts,
} from './runtime/security.js';
import { createStore } from './runtime/store.js';
import { createProgressBar } from './runtime/progress.js';
import { LAYOUT_TAGS, mountComponents } from './runtime/components.js';
import { bindDirectives } from './runtime/directives.js';
import { loadFlutcomPlugins, loadOnePlugin } from './runtime/plugins.js';
import {
  resolveRoute,
  createViewCache,
  prefetchView,
  bindPrefetchLinks,
  runWithViewTransition,
} from './runtime/router.js';

export class Flutcom {

  /**
   * @param {object} options
   * @param {object}   options.site        - { nombre, version, descripcion, defaultView, strictMode? }
   * @param {object}   options.partials    - { navbar, footer, links?, meta? }
   * @param {object}   options.routes      - { clave: 'ruta/a/vista.html' | RouteConfig }
   * @param {object}  [options.authRoutes] - Igual que routes (opcional)
   * @param {Array}   [options.resources]  - [{ type:'css'|'js', file:'...' }]
   * @param {Array}   [options.plugins]    - ['timer', 'animations'] nombres de plugins nativos Flutcom
   */
  constructor({
    site,
    partials,
    routes,
    authRoutes = {},
    resources  = [],
    plugins    = [],
  }) {
    this._cfg      = site;
    this._partials = partials;
    this._routes   = { ...routes, ...authRoutes };
    this._external = resources;
    this._default  = site.defaultView || 'home';

    this._hooks = {
      beforeLeave : [],
      beforeEnter : [],
      afterEnter  : [],
    };

    // Estado global reactivo indexado por clave O(1)
    this.store = createStore();

    this._guards = {};
    this._404fn  = this._default404.bind(this);

    // Cachés y cleanup por vista
    this._componentCache = {};
    this._viewCache      = createViewCache(20);
    this._inflightViews  = new Map();
    this._viewCleanups   = [];
    this._progress       = createProgressBar();

    // Versión precomputada para cache-busting de URLs
    this._v = this._cfg?.version ? `?v=${this._cfg.version}` : `?v=${Date.now()}`;

    // Sistema de Plugins Nativos Flutcom
    this._pluginNames   = plugins;
    this._activePlugins = [];
  }

  // ═══════════════════════════════════════════════════════════
  // API PÚBLICA
  // ═══════════════════════════════════════════════════════════

  on(event, fn) {
    if (!this._hooks[event]) {
      console.warn(`[Flutcom] Evento desconocido: "${event}". Usa: beforeLeave, beforeEnter, afterEnter`);
      return this;
    }
    this._hooks[event].push(fn);
    return this;
  }

  guard(route, fn, redirectTo = this._default) {
    const list = Array.isArray(route) ? route : [route];
    list.forEach(r => { this._guards[r] = { fn, redirectTo }; });
    return this;
  }

  on404(fn) {
    this._404fn = fn;
    return this;
  }

  /** Pre-carga el HTML de una ruta en caché antes de navegar */
  prefetch(routeName) {
    return prefetchView(this, routeName);
  }

  /** Procesa directivas reactivas en cualquier contenedor DOM */
  bind(container = document.body) {
    this._bindDirectives(container);
  }

  async init() {
    this._injectLoadingBar();

    if (this._cfg) {
      document.title = `${this._cfg.nombre} | ${this._cfg.descripcion ?? ''}`;
    }

    if (this._partials.navbar) await this._loadHTML('navbar', this._partials.navbar);
    if (this._partials.footer) await this._loadHTML('footer', this._partials.footer);

    this._fillConfigSlots();
    this._assignNavLinks();

    await this._loadFlutcomPlugins();

    this._initRouter();
    this._loadExternal(this._external);
  }

  // ═══════════════════════════════════════════════════════════
  // ROUTER Y NAVEGACIÓN
  // ═══════════════════════════════════════════════════════════

  _initRouter() {
    const resolve = async () => {
      const hash = window.location.hash.slice(1) || this._default;

      if (Object.prototype.hasOwnProperty.call(this._guards, hash)) {
        const { fn, redirectTo } = this._guards[hash];
        const allowed = await Promise.resolve(fn(hash));
        if (!allowed) { window.location.hash = redirectTo; return; }
      }

      const route = this._resolveRoute(hash);
      if (route) { this._currentRoute = route; await this._navigate(route.path, hash); }
      else { await this._show404(); }
    };

    window.addEventListener('hashchange', resolve);
    resolve();
  }

  _assignNavLinks() {
    document.querySelectorAll('a[data-view]').forEach(link => {
      if (link.hasAttribute('data-fc-bound')) return;
      const view = link.getAttribute('data-view');
      if (view && Object.prototype.hasOwnProperty.call(this._routes, view)) {
        link.addEventListener('click', e => {
          e.preventDefault();
          window.location.hash = view;
        });
        link.setAttribute('data-fc-bound', 'true');
      }
    });
    bindPrefetchLinks(this, document);
  }

  _resolveRoute(hash) {
    return resolveRoute(this._routes, this._cfg, hash);
  }

  async _navigate(viewPath, viewName) {
    const content = this._getContainer('content');
    if (!content) return;

    // Limpiar suscripciones y animaciones de la vista anterior
    this._viewCleanups.forEach(fn => fn());
    this._viewCleanups = [];

    await this._runHooks('beforeLeave', viewName, content);

    const isCached = this._viewCache.has(viewPath);
    if (!isCached) this._progressStart();

    await this._runHooks('beforeEnter', viewName, content);

    try {
      const usedViewTransition = await runWithViewTransition(async () => {
        if (!isCached && typeof document.startViewTransition !== 'function') {
          content.classList.add('fc-fade-out');
          await this._wait(140);
        }
        await this._loadHTML('content', viewPath, { useCache: true });
      });

      if (!usedViewTransition) {
        content.classList.remove('fc-fade-out');
        content.classList.add('fc-fade-in');
        setTimeout(() => content.classList.remove('fc-fade-in'), 350);
      }

      window.scrollTo({ top: 0, behavior: 'smooth' });
      this._assignNavLinks();

      await this._runHooks('afterEnter', viewName, content);

      for (const plugin of this._activePlugins) {
        if (typeof plugin.onNavigate === 'function') {
          try {
            await Promise.resolve(plugin.onNavigate(viewName, content));
          } catch (err) {
            console.warn(`[Flutcom Plugin] Error en onNavigate de "${plugin.name || '?'}":`, err);
          }
        }
      }

      document.dispatchEvent(new CustomEvent('fc-view-loaded', { detail: { view: viewName } }));
    } catch (err) {
      console.error('[Flutcom] Error cargando vista:', err);
      await this._show404();
    } finally {
      this._progressEnd();
    }
  }

  async _runHooks(event, viewName, el) {
    for (const fn of this._hooks[event]) {
      await Promise.resolve(fn(viewName, el));
    }
  }

  // ═══════════════════════════════════════════════════════════
  // 404
  // ═══════════════════════════════════════════════════════════

  async _show404() {
    const content = this._getContainer('content');
    if (!content) return;
    this._progressEnd();

    if (this._cfg?.notFoundView && isSafeLocalPath(this._cfg.notFoundView)) {
      try {
        const res = await fetch(this._versionUrl(this._cfg.notFoundView));
        if (res.ok) {
          content.innerHTML = await res.text();
          await this._mountComponents(content);
          this._bindDirectives(content);
          this._executeScripts(content);
          return;
        }
      } catch { /* Fallback al default si falla */ }
    }

    await Promise.resolve(this._404fn(content));
  }

  _default404(content) {
    const home = this._escapeHtml(this._default);
    const name = this._escapeHtml(this._cfg?.nombre ?? 'Flutcom');
    content.innerHTML = `
      <main style="min-height:60vh;display:flex;flex-direction:column;align-items:center;
                   justify-content:center;text-align:center;padding:2rem;gap:1rem;">
        <p style="font-size:5rem;font-weight:800;margin:0;line-height:1;">404</p>
        <p style="opacity:.5;margin:0;">Página no encontrada · ${name}</p>
        <a href="#${home}"
           style="margin-top:1rem;padding:.65rem 1.5rem;background:#fff;color:#000;
                  border-radius:9999px;text-decoration:none;font-weight:500;">
          ← Volver al inicio
        </a>
      </main>
    `;
  }

  // ═══════════════════════════════════════════════════════════
  // LOADERS Y DELEGACIÓN A RUNTIME
  // ═══════════════════════════════════════════════════════════

  static get LAYOUT_TAGS() {
    return LAYOUT_TAGS;
  }

  _getContainer(name) {
    if (name === 'content' || name === 'main') {
      return document.querySelector('flut-main, flut-content, [fc-main], [fc-content], #content');
    }
    if (name === 'navbar' || name === 'header') {
      return document.querySelector('flut-navbar, flut-header, [fc-partial="navbar"], [fc-partial="header"], #navbar');
    }
    if (name === 'footer') {
      return document.querySelector('flut-footer, [fc-partial="footer"], #footer');
    }
    return document.getElementById(name) || document.querySelector(`flut-${name}, [fc-partial="${name}"]`);
  }

  async _loadHTML(target, file, { useCache = false } = {}) {
    if (!isSafeLocalPath(file)) {
      throw new Error(`[Flutcom] Ruta HTML bloqueada (no segura): ${file}`);
    }

    let html = useCache ? this._viewCache.get(file) : undefined;
    if (html === undefined) {
      // Si ya había un prefetch en vuelo para esta misma vista, esperarlo
      const inflight = this._inflightViews.get(file);
      if (inflight) {
        await inflight;
        html = this._viewCache.get(file);
      }
    }

    if (html === undefined) {
      const res = await fetch(this._versionUrl(file));
      if (!res.ok) throw new Error(`[Flutcom] No se pudo cargar: ${file} (${res.status})`);
      html = await res.text();
      if (useCache) this._viewCache.set(file, html);
    }

    const el = (target instanceof Element) ? target : this._getContainer(target);
    if (el) {
      el.innerHTML = html;
      await this._mountComponents(el);
      this._bindDirectives(el);
      this._executeScripts(el);
    }
  }

  _loadExternal(resources) {
    for (const r of resources) {
      const vFile = this._versionUrl(r.file);
      if (r.type === 'css') {
        document.head.appendChild(
          Object.assign(document.createElement('link'), { rel: 'stylesheet', href: vFile })
        );
      } else if (r.type === 'js') {
        document.body.appendChild(
          Object.assign(document.createElement('script'), { src: vFile, defer: true })
        );
      }
    }
  }

  _loadFlutcomPlugins() {
    return loadFlutcomPlugins(this);
  }

  _loadOnePlugin(name) {
    return loadOnePlugin(this, name);
  }

  _mountComponents(rootEl) {
    return mountComponents(rootEl, {
      componentCache: this._componentCache,
      versionUrl: url => this._versionUrl(url),
      strictMode: Boolean(this._cfg?.strictMode),
    });
  }

  _bindDirectives(rootEl) {
    bindDirectives(rootEl, this);
  }

  _execStrictFlutCall(action) {
    return execStrictFlutCall(action);
  }

  _executeScripts(element) {
    executeScripts(element, { strictMode: Boolean(this._cfg?.strictMode) });
  }

  _injectLoadingBar() {
    this._progress.inject();
    this._bar = this._progress.bar;
  }

  _progressStart() { this._progress.start(); }
  _progressEnd()   { this._progress.end(); }

  _versionUrl(url) {
    if (!url || url.includes('?') || url.startsWith('http')) return url;
    return url + this._v;
  }

  _fillConfigSlots() {
    if (!this._cfg) return;
    document.querySelectorAll('[data-fc-slot]').forEach(el => {
      const key = el.getAttribute('data-fc-slot');
      if (this._cfg[key] !== undefined) el.textContent = this._cfg[key];
    });
    const sitio = document.getElementById('sitio');
    if (sitio && this._cfg.nombre) sitio.textContent = this._cfg.nombre;
    const pill = document.getElementById('app-version-pill');
    if (pill && this._cfg.version) pill.textContent = `v${this._cfg.version}`;
  }

  _escapeHtml(val) {
    return escapeHtml(val);
  }

  _wait(ms) { return new Promise(r => setTimeout(r, ms)); }
}

// Propiedades estáticas conservadas por retrocompatibilidad
Flutcom._HTML_ESCAPE_MAP = HTML_ESCAPE_MAP;
Flutcom._HTML_ESCAPE_RE  = HTML_ESCAPE_RE;
