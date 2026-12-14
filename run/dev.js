const { spawn }             = require('child_process');
const os                    = require('os');
const fs                    = require('fs');
const path                  = require('path');
const { createServer }      = require('net');
const { startStaticServer } = require('./static-server');

// ─── Asegurar Node.js en PATH (Windows) ──────────────────────────────────────
if (process.platform === 'win32') {
    const nodeDefaultPath = 'C:\\Program Files\\nodejs';
    if (fs.existsSync(nodeDefaultPath) && !process.env.PATH.includes(nodeDefaultPath)) {
        process.env.PATH = `${nodeDefaultPath};${process.env.PATH}`;
    }
}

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
    bgMagenta: '\x1b[45m\x1b[30m',
    bgYellow:  '\x1b[43m\x1b[30m',
    bgRed:     '\x1b[41m\x1b[37m',
};
const prefix = `${c.bgCyan}${c.bold} Flutcom ${c.reset}`;

function clearConsole() {
    process.stdout.write(
        process.platform === 'win32' ? '\x1B[2J\x1B[0f' : '\x1B[2J\x1B[3J\x1B[H'
    );
}

function getLocalIP() {
    const ifaces = os.networkInterfaces();
    for (const name of Object.keys(ifaces)) {
        for (const iface of ifaces[name]) {
            if (iface.family === 'IPv4' && !iface.internal) {
                return iface.address;
            }
        }
    }
    return '127.0.0.1';
}

function findFreePort(startPort) {
    return new Promise((resolve) => {
        const server = createServer();
        server.listen(startPort, () => {
            const { port } = server.address();
            server.close(() => resolve(port));
        });
        server.on('error', () => resolve(findFreePort(startPort + 1)));
    });
}

function openBrowser(url) {
    const cmds = { win32: 'start', darwin: 'open', linux: 'xdg-open' };
    const cmd = cmds[process.platform] || 'xdg-open';
    spawn(cmd, [url], { shell: true, stdio: 'ignore', detached: true }).unref();
}

clearConsole();
console.log();

(async () => {
    const rootDir    = path.resolve(__dirname, '..');
    const port       = await findFreePort(3000);
    const localIP    = getLocalIP();
    const localURL   = `http://localhost:${port}/`;
    const networkURL = `http://${localIP}:${port}/`;

    const pkgVersion = (() => {
        try { return require(path.join(rootDir, 'package.json')).version; }
        catch { return '1.8.0'; }
    })();

    console.log(`  ${c.bold}${c.cyan}⚡ FLUTCOM${c.reset} ${c.dim}v${pkgVersion}${c.reset}  ${c.bgGreen}${c.bold} DEV ${c.reset}`);
    console.log();
    console.log(`  ${c.green}➜${c.reset}  ${c.bold}Local:${c.reset}     ${c.cyan}${localURL}${c.reset}`);
    console.log(`  ${c.green}➜${c.reset}  ${c.bold}Network:${c.reset}   ${c.dim}${networkURL}${c.reset}`);
    console.log(`  ${c.green}➜${c.reset}  ${c.bold}DevIsland:${c.reset} ${c.dim}active (errors, store & routes)${c.reset}`);
    if (port !== 3000) {
        console.log(`  ${c.yellow}➜${c.reset}  ${c.bold}Port:${c.reset}      ${c.yellow}3000 busy — using ${port}${c.reset}`);
    }
    console.log();
    console.log(`  ${c.dim}Shortcuts: [o] browser  [c] clear  [q] quit${c.reset}`);
    console.log();

    // ── A) Tailwind CSS (Watch Mode directo con Node.js, sin shell: true) ────
    const twCliEntry = path.join(rootDir, 'node_modules', '@tailwindcss', 'cli', 'dist', 'index.mjs');
    const tailwind = fs.existsSync(twCliEntry)
        ? spawn(process.execPath, [twCliEntry, '-i', './src/input.css', '-o', './assets/vendor/tailwind/tailwind.css', '--watch'], { cwd: rootDir, stdio: 'pipe', shell: false })
        : spawn(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['tailwindcss', '-i', './src/input.css', '-o', './assets/vendor/tailwind/tailwind.css', '--watch'], { cwd: rootDir, stdio: 'pipe', shell: false });

    tailwind.stdout.on('data', (data) => {
        const text = data.toString().trim();
        if (text.includes('Done in')) {
            console.log(`  ${c.green}✓${c.reset} ${c.dim}Tailwind CSS listo${c.reset}`);
        }
    });
    tailwind.stderr.on('data', (data) => {
        const text = data.toString().trim();
        if (text.includes('Done')) {
            console.log(`  ${c.green}✓${c.reset} ${c.dim}Tailwind CSS actualizado${c.reset}`);
        }
    });

    // ── B) Servidor HTTP nativo con SPA fallback + Dev Island (solo en dev) ─
    const httpServer = await startStaticServer({ rootDir, port, spaFallback: true, devIsland: true });

    // ── C) Atajos de Teclado Interactivos ────────────────────────────────────
    if (process.stdin.isTTY) {
        process.stdin.setRawMode(true);
        process.stdin.resume();
        process.stdin.setEncoding('utf8');
        process.stdin.on('data', (key) => {
            if (key === 'o' || key === 'O') {
                console.log(`${prefix} ${c.cyan}Opening ${localURL} in your browser...${c.reset}`);
                openBrowser(localURL);
            } else if (key === 'c' || key === 'C') {
                clearConsole();
                console.log(`${prefix} ${c.green}Console cleared.${c.reset}`);
            } else if (key === 'q' || key === 'Q' || key === '\u0003') {
                shutdown();
            }
        });
    }

    function shutdown() {
        console.log();
        console.log(`${prefix} ${c.yellow}Closing services... See you later! 👋${c.reset}`);
        tailwind.kill();
        httpServer.close();
        process.exit(0);
    }
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
})();
