/**
 * flutcom/runtime/directives.js — Directivas Reactivas Declarativas v1.8 (Zero-JS)
 *
 *   fc-bind="clave | obj.prop"          → Proyección reactiva one-way (O(1) por clave raíz)
 *   fc-model="clave | obj.prop"         → Two-way binding para inputs, textarea, select, checkbox y radio
 *   fc-show="[!]clave | [!]obj.prop"    → Visibilidad condicional
 *   fc-class="[!]clave:cls1 cls2; ..."  → Clases CSS dinámicas reactivas
 *   fc-attr-<attr>="clave | obj.prop"   → Atributos dinámicos seguros (ej. fc-attr-disabled="cargando")
 *   fc-for="item in lista"              → Renderizado reactivo de listas con escape XSS
 *   fc-go="ruta"                        → Navegación declarativa + prefetch automático al hover
 *   fc-toggle="id"                      → Alterna la visibilidad de un elemento por ID
 *   fc-click="action"                   → Acción al clic (parser seguro sin eval en strictMode)
 */

import { escapeHtml, execStrictFlutCall } from './security.js';

const FORBIDDEN_PROPS = new Set(['__proto__', 'constructor', 'prototype']);
const BOOLEAN_HTML_ATTRS = new Set(['disabled', 'checked', 'readonly', 'required', 'hidden', 'selected', 'open']);
const ARIA_BOOLEAN_ATTRS = new Set(['aria-expanded', 'aria-hidden', 'aria-pressed', 'aria-selected', 'aria-disabled']);
const URL_ATTRS = new Set(['href', 'src', 'action', 'formaction', 'xlink:href']);

/**
 * Parsea una ruta de estado como `"usuario.perfil.nombre"` bloqueando Prototype Pollution.
 * @param {string} rawPath
 * @returns {{ rootKey: string, segments: string[] } | null}
 */
function parseKeyPath(rawPath) {
  const clean = (rawPath || '').trim();
  if (!clean) return null;
  const parts = clean.split('.').map(p => p.trim()).filter(Boolean);
  if (!parts.length || parts.some(p => FORBIDDEN_PROPS.has(p))) return null;
  return {
    rootKey: parts[0],
    segments: parts.slice(1),
  };
}

function readNestedObject(obj, segments) {
  let curr = obj;
  for (const seg of segments) {
    if (curr === null || curr === undefined || typeof curr !== 'object') return undefined;
    if (!Object.prototype.hasOwnProperty.call(curr, seg)) return undefined;
    curr = curr[seg];
  }
  return curr;
}

function readStorePath(store, parsed) {
  if (!parsed) return undefined;
  const rootVal = store.get(parsed.rootKey);
  if (!parsed.segments.length) return rootVal;
  return readNestedObject(rootVal, parsed.segments);
}

function writeStorePath(store, parsed, nextVal) {
  if (!parsed) return;
  if (!parsed.segments.length) {
    store.set(parsed.rootKey, nextVal);
    return;
  }

  const prevRoot = store.get(parsed.rootKey);
  const rootClone = (prevRoot && typeof prevRoot === 'object' && !Array.isArray(prevRoot))
    ? { ...prevRoot }
    : {};

  let cursor = rootClone;
  for (let i = 0; i < parsed.segments.length - 1; i++) {
    const seg = parsed.segments[i];
    const existing = cursor[seg];
    cursor[seg] = (existing && typeof existing === 'object' && !Array.isArray(existing))
      ? { ...existing }
      : {};
    cursor = cursor[seg];
  }
  cursor[parsed.segments[parsed.segments.length - 1]] = nextVal;
  store.set(parsed.rootKey, rootClone);
}

function isUnsafeUrlValue(val) {
  const s = String(val ?? '').trim().replace(/[\x00-\x20]+/g, '').toLowerCase();
  return s.startsWith('javascript:') || s.startsWith('vbscript:') || s.startsWith('data:text/html');
}

/**
 * Procesa y enlaza todas las directivas reactivas dentro de `rootEl`.
 * @param {Element} rootEl
 * @param {any} app
 */
export function bindDirectives(rootEl, app) {
  if (!rootEl) return;

  const getAttr = (el, name) => el.getAttribute(`fc-${name}`) || el.getAttribute(`flut-${name}`);

  const subscribeToParsed = (parsed, cb) => {
    if (!parsed) return () => {};
    const notify = () => cb(readStorePath(app.store, parsed));
    if (typeof app.store.subscribeKey === 'function') {
      return app.store.subscribeKey(parsed.rootKey, notify);
    }
    return app.store.subscribe((changedKey) => {
      if (changedKey === parsed.rootKey) notify();
    });
  };

  // ─── 0. fc-for: Listas reactivas (se procesa primero para aislar su template) ─
  rootEl.querySelectorAll('[fc-for], [flut-for]').forEach(el => {
    if (el.hasAttribute('data-fc-for-bound')) return;
    const expr = (getAttr(el, 'for') || '').trim();
    // Soporta: "item in lista" o "(item, i) in usuario.tareas"
    const match = /^(?:\(\s*([a-zA-Z_$][a-zA-Z0-9_$]*)\s*,\s*([a-zA-Z_$][a-zA-Z0-9_$]*)\s*\)|([a-zA-Z_$][a-zA-Z0-9_$]*))\s+in\s+([a-zA-Z0-9_$.]+)$/.exec(expr);
    if (!match) return;

    const itemVar = match[1] || match[3];
    const indexVar = match[2] || '$index';
    const parsedList = parseKeyPath(match[4]);
    if (!parsedList) return;

    const itemTemplate = el.innerHTML;
    el.setAttribute('data-fc-for-bound', 'true');

    const renderList = (listVal) => {
      if (!Array.isArray(listVal) || listVal.length === 0) {
        el.innerHTML = '';
        return;
      }

      const chunks = listVal.map((entry, idx) =>
        itemTemplate.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_, rawToken) => {
          const token = rawToken.trim();
          if (token === '$index' || token === indexVar) return String(idx);
          if (token === '$number') return String(idx + 1);
          if (token === itemVar) return escapeHtml(entry);
          if (token.startsWith(itemVar + '.')) {
            const subSegments = token.slice(itemVar.length + 1).split('.').map(s => s.trim()).filter(Boolean);
            if (subSegments.some(s => FORBIDDEN_PROPS.has(s))) return '';
            return escapeHtml(readNestedObject(entry, subSegments));
          }
          return '';
        })
      );

      el.innerHTML = chunks.join('');
      bindDirectives(el, app);
    };

    renderList(readStorePath(app.store, parsedList));
    const unsub = subscribeToParsed(parsedList, (newList) => {
      if (!document.contains(el)) { unsub(); return; }
      renderList(newList);
    });
    app._viewCleanups.push(unsub);
  });

  // ─── 1. fc-bind: One-way binding al DOM (soporta dot-notation) ───────────
  rootEl.querySelectorAll('[fc-bind], [flut-bind]').forEach(el => {
    if (el.hasAttribute('data-fc-bind-bound')) return;
    const parsed = parseKeyPath(getAttr(el, 'bind'));
    if (!parsed) return;
    el.setAttribute('data-fc-bind-bound', 'true');

    const initial = readStorePath(app.store, parsed);
    if (initial !== undefined && initial !== null) {
      el.textContent = initial;
    }

    const unsub = subscribeToParsed(parsed, (newVal) => {
      if (!document.contains(el)) { unsub(); return; }
      el.textContent = (newVal !== undefined && newVal !== null) ? newVal : '';
    });
    app._viewCleanups.push(unsub);
  });

  // ─── 2. fc-model: Two-way binding para formularios (soporta dot-notation) ─
  rootEl.querySelectorAll('[fc-model], [flut-model]').forEach(el => {
    if (el.hasAttribute('data-fc-model-bound')) return;
    const parsed = parseKeyPath(getAttr(el, 'model'));
    if (!parsed) return;
    el.setAttribute('data-fc-model-bound', 'true');

    const isCheckbox = el.type === 'checkbox';
    const isRadio = el.type === 'radio';

    const initialVal = readStorePath(app.store, parsed);
    if (initialVal !== undefined) {
      if (isCheckbox) {
        el.checked = Boolean(initialVal);
      } else if (isRadio) {
        el.checked = (String(initialVal) === String(el.value));
      } else {
        el.value = initialVal ?? '';
      }
    }

    const onInput = () => {
      if (isCheckbox) {
        writeStorePath(app.store, parsed, el.checked);
      } else if (isRadio) {
        if (el.checked) writeStorePath(app.store, parsed, el.value);
      } else {
        writeStorePath(app.store, parsed, el.value);
      }
    };

    el.addEventListener(isCheckbox || isRadio || el.tagName === 'SELECT' ? 'change' : 'input', onInput);

    const unsub = subscribeToParsed(parsed, (newVal) => {
      if (!document.contains(el)) { unsub(); return; }
      if (isCheckbox) {
        el.checked = Boolean(newVal);
      } else if (isRadio) {
        el.checked = (String(newVal) === String(el.value));
      } else if (el.value !== String(newVal ?? '')) {
        el.value = newVal ?? '';
      }
    });
    app._viewCleanups.push(unsub);
  });

  // ─── 3. fc-show: Visibilidad condicional (soporta ! y dot-notation) ──────
  rootEl.querySelectorAll('[fc-show], [flut-show]').forEach(el => {
    if (el.hasAttribute('data-fc-show-bound')) return;
    const expr = (getAttr(el, 'show') || '').trim();
    if (!expr) return;

    const isNegated = expr.startsWith('!');
    const parsed = parseKeyPath(isNegated ? expr.slice(1) : expr);
    if (!parsed) return;
    el.setAttribute('data-fc-show-bound', 'true');

    const update = (val) => {
      let visible = Boolean(val);
      if (isNegated) visible = !visible;

      if (visible) {
        el.hidden = false;
        if (el.style.display === 'none') el.style.display = '';
      } else {
        el.hidden = true;
        el.style.display = 'none';
      }
    };

    update(readStorePath(app.store, parsed));
    const unsub = subscribeToParsed(parsed, (newVal) => {
      if (!document.contains(el)) { unsub(); return; }
      update(newVal);
    });
    app._viewCleanups.push(unsub);
  });

  // ─── 4. fc-class: Clases CSS condicionales reactivas ─────────────────────
  rootEl.querySelectorAll('[fc-class], [flut-class]').forEach(el => {
    if (el.hasAttribute('data-fc-class-bound')) return;
    const rawRules = (getAttr(el, 'class') || '').trim();
    if (!rawRules) return;

    const rules = rawRules
      .split(';')
      .map(part => part.trim())
      .filter(Boolean)
      .map(part => {
        const colonIdx = part.indexOf(':');
        if (colonIdx === -1) return null;
        const rawCond = part.slice(0, colonIdx).trim();
        const classes = part.slice(colonIdx + 1).trim().split(/\s+/).filter(Boolean);
        if (!rawCond || !classes.length) return null;
        const negated = rawCond.startsWith('!');
        const parsed = parseKeyPath(negated ? rawCond.slice(1) : rawCond);
        if (!parsed) return null;
        return { negated, parsed, classes };
      })
      .filter(Boolean);

    if (!rules.length) return;
    el.setAttribute('data-fc-class-bound', 'true');

    const applyClasses = () => {
      for (const rule of rules) {
        const val = readStorePath(app.store, rule.parsed);
        const active = rule.negated ? !Boolean(val) : Boolean(val);
        for (const cls of rule.classes) {
          el.classList.toggle(cls, active);
        }
      }
    };

    applyClasses();

    const uniqueRoots = new Map();
    for (const rule of rules) {
      uniqueRoots.set(rule.parsed.rootKey, rule.parsed);
    }
    for (const parsed of uniqueRoots.values()) {
      const unsub = subscribeToParsed({ rootKey: parsed.rootKey, segments: [] }, () => {
        if (!document.contains(el)) { unsub(); return; }
        applyClasses();
      });
      app._viewCleanups.push(unsub);
    }
  });

  // ─── 5. fc-attr-*: Atributos HTML dinámicos seguros ──────────────────────
  const allCandidates = [rootEl, ...rootEl.querySelectorAll('*')];
  allCandidates.forEach(el => {
    if (!el.attributes) return;
    const attrBindings = [];
    for (const { name, value } of Array.from(el.attributes)) {
      const lower = name.toLowerCase();
      let targetAttr = '';
      if (lower.startsWith('fc-attr-')) targetAttr = lower.slice(8);
      else if (lower.startsWith('flut-attr-')) targetAttr = lower.slice(10);
      if (!targetAttr) continue;

      // Seguridad OWASP: bloquear event handlers inline (on*) y srcdoc
      if (targetAttr.startsWith('on') || targetAttr === 'srcdoc') {
        console.warn(`[Flutcom] Atributo peligroso bloqueado en ${name}`);
        continue;
      }

      const boundMarker = `data-fc-attr-bound-${targetAttr}`;
      if (el.hasAttribute(boundMarker)) continue;

      const rawExpr = value.trim();
      const negated = rawExpr.startsWith('!');
      const parsed = parseKeyPath(negated ? rawExpr.slice(1) : rawExpr);
      if (!parsed) continue;

      el.setAttribute(boundMarker, 'true');
      attrBindings.push({ targetAttr, negated, parsed });
    }

    for (const { targetAttr, negated, parsed } of attrBindings) {
      const applyAttr = (rawVal) => {
        const val = negated ? !Boolean(rawVal) : rawVal;

        if (URL_ATTRS.has(targetAttr) && isUnsafeUrlValue(val)) {
          console.warn(`[Flutcom] URL insegura bloqueada en fc-attr-${targetAttr}`);
          el.removeAttribute(targetAttr);
          return;
        }

        if (BOOLEAN_HTML_ATTRS.has(targetAttr)) {
          const active = Boolean(val);
          if (active) el.setAttribute(targetAttr, '');
          else el.removeAttribute(targetAttr);
          if (targetAttr in el) {
            try { el[targetAttr] = active; } catch { /* noop */ }
          }
          return;
        }

        if (ARIA_BOOLEAN_ATTRS.has(targetAttr)) {
          el.setAttribute(targetAttr, Boolean(val) ? 'true' : 'false');
          return;
        }

        if (val === null || val === undefined || val === false) {
          el.removeAttribute(targetAttr);
        } else {
          el.setAttribute(targetAttr, String(val));
        }
      };

      applyAttr(readStorePath(app.store, parsed));
      const unsub = subscribeToParsed(parsed, (newVal) => {
        if (!document.contains(el)) { unsub(); return; }
        applyAttr(newVal);
      });
      app._viewCleanups.push(unsub);
    }
  });

  // ─── 6. fc-go: Navegación declarativa + prefetch ────────────────────────
  rootEl.querySelectorAll('[fc-go], [flut-go]').forEach(el => {
    if (el.hasAttribute('data-fc-go-bound')) return;
    const route = getAttr(el, 'go');
    if (!route) return;
    el.setAttribute('data-fc-go-bound', 'true');
    el.style.cursor = 'pointer';
    el.addEventListener('click', e => {
      e.preventDefault();
      if (typeof app.navigate === 'function') {
        app.navigate(route);
      } else {
        window.location.hash = route;
      }
    });
    if (typeof app.prefetch === 'function') {
      const triggerPrefetch = () => app.prefetch(route);
      el.addEventListener('mouseenter', triggerPrefetch, { once: true });
      el.addEventListener('focusin', triggerPrefetch, { once: true });
    }
  });

  // ─── 7. fc-toggle: Alternar visibilidad de elemento por ID ──────────────
  rootEl.querySelectorAll('[fc-toggle], [flut-toggle]').forEach(el => {
    if (el.hasAttribute('data-fc-toggle-bound')) return;
    const targetId = getAttr(el, 'toggle');
    if (!targetId) return;
    el.setAttribute('data-fc-toggle-bound', 'true');
    el.style.cursor = 'pointer';
    el.addEventListener('click', e => {
      e.preventDefault();
      const target = document.getElementById(targetId);
      if (target) {
        const isHidden = target.hidden || window.getComputedStyle(target).display === 'none';
        target.hidden = !isHidden;
        target.style.display = isHidden ? '' : 'none';
      }
    });
  });

  // ─── 8. fc-click: Acción declarativa al hacer clic ──────────────────────
  rootEl.querySelectorAll('[fc-click], [flut-click]').forEach(el => {
    if (el.hasAttribute('data-fc-click-bound')) return;
    const action = getAttr(el, 'click');
    if (!action) return;
    el.setAttribute('data-fc-click-bound', 'true');
    el.style.cursor = 'pointer';
    el.addEventListener('click', e => {
      // Ejecutar primero sin eval/Function para ser 100% compatible con CSP sin 'unsafe-eval'
      if (execStrictFlutCall(action)) return;
      if (app._cfg?.strictMode) {
        console.warn(
          `[Flutcom] fc-click bloqueado por strictMode. ` +
          `Solo se permiten llamadas Flut.metodo(literales). Acción: "${action}"`
        );
        return;
      }
      try {
        new Function('e', 'Flut', 'app', action)(e, window.Flut, app);
      } catch (err) {
        console.warn('[Flutcom] Error evaluando fc-click:', action, err);
      }
    });
  });
}
