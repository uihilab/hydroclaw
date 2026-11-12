import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import { nodePolyfills } from 'vite-plugin-node-polyfills'

export default defineConfig(({ command, mode }) => {
  // Load env file based on `mode` in the current working directory.
  const env = loadEnv(mode, process.cwd(), '')

  // This machine only unless HOST says otherwise (SECURITY.md).
  const host = env.HOST || '127.0.0.1'
  // When binding to all interfaces (0.0.0.0), proxy should connect to localhost.
  // Otherwise, proxy to the specific host the backend is bound to.
  const proxyHost = host === '0.0.0.0' ? 'localhost' : host
  const port = env.PORT || 3100

  return {
    plugins: [
      react(),
      nodePolyfills({
        protocolImports: true,
        exclude: ['fs']
      }),
    ],
    resolve: {
      preserveSymlinks: true,
      alias: {
        'node:fs': path.resolve(__dirname, 'src/fs-stub.js'),
        'fs': path.resolve(__dirname, 'src/fs-stub.js'),
        'vite-plugin-node-polyfills/shims/process': path.resolve(__dirname, 'node_modules/vite-plugin-node-polyfills/shims/process/dist/index.js'),
        'vite-plugin-node-polyfills/shims/buffer': path.resolve(__dirname, 'node_modules/vite-plugin-node-polyfills/shims/buffer/dist/index.js')
      }
    },
    server: {
      host,
      port: parseInt(env.VITE_PORT) || 5200,
      // Transform the app's modules at start-up, so the first page load does
      // not wait for each of its ~250 files to be transformed on request.
      warmup: { clientFiles: ['./src/main.jsx'] },
      proxy: {
        '/api': `http://${proxyHost}:${port}`,
        '/ws': {
          target: `ws://${proxyHost}:${port}`,
          ws: true
        },
        '/shell': {
          target: `ws://${proxyHost}:${port}`,
          ws: true
        }
      }
    },
    optimizeDeps: {
      exclude: ['sciwrid-toolkit']
    },
    build: {
      outDir: 'dist',
      chunkSizeWarningLimit: 1000,
      rollupOptions: {
        output: {
          manualChunks: {
            'vendor-react': ['react', 'react-dom', 'react-router-dom'],
            'vendor-codemirror': [
              '@uiw/react-codemirror',
              '@codemirror/lang-css',
              '@codemirror/lang-html',
              '@codemirror/lang-javascript',
              '@codemirror/lang-json',
              '@codemirror/lang-markdown',
              '@codemirror/lang-python',
              '@codemirror/theme-one-dark'
            ],
            'vendor-xterm': ['@xterm/xterm', '@xterm/addon-fit', '@xterm/addon-clipboard', '@xterm/addon-webgl']
          }
        }
      }
    }
  }
})
