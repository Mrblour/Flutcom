/**
 * run/dev-island.js — Dev Island flotante (solo modo `npm run dev`)
 *
 * Vive exclusivamente en `run/` y nunca se copia a `dist/` en `npm run build`.
 * Se renderiza dentro de Shadow DOM para no interferir con los estilos del proyecto.
 */

const DEV_ISLAND_ENDPOINT = '/__flutcom_dev_island.js';

function getDevIslandScript() {
  return `/* Flutcom Dev Island (dev-only) */
(function () {
  if (typeof window === 'undefined' || window.__fcDevIslandLoaded) return;
  window.__fcDevIslandLoaded = true;

  const issues = [];
  let activeTab = 'errors';
  let isOpen = false;

  const safeString = (val) => {
    if (val === undefined) return 'undefined';
    if (val === null) return 'null';
    if (typeof val === 'string') return val;
    try { return JSON.stringify(val, null, 2); } catch { return String(val); }
  };

  const escapeText = (str) => String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  const pushIssue = (level, source, message, detail = '') => {
    const time = new Date().toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
    issues.unshift({ level, source, message: String(message), detail: String(detail || ''), time });
    if (issues.length > 40) issues.pop();
    render();
  };

  // 1. Capturar errores globales de JS y recursos
  window.addEventListener('error', (event) => {
    if (event.target && event.target !== window) {
      const tag = event.target.tagName ? event.target.tagName.toLowerCase() : 'recurso';
      const src = event.target.src || event.target.href || '';
      if (src) pushIssue('error', 'Recurso', 'No se pudo cargar <' + tag + '>', src);
      return;
    }
    const loc = event.filename ? (event.filename.split('/').pop() + ':' + (event.lineno || 0)) : 'runtime';
    pushIssue('error', 'JS Error', event.message || 'Error de ejecución', loc);
  }, true);

  // 2. Capturar promesas rechazadas sin catch
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason && event.reason.message ? event.reason.message : safeString(event.reason);
    pushIssue('error', 'Promise', reason);
  });

  // 3. Interceptar fetch() para detectar vistas o componentes 404
  if (typeof window.fetch === 'function') {
    const origFetch = window.fetch.bind(window);
    window.fetch = async function (...args) {
      const url = typeof args[0] === 'string' ? args[0] : (args[0] && args[0].url) || 'fetch';
      try {
        const res = await origFetch(...args);
        if (!res.ok) {
          pushIssue('error', 'HTTP ' + res.status, 'Fallo al cargar recurso', url);
        }
        return res;
      } catch (err) {
        pushIssue('error', 'Network', err && err.message ? err.message : 'Error de red', url);
        throw err;
      }
    };
  }

  // 4. Capturar console.error y warnings del motor [Flutcom]
  const origError = console.error.bind(console);
  console.error = (...args) => {
    pushIssue('error', 'console.error', args.map(safeString).join(' '));
    origError(...args);
  };

  const origWarn = console.warn.bind(console);
  console.warn = (...args) => {
    const text = args.map(safeString).join(' ');
    if (text.includes('[Flutcom]') || text.includes('[flutcomModals]')) {
      pushIssue('warn', 'Flutcom', text.replace('[Flutcom] ', ''));
    }
    origWarn(...args);
  };

  // 5. Construir UI aislada en Shadow DOM
  const host = document.createElement('div');
  host.id = 'flutcom-dev-island';
  host.style.cssText = 'position:fixed;bottom:14px;left:14px;z-index:2147483647;font-family:ui-sans-serif,system-ui,-apple-system,sans-serif;';
  const shadow = host.attachShadow({ mode: 'open' });

  shadow.innerHTML = \`
    <style>
      * { box-sizing: border-box; }
      .pill {
        display: inline-flex; align-items: center; gap: 8px;
        background: #111113; color: #f4f4f5; border: 1px solid rgba(255,255,255,0.14);
        border-radius: 9999px; padding: 6px 12px; font-size: 12px; font-weight: 600;
        box-shadow: 0 10px 25px rgba(0,0,0,0.28); cursor: pointer; user-select: none;
        transition: transform 0.15s ease, border-color 0.15s ease;
      }
      .pill:hover { transform: translateY(-1px); border-color: rgba(255,255,255,0.3); }
      .logo-wrap { width: 20px; height: 20px; border-radius: 9999px; background: #fff; display: inline-flex; align-items: center; justify-content: center; padding: 3px; flex-shrink: 0; }
      .logo-wrap img { width: 100%; height: 100%; object-fit: contain; display: block; }
      .dot { width: 8px; height: 8px; border-radius: 9999px; background: #22c55e; flex-shrink: 0; }
      .dot.has-err { background: #ef4444; box-shadow: 0 0 0 3px rgba(239,68,68,0.25); }
      .dot.has-warn { background: #f59e0b; }
      .route { color: #a1a1aa; font-family: ui-monospace, monospace; font-size: 11px; }
      .badge-err { background: #ef4444; color: #fff; border-radius: 9999px; padding: 1px 6px; font-size: 10px; font-weight: 700; }
      .panel {
        position: absolute; bottom: 42px; left: 0; width: min(380px, calc(100vw - 28px));
        max-height: 360px; display: flex; flex-direction: column;
        background: #111113; color: #f4f4f5; border: 1px solid rgba(255,255,255,0.14);
        border-radius: 16px; box-shadow: 0 20px 45px rgba(0,0,0,0.45); overflow: hidden;
      }
      .panel[hidden] { display: none; }
      .head {
        display: flex; align-items: center; justify-content: space-between;
        padding: 10px 12px; border-bottom: 1px solid rgba(255,255,255,0.1); font-size: 12px;
      }
      .tabs { display: flex; gap: 4px; }
      .tab {
        background: transparent; color: #a1a1aa; border: 0; border-radius: 8px;
        padding: 4px 8px; font-size: 11px; font-weight: 600; cursor: pointer;
      }
      .tab.active { background: rgba(255,255,255,0.12); color: #fff; }
      .btn-sm {
        background: rgba(255,255,255,0.08); color: #e4e4e7; border: 0; border-radius: 6px;
        padding: 3px 8px; font-size: 11px; cursor: pointer;
      }
      .btn-sm:hover { background: rgba(255,255,255,0.18); }
      .body { padding: 10px 12px; overflow-y: auto; font-size: 11px; line-height: 1.45; }
      .empty { color: #71717a; text-align: center; padding: 18px 8px; }
      .item { padding: 8px; border-radius: 10px; background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.07); margin-bottom: 6px; }
      .item.error { border-color: rgba(239,68,68,0.35); background: rgba(239,68,68,0.08); }
      .item.warn { border-color: rgba(245,158,11,0.35); background: rgba(245,158,11,0.08); }
      .meta { display: flex; justify-content: space-between; color: #a1a1aa; font-size: 10px; margin-bottom: 2px; font-family: ui-monospace, monospace; }
      .msg { color: #fafafa; word-break: break-word; font-weight: 500; }
      .det { color: #a1a1aa; font-family: ui-monospace, monospace; font-size: 10px; margin-top: 3px; word-break: break-all; }
      pre { margin: 0; white-space: pre-wrap; word-break: break-word; font-family: ui-monospace, monospace; font-size: 11px; color: #d4d4d8; }
    </style>
    <div class="panel" hidden>
      <div class="head">
        <div class="tabs">
          <button class="tab active" data-tab="errors">Errores</button>
          <button class="tab" data-tab="store">Store</button>
          <button class="tab" data-tab="info">Ruta</button>
        </div>
        <div style="display:flex;gap:6px;">
          <button class="btn-sm" data-action="clear">Limpiar</button>
          <button class="btn-sm" data-action="reload">Recargar</button>
        </div>
      </div>
      <div class="body"></div>
    </div>
    <button class="pill" type="button" title="Flutcom Dev Island">
      <span class="logo-wrap"><img class="logo-img" alt="Flutcom" /></span>
      <span class="dot"></span>
      <span class="route">/</span>
      <span class="badge-err" hidden>0</span>
    </button>
  \`;

  const panel = shadow.querySelector('.panel');
  const body = shadow.querySelector('.body');
  const pill = shadow.querySelector('.pill');
  const logoImg = shadow.querySelector('.logo-img');
  const dot = shadow.querySelector('.dot');
  const routeEl = shadow.querySelector('.route');
  const badgeEl = shadow.querySelector('.badge-err');

  const getBasePath = () => {
    const scripts = document.querySelectorAll('script[src]');
    for (const s of scripts) {
      const raw = s.getAttribute('src') || '';
      if (raw.includes('flutcom/main.js')) {
        try {
          const u = new URL(s.src || raw, window.location.href);
          const idx = u.pathname.lastIndexOf('flutcom/main.js');
          if (idx !== -1) return u.pathname.slice(0, idx);
        } catch {}
      }
    }
    return '/';
  };
  logoImg.src = getBasePath() + 'assets/img/flutcom.svg';

  function getActiveRoute() {
    const app = window.flutcomApp;
    if (app && typeof app._currentHash === 'string' && app._currentHash) {
      return '/' + app._currentHash;
    }
    if (app && app._currentRoute && typeof app._currentRoute === 'object') {
      return String(app._currentRoute.hash || app._currentRoute.title || '/');
    }
    if (app && typeof app._currentRoute === 'string') {
      return app._currentRoute;
    }
    const h = (window.location.hash || '').replace(/^#/, '');
    if (h) return '/' + h;
    return window.location.pathname || '/';
  }

  function render() {
    const errCount = issues.filter(i => i.level === 'error').length;
    const warnCount = issues.length - errCount;
    dot.className = 'dot' + (errCount > 0 ? ' has-err' : (warnCount > 0 ? ' has-warn' : ''));
    routeEl.textContent = getActiveRoute();

    if (issues.length > 0) {
      badgeEl.hidden = false;
      badgeEl.textContent = String(issues.length);
    } else {
      badgeEl.hidden = true;
    }

    shadow.querySelectorAll('.tab').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.tab === activeTab);
    });

    panel.hidden = !isOpen;
    if (!isOpen) return;

    if (activeTab === 'errors') {
      if (!issues.length) {
        body.innerHTML = '<div class="empty">Sin errores ni advertencias en esta sesión.</div>';
        return;
      }
      body.innerHTML = issues.map(it =>
        '<div class="item ' + it.level + '">' +
          '<div class="meta"><span>' + escapeText(it.source) + '</span><span>' + escapeText(it.time) + '</span></div>' +
          '<div class="msg">' + escapeText(it.message) + '</div>' +
          (it.detail ? '<div class="det">' + escapeText(it.detail) + '</div>' : '') +
        '</div>'
      ).join('');
    } else if (activeTab === 'store') {
      const app = window.flutcomApp;
      const state = app && app.store && app.store._state ? app.store._state : {};
      const keys = Object.keys(state);
      body.innerHTML = keys.length
        ? '<pre>' + escapeText(safeString(state)) + '</pre>'
        : '<div class="empty">El store está vacío.</div>';
    } else {
      const app = window.flutcomApp;
      const info = {
        rutaActiva: getActiveRoute(),
        modo: app && app._routing ? app._routing : 'desconocido',
        strictMode: Boolean(app && app._cfg && app._cfg.strictMode),
        plugins: app && app._loadedPlugins ? Array.from(app._loadedPlugins) : [],
      };
      body.innerHTML = '<pre>' + escapeText(safeString(info)) + '</pre>';
    }
  }

  pill.addEventListener('click', () => { isOpen = !isOpen; render(); });
  shadow.querySelectorAll('.tab').forEach(btn => {
    btn.addEventListener('click', () => { activeTab = btn.dataset.tab; render(); });
  });
  shadow.querySelector('[data-action="clear"]').addEventListener('click', () => {
    issues.length = 0; render();
  });
  shadow.querySelector('[data-action="reload"]').addEventListener('click', () => {
    window.location.reload();
  });

  window.addEventListener('hashchange', render);
  window.addEventListener('popstate', render);
  document.addEventListener('fc-navigate', render);

  const attach = () => {
    if (document.body && !document.getElementById('flutcom-dev-island')) {
      document.body.appendChild(host);
      render();
    }
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', attach);
  } else {
    attach();
  }
})();
`;
}

module.exports = { DEV_ISLAND_ENDPOINT, getDevIslandScript };

