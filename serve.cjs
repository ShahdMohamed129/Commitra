// Local static-file launcher. The application has no backend services.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const files = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/index.html', ['index.html', 'text/html; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['/services.js', ['services.js', 'text/javascript; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']]
]);
const port = Number(process.env.PORT || 4173);
http.createServer((req, res) => {
  const entry = files.get(req.url.split('?')[0]);
  if (!entry) { res.writeHead(404); res.end('Not found'); return; }
  fs.readFile(path.join(__dirname, entry[0]), (err, data) => {
    if (err) { res.writeHead(500); res.end('Unable to read file'); return; }
    res.writeHead(200, { 'Content-Type': entry[1] }); res.end(data);
  });
}).listen(port, '127.0.0.1', () => console.log('Commitra is available at http://127.0.0.1:' + port));
