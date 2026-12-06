'use strict';
/**
 * Local demo/test server (optional — NOT needed for GitHub Pages).
 *   node dev/dev-server.js        ->  http://localhost:8080  (admin: /admin.html, password: dev-password)
 * Runs the real backend/Code.gs against an in-memory fake Google Sheet.
 * "Sent" emails are printed here and saved as HTML in dev/outbox/.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { createBackend } = require('./gas-mock');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'outbox');
const PORT = Number(process.env.PORT || 8080);
const PASSWORD = 'dev-password';
fs.mkdirSync(OUT, { recursive: true });

let n = 0;
const backend = createBackend({
  adminPassword: PASSWORD,
  onMail(m) {
    n++;
    const file = path.join(OUT, `${String(n).padStart(3, '0')}-${m.to.replace(/[^a-z0-9@.]/gi, '_')}.html`);
    fs.writeFileSync(file, m.htmlBody);
    console.log(`\n📧 EMAIL #${n} to ${m.to}\n   Subject: ${m.subject}\n${m.body.split('\n').map((l) => '   ' + l).join('\n')}\n   (HTML saved: ${path.relative(ROOT, file)})`);
  }
});

const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (req.method === 'POST' && url.pathname === '/api') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      let out;
      try {
        const parsed = JSON.parse(body);
        out = JSON.stringify(backend.call(parsed.action, parsed));
      } catch (e) { out = JSON.stringify({ ok: false, error: String(e) }); }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(out);
    });
    return;
  }
  if (url.pathname === '/assets/js/config.js') {
    res.writeHead(200, { 'Content-Type': 'text/javascript' });
    return res.end('window.APP_CONFIG = { API_URL: "/api" };');
  }
  let p = decodeURIComponent(url.pathname);
  if (p === '/') p = '/index.html';
  const file = path.normalize(path.join(ROOT, p));
  if (!file.startsWith(ROOT) || file.includes(path.sep + 'backend' + path.sep) || file.includes(path.sep + 'dev' + path.sep)) {
    res.writeHead(404); return res.end('Not found');
  }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
}).listen(PORT, () => console.log(`Secret Santa dev server: http://localhost:${PORT}   (admin password: ${PASSWORD})`));
