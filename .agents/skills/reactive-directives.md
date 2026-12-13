# ⚡ Skill: Directivas Reactivas en HTML (Zero JS — v1.8)

Flutcom incluye un motor de directivas declarativas en `flutcom/runtime/directives.js` que conecta vistas y componentes al `store` global en **O(1)** (suscripción por clave raíz) sin escribir JavaScript manual.

> Todas las directivas de estado soportan **propiedades anidadas (*dot-notation*)** como `usuario.perfil.nombre` con protección integrada contra Prototype Pollution.

---

## Directivas disponibles

### 1. `fc-model="clave | obj.prop"` — Two-Way Binding
Conecta `<input>`, `<textarea>`, `<select>`, `checkbox` y `radio` con el store (actualización inmutable en objetos anidados):

```html
<input fc-model="usuario.nombre" placeholder="Tu nombre..." />
<input type="checkbox" fc-model="usuario.aceptaTerminos" />
```

### 2. `fc-bind="clave | obj.prop"` — One-Way Text Binding
Proyecta texto seguro (`textContent`) en tiempo real:

```html
<p>Hola, <span fc-bind="usuario.nombre">invitado</span></p>
```

### 3. `fc-show="[!]clave | [!]obj.prop"` — Visibilidad Condicional
Muestra u oculta el elemento (`hidden` + `display: none`). Soporta `!` para negar:

```html
<div fc-show="usuario.activo">Sesión activa</div>
<div fc-show="!usuario.activo">Inicia sesión</div>
```

### 4. `fc-class="[!]clave:cls1 cls2; ..."` — Clases CSS Reactivas
Alterna una o varias clases separando reglas con `;`:

```html
<button fc-class="ui.activo:bg-black text-white; !ui.activo:bg-zinc-100 text-zinc-700">
  Estado
</button>
```

### 5. `fc-attr-<atributo>="[!]clave | [!]obj.prop"` — Atributos Dinámicos Seguros
Gestiona atributos booleanos (`disabled`, `readonly`, `required`, `open`), ARIA (`aria-expanded`, `aria-hidden`) y texto/URLs. Bloquea automáticamente `on*`, `srcdoc` y esquemas `javascript:` / `vbscript:` / `data:text/html`:

```html
<button fc-attr-disabled="form.enviando" fc-attr-aria-expanded="menu.abierto">
  Enviar
</button>
```

### 6. `fc-for="item in lista"` / `fc-for="(item, i) in obj.lista"` — Listas Reactivas
Renderiza arrays del store escapando HTML (`escapeHtml`) en `{{ item }}`, `{{ item.prop }}`, `{{ $index }}` (0-based) y `{{ $number }}` (1-based), y re-enlaza directivas internas automáticamente:

```html
<ul fc-for="item in demo.tareas" class="space-y-2">
  <li>
    <span>#{{ $number }} — {{ item.titulo }}</span>
    <button fc-click="Flut.toast('Tarea seleccionada', 'info')">Ver</button>
  </li>
</ul>
```

### 7. `fc-go="ruta"`, `fc-toggle="id"` y `fc-click="accion"`
```html
<button fc-go="ejemplos">Ir a Ejemplos (con prefetch al hover)</button>
<button fc-toggle="panel-ayuda">Mostrar / Ocultar Ayuda</button>
<button fc-click="Flut.toast('¡Guardado!', 'success')">Guardar</button>
```
