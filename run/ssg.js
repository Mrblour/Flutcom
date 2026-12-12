/**
 * run/ssg.js — Pre-renderizado estático (SSG) de vistas y metadatos SEO para Flutcom.
 *
 * Inyecta parciales (navbar/footer), el HTML de cada vista y los metadatos SEO
 * reales (<title>, canonical, Open Graph, Twitter Cards, JSON-LD) en el HTML
 * de cada ruta dentro de `dist/` para indexación real en Google y previews sociales.
 */

function escapeHtmlAttr(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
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

/**
 * Ajusta rutas relativas (`assets/...`, `flutcom/...`) según la profundidad
 * de la subcarpeta (depth=0 para `dist/index.html`, depth=1 para `dist/ejemplos/index.html`).
 * Esto garantiza que el sitio funcione tanto en `/` (Vercel) como en `/Flutcom/` (GitHub Pages).
 */
function rewriteRelativePaths(html, depth) {
  if (!depth || depth <= 0) return html;
  const prefix = '../'.repeat(depth);
  return html.replace(
    /\b(href|src)="(assets\/|flutcom\/|plugins\/|resources\/)/gi,
    `$1="${prefix}$2`
  );
}

/**
 * Reemplaza `<a href="#ruta">` de rutas registradas por enlaces relativos limpios
 * cuando `routing === 'history'` para que crawlers y navegadores sin JS puedan rastrearlos.
 */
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
 * Pre-renderiza un documento HTML completo para una ruta específica.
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

  let html = shellHtml;

  // 1. Idioma del documento
  if (site.lang) {
    html = html.replace(/<html\s+lang="[^"]*"/i, `<html lang="${escapeHtmlAttr(site.lang)}"`);
  }

  // 2. <title> y Metas SEO + Open Graph + Twitter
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

  // 3. JSON-LD por ruta (si existe)
  if (routeMeta.jsonLd) {
    const jsonText = JSON.stringify(routeMeta.jsonLd).replace(/</g, '\\u003c');
    html = html.replace(
      '</head>',
      `  <script id="fc-route-jsonld" type="application/ld+json">${jsonText}</script>\n</head>`
    );
  }

  // 4. Inyectar parciales y vista pre-renderizada con marcador de hidratación
  if (navbarHtml) {
    html = html.replace(
      /<flut-navbar([^>]*)><\/flut-navbar>/i,
      () => `<flut-navbar$1 data-fc-prerendered="true">\n${navbarHtml}\n</flut-navbar>`
    );
    // Corrección si la función de reemplazo devolvió literal `$1`
    html = html.replace('<flut-navbar$1 data-fc-prerendered="true">', '<flut-navbar data-fc-prerendered="true">');
  }

  if (viewHtml) {
    html = html.replace(
      /<flut-main([^>]*)><\/flut-main>/i,
      (_, attrs) => `<flut-main${attrs} data-fc-prerendered="${escapeHtmlAttr(routeKey)}">\n${viewHtml}\n</flut-main>`
    );
  }

  if (footerHtml) {
    html = html.replace(
      /<flut-footer([^>]*)><\/flut-footer>/i,
      () => `<flut-footer data-fc-prerendered="true">\n${footerHtml}\n</flut-footer>`
    );
  }

  // 5. Reescribir enlaces y rutas relativas según profundidad y modo de routing
  if (routing === 'history' && routeKeys.length > 0) {
    html = rewriteHistoryLinks(html, routeKeys, site.defaultView, depth);
  }
  html = rewriteRelativePaths(html, depth);

  return html;
}

module.exports = {
  prerenderRouteHtml,
  rewriteRelativePaths,
  rewriteHistoryLinks,
};

