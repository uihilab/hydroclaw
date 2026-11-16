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
    try {
        const Database = require('better-sqlite3');
        new Database(':memory:').close();
    } catch (err) {
        console.error(`\n[DEV] The SQLite module does not load under Node ${process.version}: ${String(err.message).split('\n')[0]}`);
        console.error('[DEV] It was built for another Node version or not built at all. Run "npm rebuild better-sqlite3", or delete node_modules and run "npm install" again.\n');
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
