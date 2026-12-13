/**
 * flutcom/runtime/components.js — Motor de Componentes v3
 *
 * Soporta 3 sintaxis de invocación:
 *   1. Shorthand → <flut-card icon="bi bi-star" title="Pro">...<div slot="footer">...</div></flut-card>
 *   2. Genérico  → <flut-component name="card" title="Pro">...</flut-component>
 *   3. Legacy    → <div fc-component="resources/components/card.html" fc-props='{}'></div>
 *
 * Capacidades de plantilla v3:
 *   · Props escapadas con valor por defecto: {{ icon | bi bi-info-circle }}
 *   · Limpieza automática de props opcionales no enviadas ({{ badge }} → "")
 *   · Bloques condicionales: {{#if badge}}...{{/if}}, {{#if !badge}}...{{/if}},
 *     {{#if slot}}...{{/if}} y {{#if slot:footer}}...{{/if}}
 *   · Slots nombrados: <div slot="footer">...</div> → {{ slot:footer }}
 *   · Descarga paralela (Promise.all) + validación isSafeLocalPath()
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
 * Extrae el slot por defecto y los slots nombrados (`[slot="nombre"]` entre hijos directos).
 * @param {Element} el
 * @returns {{ default: string, named: Record<string, string> }}
 */
export function extractComponentSlots(el) {
  const clone = el.cloneNode(true);
  /** @type {Record<string, string>} */
  const named = {};

  Array.from(clone.children).forEach(child => {
    const slotName = child.getAttribute('slot');
    if (!slotName) return;
    const key = slotName.trim();
    if (!key) return;

    let chunk = '';
    if (child.tagName.toLowerCase() === 'template') {
      chunk = child.innerHTML;
    } else {
      child.removeAttribute('slot');
      chunk = child.outerHTML;
    }
    named[key] = (named[key] ? named[key] + '\n' : '') + chunk;
    child.remove();
  });

  return {
    default: clone.innerHTML,
    named,
  };
}

/**
 * Evalúa si una clave de condición en `{{#if expr}}` es verdadera.
 * @param {string} rawExpr
 * @param {Record<string, string>} props
 * @param {{ default: string, named: Record<string, string> }} slots
 * @returns {boolean}
 */
function evaluateTemplateCondition(rawExpr, props, slots) {
  let expr = rawExpr.trim();
  let negated = false;
  if (expr.startsWith('!')) {
    negated = true;
    expr = expr.slice(1).trim();
  }

  let truthy = false;
  if (expr === 'slot') {
    truthy = slots.default.trim().length > 0;
  } else if (expr.startsWith('slot:')) {
    const slotKey = expr.slice(5).trim();
    truthy = Boolean(slots.named[slotKey] && slots.named[slotKey].trim().length > 0);
  } else {
    const val = props[expr];
    truthy = val !== undefined && val !== null && String(val).trim() !== '' && String(val) !== 'false';
  }

  return negated ? !truthy : truthy;
}

/**
 * Renderiza la plantilla HTML de un componente en una sola pasada segura:
 *   1. Resuelve bloques condicionales `{{#if ...}}...{{/if}}` (incluidos anidados).
 *   2. Sustituye `{{ slot }}`, `{{ slot:nombre }}` y `{{ prop | default }}` en una única pasada
 *      para evitar doble interpolación sobre el contenido de los slots.
 *
 * @param {string} template
 * @param {Record<string, any>} props
 * @param {{ default: string, named?: Record<string, string> }} slots
 * @returns {string}
 */
export function renderComponentTemplate(template, props = {}, slots = { default: '', named: {} }) {
  const normalizedSlots = {
    default: slots?.default ?? '',
    named: slots?.named ?? {},
  };

  // 1. Resolver bloques {{#if cond}}...{{/if}} desde el interior hacia afuera
  const innerIfRe = /\{\{#if\s+([^}]+?)\s*\}\}((?:(?!\{\{#if\b)[\s\S])*?)\{\{\/if\}\}/g;
  let html = template;
  let safetyCounter = 0;
  while (innerIfRe.test(html) && safetyCounter < 32) {
    innerIfRe.lastIndex = 0;
    html = html.replace(innerIfRe, (_, cond, body) =>
      evaluateTemplateCondition(cond, props, normalizedSlots) ? body : ''
    );
    safetyCounter++;
  }

  // 2. Sustitución en una sola pasada de slots y propiedades con defaults
  html = html.replace(/\{\{\s*([^#\/][^}]*?)\s*\}\}/g, (_, rawToken) => {
    const token = rawToken.trim();

    if (token === 'slot') {
      return normalizedSlots.default;
    }
    if (token.startsWith('slot:')) {
      const slotKey = token.slice(5).trim();
      return normalizedSlots.named[slotKey] ?? '';
    }

    const pipeIdx = token.indexOf('|');
    const propName = (pipeIdx === -1 ? token : token.slice(0, pipeIdx)).trim();
    let fallback = pipeIdx === -1 ? '' : token.slice(pipeIdx + 1).trim();
    if (
      (fallback.startsWith("'") && fallback.endsWith("'")) ||
      (fallback.startsWith('"') && fallback.endsWith('"'))
    ) {
      fallback = fallback.slice(1, -1);
    }

    const rawVal = props[propName];
    const hasVal = rawVal !== undefined && rawVal !== null && String(rawVal) !== '';
    return escapeHtml(hasVal ? rawVal : fallback);
  });

  return html;
}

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

  // Filtrar solo los componentes de nivel superior (los hijos anidados dentro de un slot
  // se procesan recursivamente tras montar el componente padre)
  const topEls = [...legacyEls, ...namedEls, ...shorthandEls].filter((el, _, list) =>
    !list.some(other => other !== el && other.contains(el))
  );
  if (!topEls.length) return;

  const descriptors = [];
  const pathsToFetch = new Set();

  for (const el of topEls) {
    const tag = el.tagName.toLowerCase();
    let path = '';
    /** @type {Record<string, any>} */
    let props = {};
    const slots = extractComponentSlots(el);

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

    descriptors.push({ el, tag, path, props, slots });
    if (ctx.componentCache[path] === undefined) {
      pathsToFetch.add(path);
    }
  }

  // Descargar todos los templates no cacheados en paralelo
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

  // Interpolar, montar y recursar
  for (const { el, tag, path, props, slots } of descriptors) {
    const template = ctx.componentCache[path];
    if (!template) {
      console.warn(`[Flutcom] No se pudo cargar el componente: ${path}`);
      el.remove();
      continue;
    }

    const html = renderComponentTemplate(template, props, slots);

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
