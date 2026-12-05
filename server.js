import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { normalizeUsage, summarizeUsage } from './usage.js';

function daysBefore(date, days) {
  const day = new Date(date);
  day.setUTCDate(day.getUTCDate() - days);
  return day.toISOString().slice(0, 10);
}

function sendJson(response, status, data) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(data));
}

export function createApp() {
  const assets = new Map([
    ['/', { file: 'index.html', type: 'text/html' }],
    ['/dashboard.js', { file: 'dashboard.js', type: 'text/javascript' }]
  ].map(([route, { file, type }]) => [route, {
    body: readFileSync(new URL('./public/' + file, import.meta.url)),
    type
  }]));
  const input = JSON.parse(readFileSync(new URL('./service-usage.json', import.meta.url), 'utf8'));
  const { rows, issues } = normalizeUsage(input);
  const services = [...new Set(rows.map(row => row.service))].sort();
  const to = rows.at(-1).date;
  const window = { from: daysBefore(to, 6), to };
  const previousWindow = { from: daysBefore(to, 13), to: daysBefore(to, 7) };
  const current = rows.filter(row => row.date >= window.from);
  const previous = rows.filter(row => row.date >= previousWindow.from && row.date <= previousWindow.to);
  const dataQuality = issues.filter(issue => issue.date >= previousWindow.from && issue.date <= to);
  const observed = new Set(rows.map(row => row.date + '/' + row.service));
  for (let offset = 0; offset < 14; offset++) {
    const date = daysBefore(to, offset);
    for (const service of services) {
      if (!observed.has(date + '/' + service)) dataQuality.push({ kind: 'missing-observation', date, service });
    }
  }

  return createServer((request, response) => {
    const url = new URL(request.url, 'http://localhost');
    const asset = assets.get(url.pathname);
    if (request.method === 'GET' && asset) {
      response.writeHead(200, { 'Content-Type': asset.type + '; charset=utf-8' });
      return response.end(asset.body);
    }
    if (request.method !== 'GET' || url.pathname !== '/api/usage') {
      return response.writeHead(404).end();
    }
    const service = url.searchParams.get('service');
    if (service !== null && !services.includes(service)) {
      return sendJson(response, 400, { error: 'Unknown service' });
    }
    const matches = row => service === null || row.service === service;
    const selectedRows = current.filter(matches);
    const summary = summarizeUsage(selectedRows);
    const prior = summarizeUsage(previous.filter(matches));
    const change = summary.errorRate === null || prior.errorRate === null
      ? null : summary.errorRate - prior.errorRate;
    const serviceRows = (service === null ? services : [service]).map(id => ({
      service: id, ...summarizeUsage(selectedRows.filter(row => row.service === id))
    })).sort((a, b) => b.errors - a.errors);
    const dailyRows = service === null ? [] : selectedRows.map(row => ({
      date: row.date, service: row.service, region: row.region,
      requests: row.requests, errors: row.errors, p95Ms: row.p95_ms,
      errorRate: summarizeUsage([row]).errorRate
    }));
    sendJson(response, 200, {
      services, window, previousWindow, summary: { ...summary, change }, serviceRows, dailyRows,
      dataQuality: dataQuality.filter(matches)
    });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT ?? 3000);
  const server = createApp().listen(port, '127.0.0.1', () => {
    console.log('Dashboard at http://127.0.0.1:' + server.address().port);
  });
}
