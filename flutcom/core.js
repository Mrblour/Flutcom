/**
 * ╔══════════════════════════════════════════════════════════╗
 * ║              FLUTCOM CORE  v2.2                          ║
 * ║  Framework SPA + SSG ligero para archivos estáticos      ║
 * ║                                                          ║
 * ║  ⚠️  NO MODIFICAR ESTE ARCHIVO                           ║
 * ║  Toda la configuración va en flutcom.config.js (raíz)    ║
 * ║                                                          ║
 * ║  Arquitectura modular (flutcom/runtime/):                ║
 * ║    · security.js   → escapeHtml, strictMode, rutas       ║
 * ║    · store.js      → Store reactivo O(1) por clave       ║
 * ║    · router.js     → Hash/History, SSG, caché, prefetch  ║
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
  detectBasePath,
  getCurrentRouteKey,
  buildRouteUrl,
  resolveRoute,
  normalizeRelativeMedia,
  createViewCache,
  prefetchView,
  bindPrefetchLinks,
  runWithViewTransition,
} from './runtime/router.js';

export class Flutcom {

  /**
   * @param {object} options
   * @param {object}   options.site        - { nombre, version, descripcion, defaultView, routing?, basePath?, strictMode? }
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
    this._routing  = site?.routing === 'history' ? 'history' : 'hash';
    this._basePath = detectBasePath(site);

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
    this._resolveFn     = null;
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

  /** Navega programáticamente respetando el modo configurado (`history` o `hash`) */
  navigate(routeName) {
    const clean = (routeName || '').replace(/^#/, '').trim() || this._default;
    if (this._routing === 'history' && typeof window.history?.pushState === 'function') {
      const targetUrl = buildRouteUrl(clean, 'history', this._basePath, this._default);
      if (window.location.pathname !== targetUrl || window.location.hash) {
        window.history.pushState({ route: clean }, '', targetUrl);
      }
      if (typeof this._resolveFn === 'function') {
        return this._resolveFn();
      }
      return;
    }
    window.location.hash = clean;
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

    if (this._cfg && !document.querySelector('flut-main[data-fc-prerendered]')) {
      document.title = `${this._cfg.nombre} | ${this._cfg.descripcion ?? ''}`;
    }

    // ── Arranque paralelo: parciales + plugins + prefetch de la ruta inicial ──
    const initialKey = getCurrentRouteKey(this._routing, this._basePath, this._default, this._routes);
    const contentEl = this._getContainer('content');
    const isInitialPrerendered = contentEl?.getAttribute('data-fc-prerendered') === initialKey;

    const bootTasks = [];

    if (this._partials.navbar) {
      bootTasks.push(this._hydrateOrLoadPartial('navbar', this._partials.navbar));
    }
    if (this._partials.footer) {
      bootTasks.push(this._hydrateOrLoadPartial('footer', this._partials.footer));
    }

    bootTasks.push(this._loadFlutcomPlugins());

    if (!isInitialPrerendered) {
      bootTasks.push(this.prefetch(initialKey));
    }

    await Promise.allSettled(bootTasks);

    this._fillConfigSlots();
    this._assignNavLinks();

    await this._initRouter();
    this._loadExternal(this._external);
  }

  // ═══════════════════════════════════════════════════════════
  // ROUTER Y NAVEGACIÓN
  // ═══════════════════════════════════════════════════════════

  _initRouter() {
    const resolve = async () => {
      const routeKey = getCurrentRouteKey(this._routing, this._basePath, this._default, this._routes);

      // Si estamos en modo history pero entramos con un hash legacy (#ejemplos), limpiar URL
      if (this._routing === 'history' && window.location.hash) {
        const hashKey = window.location.hash.replace(/^#/, '').trim();
        if (hashKey && Object.prototype.hasOwnProperty.call(this._routes, hashKey)) {
          const cleanUrl = buildRouteUrl(hashKey, 'history', this._basePath, this._default);
          window.history.replaceState({ route: hashKey }, '', cleanUrl);
        }
      }

      if (Object.prototype.hasOwnProperty.call(this._guards, routeKey)) {
        const { fn, redirectTo } = this._guards[routeKey];
        const allowed = await Promise.resolve(fn(routeKey));
        if (!allowed) { this.navigate(redirectTo); return; }
      }

      const route = this._resolveRoute(routeKey);
      if (route) {
        this._currentRoute = route;
        await this._navigate(route.path, routeKey);
      } else {
        await this._show404();
      }
    };

    this._resolveFn = resolve;
    if (this._routing === 'history') {
      window.addEventListener('popstate', resolve);
    }
    window.addEventListener('hashchange', resolve);
    return resolve();
  }

  _assignNavLinks() {
    const links = document.querySelectorAll('a[data-view], a[href^="#"]');
    links.forEach(link => {
      if (link.hasAttribute('data-fc-bound')) return;

      const view = link.getAttribute('data-view') || (link.getAttribute('href') || '').slice(1);
      if (view && Object.prototype.hasOwnProperty.call(this._routes, view)) {
        if (this._routing === 'history') {
          link.setAttribute('href', buildRouteUrl(view, 'history', this._basePath, this._default));
        }
        link.addEventListener('click', e => {
          // Permitir abrir en nueva pestaña con Ctrl/Cmd/Shift/Click medio
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
          e.preventDefault();
          this.navigate(view);
        });
        link.setAttribute('data-fc-bound', 'true');
      }
    });
    bindPrefetchLinks(this, document);
  }

  _resolveRoute(hash) {
    return resolveRoute(this._routes, this._cfg, hash);
  }

  async _hydrateOrLoadPartial(targetName, file) {
    const el = this._getContainer(targetName);
    if (el && el.hasAttribute('data-fc-prerendered')) {
      el.removeAttribute('data-fc-prerendered');
      await this._mountComponents(el);
      this._bindDirectives(el);
      this._executeScripts(el);
      return;
    }
    await this._loadHTML(targetName, file);
  }

  async _navigate(viewPath, viewName) {
    const content = this._getContainer('content');
    if (!content) return;

    // ── Caso SSG: la vista inicial ya viene pre-renderizada en el HTML ──
    if (content.getAttribute('data-fc-prerendered') === viewName) {
      content.removeAttribute('data-fc-prerendered');
      this._viewCache.set(viewPath, content.innerHTML);

      await this._runHooks('beforeEnter', viewName, content);
      await this._mountComponents(content);
      this._bindDirectives(content);
      this._executeScripts(content);
      this._assignNavLinks();
      await this._runHooks('afterEnter', viewName, content);
      await this._notifyPluginsNavigate(viewName, content);
      document.dispatchEvent(new CustomEvent('fc-view-loaded', { detail: { view: viewName } }));
      return;
    }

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
      await this._notifyPluginsNavigate(viewName, content);

      document.dispatchEvent(new CustomEvent('fc-view-loaded', { detail: { view: viewName } }));
    } catch (err) {
      console.error('[Flutcom] Error cargando vista:', err);
      await this._show404();
    } finally {
      this._progressEnd();
    }
  }

  async _notifyPluginsNavigate(viewName, content) {
    for (const plugin of this._activePlugins) {
      if (typeof plugin.onNavigate === 'function') {
        try {
          await Promise.resolve(plugin.onNavigate(viewName, content));
        } catch (err) {
          console.warn(`[Flutcom Plugin] Error en onNavigate de "${plugin.name || '?'}":`, err);
        }
      }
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
        const res = await fetch(this._resolveUrl(this._cfg.notFoundView));
        if (res.ok) {
          content.innerHTML = await res.text();
          if (this._routing === 'history') normalizeRelativeMedia(content, this._basePath);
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
    const homeHref = this._escapeHtml(buildRouteUrl(this._default, this._routing, this._basePath, this._default));
    const name = this._escapeHtml(this._cfg?.nombre ?? 'Flutcom');
    content.innerHTML = `
      <main style="min-height:60vh;display:flex;flex-direction:column;align-items:center;
                   justify-content:center;text-align:center;padding:2rem;gap:1rem;">
        <p style="font-size:5rem;font-weight:800;margin:0;line-height:1;">404</p>
        <p style="opacity:.5;margin:0;">Página no encontrada · ${name}</p>
        <a href="${homeHref}" data-view="${this._escapeHtml(this._default)}"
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
      const inflight = this._inflightViews.get(file);
      if (inflight) {
        await inflight;
        html = this._viewCache.get(file);
      }
    }

    if (html === undefined) {
      const res = await fetch(this._resolveUrl(file));
      if (!res.ok) throw new Error(`[Flutcom] No se pudo cargar: ${file} (${res.status})`);
      html = await res.text();
      if (useCache) this._viewCache.set(file, html);
    }

    const el = (target instanceof Element) ? target : this._getContainer(target);
    if (el) {
      el.innerHTML = html;
      if (this._routing === 'history') normalizeRelativeMedia(el, this._basePath);
      await this._mountComponents(el);
      this._bindDirectives(el);
      this._executeScripts(el);
    }
  }

  _loadExternal(resources) {
    for (const r of resources) {
      const vFile = this._resolveUrl(r.file);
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
      versionUrl: url => this._resolveUrl(url),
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

  /** Resuelve URL relativa al basePath cuando el modo es `history` + cache-busting */
  _resolveUrl(url) {
    if (!url || url.startsWith('http') || url.startsWith('//')) return url;
    const withBase = (this._routing === 'history' && !url.startsWith('/'))
      ? `${this._basePath}${url.replace(/^\.\//, '')}`
      : url;
    return this._versionUrl(withBase);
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

Flutcom._HTML_ESCAPE_MAP = HTML_ESCAPE_MAP;
Flutcom._HTML_ESCAPE_RE  = HTML_ESCAPE_RE;
