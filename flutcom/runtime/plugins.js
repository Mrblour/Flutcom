/**
 * flutcom/runtime/plugins.js — Cargador paralelo de Plugins Nativos Flutcom
 *
 * Cada plugin nativo requiere:
 *   · plugins/<nombre>/<nombre>.flutcom.json (o .fc.json)
 *   · plugins/<nombre>/<nombre>.flutcom.js   (o .fc.js)
 */

import { isValidPluginName } from './security.js';

const JS_EXTS = ['.flutcom.js', '.fc.js'];
const JSON_EXTS = ['.flutcom.json', '.fc.json'];

/**
 * Carga todos los plugins nativos declarados en `app._pluginNames` en paralelo.
 * @param {any} app
 */
export async function loadFlutcomPlugins(app) {
  if (!app._pluginNames.length) return;
  await Promise.all(app._pluginNames.map(name => loadOnePlugin(app, name)));
}

/**
 * Carga e inicializa un único plugin nativo por nombre.
 * Errores en un plugin no bloquean al resto.
 * @param {any} app
 * @param {string} name
 */
export async function loadOnePlugin(app, name) {
  if (!isValidPluginName(name)) {
    console.warn(`[Flutcom Plugin] ⚠️ Nombre de plugin inválido bloqueado: "${name}"`);
    return;
  }

  const base = `plugins/${name}/${name}`;
  const resolvePath = (rel) =>
    (app._routing === 'history' && typeof app._basePath === 'string')
      ? `${app._basePath}${rel}`
      : rel;

  // 1. Detectar extensión JSON disponible
  let configData = null;
  let jsonFound = false;

  for (const ext of JSON_EXTS) {
    try {
      const res = await fetch(resolvePath(`${base}${ext}`));
      if (res.ok) {
        configData = await res.json();
        jsonFound = true;
        break;
      }
    } catch { /* probar siguiente extensión */ }
  }

  if (!jsonFound || !configData) {
    console.warn(
      `[Flutcom Plugin] ⚠️ Plugin "${name}" ignorado: no se encontró archivo de configuración.\n` +
      `  Esperado: plugins/${name}/${name}.flutcom.json  o  plugins/${name}/${name}.fc.json`
    );
    return;
  }

  // 2. Verificar que el plugin está habilitado
  if (configData.enabled === false) {
    console.info(`[Flutcom Plugin] ✋ Plugin "${name}" está deshabilitado (enabled: false). Saltando.`);
    return;
  }

  // 3. Detectar extensión JS disponible
  let pluginModule = null;
  let jsFound = false;

  for (const ext of JS_EXTS) {
    try {
      const rawUrl = resolvePath(`${base}${ext}`);
      const moduleUrl = new URL(rawUrl, window.location.origin + window.location.pathname).href;
      pluginModule = await import(/* @vite-ignore */ moduleUrl);
      jsFound = true;
      break;
    } catch { /* probar siguiente extensión */ }
  }

  if (!jsFound || !pluginModule) {
    console.warn(
      `[Flutcom Plugin] ⚠️ Plugin "${name}" ignorado: no se encontró el archivo JS.\n` +
      `  Esperado: plugins/${name}/${name}.flutcom.js  o  plugins/${name}/${name}.fc.js`
    );
    return;
  }

  // 4. Obtener la instancia exportada por defecto
  const plugin = pluginModule.default ?? pluginModule;
  if (typeof plugin !== 'object' || plugin === null) {
    console.warn(`[Flutcom Plugin] ⚠️ El módulo "${name}" no exporta un objeto válido como default.`);
    return;
  }

  // 5. Ejecutar init() con la instancia de la app y la config
  if (typeof plugin.init === 'function') {
    try {
      await Promise.resolve(plugin.init(app, configData));
    } catch (err) {
      console.error(`[Flutcom Plugin] ❌ Error en init() del plugin "${name}":`, err);
      return;
    }
  }

  // 6. Registrar como plugin activo
  app._activePlugins.push(plugin);
  console.info(`[Flutcom Plugin] ✅ Plugin "${name}" cargado correctamente.`);
}

