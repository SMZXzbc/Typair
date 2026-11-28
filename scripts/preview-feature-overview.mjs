import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// Static preview only: never opens SQLite, loads credentials or starts business APIs.
const root = fileURLToPath(new URL('../web/', import.meta.url));
const port = Number(process.env.FEATURE_PREVIEW_PORT || 4320);
const mime = {'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.ttf':'font/ttf','.json':'application/json; charset=utf-8'};
const server = createServer(async (request, response) => {
  try {
    if (!['GET','HEAD'].includes(request.method)) { response.writeHead(405); return response.end(); }
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    const file = resolve(root, '.' + (pathname === '/' ? '/feature-overview.html' : pathname));
    if (!file.startsWith(root.endsWith(sep) ? root : root + sep)) { response.writeHead(403); return response.end(); }
    const info = await stat(file);
    if (!info.isFile()) { response.writeHead(404); return response.end(); }
    const bytes = request.method === 'HEAD' ? undefined : await readFile(file);
    response.writeHead(200, {'Content-Type':mime[extname(file)] || 'application/octet-stream','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
    response.end(bytes);
  } catch { response.writeHead(404); response.end('Not found'); }
});
server.listen(port, '127.0.0.1', () => { console.log(`Typair feature overview: http://127.0.0.1:${port}/feature-overview.html`); });
process.once('SIGINT', () => server.close());
process.once('SIGTERM', () => server.close());
