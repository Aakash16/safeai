import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { compareLatency, normalizeUsage, summarizeUsage } from './usage.js';

const MIN_DEGRADATION_PP = 0.25;

function daysBefore(date, days) {
  const day = new Date(date);
  day.setUTCDate(day.getUTCDate() - days);
  return day.toISOString().slice(0, 10);
}

function isDate(value) {
  const parsed = new Date(value);
  return /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(+parsed) && parsed.toISOString().slice(0, 10) === value;
}

function rateChange(current, previous) {
  return current === null || previous === null ? null : current - previous;
}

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
  const { rows, issues } = normalizeUsage(input);
  const services = [...new Set(rows.map(row => row.service))].sort();
  const bounds = { from: rows[0].date, to: rows.at(-1).date };
  const observed = new Set(rows.map(row => row.date + '/' + row.service));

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
    const service = url.searchParams.get('service');
    if (service !== null && !services.includes(service)) {
      return sendJson(response, 400, { error: 'Unknown service' });
    }
    const query = url.searchParams.get('q')?.trim().toLowerCase() ?? '';
    const to = url.searchParams.get('to') ?? bounds.to;
    if (!isDate(to) || to < bounds.from || to > bounds.to) {
      return sendJson(response, 400, { error: 'Choose an end date within the dataset.' });
    }
    const defaultStart = daysBefore(to, 6);
    const from = url.searchParams.get('from') ?? (defaultStart < bounds.from ? bounds.from : defaultStart);
    if (!isDate(from) || from < bounds.from || from > to) {
      return sendJson(response, 400, { error: 'Choose a start date within the dataset on or before the end date.' });
    }

    const window = { from, to };
    const length = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
    const previousWindow = { from: daysBefore(from, length), to: daysBefore(from, 1) };
    const hasComparison = previousWindow.from >= bounds.from;
    const matches = row => (service === null || row.service === service) && (!query || (typeof row.service === 'string' && row.service.includes(query)));
    const selectedServices = services.filter(id => matches({ service: id }));
    const selectedRows = rows.filter(row => row.date >= from && row.date <= to && matches(row));
    const previous = hasComparison
      ? rows.filter(row => row.date >= previousWindow.from && row.date <= previousWindow.to && matches(row))
      : [];
    const summary = summarizeUsage(selectedRows);
    const change = rateChange(summary.errorRate, summarizeUsage(previous).errorRate);
    let worstLatency = null;
    const serviceRows = selectedServices.map(id => {
      const currentServiceRows = selectedRows.filter(row => row.service === id);
      const previousServiceRows = previous.filter(row => row.service === id);
      const current = summarizeUsage(currentServiceRows);
      const previousErrorRate = summarizeUsage(previousServiceRows).errorRate;
      const latency = compareLatency(currentServiceRows, previousServiceRows);
      if (latency && latency.relativeRise > (worstLatency?.relativeRise ?? 0)) {
        worstLatency = { service: id, ...latency };
      }
      return { service: id, ...current, previousErrorRate, change: rateChange(current.errorRate, previousErrorRate) };
    }).sort((a, b) => (b.errors ?? -1) - (a.errors ?? -1));
    const topService = serviceRows[0];
    const topFailedService = topService?.errors > 0 ? topService.service : null;
    const degradation = serviceRows.reduce((largest, row) =>
      row.change >= MIN_DEGRADATION_PP && row.change > (largest?.change ?? 0)
        ? row : largest, null);

    const qualityStart = hasComparison ? previousWindow.from : from;
    const dataQuality = issues.filter(issue => issue.date >= qualityStart && issue.date <= to && matches(issue));
    for (let date = qualityStart; date <= to; date = daysBefore(date, -1)) {
      for (const id of selectedServices) {
        if (!observed.has(date + '/' + id)) {
          dataQuality.push({ kind: 'missing-observation', date, service: id });
        }
      }
    }
    const dailyRows = service === null ? [] : selectedRows.map(row => ({
      date: row.date, service: row.service, region: row.region,
      requests: row.requests, errors: row.errors, p95Ms: row.p95_ms,
      errorRate: summarizeUsage([row]).errorRate
    }));
    sendJson(response, 200, {
      services, bounds, window, previousWindow, summary: { ...summary, change, topFailedService, worstLatency },
      serviceRows, dailyRows, dataQuality, degradation
    });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT ?? 3000);
  const server = createApp().listen(port, '127.0.0.1', () => {
    console.log('Dashboard at http://127.0.0.1:' + server.address().port);
  });
}
