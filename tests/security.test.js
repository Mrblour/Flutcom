import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import { Flutcom } from '../flutcom/core.js';
import { createFlutHelper } from '../flutcom/flut.js';

describe('Flutcom Security Suite', () => {
  let app;
  let Flut;

  beforeEach(() => {
    document.body.innerHTML = '';
    app = new Flutcom({
      site: { nombre: 'SecTest', defaultView: 'home', strictMode: true },
      partials: {},
      routes: { home: 'resources/views/public/home.html' },
    });
    Flut = createFlutHelper(app);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('congela window.Flut con Object.freeze para impedir manipulaciones', () => {
    expect(Object.isFrozen(window.Flut)).toBe(true);
    expect(() => {
      window.Flut.go = () => 'hacked';
    }).toThrow(TypeError);
    expect(() => {
      window.Flut.injected = true;
    }).toThrow(TypeError);
    expect(window.Flut.injected).toBeUndefined();
  });

  it('escapa entidades HTML peligrosas en _escapeHtml para mitigar XSS', () => {
    expect(app._escapeHtml('<script>alert("xss")</script>')).toBe(
      '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'
    );
    expect(app._escapeHtml(`" onerror='alert(1)' &`)).toBe(
      '&quot; onerror=&#39;alert(1)&#39; &amp;'
    );
    expect(app._escapeHtml(null)).toBe('');
    expect(app._escapeHtml(undefined)).toBe('');
  });

  it('permite llamadas válidas Flut.metodo(literales) en fc-click con strictMode', () => {
    const toastSpy = vi.fn();
    document.addEventListener('fc-toast', toastSpy);

    const container = document.createElement('div');
    container.innerHTML = `
      <button id="btn-toast" fc-click="Flut.toast('Guardado', 'success')">Guardar</button>
      <button id="btn-set" fc-click="Flut.set('count', 42)">Set</button>
      <button id="btn-toggle" fc-click="Flut.toggle('activo')">Toggle</button>
    `;
    document.body.appendChild(container);
    app.bind(container);

    container.querySelector('#btn-toast').click();
    container.querySelector('#btn-set').click();
    container.querySelector('#btn-toggle').click();

    expect(toastSpy).toHaveBeenCalledTimes(1);
    expect(toastSpy.mock.calls[0][0].detail).toEqual({
      message: 'Guardado',
      type: 'success',
      duration: 3500,
    });
    expect(app.store.get('count')).toBe(42);
    expect(app.store.get('activo')).toBe(true);

    document.removeEventListener('fc-toast', toastSpy);
  });

  it('bloquea intentos de inyección y bypass en fc-click bajo strictMode', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const evilSpy = vi.fn();
    window.__evilCalled = evilSpy;

    const payloads = [
      `Flut.toast('ok'); window.__evilCalled(); //()`,
      `Flut.toast('ok' + window.__evilCalled())`,
      `window.__evilCalled()`,
      `eval('window.__evilCalled()')`,
      'Flut.toast(`hola`)',
      `Flut.toString()`,
      `Flut.constructor()`,
    ];

    const container = document.createElement('div');
    payloads.forEach((payload, idx) => {
      const btn = document.createElement('button');
      btn.id = `evil-${idx}`;
      btn.setAttribute('fc-click', payload);
      container.appendChild(btn);
    });

    document.body.appendChild(container);
    app.bind(container);

    payloads.forEach((_, idx) => {
      container.querySelector(`#evil-${idx}`).click();
    });

    expect(evilSpy).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledTimes(payloads.length);

    delete window.__evilCalled;
  });

  it('protege _resolveRoute contra Prototype Pollution', () => {
    expect(app._resolveRoute('__proto__')).toBeNull();
    expect(app._resolveRoute('constructor')).toBeNull();
    expect(app._resolveRoute('toString')).toBeNull();
    expect(app._resolveRoute('valueOf')).toBeNull();
  });

  it('incluye Content-Security-Policy endurecida y SRI en index.html', () => {
    const indexPath = path.resolve(process.cwd(), 'index.html');
    const html = fs.readFileSync(indexPath, 'utf8');

    expect(html).toContain('http-equiv="Content-Security-Policy"');
    expect(html).toContain("default-src 'self'");
    expect(html).toContain("connect-src 'self'");
    expect(html).toContain("object-src 'none'");
    expect(html).toContain("base-uri 'self'");
    expect(html).not.toContain("'unsafe-eval'");

    // Subresource Integrity (SRI) para CDN estático de Bootstrap Icons
    expect(html).toMatch(
      /cdn\.jsdelivr\.net\/npm\/bootstrap-icons@1\.11\.3\/font\/bootstrap-icons\.min\.css"[^>]*integrity="sha384-[A-Za-z0-9+/=]+"[^>]*crossorigin="anonymous"/
    );
  });

  it('configura headers HTTP de perímetro OWASP en vercel.json', () => {
    const vercelPath = path.resolve(process.cwd(), 'vercel.json');
    const config = JSON.parse(fs.readFileSync(vercelPath, 'utf8'));

    expect(Array.isArray(config.headers)).toBe(true);
    const rootRule = config.headers.find(rule => rule.source === '/(.*)');
    expect(rootRule).toBeDefined();

    const map = Object.fromEntries(rootRule.headers.map(h => [h.key, h.value]));
    expect(map['Strict-Transport-Security']).toContain('max-age=31536000');
    expect(map['X-Content-Type-Options']).toBe('nosniff');
    expect(map['X-Frame-Options']).toBe('DENY');
    expect(map['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
    expect(map['Permissions-Policy']).toContain('camera=()');
    expect(map['Content-Security-Policy']).toContain("frame-ancestors 'none'");
    expect(map['Content-Security-Policy']).toContain("object-src 'none'");
    expect(map['Content-Security-Policy']).toContain("base-uri 'self'");
  });
});

