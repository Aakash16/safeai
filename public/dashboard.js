const byId = id => document.getElementById(id);
const selector = byId('service');
const status = byId('status');
const results = byId('results');
const integer = new Intl.NumberFormat('en');
const signed = new Intl.NumberFormat('en', { maximumFractionDigits: 2, signDisplay: 'exceptZero' });
const rate = value => value === null ? '—' : value.toFixed(2) + '%';
const notes = {
  'conflict': 'Conflicting observations',
  'duplicate': 'Duplicate observation removed',
  'invalid-row': 'Invalid observation excluded',
  'negative-cost': 'Negative cost recorded',
  'missing-observation': 'Missing observation'
};
let activeRequest;

function renderRows(target, rows) {
  target.replaceChildren(...rows.map(values => {
    const row = document.createElement('tr');
    for (const value of values) row.insertCell().textContent = value;
    return row;
  }));
}

async function loadUsage() {
  activeRequest?.abort();
  const controller = new AbortController();
  activeRequest = controller;
  status.textContent = 'Loading usage…';
  results.hidden = true;
  const service = selector.value;
  const query = service ? '?' + new URLSearchParams({ service }) : '';
  try {
    const response = await fetch('/api/usage' + query, { signal: controller.signal });
    if (!response.ok) throw new Error('Usage request failed');
    const data = await response.json();
    if (controller.signal.aborted) return;
    if (selector.options.length === 1) {
      for (const id of data.services) selector.add(new Option(id, id));
    }
    byId('period').textContent = data.window.from + ' to ' + data.window.to;
    byId('errors').textContent = integer.format(data.summary.errors);
    byId('rate').textContent = rate(data.summary.errorRate);
    byId('change').textContent = data.summary.change === null ? '—' : signed.format(data.summary.change) + ' pp';
    renderRows(byId('services'), data.serviceRows.map(row => [
      row.service, integer.format(row.requests), integer.format(row.errors), rate(row.errorRate)
    ]));
    byId('detail').hidden = !service;
    renderRows(byId('daily'), data.dailyRows.map(row => [
      row.date, row.region, integer.format(row.requests), integer.format(row.errors), rate(row.errorRate),
      row.p95Ms === null ? '—' : integer.format(row.p95Ms) + ' ms'
    ]));
    byId('quality').hidden = !data.dataQuality.length;
    byId('issues').replaceChildren(...data.dataQuality.map(issue => {
      const item = document.createElement('li');
      item.textContent = [issue.date, issue.service, notes[issue.kind]].filter(Boolean).join(' · ');
      return item;
    }));
    status.textContent = '';
    results.hidden = false;
  } catch {
    if (!controller.signal.aborted) status.textContent = 'Could not load usage. Refresh to retry.';
  }
}

selector.addEventListener('change', loadUsage);
loadUsage();
