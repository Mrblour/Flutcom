import { describe, it, expect } from 'vitest';
import { Flutcom } from '../flutcom/core.js';

describe('Flutcom Routing Logic', () => {
  const routes = {
    home: {
      view: 'resources/views/public/home.html',
      title: 'Home',
      description: 'Página de inicio',
    },
    ejemplos: 'resources/views/public/ejemplos.html',
  };

  function createApp(customRoutes = routes) {
    return new Flutcom({
      site: { nombre: 'FlutcomTest', defaultView: 'home', descripcion: 'Desc base' },
      partials: {},
      routes: customRoutes,
    });
  }

  it('resuelve correctamente una ruta configurada en formato rico preservando metadatos SEO', () => {
    const app = createApp({
      catalogo: {
        view: 'resources/views/public/catalogo.html',
        title: 'Catálogo de Productos',
        description: 'Explora nuestra selección completa.',
        keywords: ['productos', 'tienda'],
        robots: 'index, follow',
        image: 'https://ejemplo.com/portada.jpg',
        canonical: 'https://ejemplo.com/#catalogo',
        jsonLd: { '@context': 'https://schema.org', '@type': 'CollectionPage' },
      },
    });

    const route = app._resolveRoute('catalogo');
    expect(route).not.toBeNull();
    expect(route.path).toBe('resources/views/public/catalogo.html');
    expect(route.title).toBe('Catálogo de Productos');
    expect(route.keywords).toEqual(['productos', 'tienda']);
    expect(route.robots).toBe('index, follow');
    expect(route.image).toBe('https://ejemplo.com/portada.jpg');
    expect(route.canonical).toBe('https://ejemplo.com/#catalogo');
    expect(route.jsonLd).toBeDefined();
    expect(route.jsonLd['@type']).toBe('CollectionPage');
  });

  it('resuelve correctamente una ruta configurada en formato rico', () => {
    const app = createApp();
    const route = app._resolveRoute('home');
    expect(route).not.toBeNull();
    expect(route.path).toBe('resources/views/public/home.html');
    expect(route.title).toBe('Home');
  });

  it('resuelve correctamente una ruta simple en formato string', () => {
    const app = createApp();
    const route = app._resolveRoute('ejemplos');
    expect(route).not.toBeNull();
    expect(route.path).toBe('resources/views/public/ejemplos.html');
    expect(route.title).toBe('Ejemplos');
  });

  it('retorna null cuando el hash está vacío (el router aplica _default antes de resolver)', () => {
    const app = createApp();
    expect(app._resolveRoute('')).toBeNull();
    expect(app._default).toBe('home');
  });

  it('retorna null para rutas inexistentes (manejado por el 404 handler)', () => {
    const app = createApp();
    const route = app._resolveRoute('ruta-fantasma-no-existe');
    expect(route).toBeNull();
  });
});
