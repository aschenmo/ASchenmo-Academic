import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';

const host = process.env.TAURI_DEV_HOST;
const logFile = path.resolve(__dirname, 'debug.log');
const logDir = path.resolve(__dirname, '.debug');

function ensureLogDir() {
  try {
    fs.mkdirSync(logDir, { recursive: true });
  } catch {
    // ignore
  }
}

function debugLogPlugin(): Plugin {
  return {
    name: 'agw-debug-log',
    configureServer(server) {
      ensureLogDir();
      server.middlewares.use((req, res, next) => {
        if (!req.url?.startsWith('/__debug_log')) return next();

        if (req.method === 'GET') {
          try {
            const text = fs.existsSync(logFile)
              ? fs.readFileSync(logFile, 'utf8')
              : '';
            const lines = text.trim() ? text.trim().split('\n') : [];
            const tail = lines.slice(-200);
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ count: lines.length, lines: tail }));
          } catch (e) {
            res.statusCode = 500;
            res.end(JSON.stringify({ error: String(e) }));
          }
          return;
        }

        if (req.method === 'DELETE') {
          try {
            fs.writeFileSync(logFile, '');
            res.end('ok');
          } catch (e) {
            res.statusCode = 500;
            res.end(String(e));
          }
          return;
        }

        if (req.method === 'POST') {
          const chunks: Buffer[] = [];
          req.on('data', (c) => chunks.push(Buffer.from(c)));
          req.on('end', () => {
            try {
              const raw = Buffer.concat(chunks).toString('utf8');
              const entry = JSON.parse(raw) as {
                ts?: string;
                level?: string;
                scope?: string;
                message?: string;
                data?: unknown;
              };
              const line = JSON.stringify({
                ...entry,
                receivedAt: new Date().toISOString(),
              });
              fs.appendFileSync(logFile, line + '\n');
              // also daily ndjson
              const day = new Date().toISOString().slice(0, 10);
              fs.appendFileSync(path.join(logDir, `${day}.ndjson`), line + '\n');
              res.end('ok');
            } catch (e) {
              res.statusCode = 400;
              res.end(String(e));
            }
          });
          return;
        }

        res.statusCode = 405;
        res.end('method not allowed');
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), debugLogPlugin()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || true,
    hmr: host
      ? { protocol: 'ws', host, port: 1421 }
      : undefined,
    watch: { ignored: ['**/src-tauri/**', '**/debug.log', '**/.debug/**'] },
  },
});
