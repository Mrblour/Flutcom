import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Flutcom } from '../flutcom/core.js';
import {
  detectBasePath,
  getCurrentRouteKey,
  buildRouteUrl,
  normalizeRelativeMedia,
} from '../flutcom/runtime/router.js';
import ssg from '../run/ssg.js';

const { prerenderRouteHtml } = ssg;

describe('Flutcom SSG Pre-rendering & History Routing', () => {
  let originalFetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
    document.body.innerHTML = '';
    document.head.innerHTML = '';
    window.history.replaceState({}, '', '/');
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    window.history.replaceState({}, '', '/');
    vi.restoreAllMocks();
  });

  it('prerenderRouteHtml inyecta SEO completo, parciales, vista y ajusta rutas relativas para subcarpeta (depth=1)', () => {
    const shellHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <title>Default</title>
  <meta name="description" content="old">
  <link rel="canonical" href="https://mrblour.github.io/Flutcom/">
  <meta property="og:title" content="old">
  <meta property="og:description" content="old">
  <meta property="og:url" content="old">
  <meta property="og:image" content="old">
  <meta name="twitter:title" content="old">
  <meta name="twitter:description" content="old">
  <meta name="twitter:image" content="old">
  <link rel="stylesheet" href="assets/css/style.css">
</head>
<body>
  <flut-navbar></flut-navbar>
  <flut-main role="main"></flut-main>
  <flut-footer></flut-footer>
  <script type="module" src="flutcom/main.js"></script>
</body>
</html>`;

    const out = prerenderRouteHtml({
      shellHtml,
      routeKey: 'ejemplos',
      routeMeta: {
        title: 'Examples & Components',
        description: 'Interactive gallery.',
        keywords: ['flutcom', 'components'],
        jsonLd: { '@context': 'https://schema.org', '@type': 'CollectionPage' },
      },
      site: {
        nombre: 'Flutcom',
        url: 'https://mrblour.github.io/Flutcom/',
        lang: 'es',
        routing: 'history',
        defaultView: 'home',
      },
      navbarHtml: '<nav><a href="#home">Home</a><a href="#ejemplos">Ejemplos</a><img src="assets/img/flutcom.svg"></nav>',
      footerHtml: '<footer>Pie</footer>',
      viewHtml: '<section><h1>Galería</h1></section>',
      routeKeys: ['home', 'ejemplos'],
      depth: 1,
    });

    expect(out).toContain('<html lang="es">');
    expect(out).toContain('<title>Flutcom | Examples &amp; Components</title>');
    expect(out).toContain('<link rel="canonical" href="https://mrblour.github.io/Flutcom/ejemplos/">');
    expect(out).toContain('property="og:url" content="https://mrblour.github.io/Flutcom/ejemplos/"');
    expect(out).toContain('id="fc-route-jsonld"');
    expect(out).toContain('data-fc-prerendered="ejemplos"');
    expect(out).toContain('data-fc-prerendered="true"');
    expect(out).toContain('<h1>Galería</h1>');
    // Assets reescritos a ../ para funcionar en / y en /Flutcom/
    expect(out).toContain('href="../assets/css/style.css"');
    expect(out).toContain('src="../assets/img/flutcom.svg"');
    expect(out).toContain('src="../flutcom/main.js"');
    // Links #ruta convertidos a URLs relativas limpias
    expect(out).toContain('href="../"');
    expect(out).toContain('href="../ejemplos/"');
  });

  it('detectBasePath, getCurrentRouteKey y buildRouteUrl funcionan en raíz y en subcarpeta (/Flutcom/)', () => {
    // Subcarpeta GitHub Pages: /Flutcom/ejemplos/ con script ../flutcom/main.js
    window.history.replaceState({}, '', '/Flutcom/ejemplos/');
    const script = document.createElement('script');
    script.setAttribute('type', 'module');
    script.setAttribute('src', '../flutcom/main.js');
    document.body.appendChild(script);

    const detected = detectBasePath({});
    expect(detected).toBe('/Flutcom/');

    const routes = { home: 'views/home.html', ejemplos: 'views/ejemplos.html' };
    expect(getCurrentRouteKey('history', detected, 'home', routes)).toBe('ejemplos');

    expect(buildRouteUrl('home', 'history', '/Flutcom/', 'home')).toBe('/Flutcom/');
    expect(buildRouteUrl('ejemplos', 'history', '/Flutcom/', 'home')).toBe('/Flutcom/ejemplos/');
    expect(buildRouteUrl('ejemplos', 'history', '/', 'home')).toBe('/ejemplos/');
    expect(buildRouteUrl('ejemplos', 'hash', '/', 'home')).toBe('#ejemplos');
  });

  it('normalizeRelativeMedia antepone basePath solo a rutas relativas', () => {
    const div = document.createElement('div');
    div.innerHTML = `
      <img id="rel" src="assets/img/flutcom.svg">
      <img id="ext" src="https://example.com/a.png">
      <img id="data" src="data:image/svg+xml;base64,abc">
    `;
    normalizeRelativeMedia(div, '/Flutcom/');

    expect(div.querySelector('#rel').getAttribute('src')).toBe('/Flutcom/assets/img/flutcom.svg');
    expect(div.querySelector('#ext').getAttribute('src')).toBe('https://example.com/a.png');
    expect(div.querySelector('#data').getAttribute('src')).toBe('data:image/svg+xml;base64,abc');
  });

  it('hidrata una vista pre-renderizada (SSG) sin hacer fetch extra de HTML', async () => {
    window.history.replaceState({}, '', '/ejemplos/');
    document.body.innerHTML = `
      <flut-navbar data-fc-prerendered="true"><a href="/ejemplos/" data-view="ejemplos">Ejemplos</a></flut-navbar>
      <flut-main data-fc-prerendered="ejemplos"><p fc-bind="msg">SSR</p></flut-main>
      <flut-footer data-fc-prerendered="true">Footer</flut-footer>
    `;

    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy;

    const app = new Flutcom({
      site: { nombre: 'SSGTest', defaultView: 'home', routing: 'history', basePath: '/' },
      partials: { navbar: 'resources/partials/header.html', footer: 'resources/partials/footer.html' },
      routes: {
        home: 'resources/views/public/home.html',
        ejemplos: 'resources/views/public/ejemplos.html',
      },
    });

    const afterEnterSpy = vi.fn();
    app.on('afterEnter', afterEnterSpy);
    app.store.set('msg', 'Hidratado!');

    await app.init();

    // Cero peticiones fetch al hidratar HTML pre-renderizado
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(afterEnterSpy).toHaveBeenCalledWith('ejemplos', expect.any(Element));
    expect(document.querySelector('[fc-bind="msg"]').textContent).toBe('Hidratado!');
  });
});

