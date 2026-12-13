# 🧩 Skill: Crear un Componente Reutilizable (v3)

Un componente en Flutcom (Motor v3, `v1.8.0+`) es un archivo HTML modular en `resources/components/` que se utiliza en cualquier vista como una **etiqueta HTML directa sin JavaScript** y se pre-compila automáticamente en `npm run build` (0 `fetch()` en producción).

---

## Paso 1 — Crear el archivo del componente

Crea `resources/components/<nombre>.html`:

```html
<div class="bg-white rounded-3xl p-6 border border-zinc-200 shadow-sm {{ class | }}">
  <div class="flex items-start justify-between gap-2 mb-2">
    <div class="w-10 h-10 rounded-xl bg-zinc-900 text-white flex items-center justify-center">
      <i class="{{ icon | bi bi-box }}"></i>
    </div>
    {{#if badge}}
    <span class="text-xs font-bold px-2.5 py-0.5 rounded-full bg-zinc-100">{{ badge }}</span>
    {{/if}}
  </div>

  <h3 class="font-bold text-lg text-zinc-900">{{ title | Tarjeta }}</h3>

  {{#if description}}
  <p class="text-zinc-600 text-sm mt-1">{{ description }}</p>
  {{/if}}

  {{#if slot}}
  <div class="mt-3">{{ slot }}</div>
  {{/if}}

  {{#if slot:footer}}
  <div class="mt-4 pt-3 border-t border-zinc-100">{{ slot:footer }}</div>
  {{/if}}
</div>
```

### Reglas de plantilla v3
- `{{ prop }}`: valor escapado contra XSS (si no se envía, queda `""`, nunca imprime `{{ prop }}`).
- `{{ prop | valorPorDefecto }}`: usa `valorPorDefecto` cuando el atributo no fue pasado o está vacío.
- `{{#if prop}}...{{/if}}` y `{{#if !prop}}...{{/if}}`: bloques condicionales (anidables).
- `{{ slot }}` y `{{#if slot}}...{{/if}}`: contenido HTML hijo por defecto.
- `{{ slot:nombre }}` y `{{#if slot:nombre}}...{{/if}}`: slots nombrados (`<div slot="nombre">...</div>` o `<template slot="nombre">...</template>`).

---

## Paso 2 — Usarlo en cualquier vista

```html
<flut-card
  icon="bi bi-shield-check"
  badge="Popular"
  title="Plan Pro"
  description="Incluye SSG y directivas reactivas.">
  <flut-badge text="Activo"></flut-badge>

  <div slot="footer">
    <button fc-go="contacto" class="px-3 py-1.5 bg-zinc-900 text-white rounded-xl text-xs font-bold">
      Empezar
    </button>
  </div>
</flut-card>
```

También soporta invocación genérica dinámica:
```html
<flut-component name="card" title="Mi Tarjeta"></flut-component>
```
