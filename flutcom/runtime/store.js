/**
 * flutcom/runtime/store.js — Store reactivo global con índice O(1) por clave
 *
 * · Mantiene compatibilidad 100% con `subscribe(fn)` y `unsubscribe(fn)`.
 * · Añade `subscribeKey(key, fn)` indexado en `Map<key, Set<fn>>` para que
 *   directivas (`fc-bind`, `fc-model`, `fc-show`) y `Flut.watch()` solo se
 *   notifiquen cuando cambia exactamente su clave.
 * · Incluye equality guard para valores primitivos.
 */

export function createStore() {
  return {
    _state: {},
    _listeners: [],
    _keyListeners: new Map(),

    get(key) {
      return this._state[key];
    },

    set(key, val) {
      // Omitir notificación si el valor primitivo no cambió (evita renders innecesarios)
      if (this._state[key] === val && typeof val !== 'object') return;
      this._state[key] = val;

      // 1. Notificación O(1) a suscriptores específicos de esta clave
      const keySet = this._keyListeners.get(key);
      if (keySet && keySet.size > 0) {
        [...keySet].forEach(fn => fn(val, key, this._state));
      }

      // 2. Notificación a suscriptores globales (retrocompatibilidad)
      if (this._listeners.length > 0) {
        [...this._listeners].forEach(fn => fn(key, val, this._state));
      }
    },

    subscribe(fn) {
      this._listeners.push(fn);
      return () => this.unsubscribe(fn);
    },

    subscribeKey(key, fn) {
      let set = this._keyListeners.get(key);
      if (!set) {
        set = new Set();
        this._keyListeners.set(key, set);
      }
      set.add(fn);
      return () => {
        const current = this._keyListeners.get(key);
        if (!current) return;
        current.delete(fn);
        if (current.size === 0) this._keyListeners.delete(key);
      };
    },

    unsubscribe(fn) {
      this._listeners = this._listeners.filter(listener => listener !== fn);
    },
  };
}

