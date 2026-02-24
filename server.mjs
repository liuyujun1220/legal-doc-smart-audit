/**
 * 生产环境部署用：提供前端静态资源 + 联网检索 /api/iqs-search 代理，便于多人通过同一网址访问且功能可用。
 * 使用：先执行 npm run build，再执行 npm start（或 node server.mjs）。
 */
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(__dirname, 'dist');
const PORT = Number(process.env.PORT) || 3000;
const IQS_TARGET = 'https://cloud-iqs.aliyuncs.com/search/llm';

function getMimeType(ext) {
  const map = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json',
    '.ico': 'image/x-icon',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.woff2': 'font/woff2',
  };
  return map[ext] || 'application/octet-stream';
}

function serveFile(res, filePath) {
  const ext = path.extname(filePath);
  res.setHeader('Content-Type', getMimeType(ext));
  fs.createReadStream(filePath).pipe(res);
}

function proxyIqsSearch(req, res) {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', async () => {
    const body = Buffer.concat(chunks);
    const key = req.headers['x-api-key'] || (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const headers = {
      'Content-Type': 'application/json',
      'X-API-Key': key,
      'Authorization': `Bearer ${key}`,
    };
    try {
      const r = await fetch(IQS_TARGET, {
        method: 'POST',
        headers,
        body,
      });
      const text = await r.text();
      res.writeHead(r.status, { 'Content-Type': 'application/json' });
      res.end(text);
    } catch (e) {
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: '代理请求失败: ' + (e.message || e) }));
    }
  });
}

const server = http.createServer((req, res) => {
  const url = req.url?.split('?')[0] || '/';

  if (req.method === 'POST' && url === '/api/iqs-search') {
    proxyIqsSearch(req, res);
    return;
  }

  let filePath = path.join(DIST, url === '/' ? 'index.html' : url);
  if (!filePath.startsWith(DIST)) {
    res.writeHead(403).end();
    return;
  }
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      filePath = path.join(DIST, 'index.html');
      fs.stat(filePath, (e2, s2) => {
        if (e2 || !s2?.isFile()) {
          res.writeHead(404).end('Not Found');
          return;
        }
        serveFile(res, filePath);
      });
      return;
    }
    serveFile(res, filePath);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`法律文书智能审校 已启动: http://0.0.0.0:${PORT}`);
  console.log(`本机访问: http://localhost:${PORT}`);
  console.log(`局域网访问: http://<本机IP>:${PORT} （多人可分享此地址）`);
});
