import net from 'net';
import { spawn } from 'child_process';
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.join(__dirname, '..');

// Dependencies first: without them the server fails on its first import ("Cannot find package
// 'express'") and the client with "'vite' is not recognized", which says nothing about the cause.
function checkDependencies() {
    const require = createRequire(path.join(ROOT, 'package.json'));
    const missing = ['express', 'vite', 'concurrently'].filter((m) => {
        try { require.resolve(`${m}/package.json`); return false; } catch { return true; }
    });
    if (missing.length) {
        console.error(`\n[DEV] HydroClaw's npm dependencies are not installed (missing: ${missing.join(', ')}).`);
        console.error('[DEV] Run "npm install" in this folder and wait for it to finish without errors, then "npm run dev".');
        console.error('[DEV] If npm install fails, its first error names the package; see "If npm install fails" in the README.\n');
        process.exit(1);
    }
    // Compiled modules: each needs its install script to have fetched or built a binary for this Node.
    // npm 11.16+ blocks install scripts that package.json's allowScripts does not approve, and an
    // install made under another Node version leaves binaries this one cannot load.
    const compiled = {
        'better-sqlite3': () => { const D = require('better-sqlite3'); new D(':memory:').close(); },
        sqlite3: () => require('sqlite3'),
        bcrypt: () => require('bcrypt'),
        'node-pty': () => require('node-pty'),
    };
    const broken = [];
    for (const [name, load] of Object.entries(compiled)) {
        try { load(); } catch (err) { broken.push(`${name} (${String(err.message).split('\n')[0]})`); }
    }
    if (broken.length) {
        console.error(`\n[DEV] These compiled modules do not load under Node ${process.version}:`);
        for (const b of broken) console.error(`[DEV]   ${b}`);
        console.error('[DEV] Their binaries were not built: npm blocked their install scripts (newer npm, see "install scripts blocked" in its output)');
        console.error('[DEV] or they were built for another Node version. Run "npm rebuild better-sqlite3 sqlite3 bcrypt node-pty esbuild", then "npm run dev".\n');
        process.exit(1);
    }
}
checkDependencies();

// .env next, so PORT and VITE_PORT set there apply (a value set in the shell still wins).
await import('../server/load-env.js');

function getAvailablePort(startPort) {
    return new Promise((resolve) => {
        const server = net.createServer();
        server.listen(startPort, () => {
            server.once('close', () => {
                resolve(startPort);
            });
            server.close();
        });
        server.on('error', () => {
            resolve(getAvailablePort(startPort + 1));
        });
    });
}

async function start() {
    const backendPort = await getAvailablePort(parseInt(process.env.PORT) || 3100);
    const frontendPort = await getAvailablePort(parseInt(process.env.VITE_PORT) || 5200);

    console.log(`[DEV] Dynamically found open ports: Backend on ${backendPort}, Frontend on ${frontendPort}`);

    // One command string: with shell:true, separate args are only concatenated (Node DEP0190).
    const child = spawn('npx concurrently --kill-others "npm run server" "npm run client"', {
        stdio: 'inherit',
        env: {
            ...process.env,
            PORT: backendPort,
            VITE_PORT: frontendPort
        },
        shell: true
    });

    child.on('exit', (code) => {
        process.exit(code);
    });
}

start();
