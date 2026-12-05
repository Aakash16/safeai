import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApp } from '../server.js';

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
  assert.match(await response.text(), /<select id="service"/);
  const script = await fetch(base + '/dashboard.js');
  assert.equal(script.status, 200);
  assert.match(script.headers.get('content-type'), /text\/javascript/);
});
