/**
 * flutcom/runtime/directives.js — Directivas Reactivas Declarativas (Zero-JS)
 *
 *   fc-bind="clave"   → Proyección reactiva one-way (O(1) por clave)
 *   fc-model="clave"  → Two-way binding para inputs, textarea, select y checkbox
 *   fc-show="clave"   → Visibilidad condicional (soporta prefijo ! para negar)
 *   fc-go="ruta"      → Navegación declarativa + prefetch automático al hover
 *   fc-toggle="id"    → Alterna la visibilidad de un elemento por ID
 *   fc-click="action" → Acción al clic (parser seguro sin eval en strictMode)
 */

import { execStrictFlutCall } from './security.js';

/**
 * Procesa y enlaza todas las directivas reactivas dentro de `rootEl`.
 * @param {Element} rootEl
 * @param {any} app
 */
export function bindDirectives(rootEl, app) {
  if (!rootEl) return;

  const getAttr = (el, name) => el.getAttribute(`fc-${name}`) || el.getAttribute(`flut-${name}`);
  const subscribeToKey = (key, cb) => {
    if (typeof app.store.subscribeKey === 'function') {
      return app.store.subscribeKey(key, cb);
    }
    return app.store.subscribe((changedKey, newVal) => {
      if (changedKey === key) cb(newVal);
    });
  };

  // ─── 1. fc-bind: One-way binding al DOM ─────────────────────────────────
  rootEl.querySelectorAll('[fc-bind], [flut-bind]').forEach(el => {
    const key = getAttr(el, 'bind');
    if (!key) return;

    const initial = app.store.get(key);
    if (initial !== undefined && initial !== null) {
      el.textContent = initial;
    }

    const unsub = subscribeToKey(key, (newVal) => {
      if (!document.contains(el)) { unsub(); return; }
      el.textContent = (newVal !== undefined && newVal !== null) ? newVal : '';
    });
    app._viewCleanups.push(unsub);
  });

  // ─── 2. fc-model: Two-way binding para formularios ──────────────────────
  rootEl.querySelectorAll('[fc-model], [flut-model]').forEach(el => {
    const key = getAttr(el, 'model');
    if (!key) return;

    const isCheckbox = el.type === 'checkbox';
    const isRadio = el.type === 'radio';

    const initialVal = app.store.get(key);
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
        app.store.set(key, el.checked);
      } else if (isRadio) {
        if (el.checked) app.store.set(key, el.value);
      } else {
        app.store.set(key, el.value);
      }
    };

    el.addEventListener(isCheckbox || isRadio || el.tagName === 'SELECT' ? 'change' : 'input', onInput);

    const unsub = subscribeToKey(key, (newVal) => {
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

  // ─── 3. fc-show: Visibilidad condicional ─────────────────────────────────
  rootEl.querySelectorAll('[fc-show], [flut-show]').forEach(el => {
    const expr = (getAttr(el, 'show') || '').trim();
    if (!expr) return;

    const isNegated = expr.startsWith('!');
    const key = isNegated ? expr.slice(1).trim() : expr;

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

    update(app.store.get(key));
    const unsub = subscribeToKey(key, (newVal) => {
      if (!document.contains(el)) { unsub(); return; }
      update(newVal);
    });
    app._viewCleanups.push(unsub);
  });

  // ─── 4. fc-go: Navegación declarativa + prefetch ────────────────────────
  rootEl.querySelectorAll('[fc-go], [flut-go]').forEach(el => {
    const route = getAttr(el, 'go');
    if (!route) return;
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

  // ─── 5. fc-toggle: Alternar visibilidad de elemento por ID ──────────────
  rootEl.querySelectorAll('[fc-toggle], [flut-toggle]').forEach(el => {
    const targetId = getAttr(el, 'toggle');
    if (!targetId) return;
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

  // ─── 6. fc-click: Acción declarativa al hacer clic ──────────────────────
  rootEl.querySelectorAll('[fc-click], [flut-click]').forEach(el => {
    const action = getAttr(el, 'click');
    if (!action) return;
    el.style.cursor = 'pointer';
    el.addEventListener('click', e => {
      if (app._cfg?.strictMode) {
        if (!execStrictFlutCall(action)) {
          console.warn(
            `[Flutcom] fc-click bloqueado por strictMode. ` +
            `Solo se permiten llamadas Flut.metodo(literales). Acción: "${action}"`
          );
        }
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

