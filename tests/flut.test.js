import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createFlutHelper } from '../flutcom/flut.js';

describe('Flut Global Helper API', () => {
  let mockApp;
  let Flut;

  beforeEach(() => {
    const state = {};
    const listeners = [];

    mockApp = {
      _viewCleanups: [],
      store: {
        _state: state,
        _listeners: listeners,
        get(key) { return state[key]; },
        set(key, val) {
          state[key] = val;
          listeners.forEach(fn => fn(key, val, state));
        },
        subscribe(fn) {
          listeners.push(fn);
          return () => {
            const idx = listeners.indexOf(fn);
            if (idx > -1) listeners.splice(idx, 1);
          };
        }
      }
    };

    Flut = createFlutHelper(mockApp);
  });

  it('guarda y lee datos mediante Flut.set y Flut.get', () => {
    Flut.set('activo', true);
    expect(Flut.get('activo')).toBe(true);
  });

  it('alterna valores booleanos con Flut.toggle', () => {
    Flut.set('modoOscuro', false);
    Flut.toggle('modoOscuro');
    expect(Flut.get('modoOscuro')).toBe(true);
    Flut.toggle('modoOscuro');
    expect(Flut.get('modoOscuro')).toBe(false);
  });

  it('incrementa y decrementa valores numéricos con step configurable', () => {
    Flut.set('contador', 10);
    Flut.increment('contador');
    expect(Flut.get('contador')).toBe(11);

    Flut.increment('contador', 5);
    expect(Flut.get('contador')).toBe(16);

    Flut.decrement('contador', 6);
    expect(Flut.get('contador')).toBe(10);
  });

  it('observa cambios de una clave específica con Flut.watch', () => {
    const callback = vi.fn();
    const unwatch = Flut.watch('mensaje', callback);

    Flut.set('otraCosa', 123);
    expect(callback).not.toHaveBeenCalled();

    Flut.set('mensaje', '¡Hola Mundo!');
    expect(callback).toHaveBeenCalledWith('¡Hola Mundo!');

    unwatch();
    Flut.set('mensaje', 'Nuevo texto');
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it('limpia valores con Flut.clear', () => {
    Flut.set('sesion', 'token_123');
    Flut.clear('sesion');
    expect(Flut.get('sesion')).toBeUndefined();
  });

  it('Flut.animate ejecuta WAAPI y registra cancelación automática en _viewCleanups', () => {
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn(() => ({ matches: false }));

    const el = document.createElement('div');
    const mockAnimation = { cancel: vi.fn() };
    el.animate = vi.fn(() => mockAnimation);

    const anim = Flut.animate(el, [{ opacity: 0 }, { opacity: 1 }], { duration: 300 });

    expect(el.animate).toHaveBeenCalledTimes(1);
    expect(anim).toBe(mockAnimation);
    expect(mockApp._viewCleanups.length).toBe(1);

    // Simular cambio de vista ejecutando cleanups
    mockApp._viewCleanups.forEach(fn => fn());
    expect(mockAnimation.cancel).toHaveBeenCalledTimes(1);

    window.matchMedia = originalMatchMedia;
  });

  it('Flut.animate bajo prefers-reduced-motion omite bucles y salta al estado final en animaciones finitas', () => {
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn(() => ({ matches: true }));

    const elLoop = document.createElement('div');
    elLoop.animate = vi.fn();
    const loopResult = Flut.animate(
      elLoop,
      [{ transform: 'translateX(0px)' }, { transform: 'translateX(100px)' }],
      { duration: 1000, iterations: Infinity }
    );
    expect(loopResult).toBeNull();
    expect(elLoop.animate).not.toHaveBeenCalled();

    const elFinite = document.createElement('div');
    elFinite.animate = vi.fn();
    const finiteResult = Flut.animate(
      elFinite,
      [{ opacity: '0', transform: 'translateY(20px)' }, { opacity: '1', transform: 'translateY(0px)' }],
      { duration: 500 }
    );
    expect(finiteResult).toBeNull();
    expect(elFinite.animate).not.toHaveBeenCalled();
    expect(elFinite.style.opacity).toBe('1');
    expect(elFinite.style.transform).toBe('translateY(0px)');

    window.matchMedia = originalMatchMedia;
  });
});
