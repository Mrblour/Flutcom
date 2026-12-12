import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Flutcom } from '../flutcom/core.js';

describe('Flutcom Reactive Store', () => {
  let store;

  beforeEach(() => {
    const app = new Flutcom({
      site: { nombre: 'Test', defaultView: 'home' },
      partials: {},
      routes: { home: 'resources/views/public/home.html' },
    });
    store = app.store;
  });

  it('guarda y lee valores primitivos correctamente', () => {
    store.set('usuario', 'Carlos');
    expect(store.get('usuario')).toBe('Carlos');

    store.set('contador', 42);
    expect(store.get('contador')).toBe(42);
  });

  it('notifica a los suscriptores cuando un valor cambia', () => {
    const listener = vi.fn();

    store.subscribe(listener);
    store.set('tema', 'dark');

    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith('tema', 'dark', { tema: 'dark' });
  });

  it('permite desuscribirse con la función retornada', () => {
    const listener = vi.fn();

    const unsubscribe = store.subscribe(listener);
    store.set('notificaciones', 1);
    expect(listener).toHaveBeenCalledTimes(1);

    unsubscribe();
    store.set('notificaciones', 2);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('maneja estructuras de datos anidadas y objetos', () => {
    const perfil = { id: 101, roles: ['admin', 'editor'] };

    store.set('perfil', perfil);
    expect(store.get('perfil')).toEqual(perfil);
    expect(store.get('perfil').roles).toContain('admin');
  });
});
