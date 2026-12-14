import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import path from 'path';
import { Flutcom } from '../flutcom/core.js';
import { createFlutHelper } from '../flutcom/flut.js';
import { renderComponentTemplate, extractComponentSlots } from '../flutcom/runtime/components.js';
import ssg from '../run/ssg.js';

const { expandSsgComponents } = ssg;

describe('Flutcom v1.8 Syntax — Components v3, SSG Expansion & Directives v1.8', () => {
  let originalFetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
    document.body.innerHTML = '';
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('Components v3: aplica valores por defecto {{ prop | fallback }}, limpia props ausentes y escapa XSS', () => {
    const tpl = `<div class="box {{ class | p-4 }}"><i class="{{ icon | bi bi-box }}"></i><h4>{{ title }}</h4><span>{{ optional }}</span></div>`;

    const outDefault = renderComponentTemplate(tpl, { title: 'Hola <script>alert(1)</script>' });
    expect(outDefault).toContain('class="box p-4"');
    expect(outDefault).toContain('class="bi bi-box"');
    expect(outDefault).toContain('Hola &lt;script&gt;alert(1)&lt;/script&gt;');
    expect(outDefault).toContain('<span></span>');
    expect(outDefault).not.toContain('{{ optional }}');

    const outCustom = renderComponentTemplate(tpl, { class: 'p-8', icon: 'bi bi-star', title: 'Pro', optional: 'OK' });
    expect(outCustom).toContain('class="box p-8"');
    expect(outCustom).toContain('class="bi bi-star"');
    expect(outCustom).toContain('<span>OK</span>');
  });

  it('Components v3: evalúa bloques condicionales {{#if}} anidados para props, !prop, slot y slot:nombre', () => {
    const tpl = [
      '{{#if badge}}<em class="badge">{{ badge }}</em>{{/if}}',
      '{{#if !badge}}<em class="no-badge">Sin badge</em>{{/if}}',
      '{{#if slot}}<section>{{#if slot:footer}}<div>{{ slot }}</div><footer>{{ slot:footer }}</footer>{{/if}}</section>{{/if}}',
    ].join('');

    const withoutBadge = renderComponentTemplate(
      tpl,
      {},
      { default: '<p>Cuerpo</p>', named: { footer: '<button>Acción</button>' } }
    );
    expect(withoutBadge).not.toContain('class="badge"');
    expect(withoutBadge).toContain('<em class="no-badge">Sin badge</em>');
    expect(withoutBadge).toContain('<div><p>Cuerpo</p></div><footer><button>Acción</button></footer>');

    const withBadgeNoFooter = renderComponentTemplate(
      tpl,
      { badge: 'Nuevo' },
      { default: '<p>Solo cuerpo</p>', named: {} }
    );
    expect(withBadgeNoFooter).toContain('<em class="badge">Nuevo</em>');
    expect(withBadgeNoFooter).not.toContain('Sin badge');
    expect(withBadgeNoFooter).not.toContain('<footer>');
  });

  it('mountComponents monta slots nombrados, componentes hijos anidados y preserva {{ item.prop }} para fc-for', async () => {
    const templates = {
      'resources/components/card.html': `
        <article class="card">
          <h3>{{ title }}</h3>
          <div class="body">{{ slot }}</div>
          {{#if slot:footer}}<div class="foot">{{ slot:footer }}</div>{{/if}}
        </article>
      `,
      'resources/components/badge.html': `<span class="badge">{{ text | Tag }}</span>`,
    };

    const fetchSpy = vi.fn(async (url) => {
      const clean = String(url).split('?')[0];
      return {
        ok: Boolean(templates[clean]),
        text: async () => templates[clean] || '',
      };
    });
    globalThis.fetch = fetchSpy;

    const app = new Flutcom({
      site: { nombre: 'SyntaxTest', version: '1.8.0', defaultView: 'home' },
      partials: {},
      routes: {},
    });

    const host = document.createElement('div');
    host.innerHTML = `
      <flut-card title="Panel">
        <flut-badge text="Activo"></flut-badge>
        <ul fc-for="item in lista"><li>{{ item.titulo }}</li></ul>
        <div slot="footer"><button id="save-btn">Guardar</button></div>
      </flut-card>
    `;
    document.body.appendChild(host);

    expect(extractComponentSlots(host.querySelector('flut-card')).named.footer).toContain('save-btn');

    await app._mountComponents(host);

    // 1 fetch para card.html + 1 fetch para badge.html (sin doble fetch del hijo)
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(host.querySelector('.card h3').textContent).toBe('Panel');
    expect(host.querySelector('.badge').textContent).toBe('Activo');
    expect(host.querySelector('.foot #save-btn').textContent).toBe('Guardar');
    // El token de fc-for dentro del slot NO debe haber sido borrado por el motor de componentes
    expect(host.querySelector('ul[fc-for]').innerHTML).toContain('{{ item.titulo }}');

    app.store.set('lista', [{ titulo: 'Tarea 1' }, { titulo: 'Tarea 2' }]);
    app._bindDirectives(host);
    expect(host.querySelectorAll('ul[fc-for] li').length).toBe(2);
    expect(host.querySelector('ul[fc-for]').textContent).toContain('Tarea 1');
  });

  it('expandSsgComponents pre-compila <flut-*> reales en build-time sin tocar ejemplos en <pre>/<code>', () => {
    const componentsDir = path.resolve(process.cwd(), 'resources', 'components');
    const rawView = `
      <pre><code><flut-badge text="No tocar"></flut-badge></code></pre>
      <flut-card title="Precompilada" badge="SSG">
        <flut-badge icon="bi bi-check" text="Hijo"></flut-badge>
        <div slot="footer"><button>Pie</button></div>
      </flut-card>
      <flut-button go="home" icon="bi bi-house" text="Inicio"></flut-button>
      <flut-modal id="confirm-modal" title="Confirmar">
        <p>¿Continuar?</p>
        <div slot="footer"><flut-button toggle="confirm-modal" text="Cerrar"></flut-button></div>
      </flut-modal>
    `;

    const compiled = expandSsgComponents(rawView, componentsDir);

    // El bloque <pre><code> permanece intacto
    expect(compiled).toContain('<pre><code><flut-badge text="No tocar"></flut-badge></code></pre>');
    // Los componentes fuera de <pre>/<code> fueron expandidos a HTML nativo
    expect(compiled).not.toContain('<flut-card');
    expect(compiled).not.toContain('<flut-button');
    expect(compiled).not.toContain('<flut-modal');
    expect(compiled).toContain('Precompilada');
    expect(compiled).toContain('SSG');
    expect(compiled).toContain('Hijo');
    expect(compiled).toContain('<button>Pie</button>');
    expect(compiled).toContain('fc-go="home"');
    expect(compiled).toContain('id="confirm-modal"');
    expect(compiled).toContain('fc-toggle="confirm-modal"');
    expect(compiled).toContain('¿Continuar?');
  });

  it('Directives v1.8: soporta dot-notation reactiva en fc-bind, fc-model, fc-show y bloquea Prototype Pollution', () => {
    const app = new Flutcom({
      site: { nombre: 'DotTest', defaultView: 'home' },
      partials: {},
      routes: {},
    });

    app.store.set('usuario', { perfil: { nombre: 'Ana' }, activo: true });

    const root = document.createElement('div');
    root.innerHTML = `
      <input id="inp" fc-model="usuario.perfil.nombre" />
      <span id="out" fc-bind="usuario.perfil.nombre"></span>
      <div id="ok" fc-show="usuario.activo">Visible</div>
      <div id="no" fc-show="!usuario.activo">Oculto</div>
      <input id="evil" fc-model="usuario.__proto__.polluted" />
    `;
    document.body.appendChild(root);

    app._bindDirectives(root);

    const inp = root.querySelector('#inp');
    const out = root.querySelector('#out');
    expect(inp.value).toBe('Ana');
    expect(out.textContent).toBe('Ana');
    expect(root.querySelector('#ok').hidden).toBe(false);
    expect(root.querySelector('#no').hidden).toBe(true);

    // Editar input actualiza de forma inmutable la ruta anidada sin perder otras propiedades
    inp.value = 'Carlos';
    inp.dispatchEvent(new Event('input'));
    expect(app.store.get('usuario')).toEqual({ perfil: { nombre: 'Carlos' }, activo: true });
    expect(out.textContent).toBe('Carlos');

    // Intento de Prototype Pollution bloqueado
    const evil = root.querySelector('#evil');
    evil.value = 'hacked';
    evil.dispatchEvent(new Event('input'));
    expect(({}).polluted).toBeUndefined();
  });

  it('fc-class alterna múltiples clases reactivas con soporte de negación (!)', () => {
    const app = new Flutcom({
      site: { nombre: 'ClassTest', defaultView: 'home' },
      partials: {},
      routes: {},
    });
    app.store.set('ui', { activo: true });

    const root = document.createElement('div');
    root.innerHTML = `<button id="btn" fc-class="ui.activo:bg-black text-white; !ui.activo:bg-zinc-100 text-zinc-800">Estado</button>`;
    document.body.appendChild(root);

    app._bindDirectives(root);
    const btn = root.querySelector('#btn');

    expect(btn.classList.contains('bg-black')).toBe(true);
    expect(btn.classList.contains('text-white')).toBe(true);
    expect(btn.classList.contains('bg-zinc-100')).toBe(false);

    app.store.set('ui', { activo: false });
    expect(btn.classList.contains('bg-black')).toBe(false);
    expect(btn.classList.contains('bg-zinc-100')).toBe(true);
    expect(btn.classList.contains('text-zinc-800')).toBe(true);
  });

  it('fc-attr-* gestiona atributos booleanos/ARIA/texto y bloquea vectores OWASP (on*, srcdoc, javascript:)', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const app = new Flutcom({
      site: { nombre: 'AttrTest', defaultView: 'home' },
      partials: {},
      routes: {},
    });
    app.store.set('form', { cargando: true, abierto: false, link: 'https://flutcom.net', tip: 'Listo' });

    const root = document.createElement('div');
    root.innerHTML = `
      <button id="submit"
        fc-attr-disabled="form.cargando"
        fc-attr-aria-expanded="form.abierto"
        fc-attr-title="form.tip"
        fc-attr-onclick="form.tip">Enviar</button>
      <iframe id="frame" fc-attr-srcdoc="form.tip"></iframe>
      <a id="lnk" fc-attr-href="form.link">Ir</a>
    `;
    document.body.appendChild(root);

    app._bindDirectives(root);

    const submit = root.querySelector('#submit');
    const frame = root.querySelector('#frame');
    const lnk = root.querySelector('#lnk');

    expect(submit.disabled).toBe(true);
    expect(submit.getAttribute('aria-expanded')).toBe('false');
    expect(submit.getAttribute('title')).toBe('Listo');
    expect(submit.hasAttribute('onclick')).toBe(false);
    expect(frame.hasAttribute('srcdoc')).toBe(false);
    expect(lnk.getAttribute('href')).toBe('https://flutcom.net');

    // Actualizar store incluyendo intento de javascript: URL
    app.store.set('form', { cargando: false, abierto: true, link: '  javascript:alert(1)', tip: null });
    expect(submit.disabled).toBe(false);
    expect(submit.getAttribute('aria-expanded')).toBe('true');
    expect(submit.hasAttribute('title')).toBe(false);
    expect(lnk.hasAttribute('href')).toBe(false);
    expect(warnSpy).toHaveBeenCalled();
  });

  it('fc-for renderiza listas reactivas con (item, i), escapa XSS y enlaza directivas internas sin duplicarlas', () => {
    const app = new Flutcom({
      site: { nombre: 'ForTest', defaultView: 'home', strictMode: true },
      partials: {},
      routes: {},
    });
    createFlutHelper(app);

    app.store.set('hits', 0);
    app.store.set('demo', {
      tareas: [
        { titulo: 'Segura' },
        { titulo: '<img src=x onerror=alert(1)>' },
      ],
    });

    const root = document.createElement('div');
    root.innerHTML = `
      <ul id="list" fc-for="(item, idx) in demo.tareas">
        <li>
          <span class="num">#{{ $number }} ({{ idx }})</span>
          <span class="txt">{{ item.titulo }}</span>
          <button class="act" fc-click="Flut.increment('hits')">+</button>
        </li>
      </ul>
    `;
    document.body.appendChild(root);

    app._bindDirectives(root);
    // Llamar bindDirectives una segunda vez verifica idempotencia (sin listeners duplicados)
    app._bindDirectives(root);

    const items = root.querySelectorAll('#list li');
    expect(items.length).toBe(2);
    expect(items[0].querySelector('.num').textContent).toBe('#1 (0)');
    expect(items[0].querySelector('.txt').textContent).toBe('Segura');
    // El payload XSS queda como texto literal, nunca como nodo <img>
    expect(items[1].querySelector('img')).toBeNull();
    expect(items[1].querySelector('.txt').textContent).toBe('<img src=x onerror=alert(1)>');

    // Directiva fc-click interna funciona exactamente 1 vez por clic
    items[0].querySelector('.act').click();
    expect(app.store.get('hits')).toBe(1);

    // Re-render reactivo al mutar el store
    app.store.set('demo', { tareas: [{ titulo: 'Nueva única' }] });
    expect(root.querySelectorAll('#list li').length).toBe(1);
    expect(root.querySelector('#list .txt').textContent).toBe('Nueva única');
  });

  it('Flut.toast soporta tanto (mensaje, tipo) como el orden legacy (tipo, mensaje)', () => {
    const app = new Flutcom({
      site: { nombre: 'ToastTest', defaultView: 'home' },
      partials: {},
      routes: {},
    });
    const Flut = createFlutHelper(app);

    const received = [];
    const onToast = (e) => received.push(e.detail);
    document.addEventListener('fc-toast', onToast);

    try {
      Flut.toast('Guardado correctamente', 'success');
      Flut.toast('error', 'Fallo de conexión');

      expect(received[0]).toEqual({ message: 'Guardado correctamente', type: 'success', duration: 3500 });
      expect(received[1]).toEqual({ message: 'Fallo de conexión', type: 'error', duration: 3500 });
    } finally {
      document.removeEventListener('fc-toast', onToast);
    }
  });

  it('fc-click ejecuta Flut.increment sin new Function (compatible con CSP sin unsafe-eval)', () => {
    const app = new Flutcom({
      site: { nombre: 'CspClickTest', defaultView: 'home', strictMode: false },
      partials: {},
      routes: {},
    });
    createFlutHelper(app);

    const root = document.createElement('div');
    root.innerHTML = `
      <button id="btn" fc-click="Flut.increment('starterCount')">
        count is <span id="val" fc-bind="starterCount">0</span>
      </button>
    `;
    document.body.appendChild(root);

    app._bindDirectives(root);
    root.querySelector('#btn').click();

    expect(app.store.get('starterCount')).toBe(1);
    expect(root.querySelector('#val').textContent).toBe('1');
  });
});

