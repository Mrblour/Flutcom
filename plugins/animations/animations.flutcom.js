/**
 * ╔══════════════════════════════════════════════════════════╗
 * ║  Plugin Nativo Flutcom: Animations v1.5                  ║
 * ║  Revelado por scroll basado en Intersection Observer     ║
 * ║  con soporte nativo para prefers-reduced-motion          ║
 * ╚══════════════════════════════════════════════════════════╝
 *
 * Uso en HTML:
 *   · Clase .reveal con opcionales: .reveal-up, .reveal-down, .reveal-left, .reveal-right, .reveal-scale
 *   · Grupo con escalonado: .reveal-group
 *   · Atributo declarativo: data-delay="200" (en milisegundos)
 */

const REVEAL_SELECTOR = '.reveal, .reveal-group, [data-animate]';

export default {
  name: "animations",
  version: "1.5.0",
  author: "Comunidad Flutcom",

  _options: {},
  _observer: null,
  _timers: new Set(),
  _mql: null,
  _onMotionChange: null,
  _reducedMotion: false,
  _lastContainer: null,

  init(app, config) {
    this._options = config?.options || {};
    this._timers = new Set();
    this._setupReducedMotion();
    this._injectStyles();
    document.documentElement.classList.add('fc-anim-ready');
    this._setupObserver();
    console.info(`[Flutcom Plugin: Animations] Inicializado (v${this.version})`);
  },

  onNavigate(viewName, container) {
    this._clearTimers();
    if (this._observer) {
      this._observer.disconnect();
      this._observer = null;
    }
    this._lastContainer = container || document;
    if (!this._reducedMotion) {
      this._setupObserver();
    }
    this._scan(this._lastContainer);
  },

  destroy() {
    this._clearTimers();
    if (this._observer) {
      this._observer.disconnect();
      this._observer = null;
    }
    if (this._mql && this._onMotionChange) {
      if (typeof this._mql.removeEventListener === 'function') {
        this._mql.removeEventListener('change', this._onMotionChange);
      } else if (typeof this._mql.removeListener === 'function') {
        this._mql.removeListener(this._onMotionChange);
      }
    }
    this._mql = null;
    this._onMotionChange = null;
    this._lastContainer = null;
    document.documentElement.classList.remove('fc-anim-ready');
  },

  _setupReducedMotion() {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      this._reducedMotion = false;
      return;
    }

    this._mql = window.matchMedia('(prefers-reduced-motion: reduce)');
    this._reducedMotion = Boolean(this._mql.matches);

    this._onMotionChange = (event) => {
      this._reducedMotion = Boolean(event.matches);
      if (this._reducedMotion) {
        this._clearTimers();
        if (this._observer) {
          this._observer.disconnect();
          this._observer = null;
        }
        this._activateAll(this._lastContainer || document);
      }
    };

    if (typeof this._mql.addEventListener === 'function') {
      this._mql.addEventListener('change', this._onMotionChange);
    } else if (typeof this._mql.addListener === 'function') {
      this._mql.addListener(this._onMotionChange);
    }
  },

  _injectStyles() {
    if (document.getElementById('fc-animations-styles')) return;

    const duration = Number(this._options.durationMs) || 850;
    const childDuration = Math.max(300, Math.round(duration * 0.75));
    const easing = 'cubic-bezier(0.22, 1, 0.36, 1)';

    const styles = `
      html.fc-anim-ready .reveal {
        opacity: 0;
        transform: scale(0.93);
        transition: opacity ${duration}ms ${easing}, transform ${duration}ms ${easing};
      }
      html.fc-anim-ready .reveal-up { transform: translateY(34px) scale(0.93); }
      html.fc-anim-ready .reveal-down { transform: translateY(-34px) scale(0.93); }
      html.fc-anim-ready .reveal-left { transform: translateX(34px) scale(0.93); }
      html.fc-anim-ready .reveal-right { transform: translateX(-34px) scale(0.93); }
      html.fc-anim-ready .reveal-scale { transform: scale(0.93); }
      html.fc-anim-ready .reveal.active {
        opacity: 1;
        transform: translate(0, 0) scale(1);
      }
      html.fc-anim-ready .reveal-group > * {
        opacity: 0;
        transform: translateY(24px) scale(0.95);
        transition: opacity ${childDuration}ms ${easing}, transform ${childDuration}ms ${easing};
      }
      html.fc-anim-ready .reveal-group.active > * {
        opacity: 1;
        transform: translate(0, 0) scale(1);
      }
    `;

    const styleEl = document.createElement('style');
    styleEl.id = 'fc-animations-styles';
    styleEl.textContent = styles;
    document.head.appendChild(styleEl);
  },

  _setupObserver() {
    if (this._reducedMotion || typeof IntersectionObserver === 'undefined') {
      this._observer = null;
      return;
    }

    const observerOptions = {
      threshold: this._options.threshold ?? 0.02,
      rootMargin: this._options.rootMargin || "0px 0px -20px 0px"
    };

    this._observer = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;

        const el = entry.target;
        // Dejar de observar inmediatamente para evitar re-disparos
        if (this._observer) this._observer.unobserve(el);
        if (el.classList.contains('active')) return;

        const delay = Math.max(0, parseInt(el.getAttribute('data-delay') || '0', 10) || 0);

        if (delay === 0) {
          this._activateElement(el);
        } else {
          const id = setTimeout(() => {
            this._timers.delete(id);
            this._activateElement(el);
          }, delay);
          this._timers.add(id);
        }
      });
    }, observerOptions);
  },

  _activateElement(el) {
    if (!el || el.classList.contains('active')) return;

    const stagger = this._options.staggerDelayMs ?? 100;

    // Staggering previo: asignar transitionDelay ANTES de añadir .active
    if (el.classList.contains('reveal-group') && !this._reducedMotion) {
      const children = el.children;
      for (let i = 0; i < children.length; i++) {
        children[i].style.transitionDelay = `${i * stagger}ms`;
      }
    }

    // Activar will-change solo durante la transición y liberarlo al terminar
    if (!this._reducedMotion) {
      el.style.willChange = 'opacity, transform';
      el.addEventListener('transitionend', () => {
        el.style.willChange = '';
      }, { once: true });
    }

    el.classList.add('active');
  },

  _activateAll(container) {
    const elements = container.querySelectorAll(REVEAL_SELECTOR);
    elements.forEach(el => this._activateElement(el));
  },

  _clearTimers() {
    this._timers.forEach(id => clearTimeout(id));
    this._timers.clear();
  },

  _scan(container) {
    const root = container || document;
    const elements = root.querySelectorAll(REVEAL_SELECTOR);
    if (!elements.length) return;

    // Con reduced-motion o sin IntersectionObserver, activar todo de inmediato
    if (this._reducedMotion || typeof IntersectionObserver === 'undefined') {
      elements.forEach(el => this._activateElement(el));
      return;
    }

    if (!this._observer) this._setupObserver();
    elements.forEach(el => {
      if (!el.classList.contains('active') && this._observer) {
        this._observer.observe(el);
      }
    });
  }
};
