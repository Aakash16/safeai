import { isDeepStrictEqual } from 'node:util';

export function normalizeUsage(input) {
  const groups = new Map();
  const issues = [];
  for (const row of input) {
    const day = new Date(row.date);
    const validDate = /^\d{4}-\d{2}-\d{2}$/.test(row.date)
      && Number.isFinite(+day) && day.toISOString().slice(0, 10) === row.date;
    if (!validDate || typeof row.service !== 'string' || !row.service.trim()
        || typeof row.region !== 'string' || !row.region.trim()
        || !Number.isSafeInteger(row.requests) || row.requests < 0
        || !Number.isSafeInteger(row.errors) || row.errors < 0 || row.errors > row.requests) {
      issues.push({ kind: 'invalid-row', date: row.date, service: row.service });
      continue;
    }

    const service = row.service.trim().toLowerCase();
    const key = JSON.stringify([row.date, service, row.region]);
    const candidates = groups.get(key) ?? [];
    candidates.push({ row, canonical: row.service === service });
    groups.set(key, candidates);
  }

  const rows = [];
  for (const candidates of groups.values()) {
    const normalized = [];
    for (const { row, canonical } of candidates) {
      const service = row.service.trim().toLowerCase();
      const record = { ...row, service };
      const matching = normalized.find(candidate => isDeepStrictEqual(candidate.record, record));
      if (matching) {
        matching.canonical ||= canonical;
        issues.push({ kind: 'duplicate', date: row.date, service });
      } else {
        normalized.push({ record, canonical });
      }
    }

    const first = normalized[0].record;
    const canonical = normalized.filter(candidate => candidate.canonical);
    const winner = normalized.length === 1 ? normalized[0] : canonical.length === 1 ? canonical[0] : null;
    if (normalized.length > 1) {
      issues.push({ kind: 'conflict', date: first.date, service: first.service });
    }
    if (!winner) continue;

    const { record } = winner;
    if (!Number.isFinite(record.p95_ms) || record.p95_ms < 0) record.p95_ms = null;
    if (record.cost_usd < 0) {
      issues.push({ kind: 'negative-cost', date: record.date, service: record.service });
    }
    rows.push(record);
  }
  rows.sort((a, b) => a.date.localeCompare(b.date) || a.service.localeCompare(b.service));
  return { rows, issues };
}

export function summarizeUsage(rows) {
  if (!rows.length) return { requests: null, errors: null, errorRate: null };

  let requests = 0;
  let errors = 0;
  for (const row of rows) {
    requests += row.requests;
    errors += row.errors;
  }
  return { requests, errors, errorRate: requests ? 100 * errors / requests : null };
}

function medianDailyP95(rows) {
  const values = rows.map(row => row.p95_ms).filter(Number.isFinite).sort((a, b) => a - b);
  if (!values.length) return null;
  const middle = Math.floor(values.length / 2);
  return values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2;
}

export function compareLatency(current, previous) {
  const beforeMs = medianDailyP95(previous);
  const afterMs = medianDailyP95(current);
  if (beforeMs === null || beforeMs <= 0 || afterMs === null) return null;

  return { beforeMs, afterMs, relativeRise: (afterMs - beforeMs) / beforeMs };
}
