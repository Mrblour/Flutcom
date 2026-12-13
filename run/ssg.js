/**
 * run/ssg.js — Pre-renderizado estático (SSG) de vistas, componentes <flut-*> y metadatos SEO.
 *
 * · Expande componentes <flut-*> y <flut-component> en build-time (0 fetch() en producción),
 *   incluyendo defaults {{ prop | fallback }}, {{#if ...}} y slots nombrados {{ slot:nombre }}.
 * · Inyecta parciales (navbar/footer), vistas y metadatos SEO reales (<title>, canonical,
 *   Open Graph, Twitter Cards, JSON-LD) en `dist/` para indexación en Google y previews sociales.
 */

const fs   = require('fs');
const path = require('path');

const LAYOUT_TAGS = new Set([
  'flut-navbar',
  'flut-header',
  'flut-main',
  'flut-content',
  'flut-footer',
]);

function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeHtmlAttr(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function parseAttributes(attrString) {
  const props = {};
  const attrRe = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m;
  while ((m = attrRe.exec(attrString)) !== null) {
    const name = m[1];
    const val = m[2] ?? m[3] ?? m[4] ?? '';
    props[name] = val;
  }
  return props;
}

function extractSlotsFromHtml(innerHtml) {
  const named = {};
  // Extraer bloques directos de primer nivel con atributo slot="nombre"
  const slotBlockRe = /<([a-zA-Z0-9-]+)([^>]*?\bslot=(?:"([^"]+)"|'([^']+)')[^>]*)>([\s\S]*?)<\/\1>/gi;
  const remaining = innerHtml.replace(slotBlockRe, (full, tag, attrs, s1, s2, body) => {
    const slotKey = (s1 || s2 || '').trim();
    if (!slotKey) return full;
    let chunk = '';
    if (tag.toLowerCase() === 'template') {
      chunk = body;
    } else {
      const cleanAttrs = attrs.replace(/\s*\bslot=(?:"[^"]*"|'[^']*')/i, '');
      chunk = `<${tag}${cleanAttrs}>${body}</${tag}>`;
    }
    named[slotKey] = (named[slotKey] ? named[slotKey] + '\n' : '') + chunk;
    return '';
  });

  return { default: remaining, named };
}

function evaluateCondition(rawExpr, props, slots) {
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
    const key = expr.slice(5).trim();
    truthy = Boolean(slots.named[key] && slots.named[key].trim().length > 0);
  } else {
    const val = props[expr];
    truthy = val !== undefined && val !== null && String(val).trim() !== '' && String(val) !== 'false';
  }
  return negated ? !truthy : truthy;
}

function renderTemplateSsg(template, props, slots) {
  const innerIfRe = /\{\{#if\s+([^}]+?)\s*\}\}((?:(?!\{\{#if\b)[\s\S])*?)\{\{\/if\}\}/g;
  let html = template;
  let guard = 0;
  while (innerIfRe.test(html) && guard < 32) {
    innerIfRe.lastIndex = 0;
    html = html.replace(innerIfRe, (_, cond, body) =>
      evaluateCondition(cond, props, slots) ? body : ''
    );
    guard++;
  }

  return html.replace(/\{\{\s*([^#\/][^}]*?)\s*\}\}/g, (_, rawToken) => {
    const token = rawToken.trim();
    if (token === 'slot') return slots.default;
    if (token.startsWith('slot:')) {
      const key = token.slice(5).trim();
      return slots.named[key] ?? '';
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
}

/**
 * Expande etiquetas `<flut-*>` y `<flut-component>` en tiempo de compilación SSG,
 * ignorando bloques `<code>...</code>` y `<pre>...</pre>` para no alterar ejemplos de código.
 */
function expandSsgComponents(html, componentsDir, maxDepth = 6) {
  if (!html || !componentsDir || !fs.existsSync(componentsDir)) return html;

  // Proteger bloques <pre> y <code> para no expandir ejemplos documentales
  const protectedBlocks = [];
  let working = html.replace(/<(pre|code)\b[^>]*>[\s\S]*?<\/\1>/gi, (match) => {
    const token = `<!--__FC_CODE_BLOCK_${protectedBlocks.length}__-->`;
    protectedBlocks.push(match);
    return token;
  });

  const templateCache = new Map();
  const readComp = (compName) => {
    if (!/^[a-zA-Z0-9_-]+$/.test(compName)) return null;
    if (templateCache.has(compName)) return templateCache.get(compName);
    const file = path.join(componentsDir, `${compName}.html`);
    const content = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
    templateCache.set(compName, content);
    return content;
  };

  // Procesar de adentro hacia afuera (tags flut-* sin otros flut-* anidados dentro)
  const leafFlutRe = /<(flut-[a-zA-Z0-9-]+)\b([^>]*?)(?:\/>|>((?:(?!<flut-[a-zA-Z0-9-]+\b)[\s\S])*?)<\/\1>)/gi;

  for (let depth = 0; depth < maxDepth; depth++) {
    let changed = false;
    working = working.replace(leafFlutRe, (full, rawTag, attrStr, inner = '') => {
      const tag = rawTag.toLowerCase();
      if (LAYOUT_TAGS.has(tag)) return full;

      const props = parseAttributes(attrStr || '');
      let compName = '';
      if (tag === 'flut-component') {
        compName = props.name || '';
        delete props.name;
      } else {
        compName = tag.slice(5);
      }

      const tpl = readComp(compName);
      if (!tpl) return full;

      changed = true;
      const slots = extractSlotsFromHtml(inner);
      return renderTemplateSsg(tpl, props, slots);
    });
    if (!changed) break;
  }

  // Restaurar bloques de código
  working = working.replace(/<!--__FC_CODE_BLOCK_(\d+)__-->/g, (_, idx) => protectedBlocks[Number(idx)] ?? '');
  return working;
}

function replaceMetaTag(html, attrName, attrValue, content) {
  if (!content) return html;
  const safe = escapeHtmlAttr(content);
  const re = new RegExp(`(<meta\\s+[^>]*${attrName}="${attrValue}"[^>]*content=")[^"]*("[^>]*>)`, 'i');
  if (re.test(html)) {
    return html.replace(re, (_, p1, p2) => `${p1}${safe}${p2}`);
  }
  return html.replace('</head>', `  <meta ${attrName}="${attrValue}" content="${safe}">\n</head>`);
}

function replaceCanonical(html, href) {
  if (!href) return html;
  const safe = escapeHtmlAttr(href);
  const re = /(<link\s+[^>]*rel="canonical"[^>]*href=")[^"]*("[^>]*>)/i;
  if (re.test(html)) {
    return html.replace(re, (_, p1, p2) => `${p1}${safe}${p2}`);
  }
  return html.replace('</head>', `  <link rel="canonical" href="${safe}">\n</head>`);
}

function rewriteRelativePaths(html, depth) {
  if (!depth || depth <= 0) return html;
  const prefix = '../'.repeat(depth);
  return html.replace(
    /\b(href|src)="(assets\/|flutcom\/|plugins\/|resources\/)/gi,
    `$1="${prefix}$2`
  );
}

function rewriteHistoryLinks(html, routeKeys, defaultView, depth) {
  const prefix = depth > 0 ? '../'.repeat(depth) : '';
  const validSet = new Set(routeKeys);

  return html.replace(/href="#([a-zA-Z0-9_-]+)"/g, (full, key) => {
    if (!validSet.has(key)) return full;
    if (key === defaultView) {
      return `href="${prefix || './'}"`;
    }
    return `href="${prefix}${key}/"`;
  });
}

/**
 * Pre-renderiza un documento HTML completo para una ruta específica,
 * incluyendo expansión SSG opcional de componentes `<flut-*>`.
 */
function prerenderRouteHtml({
  shellHtml,
  routeKey,
  routeMeta,
  site,
  navbarHtml = '',
  footerHtml = '',
  viewHtml = '',
  routeKeys = [],
  depth = 0,
  componentsDir = '',
}) {
  const routing = site.routing === 'history' ? 'history' : 'hash';
  const baseUrl = (site.url || '').replace(/\/$/, '');
  const title = routeMeta.title || (routeKey.charAt(0).toUpperCase() + routeKey.slice(1));
  const fullTitle = `${site.nombre} | ${title}`;
  const description = routeMeta.description || site.descripcion || '';
  const isDefault = routeKey === site.defaultView;

  const canonical = routeMeta.canonical || (baseUrl
    ? (routing === 'history'
      ? (isDefault ? `${baseUrl}/` : `${baseUrl}/${routeKey}/`)
      : (isDefault ? `${baseUrl}/` : `${baseUrl}/#${routeKey}`))
    : '');

  const image = routeMeta.image || site.image || (baseUrl ? `${baseUrl}/assets/img/flutcom-banner.svg` : '');

  // Expandir componentes <flut-*> en build-time si componentsDir está disponible
  const compiledNavbar = componentsDir ? expandSsgComponents(navbarHtml, componentsDir) : navbarHtml;
  const compiledView   = componentsDir ? expandSsgComponents(viewHtml, componentsDir)   : viewHtml;
  const compiledFooter = componentsDir ? expandSsgComponents(footerHtml, componentsDir) : footerHtml;

  let html = shellHtml;

  if (site.lang) {
    html = html.replace(/<html\s+lang="[^"]*"/i, `<html lang="${escapeHtmlAttr(site.lang)}"`);
  }

  html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtmlAttr(fullTitle)}</title>`);
  html = replaceMetaTag(html, 'name', 'description', description);

  if (routeMeta.keywords) {
    const kw = Array.isArray(routeMeta.keywords) ? routeMeta.keywords.join(', ') : routeMeta.keywords;
    html = replaceMetaTag(html, 'name', 'keywords', kw);
  }
  if (routeMeta.robots) {
    html = replaceMetaTag(html, 'name', 'robots', routeMeta.robots);
  }
  if (canonical) {
    html = replaceCanonical(html, canonical);
    html = replaceMetaTag(html, 'property', 'og:url', canonical);
  }
  html = replaceMetaTag(html, 'property', 'og:title', fullTitle);
  html = replaceMetaTag(html, 'property', 'og:description', description);
  if (image) {
    html = replaceMetaTag(html, 'property', 'og:image', image);
    html = replaceMetaTag(html, 'name', 'twitter:image', image);
  }
  html = replaceMetaTag(html, 'name', 'twitter:title', fullTitle);
  html = replaceMetaTag(html, 'name', 'twitter:description', description);

  if (routeMeta.jsonLd) {
    const jsonText = JSON.stringify(routeMeta.jsonLd).replace(/</g, '\\u003c');
    html = html.replace(
      '</head>',
      `  <script id="fc-route-jsonld" type="application/ld+json">${jsonText}</script>\n</head>`
    );
  }

  if (compiledNavbar) {
    html = html.replace(
      /<flut-navbar([^>]*)><\/flut-navbar>/i,
      (_, attrs) => `<flut-navbar${attrs} data-fc-prerendered="true">\n${compiledNavbar}\n</flut-navbar>`
    );
  }

  if (compiledView) {
    html = html.replace(
      /<flut-main([^>]*)><\/flut-main>/i,
      (_, attrs) => `<flut-main${attrs} data-fc-prerendered="${escapeHtmlAttr(routeKey)}">\n${compiledView}\n</flut-main>`
    );
  }

  if (compiledFooter) {
    html = html.replace(
      /<flut-footer([^>]*)><\/flut-footer>/i,
      (_, attrs) => `<flut-footer${attrs} data-fc-prerendered="true">\n${compiledFooter}\n</flut-footer>`
    );
  }

  if (routing === 'history' && routeKeys.length > 0) {
    html = rewriteHistoryLinks(html, routeKeys, site.defaultView, depth);
  }
  html = rewriteRelativePaths(html, depth);

  return html;
}

module.exports = {
  prerenderRouteHtml,
  expandSsgComponents,
  rewriteRelativePaths,
  rewriteHistoryLinks,
};
