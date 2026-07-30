var __assign = (this && this.__assign) || function () {
    __assign = Object.assign || function(t) {
        for (var s, i = 1, n = arguments.length; i < n; i++) {
            s = arguments[i];
            for (var p in s) if (Object.prototype.hasOwnProperty.call(s, p))
                t[p] = s[p];
        }
        return t;
    };
    return __assign.apply(this, arguments);
};
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
var host = process.env.TAURI_DEV_HOST;
var logFile = path.resolve(__dirname, 'debug.log');
var logDir = path.resolve(__dirname, '.debug');
function ensureLogDir() {
    try {
        fs.mkdirSync(logDir, { recursive: true });
    }
    catch (_a) {
        // ignore
    }
}
function debugLogPlugin() {
    return {
        name: 'agw-debug-log',
        configureServer: function (server) {
            ensureLogDir();
            server.middlewares.use(function (req, res, next) {
                var _a;
                if (!((_a = req.url) === null || _a === void 0 ? void 0 : _a.startsWith('/__debug_log')))
                    return next();
                if (req.method === 'GET') {
                    try {
                        var text = fs.existsSync(logFile)
                            ? fs.readFileSync(logFile, 'utf8')
                            : '';
                        var lines = text.trim() ? text.trim().split('\n') : [];
                        var tail = lines.slice(-200);
                        res.setHeader('Content-Type', 'application/json');
                        res.end(JSON.stringify({ count: lines.length, lines: tail }));
                    }
                    catch (e) {
                        res.statusCode = 500;
                        res.end(JSON.stringify({ error: String(e) }));
                    }
                    return;
                }
                if (req.method === 'DELETE') {
                    try {
                        fs.writeFileSync(logFile, '');
                        res.end('ok');
                    }
                    catch (e) {
                        res.statusCode = 500;
                        res.end(String(e));
                    }
                    return;
                }
                if (req.method === 'POST') {
                    var chunks_1 = [];
                    req.on('data', function (c) { return chunks_1.push(Buffer.from(c)); });
                    req.on('end', function () {
                        try {
                            var raw = Buffer.concat(chunks_1).toString('utf8');
                            var entry = JSON.parse(raw);
                            var line = JSON.stringify(__assign(__assign({}, entry), { receivedAt: new Date().toISOString() }));
                            fs.appendFileSync(logFile, line + '\n');
                            // also daily ndjson
                            var day = new Date().toISOString().slice(0, 10);
                            fs.appendFileSync(path.join(logDir, "".concat(day, ".ndjson")), line + '\n');
                            res.end('ok');
                        }
                        catch (e) {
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
            ? { protocol: 'ws', host: host, port: 1421 }
            : undefined,
        watch: { ignored: ['**/src-tauri/**', '**/debug.log', '**/.debug/**'] },
    },
});
