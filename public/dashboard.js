const byId = id => document.getElementById(id);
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
function renderRows(target, rows) {
  target.replaceChildren(...rows.map(values => {
    const row = document.createElement('tr');
    for (const value of values) row.insertCell().textContent = value;
    return row;
  }));
}

/** Owns filter state, the active request, and rendering for the dashboard. */
class Dashboard {
  #selector = byId('service');
  #form = byId('filters');
  #from = byId('from');
  #to = byId('to');
  #query = byId('query');
  #status = byId('status');
  #results = byId('results');
  #activeRequest;

  start() {
    this.#form.addEventListener('submit', event => {
      event.preventDefault();
      this.#load();
    });
    this.#selector.addEventListener('change', () => {
      if (this.#form.reportValidity()) this.#load();
    });
    this.#load();
  }

  #filters() {
    const filters = new URLSearchParams();
    if (this.#selector.value) filters.set('service', this.#selector.value);
    if (this.#from.value) filters.set('from', this.#from.value);
    if (this.#to.value) filters.set('to', this.#to.value);
    if (this.#query.value.trim()) filters.set('q', this.#query.value.trim());
    return filters;
  }

  async #load() {
    // Only the latest request may update the page after filters change.
    this.#activeRequest?.abort();
    const controller = new AbortController();
    this.#activeRequest = controller;
    this.#status.textContent = 'Loading usage…';
    this.#results.hidden = true;
    const filters = this.#filters();
    try {
      const response = await fetch('/api/usage?' + filters, { signal: controller.signal });
      const data = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok) {
        this.#status.textContent = data.error ?? 'Could not load usage. Try again.';
        return;
      }
      this.#initializeFilters(data);
      this.#render(data, filters.has('service'));
    } catch {
      if (!controller.signal.aborted) this.#status.textContent = 'Could not load usage. Refresh to retry.';
    }
  }

  #initializeFilters({ services, bounds, window }) {
    if (this.#selector.options.length > 1) return;
    for (const id of services) this.#selector.add(new Option(id, id));
    for (const input of [this.#from, this.#to]) {
      input.min = bounds.from;
      input.max = bounds.to;
    }
    this.#from.value = window.from;
    this.#to.value = window.to;
  }

  #render(data, serviceSelected) {
    byId('period').textContent = data.window.from + ' to ' + data.window.to;
    this.#renderSummary(data.summary);
    this.#renderDegradation(data.degradation);
    this.#renderTables(data, serviceSelected);
    this.#renderQuality(data.dataQuality);
    const hasResults = data.serviceRows.length > 0;
    this.#status.textContent = hasResults ? '' : 'No services match the filters. Try a different search.';
    this.#results.hidden = !hasResults;
  }

  #renderSummary(summary) {
    byId('errors').textContent = count(summary.errors);
    byId('rate').textContent = rate(summary.errorRate);
    byId('change').textContent = 'Vs. previous period · ' +
      (summary.change === null ? '—' : signed.format(summary.change) + ' pp');
    const topFailed = byId('top-failed');
    topFailed.hidden = !summary.topFailedService;
    topFailed.textContent = summary.topFailedService ? 'Most failures · ' + summary.topFailedService : '';
    const latency = summary.worstLatency;
    byId('latency').textContent = latency
      ? integer.format(latency.beforeMs) + ' -> ' + integer.format(latency.afterMs) + ' ms'
      : '—';
    const latencyService = byId('latency-service');
    latencyService.hidden = !latency;
    latencyService.textContent = latency?.service ?? '';
  }

  #renderDegradation(degradation) {
    const callout = byId('degradation');
    callout.hidden = !degradation;
    if (!degradation) return;
    callout.textContent = degradation.service + ' error rate rose from '
      + rate(degradation.previousErrorRate) + ' to ' + rate(degradation.errorRate)
      + ' (' + signed.format(degradation.change) + ' pp). Investigate this service first.';
  }

  #renderTables({ serviceRows, dailyRows }, serviceSelected) {
    renderRows(byId('services'), serviceRows.map(row => [
      row.service, count(row.requests), count(row.errors), rate(row.errorRate)
    ]));
    byId('detail').hidden = !serviceSelected || serviceRows.length === 0;
    byId('no-daily').hidden = dailyRows.length > 0;
    byId('daily').closest('.table-wrap').hidden = dailyRows.length === 0;
    renderRows(byId('daily'), dailyRows.map(row => [
      row.date, row.region, count(row.requests), count(row.errors), rate(row.errorRate),
      row.p95Ms === null ? '—' : integer.format(row.p95Ms) + ' ms'
    ]));
  }

  #renderQuality(issues) {
    byId('quality').hidden = !issues.length;
    byId('issues').replaceChildren(...issues.map(issue => {
      const item = document.createElement('li');
      item.textContent = [issue.date, issue.service, notes[issue.kind]].filter(Boolean).join(' · ');
      return item;
    }));
  }
}

new Dashboard().start();
