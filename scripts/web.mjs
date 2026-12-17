import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public');

const types = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.md': 'text/plain; charset=utf-8'
};

async function handle(req, res) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405);
        res.end();
        return;
    }

    const pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
    const filename = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));

    if (!filename.startsWith(root + path.sep)) {
        res.writeHead(403);
        res.end();
        return;
    }

    try {
        const data = await fs.readFile(filename);

        res.writeHead(200, {
            'Content-Type': types[path.extname(filename)] ?? 'application/octet-stream',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff'
        });
        res.end(req.method === 'HEAD' ? undefined : data);
    } catch {
        res.writeHead(404, {'Content-Type': 'text/plain'});
        res.end('Not found. Run deployment before opening the DApp.');
    }
}

export function startWeb(port = 5173) {
    const server = http.createServer((req, res) => {
        handle(req, res).catch(() => {
            res.writeHead(400);
            res.end();
        });
    });

    server.listen(port, '127.0.0.1', () => console.log('Carpool DApp: http://127.0.0.1:' + port));
    return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
    startWeb();
