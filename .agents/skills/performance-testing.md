# ⚡ Skill: Pruebas de Velocidad y Memoria en Flutcom

Guía para escribir pruebas de rendimiento deterministas (sin tests *flaky*) y validar que no existan fugas de memoria en `tests/performance.test.js`.

---

## Puntos Clave de Rendimiento

| Optimización | Qué verifica | Archivo |
| :--- | :--- | :--- |
| **Store Equality Guard** | `store.set()` con mismo primitivo no dispara listeners | `flutcom/core.js` |
| **Plugins en Paralelo** | `_loadFlutcomPlugins()` lanza todos los `fetch` concurrentemente vía `Promise.all` | `flutcom/core.js` |
| **Cache-busting precomputado** | `_versionUrl()` reutiliza `this._v` calculado en el constructor | `flutcom/core.js` |
| **Mapa estático `_escapeHtml`** | Escapa miles de strings sin recrear objetos/regex por llamada | `flutcom/core.js` |
| **Cleanup SPA (`_viewCleanups`)** | `Flut.animate()` y directivas se cancelan/desuscriben al cambiar de vista | `flutcom/flut.js`, `flutcom/core.js` |
| **Plugin `animations`** | `disconnect()` del observer y limpieza de timers `data-delay` en `onNavigate` | `plugins/animations/animations.flutcom.js` |

---

## Reglas para Tests Deterministas (Sin Flakiness)

1. **Concurrencia**: en vez de depender de `setTimeout` reales que fallan en máquinas lentas, verifica con un spy de `fetch` que todas las peticiones arranquen antes de resolverse la primera.
2. **Timers**: usa `vi.useFakeTimers()` y `vi.advanceTimersByTime()` para probar `data-delay` y cancelaciones en navegación.
3. **Micro-benchmarks**: mantén presupuestos holgados (ej. `< 250 ms` para 10,000 llamadas a `_escapeHtml`) para validar órdenes de magnitud sin falsos negativos en CI.

---

## Comandos

```bash
npx vitest run tests/performance.test.js  # Ejecutar solo la suite de rendimiento
npm test                                  # Ejecutar toda la suite Vitest
```

