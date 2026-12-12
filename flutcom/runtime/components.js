/**
 * flutcom/runtime/components.js — Motor de Componentes v2
 *
 * Soporta 3 sintaxis:
 *   1. Shorthand → <flut-alert icon="bi bi-check" title="Éxito">...</flut-alert>
 *   2. Genérico  → <flut-component name="alert" icon="..." title="..." />
 *   3. Legacy    → <div fc-component="resources/components/alert.html" fc-props='{}'></div>
 *
 * Optimizaciones:
 *   · Descarga en paralelo (Promise.all) de todos los templates únicos no cacheados.
 *   · Validación de rutas locales con isSafeLocalPath() antes del fetch.
 *   · Escape HTML con mapa estático en todas las props interpoladas.
 */

import { escapeHtml, isSafeLocalPath, executeScripts } from './security.js';

export const LAYOUT_TAGS = new Set([
  'flut-navbar',
  'flut-header',
  'flut-main',
  'flut-content',
  'flut-footer',
]);

/**
 * Monta recursivamente todos los componentes declarativos dentro de `rootEl`.
 * @param {Element} rootEl
 * @param {{ componentCache: Record<string, string|null>, versionUrl: (u: string) => string, strictMode: boolean }} ctx
 */
export async function mountComponents(rootEl, ctx) {
  const legacyEls = [...rootEl.querySelectorAll('[fc-component]')];
  const namedEls = [...rootEl.querySelectorAll('flut-component[name]')];
  const shorthandEls = [...rootEl.querySelectorAll('*')].filter(el => {
    const tag = el.tagName.toLowerCase();
    return tag.startsWith('flut-') && tag !== 'flut-component' && !LAYOUT_TAGS.has(tag);
  });

  const allEls = [...legacyEls, ...namedEls, ...shorthandEls];
  if (!allEls.length) return;

  // 1. Extraer descriptor (path, props, slot) de cada componente
  const descriptors = [];
  const pathsToFetch = new Set();

  for (const el of allEls) {
    const tag = el.tagName.toLowerCase();
    let path = '';
    let props = {};
    const slot = el.innerHTML;

    if (tag.startsWith('flut-') && tag !== 'flut-component') {
      const compName = tag.slice(5);
      path = `resources/components/${compName}.html`;
      for (const { name, value } of el.attributes) {
        props[name] = value;
      }
    } else if (tag === 'flut-component') {
      const compName = el.getAttribute('name');
      if (!compName) continue;
      path = `resources/components/${compName}.html`;
      for (const { name, value } of el.attributes) {
        if (name !== 'name') props[name] = value;
      }
    } else {
      path = el.getAttribute('fc-component') || '';
      const propsStr = el.getAttribute('fc-props');
      if (propsStr) {
        try { props = JSON.parse(propsStr); }
        catch { console.warn(`[Flutcom] fc-props JSON inválido en: ${path}`); }
      }
    }

    if (!isSafeLocalPath(path)) {
      console.warn(`[Flutcom] Ruta de componente bloqueada (no segura): "${path}"`);
      el.remove();
      continue;
    }

    descriptors.push({ el, tag, path, props, slot });
    if (ctx.componentCache[path] === undefined) {
      pathsToFetch.add(path);
    }
  }

  // 2. Descargar todos los templates no cacheados en paralelo
  if (pathsToFetch.size > 0) {
    await Promise.all([...pathsToFetch].map(async (path) => {
      try {
        const res = await fetch(ctx.versionUrl(path));
        ctx.componentCache[path] = res.ok ? await res.text() : null;
      } catch {
        ctx.componentCache[path] = null;
      }
    }));
  }

  // 3. Interpolar, montar y recursar
  for (const { el, tag, path, props, slot } of descriptors) {
    const template = ctx.componentCache[path];
    if (!template) {
      console.warn(`[Flutcom] No se pudo cargar el componente: ${path}`);
      el.remove();
      continue;
    }

    let html = template.replace(/\{\{\s*slot\s*\}\}/g, () => slot);
    for (const [key, value] of Object.entries(props)) {
      const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const safeVal = escapeHtml(value);
      html = html.replace(new RegExp(`{{\\s*${escapedKey}\\s*}}`, 'g'), () => safeVal);
    }

    if (tag === 'flut-component' || tag.startsWith('flut-')) {
      const temp = document.createElement('div');
      temp.innerHTML = html;
      await mountComponents(temp, ctx);
      executeScripts(temp, { strictMode: ctx.strictMode });
      el.replaceWith(...Array.from(temp.childNodes));
    } else {
      el.removeAttribute('fc-component');
      el.removeAttribute('fc-props');
      el.innerHTML = html;
      await mountComponents(el, ctx);
    }
  }
}

