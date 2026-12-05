# SafeAI Operations Dashboard

A take-home project for an operations lead reviewing 30 days of usage across eight services. The dashboard is designed to answer which service needs investigation and how many requests failed.

## Run locally

With Node.js 22.1.0 or later, run `npm start` and open http://127.0.0.1:3000. Run `npm test` for the unit and HTTP integration suites. No dependency installation is required.

## Dashboard

The default view covers all services for the seven calendar days ending on the latest date in the [supplied dataset](https://hiring.safeai.global/datasets/service-usage.json). A service selector scopes the summary and reveals daily detail. Use the inclusive date range and case-insensitive service name search to narrow the view. The service table ranks services by failed requests. A callout highlights the largest increase in error rate among matching services when it reaches at least 0.25 percentage points.

| Metric | Calculation |
| --- | --- |
| Failed requests | Sum of errors in the selected window |
| Error rate | Total errors divided by total requests, displayed as a percentage |
| Change in error rate | Current rate minus the preceding equal-length period’s rate, in percentage points |

## Architecture

One Node.js process serves a static HTML, CSS, and JavaScript dashboard and a same-origin JSON API. It loads and normalizes the bundled dataset at startup. `GET /api/usage` returns the overview and `GET /api/usage?service=search` returns the selected service and its daily records. The API also accepts `from` and `to` in `YYYY-MM-DD` format and `q` for service name search. A comparison is unavailable when the full preceding period falls outside the dataset or has zero traffic.

## Data handling

- Collapse exact duplicates before computing totals.
- Normalize service IDs. For the Oct 19 `payments-api` collision, keep the record with the canonical spelling and flag the conflict and missing gateway observation.
- Keep request and error counts when latency is missing. Show latency only for individual observations.
- Flag negative cost as ambiguous. Reliability calculations use request and error counts.
- Sort records by date and show unavailable rates when request volume is zero.

## Verification

Unit tests cover duplicate and collision handling, weighted error rates, and zero-request periods. HTTP integration tests cover the overview, service filters, date windows, search, the degradation callout, and the supplied dataset’s naming conflict. With more time, show the daily error-rate trend beside the degradation callout.
