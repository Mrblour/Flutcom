# 🛡️ Skill: Pruebas y Auditoría de Seguridad en Flutcom

Guía para verificar las defensas de seguridad del micro-framework y añadir pruebas en `tests/security.test.js`.

---

## Superficies Críticas de Seguridad

| Vector | Defensa en Flutcom | Archivo |
| :--- | :--- | :--- |
| **Inyección XSS en props** | `_escapeHtml(val)` con mapa estático | `flutcom/core.js` |
| **Manipulación de API global** | `Object.freeze(Flut)` | `flutcom/flut.js` |
| **Ejecución arbitraria en `fc-click`** | `site.strictMode: true` + parser `_execStrictFlutCall()` (sin `new Function`) | `flutcom/core.js` |
| **Prototype Pollution en rutas** | `Object.prototype.hasOwnProperty.call(this._routes, hash)` | `flutcom/core.js` |
| **Carga de recursos no autorizados** | Meta `<meta http-equiv="Content-Security-Policy">` | `index.html` |

---

## Checklist de Verificación

1. **Inmutabilidad de `window.Flut`**: comprobar `Object.isFrozen(window.Flut) === true` y que cualquier escritura lance `TypeError` en modo estricto.
2. **Payloads de bypass en `fc-click` (`strictMode: true`)**:
   - Permitidos: `Flut.toast('ok', 'success')`, `Flut.set('k', 1)`, `Flut.go('home')`.
   - Bloqueados obligatorios:
     - `Flut.toast('ok'); alert(1); //()`
     - `Flut.toast('ok' + alert(1))`
     - ``Flut.toast(`template`)``
     - `eval(...)`, `window.*`, `Flut.constructor()`, `Flut.toString()`.
3. **Prototype Pollution**: `app._resolveRoute('__proto__')`, `constructor`, `toString` deben retornar `null`.
4. **CSP en `index.html`**: validar presencia de `default-src 'self'` y `connect-src 'self'`.

---

## Comandos

```bash
npx vitest run tests/security.test.js   # Ejecutar solo la suite de seguridad
npm run check                           # Validar tipos TypeScript
npm test                                # Ejecutar todas las pruebas
```

