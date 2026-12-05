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

/** Builds filtered reports from a normalized snapshot loaded once at startup. */
export class UsageReport {
  #rows;
  #issues;
  #services;
  #bounds;
  #observed;

  constructor(input) {
    const { rows, issues } = normalizeUsage(input);
    this.#rows = rows;
    this.#issues = issues;
    this.#services = [...new Set(rows.map(row => row.service))].sort();
    this.#bounds = { from: rows[0].date, to: rows.at(-1).date };
    this.#observed = new Set(rows.map(row => row.date + '/' + row.service));
  }

  /** Accepts URLSearchParams and returns a report or a filter validation error. */
  build(params) {
    const rows = this.#rows;
    const services = this.#services;
    const bounds = this.#bounds;
    const service = params.get('service');
    if (service !== null && !services.includes(service)) {
      return { error: 'Unknown service' };
    }
    const query = params.get('q')?.trim().toLowerCase() ?? '';
    const to = params.get('to') ?? bounds.to;
    if (!isDate(to) || to < bounds.from || to > bounds.to) {
      return { error: 'Choose an end date within the dataset.' };
    }
    const defaultStart = daysBefore(to, 6);
    const from = params.get('from') ?? (defaultStart < bounds.from ? bounds.from : defaultStart);
    if (!isDate(from) || from < bounds.from || from > to) {
      return { error: 'Choose a start date within the dataset on or before the end date.' };
    }

    const window = { from, to };
    const length = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
    const previousWindow = { from: daysBefore(from, length), to: daysBefore(from, 1) };
    const hasComparison = previousWindow.from >= bounds.from;
    const matches = id => (service === null || id === service)
      && (!query || (typeof id === 'string' && id.includes(query)));
    const selectedServices = services.filter(matches);
    const selectedRows = rows.filter(row => row.date >= from && row.date <= to && matches(row.service));
    const previous = hasComparison
      ? rows.filter(row => row.date >= previousWindow.from && row.date <= previousWindow.to && matches(row.service))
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
    const dataQuality = this.#qualityNotes(qualityStart, to, matches, selectedServices);
    const dailyRows = service === null ? [] : selectedRows.map(row => ({
      date: row.date, service: row.service, region: row.region,
      requests: row.requests, errors: row.errors, p95Ms: row.p95_ms,
      errorRate: summarizeUsage([row]).errorRate
    }));
    return {
      services, bounds, window, previousWindow, summary: { ...summary, change, topFailedService, worstLatency },
      serviceRows, dailyRows, dataQuality, degradation
    };
  }

  #qualityNotes(qualityStart, to, matches, selectedServices) {
    const dataQuality = this.#issues.filter(issue => issue.date >= qualityStart && issue.date <= to && matches(issue.service));
    for (let date = qualityStart; date <= to; date = daysBefore(date, -1)) {
      for (const id of selectedServices) {
        if (!this.#observed.has(date + '/' + id)) {
          dataQuality.push({ kind: 'missing-observation', date, service: id });
        }
      }
    }
    return dataQuality;
  }
}
