import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeUsage, summarizeUsage } from '../backend/usage.js';

const payment = {
  date: '2026-10-19', service: 'payments-api', region: 'ap-south-1',
  requests: 100, errors: 2, p95_ms: null, cost_usd: 1
};

test('duplicate and case-conflicting rows do not inflate traffic', () => {
  const collision = { ...payment, service: 'Payments-API', requests: 800 };
  const result = normalizeUsage([collision, payment, { ...payment }]);
  assert.deepEqual(result.rows, [payment]);
  assert.deepEqual(result.issues.map(issue => issue.kind).sort(), ['conflict', 'duplicate']);
});

test('error rate uses total traffic and is unavailable with zero requests', () => {
  assert.deepEqual(summarizeUsage([{ requests: 10, errors: 8 }, { requests: 90, errors: 2 }]),
    { requests: 100, errors: 10, errorRate: 10 });
  assert.deepEqual(summarizeUsage([{ requests: 0, errors: 0 }]),
    { requests: 0, errors: 0, errorRate: null });
});
