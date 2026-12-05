# SafeAI Operations Dashboard

A take-home project for an operations lead reviewing 30 days of usage across eight services. The dashboard is designed to answer which service needs investigation and how many requests failed.

## Tech stack

- Node.js 22.1.0 or later using the built-in HTTP server and WHATWG URL API
- Plain HTML, CSS, and browser JavaScript
- Self-hosted [Geist 1.9.2](https://www.npmjs.com/package/geist/v/1.9.2) variable fonts under the [SIL Open Font License](ui/fonts/OFL.txt)
- Bundled JSON dataset loaded into memory at startup
- Node’s built-in test runner for unit and HTTP integration tests

## Set up and run

1. Install Node.js 22.1.0 or later. The server uses `URL.parse()`, introduced in 22.1.0.
2. Clone the repository and enter the project directory.

   ```sh
   git clone https://github.com/Aakash16/safeai.git
   cd safeai
   ```

3. Run `./scripts/run-local.sh` or `npm start`, then open [the local dashboard](http://127.0.0.1:3000). There are no external dependencies to install. Set `PORT` before either command to use a different port, for example `PORT=3100 npm start`.
4. Run `npm test` from the project directory to run the test suite.

## Dashboard

The default view covers all services for the seven calendar days ending on the latest date in the [supplied dataset](https://hiring.safeai.global/datasets/service-usage.json). A service selector scopes the summary and reveals daily detail. Use the inclusive date range and case-insensitive service name search to narrow the view. The service table ranks services by failed requests. A callout highlights the largest increase in error rate among matching services when it reaches at least 0.25 percentage points.

| Metric | Calculation |
| --- | --- |
| Error rate | Total errors divided by total requests, with the change from the preceding equal-length period shown in percentage points |
| Failed requests | Total errors in the selected window, with the service contributing the most failures |
| Worst latency | Service with the largest positive relative rise in median daily p95, shown as previous median -> current median in ms |

The latency comparison divides the change in median daily p95 by the previous median. It ignores missing p95 values and shows `—` when no matching service has a positive rise with values in both periods and a nonzero baseline.

## Screenshots and use cases

### Triage the week across all services

Start with the default seven-day overview. The service ranking shows where failures are concentrated. The alert identifies `search`, whose error rate rose from 0.84% to 2.70%.

![Weekly overview with the error-rate alert, summary cards, and ranked service table](docs/screenshots/weekly-overview.jpg)

### Investigate a single service

Select `search` to see its daily requests, failures, error rate, and p95 latency. The latency card compares median daily p95 across the two periods, from 264 ms to 1,102 ms.

![Search service detail with the latency comparison and daily breakdown](docs/screenshots/service-investigation.jpg)

### Check a gap before interpreting the numbers

Select `web-gateway` and set both dates to October 19, 2026. The dashboard shows unavailable counts and lists the missing observation under Data quality notes.

![Web-gateway with unavailable counts and an expanded missing-observation note](docs/screenshots/missing-observation.jpg)

## Architecture

Browser code and assets live in `ui/`. The HTTP server, bundled dataset, and report logic live in `backend/`. One Node.js process serves the dashboard and its same-origin JSON API. The server reads the static dataset once at startup. Filter changes send a new request to the API, and the browser cancels superseded requests so stale results cannot overwrite newer ones.

| File | Responsibility |
| --- | --- |
| `backend/server.js` | HTTP routing, static assets, and JSON responses |
| `backend/usage-report.js` | `UsageReport` owns the normalized snapshot and builds date windows, rankings, comparisons, and data quality notes |
| `backend/usage.js` | Pure functions for normalization, weighted error rates, and latency medians |
| `ui/index.html` | Dashboard markup, responsive layout, and light-theme tokens |
| `ui/dashboard.js` | `Dashboard` owns filter events, request cancellation, and rendering for cards, tables, and data quality notes |
| `scripts/run-local.sh` | Starts the backend and UI together from any working directory |

### API

`GET /api/usage` returns the default overview. Query parameters can be combined.

| Parameter | Meaning |
| --- | --- |
| `service` | Exact service ID. Adds daily observations for that service. |
| `from`, `to` | Inclusive dataset dates in `YYYY-MM-DD` format. |
| `q` | Case-insensitive substring match on service names. |

For example, use `/api/usage?service=search&from=2026-10-29&to=2026-10-30`.

Unknown service IDs and invalid dates return HTTP 400 with a JSON error message. Missing counts and unavailable comparisons use `null`, displayed as `—` in the dashboard. The comparison uses the preceding equal-length period when it fits inside the dataset.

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
