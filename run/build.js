const { spawn }        = require('child_process');
const fs               = require('fs');
const path             = require('path');
const { pathToFileURL } = require('url');
const esbuild          = require('esbuild');
const { prerenderRouteHtml } = require('./ssg');

// ─── Asegurar Node.js en PATH (Windows) ──────────────────────────────────────
if (process.platform === 'win32') {
    const nodeDefaultPath = 'C:\\Program Files\\nodejs';
    if (fs.existsSync(nodeDefaultPath) && !process.env.PATH.includes(nodeDefaultPath)) {
        process.env.PATH = `${nodeDefaultPath};${process.env.PATH}`;
    }
}

// ════════════════════════════════════════════════════════════════════════════
// COLORES ANSI & FORMATO
// ════════════════════════════════════════════════════════════════════════════
const c = {
    reset:     '\x1b[0m',
    bold:      '\x1b[1m',
    dim:       '\x1b[2m',
    cyan:      '\x1b[36m',
    green:     '\x1b[32m',
    yellow:    '\x1b[33m',
    magenta:   '\x1b[35m',
    red:       '\x1b[31m',
    white:     '\x1b[37m',
    bgCyan:    '\x1b[46m\x1b[30m',
    bgGreen:   '\x1b[42m\x1b[30m',
    bgYellow:  '\x1b[43m\x1b[30m',
    bgMagenta: '\x1b[45m\x1b[30m',
};
const prefix = `${c.bgCyan}${c.bold} Flutcom ${c.reset}`;

function formatBytes(bytes) {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

function copyDirRecursive(src, dest) {
    if (!fs.existsSync(src)) return 0;
    fs.mkdirSync(dest, { recursive: true });
    let count = 0;
    const entries = fs.readdirSync(src, { withFileTypes: true });

    for (const entry of entries) {
        const srcPath = path.join(src, entry.name);
        const destPath = path.join(dest, entry.name);

        if (entry.isDirectory()) {
            count += copyDirRecursive(srcPath, destPath);
        } else {
            fs.copyFileSync(srcPath, destPath);
            count++;
        }
    }
    return count;
}

function getDirStats(dirPath) {
    let totalSize = 0;
    let fileCount = 0;

    function traverse(currentPath) {
        if (!fs.existsSync(currentPath)) return;
        const entries = fs.readdirSync(currentPath, { withFileTypes: true });
        for (const entry of entries) {
            const fullPath = path.join(currentPath, entry.name);
            if (entry.isDirectory()) {
                traverse(fullPath);
            } else {
                fileCount++;
                totalSize += fs.statSync(fullPath).size;
            }
        }
    }

    traverse(dirPath);
    return { totalSize, fileCount };
}

/** Ejecuta Tailwind CLI directamente con Node.js (sin npx ni shell: true) */
function runTailwindMinify(rootDir) {
    return new Promise((resolve, reject) => {
        const twCliEntry = path.join(rootDir, 'node_modules', '@tailwindcss', 'cli', 'dist', 'index.mjs');
        const useNodeDirect = fs.existsSync(twCliEntry);

        const cmd = useNodeDirect ? process.execPath : (process.platform === 'win32' ? 'npx.cmd' : 'npx');
        const args = useNodeDirect
            ? [twCliEntry, '-i', './src/input.css', '-o', './assets/vendor/tailwind/tailwind.css', '--minify']
            : ['tailwindcss', '-i', './src/input.css', '-o', './assets/vendor/tailwind/tailwind.css', '--minify'];

        const child = spawn(cmd, args, {
            cwd: rootDir,
            stdio: 'pipe',
            shell: false,
        });

        let errOutput = '';
        child.stderr.on('data', d => { errOutput += d.toString(); });
        child.on('error', reject);
        child.on('close', code => {
            if (code === 0) resolve();
            else reject(new Error(errOutput.trim() || `Tailwind exited with code ${code}`));
        });
    });
}

// ════════════════════════════════════════════════════════════════════════════
// BUILD PROCESS
// ════════════════════════════════════════════════════════════════════════════
(async () => {
    const startTime = Date.now();
    const rootDir   = path.resolve(__dirname, '..');
    const distDir   = path.join(rootDir, 'dist');

    console.log();
    console.log(`${prefix} ${c.bold}${c.green}Starting production build...${c.reset}`);
    console.log(`  ${c.dim}Target directory: ${distDir}${c.reset}`);
    console.log();

    // ── 1. Preparar carpeta dist limpia ──────────────────────────────────────
    if (fs.existsSync(distDir)) {
        fs.rmSync(distDir, { recursive: true, force: true });
    }
    fs.mkdirSync(path.join(distDir, 'flutcom'), { recursive: true });

    // ── 2. Compilar Tailwind CSS + Bundle JS (esbuild) EN PARALELO ───────────
    console.log(`${c.bgMagenta}${c.bold} BUILD ${c.reset} ${c.magenta}Compiling Tailwind CSS & bundling Flutcom JS in parallel...${c.reset}`);
    const bundleOut = path.join(distDir, 'flutcom', 'main.js');
    try {
        await Promise.all([
            runTailwindMinify(rootDir),
            esbuild.build({
                entryPoints: [path.join(rootDir, 'flutcom', 'main.js')],
                bundle: true,
                minify: true,
                format: 'esm',
                target: ['es2020'],
                sourcemap: false,
                outfile: bundleOut,
            }),
        ]);
        const cssPath = path.join(rootDir, 'assets/vendor/tailwind/tailwind.css');
        const cssSize = fs.existsSync(cssPath) ? fs.statSync(cssPath).size : 0;
        const jsSize  = fs.statSync(bundleOut).size;
        console.log(`  ${c.green}✓${c.reset} CSS minified (${formatBytes(cssSize)})`);
        console.log(`  ${c.green}✓${c.reset} Bundled ${c.bold}flutcom/main.js${c.reset} ${c.dim}(${formatBytes(jsSize)} minified, 0 runtime deps)${c.reset}`);
    } catch (err) {
        console.error(`${c.red}✖ Build compilation failed:${c.reset}`, err.message);
        process.exit(1);
    }

    // ── 3. Copiar recursos requeridos al dist ────────────────────────────────
    console.log(`${c.cyan}◆${c.reset} Copying static assets...`);
    const itemsToCopy = [
        { name: 'flutcom.config.js', type: 'file', optional: false },
        { name: 'resources',         type: 'dir',  optional: false },
        { name: 'assets',            type: 'dir',  optional: false },
        { name: 'plugins',           type: 'dir',  optional: true  },
        { name: 'robots.txt',        type: 'file', optional: true  },
        { name: '.well-known',       type: 'dir',  optional: true  },
    ];

    for (const item of itemsToCopy) {
        const srcPath = path.join(rootDir, item.name);
        const destPath = path.join(distDir, item.name);

        if (!fs.existsSync(srcPath)) {
            if (!item.optional) {
                console.error(`${c.red}✖ Missing required build asset:${c.reset} ${item.name}`);
            }
            continue;
        }

        if (item.type === 'dir') {
            const count = copyDirRecursive(srcPath, destPath);
            console.log(`  ${c.green}✓${c.reset} Copied ${c.bold}${item.name}/${c.reset} ${c.dim}(${count} files)${c.reset}`);
        } else {
            fs.copyFileSync(srcPath, destPath);
            console.log(`  ${c.green}✓${c.reset} Copied ${c.bold}${item.name}${c.reset}`);
        }
    }

    // ── 4. Pre-renderizado Estático (SSG) + sitemap.xml dinámico ─────────────
    console.log(`${c.cyan}◆${c.reset} Pre-rendering static HTML routes (SSG) & sitemap.xml...`);
    try {
        const configUrl = pathToFileURL(path.join(rootDir, 'flutcom.config.js')).href;
        const { routes, site, partials = {} } = await import(configUrl);

        const shellHtml = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
        const readIfExists = (rel) => {
            if (!rel) return '';
            const full = path.join(rootDir, rel);
            return fs.existsSync(full) ? fs.readFileSync(full, 'utf8') : '';
        };

        const navbarHtml    = readIfExists(partials.navbar);
        const footerHtml    = readIfExists(partials.footer);
        const componentsDir = path.join(rootDir, 'resources', 'components');
        const routeKeys     = Object.keys(routes);
        const defaultKey    = site.defaultView || routeKeys[0] || 'home';
        const routing       = site.routing === 'history' ? 'history' : 'hash';

        let prerenderedCount = 0;

        for (const key of routeKeys) {
            const raw = routes[key];
            const routeMeta = typeof raw === 'string' ? { view: raw } : (raw || {});
            const viewHtml = readIfExists(routeMeta.view || routeMeta.path);

            // 1) Ruta por defecto → dist/index.html (depth 0)
            if (key === defaultKey) {
                const rootHtml = prerenderRouteHtml({
                    shellHtml,
                    routeKey: key,
                    routeMeta,
                    site,
                    navbarHtml,
                    footerHtml,
                    viewHtml,
                    routeKeys,
                    depth: 0,
                    componentsDir,
                });
                fs.writeFileSync(path.join(distDir, 'index.html'), rootHtml, 'utf8');
                prerenderedCount++;
            }

            // 2) En modo history, generar además dist/<ruta>/index.html (depth 1)
            if (routing === 'history') {
                const subDir = path.join(distDir, key);
                fs.mkdirSync(subDir, { recursive: true });
                const subHtml = prerenderRouteHtml({
                    shellHtml,
                    routeKey: key,
                    routeMeta,
                    site,
                    navbarHtml,
                    footerHtml,
                    viewHtml,
                    routeKeys,
                    depth: 1,
                    componentsDir,
                });
                fs.writeFileSync(path.join(subDir, 'index.html'), subHtml, 'utf8');
                prerenderedCount++;
            }
        }

        // Si defaultKey no estaba en routes, asegurar copia de index.html
        if (!fs.existsSync(path.join(distDir, 'index.html'))) {
            fs.copyFileSync(path.join(rootDir, 'index.html'), path.join(distDir, 'index.html'));
        }

        console.log(`  ${c.green}✓${c.reset} Pre-rendered ${c.bold}${prerenderedCount} HTML pages${c.reset} ${c.dim}(routing: ${routing})${c.reset}`);

        // Generar sitemap.xml con URLs limpias (history) o hash
        const baseUrl = (site.url || '').replace(/\/$/, '');
        const today   = new Date().toISOString().split('T')[0];

        const urlEntries = [
            `  <url>\n    <loc>${baseUrl}/</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>1.0</priority>\n  </url>`,
            ...routeKeys.map((key, i) => {
                const r = routes[key];
                const robots = typeof r === 'object' ? (r.robots || '') : '';
                if (robots.includes('noindex')) return null;
                if (routing === 'history' && key === defaultKey) return null;
                const priority = i === 0 ? '0.9' : '0.8';
                const loc = routing === 'history' ? `${baseUrl}/${key}/` : `${baseUrl}/#${key}`;
                return `  <url>\n    <loc>${loc}</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>${priority}</priority>\n  </url>`;
            }).filter(Boolean),
        ];

        const sitemapXml =
            `<?xml version="1.0" encoding="UTF-8"?>\n` +
            `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
            urlEntries.join('\n') + '\n' +
            `</urlset>\n`;

        fs.writeFileSync(path.join(distDir, 'sitemap.xml'), sitemapXml, 'utf8');
        fs.writeFileSync(path.join(rootDir, 'sitemap.xml'), sitemapXml, 'utf8');
        console.log(`  ${c.green}✓${c.reset} Generated ${c.bold}sitemap.xml${c.reset} ${c.dim}(${urlEntries.length} URLs)${c.reset}`);
    } catch (err) {
        console.warn(`  ${c.yellow}⚠${c.reset} SSG/sitemap warning: ${err.message}`);
        if (!fs.existsSync(path.join(distDir, 'index.html'))) {
            fs.copyFileSync(path.join(rootDir, 'index.html'), path.join(distDir, 'index.html'));
        }
    }

    // ── 5. Resumen final ────────────────────────────────────────────────────
    const duration = ((Date.now() - startTime) / 1000).toFixed(2);
    const { totalSize, fileCount } = getDirStats(distDir);

    console.log();
    console.log(`${c.bgGreen}${c.bold} SUCCESS ${c.reset} ${c.green}${c.bold}Build completed in ${duration}s!${c.reset}`);
    console.log(`  ${c.dim}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${c.reset}`);
    console.log(`  ${c.bold}Files:${c.reset}       ${c.cyan}${fileCount}${c.reset}`);
    console.log(`  ${c.bold}Total Size:${c.reset}  ${c.cyan}${formatBytes(totalSize)}${c.reset}`);
    console.log(`  ${c.bold}Output:${c.reset}      ${c.dim}${distDir}${c.reset}`);
    console.log(`  ${c.dim}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${c.reset}`);
    console.log();
    console.log(`  To preview your production build locally:`);
    console.log(`  ${c.cyan}$ npm run preview${c.reset}`);
    console.log();
})();
