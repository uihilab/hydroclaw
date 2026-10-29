// .env first, so PORT and VITE_PORT set there apply (a value set in the shell still wins).
import '../server/load-env.js';
import net from 'net';
import { spawn } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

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

    const child = spawn('npx', ['concurrently', '--kill-others', '"npm run server"', '"npm run client"'], {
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
