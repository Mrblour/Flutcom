// @ts-check
/**
 * flutcom/flut.js — Helper Global de Flutcom
 *
 * Accesible en cualquier vista o script como:
 *   window.Flut  →  Flut.go('about'), Flut.set('usuario', 'Carlos'), etc.
 *
 * ════════════════════════════════════════════════════════════════
 *  API disponible:
 *
 *   Flut.go('nombreRuta')           → Navega a una ruta por hash
 *   Flut.set('clave', valor)        → Guarda un dato en el store
 *   Flut.get('clave')               → Lee un dato del store
 *   Flut.watch('clave', fn)         → Suscribirse a cambios de un dato
 *   Flut.modal('id').open()         → Abre un modal registrado
 *   Flut.modal('id').close()        → Cierra un modal
 *   Flut.toast('Mensaje')           → Muestra una notificación toast
 *   Flut.toast('Mensaje', 'error')  → Toast de tipo error / success / warning
 *   Flut.animate(el, kf, opts)      → Animación nativa (Web Animations API) con cleanup automático
 * ════════════════════════════════════════════════════════════════
 */

/**
 * @typedef {import('../types/flutcom').FlutHelper} FlutHelper
 * @typedef {import('../types/flutcom').FlutcomApp} FlutcomApp
 */

/**
 * @param {FlutcomApp} app
 * @returns {FlutHelper}
 */
export function createFlutHelper(app) {
  const Flut = {

    // ─── Navegación ────────────────────────────────────────────────────────

    /**
     * Navega a una ruta registrada en flutcom.config.js.
     * @param {string} route  Clave de la ruta (ej: 'about', 'contact')
     */
    go(route) {
      if (typeof app.navigate === 'function') {
        app.navigate(route);
      } else {
        window.location.hash = route;
      }
    },


    // ─── Store Reactivo ────────────────────────────────────────────────────

    /**
     * Guarda un valor en el store global.
     * @param {string} key    Nombre de la clave
     * @param {*}      value  Cualquier valor (string, número, objeto, array)
     */
    set(key, value) {
      app.store.set(key, value);
    },

    /**
     * Lee un valor del store global.
     * @param {string} key  Nombre de la clave
     * @returns {*}
     */
    get(key) {
      return app.store.get(key);
    },

    /**
     * Suscribirse a cambios de una clave específica del store.
     * @param {string}   key  Nombre de la clave a observar
     * @param {function} fn   Callback que recibe el nuevo valor
     * @returns {() => void}  Función para cancelar la suscripción
     */
    watch(key, fn) {
      if (typeof app.store.subscribeKey === 'function') {
        return /** @type {() => void} */ (app.store.subscribeKey(key, (newValue) => fn(newValue)));
      }
      return /** @type {() => void} */ (app.store.subscribe((changedKey, newValue) => {
        if (changedKey === key) fn(newValue);
      }));
    },

    /**
     * Alterna el valor booleano de una clave en el store.
     * @param {string} key
     */
    toggle(key) {
      this.set(key, !this.get(key));
    },

    /**
     * Incrementa un valor numérico en el store.
     * @param {string} key
     * @param {number} [step=1]
     */
    increment(key, step = 1) {
      const current = Number(this.get(key)) || 0;
      this.set(key, current + step);
    },

    /**
     * Decrementa un valor numérico en el store.
     * @param {string} key
     * @param {number} [step=1]
     */
    decrement(key, step = 1) {
      const current = Number(this.get(key)) || 0;
      this.set(key, current - step);
    },

    /**
     * Borra o resetea una clave del store.
     * @param {string} key
     */
    clear(key) {
      this.set(key, undefined);
    },


    // ─── Modales ───────────────────────────────────────────────────────────

    /**
     * Controla un modal por su ID.
     * @param {string} id  ID del elemento modal (sin #)
     * @returns {{ open(): void, close(): void }}
     */
    modal(id) {
      /** @type {{ open(): void, close(): void }} */
      const ctrl = {
        open() {
          document.dispatchEvent(new CustomEvent('fc-modal-open', { detail: { id } }));
        },
        close() {
          document.dispatchEvent(new CustomEvent('fc-modal-close', { detail: { id } }));
        },
      };
      return ctrl;
    },


    // ─── Toasts / Notificaciones ────────────────────────────────────────────

    /**
     * Muestra una notificación toast en pantalla.
     * @param {string} message            Texto del mensaje
     * @param {'info'|'success'|'error'|'warning'} [type='info']  Tipo visual
     * @param {number} [duration=3500]    Duración en milisegundos
     */
    toast(message, type = 'info', duration = 3500) {
      const validTypes = new Set(['info', 'success', 'error', 'warning']);
      let finalMsg = message;
      let finalType = type;
      // Soportar llamadas legacy con argumentos invertidos: Flut.toast('success', 'Mensaje')
      if (validTypes.has(message) && typeof type === 'string' && !validTypes.has(type)) {
        finalType = /** @type {'info'|'success'|'error'|'warning'} */ (message);
        finalMsg = type;
      }
      document.dispatchEvent(new CustomEvent('fc-toast', {
        detail: { message: finalMsg, type: finalType, duration },
      }));
    },


    // ─── Animaciones Nativas (Web Animations API) ──────────────────────────

    /**
     * Anima un elemento usando la Web Animations API nativa (0 KB de dependencias).
     * - Respeta `prefers-reduced-motion`: no ejecuta bucles y salta al estado final en animaciones finitas.
     * - Se cancela automáticamente al cambiar de vista vía `app._viewCleanups`.
     *
     * @param {Element | string | null} target  Elemento DOM o selector CSS
     * @param {Keyframe[] | PropertyIndexedKeyframes} keyframes  Fotogramas de la animación
     * @param {number | KeyframeAnimationOptions} [options]      Duración o configuración WAAPI
     * @returns {Animation | null}
     */
    animate(target, keyframes, options) {
      const el = typeof target === 'string' ? document.querySelector(target) : target;
      if (!el) return null;

      const opts = typeof options === 'number' ? { duration: options } : (options || {});
      const isReduced =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      if (isReduced) {
        // No ejecutar bucles infinitos bajo reduced-motion
        if (opts.iterations === Infinity) return null;

        // Para animaciones finitas, aplicar directamente el último fotograma
        if ('style' in el && keyframes) {
          const style = /** @type {HTMLElement} */ (el).style;
          if (Array.isArray(keyframes) && keyframes.length > 0) {
            const last = keyframes[keyframes.length - 1];
            for (const [prop, val] of Object.entries(last)) {
              if (prop !== 'offset' && prop !== 'easing' && prop !== 'composite' && val !== undefined) {
                style[/** @type {any} */ (prop)] = String(val);
              }
            }
          } else if (typeof keyframes === 'object') {
            for (const [prop, val] of Object.entries(keyframes)) {
              if (prop !== 'offset' && prop !== 'easing' && prop !== 'composite' && val !== undefined) {
                const finalVal = Array.isArray(val) ? val[val.length - 1] : val;
                if (finalVal !== undefined) {
                  style[/** @type {any} */ (prop)] = String(finalVal);
                }
              }
            }
          }
        }
        return null;
      }

      if (typeof el.animate !== 'function') return null;

      const anim = el.animate(keyframes, options);

      // Registrar limpieza automática al navegar a otra vista
      if (Array.isArray(app._viewCleanups)) {
        app._viewCleanups.push(() => {
          try { anim.cancel(); } catch { /* noop */ }
        });
      }

      return anim;
    },
  };

  // Exponer en window para que las vistas puedan usarlo sin imports
  // Object.freeze() protege la API pública de modificaciones externas (seguridad)
  window.Flut = Object.freeze(Flut);
  return /** @type {FlutHelper} */ (window.Flut);
}
