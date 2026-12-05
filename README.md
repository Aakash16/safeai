# SafeAI Operations Dashboard

A take-home project for an operations lead reviewing 30 days of usage across eight services. The dashboard is designed to answer which service needs investigation and how many requests failed.

## Tech stack

- Node.js 22.1.0 or later using the built-in HTTP server and WHATWG URL API
- Plain HTML, CSS, and browser JavaScript
- Self-hosted [Geist 1.9.2](https://www.npmjs.com/package/geist/v/1.9.2) variable fonts under the [SIL Open Font License](public/fonts/OFL.txt)
- Bundled JSON dataset loaded into memory at startup
- Node’s built-in test runner for unit and HTTP integration tests

## Set up and run

1. Install Node.js 22.1.0 or later. The server uses `URL.parse()`, introduced in 22.1.0.
2. Clone the repository and enter the project directory.

   ```sh
   git clone https://github.com/Aakash16/safeai.git
   cd safeai
   ```

3. Run `npm start` and open [the local dashboard](http://127.0.0.1:3000). The app has no external dependencies to install.
4. Run `npm test` from the project directory to run the test suite.

## Dashboard

The default view covers all services for the seven calendar days ending on the latest date in the [supplied dataset](https://hiring.safeai.global/datasets/service-usage.json). A service selector scopes the summary and reveals daily detail. Use the inclusive date range and case-insensitive service name search to narrow the view. The service table ranks services by failed requests. A callout highlights the largest increase in error rate among matching services when it reaches at least 0.25 percentage points.

| Metric | Calculation |
| --- | --- |
| Error rate | Total errors divided by total requests, with the change from the preceding equal-length period shown in percentage points |
| Failed requests | Total errors in the selected window, with the service contributing the most failures |
| Worst latency | Service with the largest positive relative rise in median daily p95, shown as previous median -> current median in ms |

The latency comparison divides the change in median daily p95 by the previous median. It ignores missing p95 values and shows `—` when no matching service has a positive rise with values in both periods and a nonzero baseline.

## Architecture

One Node.js process serves a static HTML, CSS, and JavaScript dashboard and a same-origin JSON API. It loads and normalizes the bundled dataset at startup. `GET /api/usage` returns the overview and `GET /api/usage?service=search` returns the selected service and its daily records. The API also accepts `from` and `to` in `YYYY-MM-DD` format and `q` for service name search. A comparison is unavailable when the full preceding period falls outside the dataset or has zero traffic.

## Data handling

- Collapse exact duplicates before computing totals.
- Normalize service IDs. For the Oct 19 `payments-api` collision, keep the record with the canonical spelling and flag the conflict and missing gateway observation.
- Keep request and error counts when latency is missing. Show individual observations in daily detail and compare available observations using medians in the latency card.
- Flag negative cost as ambiguous. Reliability calculations use request and error counts.
- Sort records by date and show unavailable rates when request volume is zero.

## Assumptions

- The reader checks reliability first. Cost reporting is out of scope.
- "Today" is the latest date in the dataset, not the current date.
- The default 7-day window covers one full weekly traffic cycle. Shorter ranges are noisier.
- The 0.25 percentage point alert threshold is a judgment call, not an agreed SLO. Real thresholds should be set per service.
- The alert covers error rate only and names one service. The separate latency card shows the largest relative rise in median daily p95.
- The Oct 19 `Payments-API` row conflicts with the canonical `payments-api` row and is excluded. Its volume, latency and cost suggest it is the missing `web-gateway` record, but this is unconfirmed.
- p95 values are daily observations and are not averaged into a period p95.
- The data is a static file loaded at startup. The app runs locally and has no authentication.

## Verification

Unit tests cover duplicate and collision handling, weighted error rates, and zero-request periods. HTTP integration tests cover the overview, service filters, date windows, search, the degradation callout, the summary cards, and the supplied dataset’s naming conflict. With more time, show the daily error-rate trend beside the degradation callout.
