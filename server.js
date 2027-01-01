import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(__dirname, 'dist');

const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

const server = http.createServer((req, res) => {
  const reqPath = (req.url || '/').split('?')[0];
  const relPath = reqPath === '/' ? 'index.html' : reqPath.replace(/^[/\\]+/, '');
  const safePath = path.normalize(relPath).replace(/^(\.\.[/\\])+/, '');
  const candidate = path.join(DIST_DIR, safePath);

  fs.readFile(candidate, (err, content) => {
    if (err) {
      if (err.code === 'ENOENT') {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('404 Not Found');
      } else {
        res.writeHead(500);
        res.end('Server Error: ' + err.code);
      }
      return;
    }

    const ext = path.extname(candidate).toLowerCase();
    const contentType = mimeTypes[ext] || 'application/octet-stream';
    const cacheControl =
      reqPath.startsWith('/frames/') || reqPath.startsWith('/assets/')
        ? 'public, max-age=31536000, immutable'
        : 'public, max-age=3600';

    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': cacheControl,
    });
    res.end(content);
  });
});

const PORT = Number(process.env.PORT) || 5173;
server.listen(PORT, () => {
  console.log(`Production preview server listening on http://localhost:${PORT}`);
});
