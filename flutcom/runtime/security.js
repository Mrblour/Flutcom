/**
 * flutcom/runtime/security.js — Primitivas de seguridad OWASP para Flutcom
 *
 * Responsabilidades:
 *   · Escape HTML con mapa estático (mitiga XSS en props de componentes)
 *   · Validación de rutas locales seguras (bloquea path traversal y URLs externas)
 *   · Validación de nombres de plugins nativos
 *   · Parser/ejecutor seguro para fc-click en strictMode (sin eval ni new Function)
 *   · Ejecución controlada de scripts en vistas inyectadas
 */

export const HTML_ESCAPE_MAP = Object.freeze({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
});

export const HTML_ESCAPE_RE = /[&<>"']/g;

const PLUGIN_NAME_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;

/**
 * Escapa entidades HTML peligrosas para mitigar inyecciones XSS.
 * @param {*} val
 * @returns {string}
 */
export function escapeHtml(val) {
  if (val === null || val === undefined) return '';
  return String(val).replace(HTML_ESCAPE_RE, m => HTML_ESCAPE_MAP[m]);
}

/**
 * Valida que una ruta sea local (same-origin), sin esquemas peligrosos
 * ni path traversal (`..`).
 * @param {string} url
 * @returns {boolean}
 */
export function isSafeLocalPath(url) {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;

  // Rechazar caracteres de control, backslashes y URLs protocol-relative
  if (/[\x00-\x1f\x7f\\]/.test(trimmed)) return false;
  if (trimmed.startsWith('//')) return false;
  if (SCHEME_RE.test(trimmed)) return false;

  // Rechazar path traversal tanto literal como URL-encoded
  let decoded = trimmed;
  try {
    decoded = decodeURIComponent(trimmed);
  } catch {
    return false;
  }

  const cleanPath = decoded.split(/[?#]/)[0];
  if (/[\x00-\x1f\x7f\\]/.test(cleanPath)) return false;
  if (cleanPath.split('/').some(segment => segment === '..')) return false;

  return true;
}

/**
 * Valida que el nombre de un plugin nativo cumpla con el identificador seguro.
 * @param {string} name
 * @returns {boolean}
 */
export function isValidPluginName(name) {
  return typeof name === 'string' && PLUGIN_NAME_RE.test(name);
}

/**
 * Parser y ejecutor seguro para fc-click en strictMode.
 * Acepta únicamente `Flut.<metodo>(arg1, arg2, ...)` con argumentos literales
 * (strings con ' o ", números, booleanos, null, undefined). No usa eval/Function.
 * @param {string} action
 * @returns {boolean}
 */
export function execStrictFlutCall(action) {
  const match = /^\s*Flut\.([a-zA-Z_$][a-zA-Z0-9_$]*)\(([\s\S]*)\)\s*;?\s*$/.exec(action);
  if (!match) return false;

  const methodName = match[1];
  const rawArgs = match[2].trim();
  const args = [];

  if (rawArgs.length > 0) {
    let i = 0;
    const len = rawArgs.length;
    while (i < len) {
      while (i < len && /\s/.test(rawArgs[i])) i++;
      if (i >= len) break;

      const ch = rawArgs[i];
      if (ch === "'" || ch === '"') {
        const quote = ch;
        i++;
        let str = '';
        let closed = false;
        while (i < len) {
          const c = rawArgs[i];
          if (c === '\\') {
            i++;
            if (i >= len) return false;
            const esc = rawArgs[i];
            if (esc === 'n') str += '\n';
            else if (esc === 't') str += '\t';
            else if (esc === 'r') str += '\r';
            else str += esc;
          } else if (c === quote) {
            closed = true;
            i++;
            break;
          } else {
            str += c;
          }
          i++;
        }
        if (!closed) return false;
        args.push(str);
      } else {
        const start = i;
        while (i < len && rawArgs[i] !== ',' && !/\s/.test(rawArgs[i])) i++;
        const token = rawArgs.slice(start, i);
        if (token === 'true') args.push(true);
        else if (token === 'false') args.push(false);
        else if (token === 'null') args.push(null);
        else if (token === 'undefined') args.push(undefined);
        else if (/^-?(?:\d+\.?\d*|\.\d+)$/.test(token)) args.push(Number(token));
        else return false;
      }

      while (i < len && /\s/.test(rawArgs[i])) i++;
      if (i < len) {
        if (rawArgs[i] !== ',') return false;
        i++;
        while (i < len && /\s/.test(rawArgs[i])) i++;
        if (i >= len) return false;
      }
    }
  }

  const flut = window.Flut;
  if (!flut || !Object.prototype.hasOwnProperty.call(flut, methodName) || typeof flut[methodName] !== 'function') {
    return false;
  }

  try {
    flut[methodName](...args);
    return true;
  } catch (err) {
    console.warn('[Flutcom] Error ejecutando fc-click (strictMode):', action, err);
    return true;
  }
}

/**
 * Re-ejecuta los <script> inyectados vía innerHTML.
 * En `strictMode: true`, bloquea scripts inline y solo permite `<script src>`
 * que apunten a rutas locales seguras (compatible con CSP `script-src 'self'`).
 * @param {Element} element
 * @param {{ strictMode?: boolean }} [options]
 */
export function executeScripts(element, { strictMode = false } = {}) {
  const scripts = element.querySelectorAll('script');
  scripts.forEach(oldScript => {
    const type = (oldScript.getAttribute('type') || '').trim().toLowerCase();
    // Datos estructurados JSON-LD no son JS ejecutable
    if (type === 'application/ld+json') return;

    if (strictMode) {
      const src = oldScript.getAttribute('src');
      if (!src) {
        console.warn('[Flutcom] <script> inline bloqueado por strictMode.');
        return;
      }
      if (!isSafeLocalPath(src)) {
        console.warn(`[Flutcom] <script src="${src}"> bloqueado por strictMode (ruta no local o insegura).`);
        return;
      }
    }

    const newScript = document.createElement('script');
    Array.from(oldScript.attributes).forEach(attr => {
      newScript.setAttribute(attr.name, attr.value);
    });
    newScript.textContent = oldScript.textContent;
    oldScript.parentNode.replaceChild(newScript, oldScript);
  });
}

