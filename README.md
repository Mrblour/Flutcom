<p align="center">
  <a href="https://mrblour.github.io/Flutcom/">
    <img src="assets/img/flutcom-banner.svg" alt="Flutcom Banner" width="100%" />
  </a>
</p>

<div align="center">

[![License](https://img.shields.io/badge/License-MIT-111827.svg)](LICENSE)
[![Version](https://img.shields.io/badge/version-1.7.0-0284c7.svg)](#)
[![TypeScript](https://img.shields.io/badge/TypeScript-Ready-3178c6.svg?logo=typescript&logoColor=white)](#)
[![Tests](https://img.shields.io/badge/Tests-45%20passed-22c55e.svg?logo=vitest&logoColor=white)](#)
[![Security](https://img.shields.io/badge/npm%20audit-0%20vulns-16a34a.svg)](#)
[![Vanilla JS](https://img.shields.io/badge/Vanilla-ES%20Modules-eab308.svg)](#)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind-v4-38bdf8.svg)](#)
[![Live Demo](https://img.shields.io/badge/Demo-GitHub%20Pages-22c55e.svg?logo=github&logoColor=white)](https://mrblour.github.io/Flutcom/)

</div>

<p align="center">
  <a href="https://mrblour.github.io/Flutcom/">🌐 <strong>Live Demo</strong></a> •
  <a href="https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FMrblour%2FFlutcom">▲ <strong>Deploy to Vercel</strong></a> •
  <a href="https://mrblour.github.io/doc-flutcom/#docs">📖 <strong>Official Docs</strong></a>
</p>

---

## Why Flutcom?

Modern web frameworks often require hundreds of megabytes of `node_modules`, heavy bundler pipelines, and Virtual DOM abstractions just to ship a fast interactive site.

**Flutcom** is built for static environments (Vercel, GitHub Pages, Netlify, Cloudflare Pages). It gives you **static pre-rendering (SSG)** with clean URLs (`History API`) or `#hash` fallback, reusable components with slot projection, zero-JS declarative reactivity (`fc-model`, `fc-bind`), native animations (`Flut.animate`), and an O(1) reactive store using standard **Vanilla JS (ES Modules)** — with **zero runtime dependencies**.

### Objective Technical Comparison

| Feature | ⚡ Flutcom `v1.7.0` | Astro (SSG) | React + Vite | Next.js |
| :--- | :--- | :--- | :--- | :--- |
| **Runtime Overhead** | **0 external deps** (~25.7 KB single minified JS) | 0 KB (no islands) / ~15 KB (router) | ~145 KB (`react` + `react-dom`) | ~260 KB+ |
| **Production Build (3–5 pages)** | **~0.66 s** (parallel Tailwind + `esbuild` + SSG) | 1.5 – 4 s | 2 – 6 s | 8 – 25 s+ |
| **DOM Engine** | **Direct Native DOM** | Static HTML + Islands | Virtual DOM | Virtual DOM + RSC |
| **Routing & SEO** | **Built-in History API + SSG** (or `#hash`) | File-based SSG/SSR | Requires `react-router` | Built-in App Router |
| **Reactivity** | **Declarative Directives** (`fc-model`, `fc-bind`) | Framework islands | State & Hooks | State & Hooks |
| **Learning Curve** | **Minimal** (standard HTML, CSS & JS) | Low to moderate | Moderate to steep | Steep |

---

## Key Features in v1.7.0

- 🚀 **Static Pre-rendering (SSG) + Clean URLs (`History API`)**: Generates pre-rendered `dist/index.html` and `dist/<route>/index.html` with full SEO metadata (`<title>`, `canonical`, Open Graph, Twitter Cards, JSON-LD) for real Google indexing, rich social previews, and zero-fetch hydration — works both at root (`/`) and subpaths (`/Flutcom/`), with full `#hash` compatibility.
- ⚡ **Sub-Second Production Build (~0.66 s)**: Runs Tailwind CSS CLI directly via Node.js in parallel with `esbuild` single-file bundling (`25.75 KB` minified, `sourcemap: false`, 0 runtime deps).
- 🏗️ **Modular Runtime (`flutcom/runtime/`)**: 7 focused subsystems (`security`, `store`, `router`, `components`, `directives`, `plugins`, `progress`) featuring parallel boot, LRU view cache + hover/focus prefetch, View Transitions API with fallback, parallel component template fetching, and O(1) key-indexed store subscriptions.
- 🎬 **Native Animation Engine (`Flut.animate` + Animations v1.5)**: Zero-dependency Web Animations API wrapper with automatic SPA cleanup (`_viewCleanups`), WCAG 2.3.3 `prefers-reduced-motion` support, and content-safe scroll reveals (`fc-anim-ready`).
- 🛡️ **OWASP 2025 Hardened**: HTTP security headers in `vercel.json` (`HSTS`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `CSP`), SRI SHA-384 on external CDN CSS, `Object.freeze(window.Flut)`, safe `fc-click` parser in `strictMode` (no `eval`/`Function`), local path validation (`isSafeLocalPath`), and a hardened native dev/preview server blocking dotfiles (`/.git`, `/.env`) and `package.json`.
- 🏷️ **First-Class TypeScript Support**: Full IntelliSense via JSDoc and `types/flutcom.d.ts`, plus `defineConfig()` and `definePlugin()` (`npm run check` → 0 errors).
- 🧪 **Automated Testing Suite**: **45 unit tests** powered by Vitest (`npm test`) covering router, SSG, static server, store, modular runtime, animations, security, performance, and helpers.

---

## Quick Start (30 Seconds)

Create a new project using the official interactive CLI:

```bash
npm create flutcom@latest
```

Or clone the repository directly:

```bash
git clone https://github.com/Mrblour/Flutcom.git my-app
cd my-app
npm install
npm run dev
```

### Development Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Starts native Node.js dev server (with clean-URL SPA fallback and dotfile protection) + Tailwind CSS watch mode. |
| `npm run build` | Compiles Tailwind & bundles Flutcom JS in parallel (~0.66 s), pre-renders static HTML routes (SSG), generates `sitemap.xml`, and outputs `dist/`. |
| `npm run preview` | Serves the compiled production `dist/` directory locally using the native static server. |
| `npm run check` | Runs static TypeScript type checking (`tsc --noEmit`) with complete IntelliSense support. |
| `npm test` | Runs the full Vitest automated test suite (45 unit tests across 8 files). |

---

## Code Taste

### 1. Reusable Components & Zero-JS Two-Way Binding
```html
<!-- Component with slot projection and declarative reactivity -->
<flut-card title="My Profile">
  <!-- fc-model automatically syncs with the global store -->
  <input fc-model="username" placeholder="Type your username..." />

  <!-- fc-bind projects the value in real-time (O(1) key subscription) -->
  <p>Hello, <strong fc-bind="username">Guest</strong>!</p>

  <button fc-click="Flut.toast('Profile saved!', 'success')">Save</button>
</flut-card>
```

### 2. Declarative Route Mapping with SSG, Clean URLs & Schema.org (`flutcom.config.js`)
```javascript
export const site = {
  nombre      : "Flutcom",
  url         : "https://mrblour.github.io/Flutcom/",
  routing     : "history", // 'history' (clean URLs + SSG) or 'hash' (#route)
  defaultView : "home",
  strictMode  : false,     // true: blocks inline scripts & restricts fc-click to safe Flut calls
};

export const routes = {
  home: {
    view        : "resources/views/public/home.html",
    title       : "Home",
    description : "Lightweight, zero-runtime-dependency SPA + SSG micro-framework.",
    keywords    : ["flutcom", "spa", "ssg", "vanilla js"],
    robots      : "index, follow",
    image       : "https://mrblour.github.io/Flutcom/assets/img/flutcom-banner.svg",
    jsonLd      : {
      "@context": "https://schema.org",
      "@type": "SoftwareApplication",
      "name": "Flutcom"
    }
  },
  ejemplos: {
    view        : "resources/views/public/ejemplos.html",
    title       : "Examples & Components",
    description : "Interactive gallery of modular Flutcom components."
  }
};
```

### 3. Unified Global Helper (`Flut`)
```javascript
// Programmatic SPA navigation (supports both History API & Hash)
Flut.go('ejemplos');

// Reactive global store (O(1) key watch)
Flut.set('theme', 'dark');
const unwatch = Flut.watch('theme', (val) => console.log('Theme:', val));

// Native Web Animations API (0 KB, respects reduced-motion, auto-cleaned on navigate)
Flut.animate('#hero-badge', [{ opacity: 0 }, { opacity: 1 }], { duration: 400 });

// Instant toast notifications
Flut.toast('Operation completed successfully', 'success');
```

---

## Deployment

Because `npm run build` outputs pre-rendered static HTML files (`dist/index.html`, `dist/<route>/index.html`), a single minified JS bundle (`dist/flutcom/main.js`), minified CSS, `robots.txt`, and `sitemap.xml`, Flutcom deploys directly to **Vercel, GitHub Pages, Netlify, or Cloudflare Pages** without requiring server-side rewrites.

### 1-Click Deploy to Vercel

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FMrblour%2FFlutcom)

#### Recommended Vercel Settings:
- **Build Command:** `npm run build`
- **Output Directory:** `dist`
- **Install Command:** `npm install`

*(The repository includes a root `vercel.json` pre-configured with OWASP security headers and build settings).*

---

## Documentation & Resources

For the full API reference, step-by-step guides, and native plugin development:

👉 **[Flutcom Official Documentation](https://mrblour.github.io/doc-flutcom/#docs)**  
👉 **[GitHub Wiki](https://github.com/Mrblour/Flutcom/wiki)**

- [Creating Custom HTML Components](https://github.com/Mrblour/Flutcom/wiki/Components)
- [Reactive Directives Reference (`fc-*`)](https://github.com/Mrblour/Flutcom/wiki/Directives)
- [Zero-Code Native Plugin System](https://github.com/Mrblour/Flutcom/wiki/Plugins)
- [Navigation Lifecycle & Route Guards](https://github.com/Mrblour/Flutcom/wiki/Routing)

---

## License

Distributed under the [MIT](LICENSE) License. Free and open-source software for personal and commercial use.
