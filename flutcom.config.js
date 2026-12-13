// @ts-check
/**
 * ============================================================================
 * Flutcom — Central Application Configuration
 * ============================================================================
 * Sections:
 *   1. `site`       → Global metadata, SEO defaults, routing mode, and security.
 *   2. `partials`   → Persistent shell layout (<flut-navbar> and <flut-footer>).
 *   3. `routes`     → Public routes (URL key + HTML view + per-route SEO).
 *   4. `authRoutes` → Protected routes enforced via `app.guard()`.
 *   5. `plugins`    → Native Zero-JS plugins (`plugins/<name>/`).
 *   6. `resources`  → Standalone scripts and external/traditional resources.
 */

/**
 * 1. Site metadata and global router defaults.
 * @type {import('./types/flutcom').SiteConfig}
 */
export const site = {
  nombre: "Flutcom",
  autor: "yBlour",
  version: "1.8.0",
  descripcion: "Ultra-fast, zero-dependency SPA + SSG micro-framework.",
  url: "https://mrblour.github.io/Flutcom/",
  lang: "es",

  // Routing mode: "history" (clean URLs + SSG) or "hash" (#route)
  routing: "history",

  // Default route loaded on root navigation ("/" or "#home")
  defaultView: "home",

  // Fallback 404 view when a route does not exist
  notFoundView: "resources/views/public/404.html",
};

/**
 * 2. Persistent shell partials (<flut-navbar> and <flut-footer>).
 * @type {import('./types/flutcom').PartialsConfig}
 */
export const partials = {
  navbar: "resources/partials/header.html",
  footer: "resources/partials/footer.html",
};

/**
 * 3. Public routes configuration.
 * Supported formats:
 *   - Rich format (recommended for SEO): { view, title, description, keywords, robots, jsonLd }
 *   - Simple format: routeName: "resources/views/public/file.html"
 *
 * @type {Record<string, import('./types/flutcom').RouteDefinition>}
 */
export const routes = {
  home: {
    view: "resources/views/public/home.html",
    title: "Home",
    description: "Lightweight, zero-runtime-dependency SPA + SSG micro-framework.",
    keywords: ["flutcom", "spa", "ssg", "vanilla js", "micro framework"],
    robots: "index, follow",
  },
  ejemplos: {
    view: "resources/views/public/ejemplos.html",
    title: "Examples & Comparison",
    description: "Interactive guide with 20 syntax examples, Components v3, and Zero-JS directives.",
    keywords: ["flutcom components", "reactive directives", "vanilla js"],
    robots: "index, follow",
  },
  // Example commented route:
  // about: {
  //   view: "resources/views/public/about.html",
  //   title: "About Us",
  //   description: "Learn more about the team and project mission.",
  // },
};

/**
 * 4. Protected / authenticated routes (optional).
 * Enforce access rules using `app.guard()` inside `flutcom/main.js`.
 *
 * @type {Record<string, import('./types/flutcom').RouteDefinition>}
 */
export const authRoutes = {
  // login: "resources/views/auth/login.html",
  // dashboard: "resources/views/auth/dashboard.html",
};

/**
 * 5. Native self-contained plugins (auto-loaded from `plugins/<name>/`).
 * @type {string[]}
 */
export const plugins = [
  "timer",
  "menu",
  "animations",
  "responsive",
];

/**
 * 6. Standalone scripts and traditional resources.
 * @type {import('./types/flutcom').ResourceItem[]}
 */
export const resources = [
  { type: "js", file: "plugins/modals.js" },
  // { type: "js", file: "plugins/responsive.js" },
];
