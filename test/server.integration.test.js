import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApp } from '../backend/server.js';

async function start(t) {
  const server = createApp().listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
  }));
  await once(server, 'listening');
  return 'http://127.0.0.1:' + server.address().port;
}

test('overview serves ranked services and the latest dataset week', async t => {
  const base = await start(t);
  const response = await fetch(base + '/api/usage');
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.deepEqual(data.window, { from: '2026-10-24', to: '2026-10-30' });
  assert.equal(data.services.length, 8);
  assert.equal(data.serviceRows[0].service, 'search');
  assert.equal(data.summary.errors, data.serviceRows.reduce((sum, row) => sum + row.errors, 0));
});

test('selecting a service scopes summaries and includes daily observations', async t => {
  const base = await start(t);
  const response = await fetch(base + '/api/usage?service=search');
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.deepEqual(data.serviceRows.map(row => row.service), ['search']);
  assert.equal(data.dailyRows.length, 7);
  assert.ok(data.dailyRows.every(row => row.service === 'search'));
  assert.equal(data.dailyRows.at(-1).errors, 9911);
  assert.equal(data.summary.errors, data.dailyRows.reduce((sum, row) => sum + row.errors, 0));
});

test('unknown service returns a client error', async t => {
  const base = await start(t);
  const response = await fetch(base + '/api/usage?service=unknown');
  assert.equal(response.status, 400);
});

test('dashboard serves a page with the service filter and its client script', async t => {
  const base = await start(t);
  const response = await fetch(base + '/');
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /text\/html/);
  const html = await response.text();
  for (const id of ['service', 'from', 'to', 'query', 'degradation']) {
    assert.ok(html.includes('id="' + id + '"'));
  }
  const script = await fetch(base + '/dashboard.js');
  assert.equal(script.status, 200);
  assert.match(script.headers.get('content-type'), /text\/javascript/);
});

test('date range is inclusive and uses the preceding equal-length period', async t => {
  const base = await start(t);
  const response = await fetch(base + '/api/usage?service=search&from=2026-10-29&to=2026-10-30');
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.deepEqual(data.dailyRows.map(row => row.date), ['2026-10-29', '2026-10-30']);
  assert.deepEqual(data.previousWindow, { from: '2026-10-27', to: '2026-10-28' });
  assert.equal(data.summary.errors, 18397);
  assert.equal((await fetch(base + '/api/usage?from=2026-10-30&to=2026-10-29')).status, 400);
  assert.equal((await fetch(base + '/api/usage?from=2026-10-32&to=2026-10-30')).status, 400);
});

test('service search is case insensitive and returns an empty result for no match', async t => {
  const base = await start(t);
  const data = await (await fetch(base + '/api/usage?q=PAYMENTS')).json();
  assert.deepEqual(data.serviceRows.map(row => row.service), ['payments-api']);
  assert.equal(data.summary.errors, data.serviceRows[0].errors);
  const empty = await (await fetch(base + '/api/usage?q=no-match')).json();
  assert.deepEqual(empty.serviceRows, []);
  assert.equal(empty.summary.errorRate, null);
});

test('overview highlights the largest increase in error rate', async t => {
  const base = await start(t);
  const data = await (await fetch(base + '/api/usage')).json();
  assert.equal(data.degradation.service, 'search');
  assert.ok(data.degradation.change > 0);
  assert.equal(data.degradation.change, data.degradation.errorRate - data.degradation.previousErrorRate);
  const earliest = await (await fetch(base + '/api/usage?from=2026-10-01&to=2026-10-07')).json();
  assert.equal(earliest.degradation, null);
  assert.equal(earliest.summary.change, null);
});

test('date filtering exposes the supplied dataset conflict and missing observation', async t => {
  const base = await start(t);
  const data = await (await fetch(base + '/api/usage?from=2026-10-19&to=2026-10-19')).json();
  assert.equal(data.serviceRows.find(row => row.service === 'payments-api').requests, 95398);
  assert.ok(data.dataQuality.some(issue => issue.kind === 'conflict' && issue.service === 'payments-api'));
  assert.ok(data.dataQuality.some(issue => issue.kind === 'missing-observation' && issue.service === 'web-gateway'));
});

test('malformed request target returns 400 and the server stays available', async t => {
  const base = await start(t);
  const malformed = await fetch(base + '//', { signal: AbortSignal.timeout(1000) });
  assert.equal(malformed.status, 400);
  assert.deepEqual(await malformed.json(), { error: 'Invalid request target' });

  const healthy = await fetch(base + '/api/usage');
  assert.equal(healthy.status, 200);
  await healthy.json();
});

test('a positive change below 0.25 percentage points does not trigger a callout', async t => {
  const base = await start(t);
  const data = await (await fetch(base + '/api/usage?service=auth-api')).json();
  assert.ok(data.summary.change > 0 && data.summary.change < 0.25);
  assert.equal(data.degradation, null);
});

test('missing observations leave request and failure counts unavailable', async t => {
  const base = await start(t);
  const date = 'from=2026-10-19&to=2026-10-19';
  const overview = await (await fetch(base + '/api/usage?' + date)).json();
  const gateway = overview.serviceRows.find(row => row.service === 'web-gateway');
  assert.equal(gateway.requests, null);
  assert.equal(gateway.errors, null);

  const selected = await (await fetch(base + '/api/usage?service=web-gateway&' + date)).json();
  assert.equal(selected.summary.requests, null);
  assert.equal(selected.summary.errors, null);
  assert.deepEqual(selected.dailyRows, []);
});

test('summary identifies the services with the most failures and worst latency rise', async t => {
  const base = await start(t);
  const data = await (await fetch(base + '/api/usage')).json();
  assert.equal(data.summary.topFailedService, 'search');
  assert.deepEqual(data.summary.worstLatency, {
    service: 'search', beforeMs: 264, afterMs: 1102, relativeRise: (1102 - 264) / 264
  });
});

test('latency comparison ignores null observations and needs a prior period', async t => {
  const base = await start(t);
  const filtered = await (await fetch(base + '/api/usage?service=media-resize&from=2026-10-05&to=2026-10-06')).json();
  assert.deepEqual(filtered.summary.worstLatency, {
    service: 'media-resize', beforeMs: 388.5, afterMs: 436, relativeRise: (436 - 388.5) / 388.5
  });
  const missing = await (await fetch(base + '/api/usage?service=media-resize&from=2026-10-05&to=2026-10-05')).json();
  assert.equal(missing.summary.worstLatency, null);
  const first = await (await fetch(base + '/api/usage?from=2026-10-01&to=2026-10-01')).json();
  assert.equal(first.summary.worstLatency, null);
});

test('dashboard serves both self-hosted WOFF2 fonts and their OFL license', async t => {
  const base = await start(t);
  for (const name of ['Geist', 'GeistMono']) {
    const response = await fetch(base + '/fonts/' + name + '.woff2');
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'font/woff2');
    assert.equal(Buffer.from(await response.arrayBuffer()).subarray(0, 4).toString(), 'wOF2');
  }
  const license = await fetch(base + '/fonts/OFL.txt');
  assert.equal(license.status, 200);
  assert.match(await license.text(), /SIL OPEN FONT LICENSE/);
});
