import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Flutcom } from '../flutcom/core.js';
import { createFlutHelper } from '../flutcom/flut.js';
import animationsPlugin from '../plugins/animations/animations.flutcom.js';

describe('Flutcom Performance & Memory Suite', () => {
  let originalFetch;
  let originalMatchMedia;
  let originalIO;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
    originalMatchMedia = window.matchMedia;
    originalIO = globalThis.IntersectionObserver;
    document.body.innerHTML = '';
    document.head.innerHTML = '';
    document.documentElement.className = '';
  });

  afterEach(() => {
    animationsPlugin.destroy();
    globalThis.fetch = originalFetch;
    window.matchMedia = originalMatchMedia;
    globalThis.IntersectionObserver = originalIO;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('store.set() omite notificaciones para valores primitivos idénticos (equality guard)', () => {
    const app = new Flutcom({
      site: { nombre: 'PerfTest', defaultView: 'home' },
      partials: {},
      routes: { home: 'resources/views/public/home.html' },
    });

    const listener = vi.fn();
    app.store.subscribe(listener);

    app.store.set('tema', 'dark');
    app.store.set('tema', 'dark');
    app.store.set('tema', 'dark');
    expect(listener).toHaveBeenCalledTimes(1);

    app.store.set('tema', 'light');
    expect(listener).toHaveBeenCalledTimes(2);

    // Objetos/arrays sí notifican porque se comparan por referencia
    app.store.set('items', [1]);
    app.store.set('items', [1]);
    expect(listener).toHaveBeenCalledTimes(4);
  });

  it('_loadFlutcomPlugins() inicia la carga de plugins en paralelo y tolera fallos individuales', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    const started = [];
    const resolvers = [];

    globalThis.fetch = vi.fn((url) => {
      started.push(url);
      if (url.includes('broken')) {
        return Promise.reject(new Error('Network error'));
      }
      return new Promise((resolve) => {
        resolvers.push(() =>
          resolve({
            ok: true,
            json: async () => ({ enabled: false }),
          })
        );
      });
    });

    const app = new Flutcom({
      site: { nombre: 'PerfTest', defaultView: 'home' },
      partials: {},
      routes: {},
      plugins: ['p1', 'broken', 'p2', 'p3'],
    });

    const loadPromise = app._loadFlutcomPlugins();

    // Antes de resolver ningún fetch, los 4 plugins deben haber iniciado su petición concurrentemente
    expect(started.length).toBe(4);

    resolvers.forEach(fn => fn());
    await loadPromise;

    expect(globalThis.fetch).toHaveBeenCalledTimes(5); // p1, p2, p3 (.flutcom.json) + broken (.flutcom.json y .fc.json)
  });

  it('_versionUrl() usa la cadena precomputada _v y respeta URLs externas o con query', () => {
    const app = new Flutcom({
      site: { nombre: 'PerfTest', version: '1.5.0', defaultView: 'home' },
      partials: {},
      routes: {},
    });

    expect(app._v).toBe('?v=1.5.0');
    expect(app._versionUrl('resources/views/home.html')).toBe('resources/views/home.html?v=1.5.0');
    expect(app._versionUrl('resources/views/home.html?tab=1')).toBe('resources/views/home.html?tab=1');
    expect(app._versionUrl('https://cdn.example.com/lib.js')).toBe('https://cdn.example.com/lib.js');
  });

  it('_escapeHtml() procesa 10,000 escapes dentro del presupuesto de tiempo', () => {
    const app = new Flutcom({
      site: { nombre: 'PerfTest', defaultView: 'home' },
      partials: {},
      routes: {},
    });

    const sample = '<div class="card" data-title=\'Hola & "Adiós"\'>Contenido</div>';
    const start = performance.now();
    let last = '';
    for (let i = 0; i < 10000; i++) {
      last = app._escapeHtml(sample);
    }
    const elapsed = performance.now() - start;

    expect(last).toContain('&lt;div');
    expect(elapsed).toBeLessThan(250);
  });

  it('limpia 200 elementos .reveal y cancela 50 animaciones Flut.animate al cambiar de vista', () => {
    vi.useFakeTimers();

    const mql = {
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    window.matchMedia = vi.fn(() => mql);

    const observers = [];
    globalThis.IntersectionObserver = class {
      constructor(cb) {
        this.cb = cb;
        this.observe = vi.fn();
        this.unobserve = vi.fn();
        this.disconnect = vi.fn();
        observers.push(this);
      }
    };

    const app = new Flutcom({
      site: { nombre: 'PerfTest', defaultView: 'home' },
      partials: {},
      routes: {},
    });
    const Flut = createFlutHelper(app);

    const container = document.createElement('div');
    const animMocks = [];
    for (let i = 0; i < 200; i++) {
      const el = document.createElement('div');
      el.className = 'reveal';
      el.setAttribute('data-delay', '300');
      container.appendChild(el);
    }
    document.body.appendChild(container);

    animationsPlugin.init(app, { options: {} });
    animationsPlugin.onNavigate('home', container);

    const firstObserver = observers[0];
    const items = Array.from(container.querySelectorAll('.reveal'));
    firstObserver.cb(items.map(target => ({ target, isIntersecting: true })), firstObserver);
    expect(animationsPlugin._timers.size).toBe(200);

    for (let i = 0; i < 50; i++) {
      const box = document.createElement('div');
      const mockAnim = { cancel: vi.fn() };
      box.animate = vi.fn(() => mockAnim);
      animMocks.push(mockAnim);
      Flut.animate(box, [{ opacity: 0 }, { opacity: 1 }], { duration: 1000, iterations: Infinity });
    }
    expect(app._viewCleanups.length).toBe(50);

    // Simular navegación SPA: limpia timers/observer del plugin y _viewCleanups del core
    const nextView = document.createElement('div');
    animationsPlugin.onNavigate('otra', nextView);
    app._viewCleanups.forEach(fn => fn());
    app._viewCleanups = [];

    expect(animationsPlugin._timers.size).toBe(0);
    expect(firstObserver.disconnect).toHaveBeenCalledTimes(1);
    animMocks.forEach(m => expect(m.cancel).toHaveBeenCalledTimes(1));
  });
});
