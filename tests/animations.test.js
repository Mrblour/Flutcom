import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import animationsPlugin from '../plugins/animations/animations.flutcom.js';

function createMatchMediaMock(initialMatches = false) {
  let matches = initialMatches;
  const listeners = new Set();

  const mql = {
    get matches() { return matches; },
    media: '(prefers-reduced-motion: reduce)',
    addEventListener: vi.fn((event, fn) => {
      if (event === 'change') listeners.add(fn);
    }),
    removeEventListener: vi.fn((event, fn) => {
      if (event === 'change') listeners.delete(fn);
    }),
    triggerChange(nextMatches) {
      matches = nextMatches;
      listeners.forEach(fn => fn({ matches: nextMatches }));
    },
  };

  return mql;
}

function createIntersectionObserverMock() {
  const instances = [];

  class MockIntersectionObserver {
    constructor(callback, options) {
      this.callback = callback;
      this.options = options;
      this.observed = new Set();
      this.observe = vi.fn((el) => this.observed.add(el));
      this.unobserve = vi.fn((el) => this.observed.delete(el));
      this.disconnect = vi.fn(() => this.observed.clear());
      instances.push(this);
    }

    triggerIntersect(elements) {
      const entries = elements.map(target => ({ target, isIntersecting: true }));
      this.callback(entries, this);
    }
  }

  return { MockIntersectionObserver, instances };
}

describe('Flutcom Native Plugin: Animations v1.5', () => {
  let originalMatchMedia;
  let originalIO;

  beforeEach(() => {
    vi.useFakeTimers();
    originalMatchMedia = window.matchMedia;
    originalIO = globalThis.IntersectionObserver;

    document.body.innerHTML = '';
    document.head.innerHTML = '';
    document.documentElement.className = '';
  });

  afterEach(() => {
    animationsPlugin.destroy();
    vi.useRealTimers();
    window.matchMedia = originalMatchMedia;
    globalThis.IntersectionObserver = originalIO;
    vi.restoreAllMocks();
  });

  it('añade fc-anim-ready e inyecta estilos sin transition: all', () => {
    const mql = createMatchMediaMock(false);
    window.matchMedia = vi.fn(() => mql);
    const { MockIntersectionObserver } = createIntersectionObserverMock();
    globalThis.IntersectionObserver = MockIntersectionObserver;

    animationsPlugin.init({}, { options: { durationMs: 800 } });

    expect(document.documentElement.classList.contains('fc-anim-ready')).toBe(true);
    const styleEl = document.getElementById('fc-animations-styles');
    expect(styleEl).not.toBeNull();
    expect(styleEl.textContent).toContain('html.fc-anim-ready .reveal');
    expect(styleEl.textContent).toContain('opacity 800ms');
    expect(styleEl.textContent).not.toContain('transition: all');
  });

  it('activa elementos inmediatamente bajo prefers-reduced-motion sin crear observer', () => {
    const mql = createMatchMediaMock(true);
    window.matchMedia = vi.fn(() => mql);
    const { MockIntersectionObserver, instances } = createIntersectionObserverMock();
    globalThis.IntersectionObserver = MockIntersectionObserver;

    const container = document.createElement('div');
    container.innerHTML = '<div class="reveal reveal-up" data-delay="400">Hola</div>';
    document.body.appendChild(container);

    animationsPlugin.init({}, { options: {} });
    animationsPlugin.onNavigate('home', container);

    expect(instances.length).toBe(0);
    expect(container.querySelector('.reveal').classList.contains('active')).toBe(true);
  });

  it('asigna transitionDelay (stagger) en .reveal-group ANTES de añadir .active', () => {
    const mql = createMatchMediaMock(false);
    window.matchMedia = vi.fn(() => mql);
    const { MockIntersectionObserver, instances } = createIntersectionObserverMock();
    globalThis.IntersectionObserver = MockIntersectionObserver;

    const container = document.createElement('div');
    container.innerHTML = `
      <div class="reveal-group">
        <div class="item">1</div>
        <div class="item">2</div>
        <div class="item">3</div>
      </div>
    `;
    document.body.appendChild(container);

    const group = container.querySelector('.reveal-group');
    const items = group.querySelectorAll('.item');
    let delaysWhenActiveAdded = null;

    const originalAdd = group.classList.add.bind(group.classList);
    group.classList.add = (...classes) => {
      if (classes.includes('active')) {
        delaysWhenActiveAdded = Array.from(items).map(i => i.style.transitionDelay);
      }
      return originalAdd(...classes);
    };

    animationsPlugin.init({}, { options: { staggerDelayMs: 120 } });
    animationsPlugin.onNavigate('home', container);

    const observer = instances[instances.length - 1];
    observer.triggerIntersect([group]);

    expect(delaysWhenActiveAdded).toEqual(['0ms', '120ms', '240ms']);
    expect(group.classList.contains('active')).toBe(true);
  });

  it('evita doble activación y no re-observa elementos ya activos', () => {
    const mql = createMatchMediaMock(false);
    window.matchMedia = vi.fn(() => mql);
    const { MockIntersectionObserver, instances } = createIntersectionObserverMock();
    globalThis.IntersectionObserver = MockIntersectionObserver;

    const container = document.createElement('div');
    container.innerHTML = '<div class="reveal active">Ya activo</div><div class="reveal">Nuevo</div>';
    document.body.appendChild(container);

    animationsPlugin.init({}, { options: {} });
    animationsPlugin.onNavigate('home', container);

    const observer = instances[instances.length - 1];
    expect(observer.observe).toHaveBeenCalledTimes(1);
    expect(observer.observe).toHaveBeenCalledWith(container.querySelectorAll('.reveal')[1]);
  });

  it('cancela timers de data-delay y desconecta el observer al cambiar de vista', () => {
    const mql = createMatchMediaMock(false);
    window.matchMedia = vi.fn(() => mql);
    const { MockIntersectionObserver, instances } = createIntersectionObserverMock();
    globalThis.IntersectionObserver = MockIntersectionObserver;

    const view1 = document.createElement('div');
    view1.innerHTML = '<div class="reveal" data-delay="500">Pendiente</div>';
    document.body.appendChild(view1);

    animationsPlugin.init({}, { options: {} });
    animationsPlugin.onNavigate('home', view1);

    const firstObserver = instances[instances.length - 1];
    const el1 = view1.querySelector('.reveal');
    firstObserver.triggerIntersect([el1]);

    // Navegar antes de que venza el timer de 500ms
    const view2 = document.createElement('div');
    animationsPlugin.onNavigate('ejemplos', view2);

    vi.advanceTimersByTime(600);

    expect(firstObserver.disconnect).toHaveBeenCalled();
    expect(el1.classList.contains('active')).toBe(false);
  });

  it('reacciona en vivo cuando el usuario activa prefers-reduced-motion', () => {
    const mql = createMatchMediaMock(false);
    window.matchMedia = vi.fn(() => mql);
    const { MockIntersectionObserver, instances } = createIntersectionObserverMock();
    globalThis.IntersectionObserver = MockIntersectionObserver;

    const container = document.createElement('div');
    container.innerHTML = '<div class="reveal">Elemento</div>';
    document.body.appendChild(container);

    animationsPlugin.init({}, { options: {} });
    animationsPlugin.onNavigate('home', container);

    const observer = instances[instances.length - 1];
    expect(container.querySelector('.reveal').classList.contains('active')).toBe(false);

    mql.triggerChange(true);

    expect(observer.disconnect).toHaveBeenCalled();
    expect(container.querySelector('.reveal').classList.contains('active')).toBe(true);
  });
});

