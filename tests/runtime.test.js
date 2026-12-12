import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Flutcom } from '../flutcom/core.js';
import { isSafeLocalPath, isValidPluginName, executeScripts } from '../flutcom/runtime/security.js';
import { createViewCache } from '../flutcom/runtime/router.js';

describe('Flutcom Modular Runtime (Security & Speed)', () => {
  let originalFetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
    document.body.innerHTML = '';
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('isSafeLocalPath bloquea path traversal, esquemas peligrosos y orígenes externos', () => {
    expect(isSafeLocalPath('resources/views/public/home.html')).toBe(true);
    expect(isSafeLocalPath('/assets/js/app.js')).toBe(true);
    expect(isSafeLocalPath('./local.html')).toBe(true);

    expect(isSafeLocalPath('../secret.html')).toBe(false);
    expect(isSafeLocalPath('resources/../../etc/passwd')).toBe(false);
    expect(isSafeLocalPath('%2e%2e/secret.html')).toBe(false);
    expect(isSafeLocalPath('https://evil.com/view.html')).toBe(false);
    expect(isSafeLocalPath('//evil.com/script.js')).toBe(false);
    expect(isSafeLocalPath('javascript:alert(1)')).toBe(false);
    expect(isSafeLocalPath('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isSafeLocalPath('resources\\views\\home.html')).toBe(false);
    expect(isSafeLocalPath('')).toBe(false);
  });

  it('isValidPluginName solo permite identificadores seguros', () => {
    expect(isValidPluginName('animations')).toBe(true);
    expect(isValidPluginName('my-plugin_2')).toBe(true);
    expect(isValidPluginName('../evil')).toBe(false);
    expect(isValidPluginName('a/b')).toBe(false);
    expect(isValidPluginName('bad name')).toBe(false);
  });

  it('executeScripts en strictMode bloquea scripts inline y externos, pero permite locales y JSON-LD', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const host = document.createElement('div');
    host.innerHTML = `
      <script id="inline">window.__inlineStrictBlocked = true;</script>
      <script id="external" src="https://evil.com/x.js"></script>
      <script id="local" src="assets/js/safe.js"></script>
      <script id="jsonld" type="application/ld+json">{"@type":"WebSite"}</script>
    `;
    document.body.appendChild(host);

    const oldInline = host.querySelector('#inline');
    const oldExternal = host.querySelector('#external');
    const oldLocal = host.querySelector('#local');
    const oldJsonLd = host.querySelector('#jsonld');

    executeScripts(host, { strictMode: true });

    // inline y external no fueron reemplazados (bloqueados)
    expect(host.querySelector('#inline')).toBe(oldInline);
    expect(host.querySelector('#external')).toBe(oldExternal);
    // local sí fue recreado para ejecución
    expect(host.querySelector('#local')).not.toBe(oldLocal);
    // JSON-LD intacto sin warning
    expect(host.querySelector('#jsonld')).toBe(oldJsonLd);
    expect(warnSpy).toHaveBeenCalledTimes(2);
    expect(window.__inlineStrictBlocked).toBeUndefined();
  });

  it('store.subscribeKey notifica solo a la clave afectada (O(1)) y limpia el Map al desuscribir', () => {
    const app = new Flutcom({
      site: { nombre: 'RuntimeTest', defaultView: 'home' },
      partials: {},
      routes: {},
    });

    const spyA = vi.fn();
    const spyB = vi.fn();
    const unsubA = app.store.subscribeKey('a', spyA);
    app.store.subscribeKey('b', spyB);

    app.store.set('a', 'hola');
    expect(spyA).toHaveBeenCalledTimes(1);
    expect(spyB).not.toHaveBeenCalled();

    unsubA();
    expect(app.store._keyListeners.has('a')).toBe(false);
    app.store.set('a', 'mundo');
    expect(spyA).toHaveBeenCalledTimes(1);
  });

  it('createViewCache aplica política LRU y prefetchView sirve vistas desde caché sin re-fetch', async () => {
    const cache = createViewCache(2);
    cache.set('v1', '<p>1</p>');
    cache.set('v2', '<p>2</p>');
    // Leer v1 la marca como reciente, así que al agregar v3 debe expulsar v2
    expect(cache.get('v1')).toBe('<p>1</p>');
    cache.set('v3', '<p>3</p>');
    expect(cache.has('v2')).toBe(false);
    expect(cache.has('v1')).toBe(true);
    expect(cache.has('v3')).toBe(true);

    const fetchMock = vi.fn(async () => ({
      ok: true,
      text: async () => '<section>Vista Pre-cargada</section>',
    }));
    globalThis.fetch = fetchMock;

    const app = new Flutcom({
      site: { nombre: 'RuntimeTest', version: '1.6.0', defaultView: 'home' },
      partials: {},
      routes: { ejemplos: 'resources/views/public/ejemplos.html' },
    });

    const main = document.createElement('flut-main');
    document.body.appendChild(main);

    await app.prefetch('ejemplos');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await app._loadHTML('content', 'resources/views/public/ejemplos.html', { useCache: true });
    // Sirvió desde caché: sigue siendo 1 solo fetch
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(main.innerHTML).toContain('Vista Pre-cargada');
  });

  it('_mountComponents descarga templates distintos en paralelo y bloquea rutas inseguras', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const started = [];
    const resolvers = [];

    globalThis.fetch = vi.fn((url) => {
      started.push(url);
      return new Promise((resolve) => {
        resolvers.push(() =>
          resolve({
            ok: true,
            text: async () => `<div class="comp">{{ title }}: {{ slot }}</div>`,
          })
        );
      });
    });

    const app = new Flutcom({
      site: { nombre: 'RuntimeTest', version: '1.6.0', defaultView: 'home' },
      partials: {},
      routes: {},
    });

    const root = document.createElement('div');
    root.innerHTML = `
      <flut-alert title="A">uno</flut-alert>
      <flut-badge title="B">dos</flut-badge>
      <div fc-component="../secret.html">bloqueado</div>
    `;
    document.body.appendChild(root);

    const mountPromise = app._mountComponents(root);

    // Ambos templates válidos deben haberse solicitado concurrentemente antes de resolver el primero
    expect(started.length).toBe(2);
    expect(warnSpy).toHaveBeenCalledTimes(1);

    resolvers.forEach(fn => fn());
    await mountPromise;

    expect(root.querySelectorAll('.comp').length).toBe(2);
    expect(root.textContent).toContain('A: uno');
    expect(root.textContent).toContain('B: dos');
    expect(root.textContent).not.toContain('bloqueado');
  });
});

