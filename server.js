import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { UsageReport } from './usage-report.js';

function sendJson(response, status, data) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(data));
}

export function createApp() {
  const assets = new Map([
    ['/', { file: 'index.html', type: 'text/html' }],
    ['/dashboard.js', { file: 'dashboard.js', type: 'text/javascript' }],
    ['/fonts/Geist.woff2', { file: 'fonts/Geist.woff2', type: 'font/woff2' }],
    ['/fonts/GeistMono.woff2', { file: 'fonts/GeistMono.woff2', type: 'font/woff2' }],
    ['/fonts/OFL.txt', { file: 'fonts/OFL.txt', type: 'text/plain' }]
  ].map(([route, { file, type }]) => [route, {
    body: readFileSync(new URL('./public/' + file, import.meta.url)),
    type: type.startsWith('text/') ? type + '; charset=utf-8' : type
  }]));
  const input = JSON.parse(readFileSync(new URL('./service-usage.json', import.meta.url), 'utf8'));
  const report = new UsageReport(input);

  return createServer((request, response) => {
    const url = URL.parse(request.url, 'http://localhost');
    if (!url) return sendJson(response, 400, { error: 'Invalid request target' });
    const asset = assets.get(url.pathname);
    if (request.method === 'GET' && asset) {
      response.writeHead(200, { 'Content-Type': asset.type });
      return response.end(asset.body);
    }
    if (request.method !== 'GET' || url.pathname !== '/api/usage') {
      return response.writeHead(404).end();
    }
    const data = report.build(url.searchParams);
    sendJson(response, data.error ? 400 : 200, data);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT ?? 3000);
  const server = createApp().listen(port, '127.0.0.1', () => {
    console.log('Dashboard at http://127.0.0.1:' + server.address().port);
  });
}
