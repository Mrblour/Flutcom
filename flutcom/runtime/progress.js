/**
 * flutcom/runtime/progress.js — Barra de progreso de navegación (#fc-bar)
 *
 * Mantiene referencia cacheada del nodo DOM para evitar búsquedas repetidas
 * con getElementById en cada cambio de ruta.
 */

export function createProgressBar() {
  return {
    bar: null,

    inject() {
      const existing = document.getElementById('fc-bar');
      if (existing) {
        this.bar = existing;
        return;
      }
      const bar = document.createElement('div');
      bar.id = 'fc-bar';
      document.body.prepend(bar);
      this.bar = bar;
    },

    start() {
      const bar = this.bar && document.contains(this.bar) ? this.bar : null;
      if (!bar) return;
      bar.style.transition = 'none';
      bar.style.width = '0%';
      bar.style.opacity = '1';
      bar.getBoundingClientRect(); // force reflow
      bar.style.transition = 'width 0.4s ease';
      bar.style.width = '70%';
    },

    end() {
      const bar = this.bar && document.contains(this.bar) ? this.bar : null;
      if (!bar) return;
      bar.style.width = '100%';
      setTimeout(() => { bar.style.opacity = '0'; }, 250);
      setTimeout(() => { bar.style.width = '0%'; }, 600);
    },
  };
}

