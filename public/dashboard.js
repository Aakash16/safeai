const byId = id => document.getElementById(id);
const selector = byId('service');
const form = byId('filters');
const fromInput = byId('from');
const toInput = byId('to');
const queryInput = byId('query');
const status = byId('status');
const results = byId('results');
const integer = new Intl.NumberFormat('en');
const signed = new Intl.NumberFormat('en', { maximumFractionDigits: 2, signDisplay: 'exceptZero' });
const count = value => value === null ? '—' : integer.format(value);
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
  const filters = new URLSearchParams();
  if (service) filters.set('service', service);
  if (fromInput.value) filters.set('from', fromInput.value);
  if (toInput.value) filters.set('to', toInput.value);
  if (queryInput.value.trim()) filters.set('q', queryInput.value.trim());
  try {
    const response = await fetch('/api/usage?' + filters, { signal: controller.signal });
    const data = await response.json();
    if (controller.signal.aborted) return;
    if (!response.ok) {
      status.textContent = data.error ?? 'Could not load usage. Try again.';
      return;
    }
    if (selector.options.length === 1) {
      for (const id of data.services) selector.add(new Option(id, id));
      for (const input of [fromInput, toInput]) {
        input.min = data.bounds.from;
        input.max = data.bounds.to;
      }
      fromInput.value = data.window.from;
      toInput.value = data.window.to;
    }
    byId('period').textContent = data.window.from + ' to ' + data.window.to;
    byId('errors').textContent = count(data.summary.errors);
    byId('rate').textContent = rate(data.summary.errorRate);
    byId('change').textContent = 'Vs. previous period · ' +
      (data.summary.change === null ? '—' : signed.format(data.summary.change) + ' pp');
    const topFailed = byId('top-failed');
    topFailed.hidden = !data.summary.topFailedService;
    topFailed.textContent = data.summary.topFailedService ? 'Most failures · ' + data.summary.topFailedService : '';
    const latency = data.summary.worstLatency;
    byId('latency').textContent = latency
      ? integer.format(latency.beforeMs) + ' -> ' + integer.format(latency.afterMs) + ' ms'
      : '—';
    const latencyService = byId('latency-service');
    latencyService.hidden = !latency;
    latencyService.textContent = latency?.service ?? '';
    renderRows(byId('services'), data.serviceRows.map(row => [
      row.service, count(row.requests), count(row.errors), rate(row.errorRate)
    ]));
    const callout = byId('degradation');
    const degradation = data.degradation;
    callout.hidden = !degradation;
    if (degradation) {
      callout.textContent = degradation.service + ' error rate rose from '
        + rate(degradation.previousErrorRate) + ' to ' + rate(degradation.errorRate)
        + ' (' + signed.format(degradation.change) + ' pp). Investigate this service first.';
    }
    byId('detail').hidden = !service || data.dailyRows.length === 0;
    renderRows(byId('daily'), data.dailyRows.map(row => [
      row.date, row.region, count(row.requests), count(row.errors), rate(row.errorRate),
      row.p95Ms === null ? '—' : integer.format(row.p95Ms) + ' ms'
    ]));
    byId('quality').hidden = !data.dataQuality.length;
    byId('issues').replaceChildren(...data.dataQuality.map(issue => {
      const item = document.createElement('li');
      item.textContent = [issue.date, issue.service, notes[issue.kind]].filter(Boolean).join(' · ');
      return item;
    }));
    const hasResults = data.serviceRows.length > 0;
    status.textContent = hasResults ? '' : 'No services match the filters.';
    results.hidden = !hasResults;
  } catch {
    if (!controller.signal.aborted) status.textContent = 'Could not load usage. Refresh to retry.';
  }
}

form.addEventListener('submit', event => {
  event.preventDefault();
  loadUsage();
});
selector.addEventListener('change', () => {
  if (form.reportValidity()) loadUsage();
});
loadUsage();
