# Verification

## Executed on December 11, 2026

| Check | Result |
| --- | --- |
| PostgreSQL-backed FastAPI integration suite | 14 passed. The installed TestClient adapter issued a dependency deprecation warning. |
| Chrome end-to-end suite | 4 passed. A candidate journey with simulated devices, separate camera and microphone denial cases, and a staff dashboard/import journey. |
| Frontend production build | TypeScript check and Vite bundle succeeded. |
| AWS infrastructure | cfn-lint validated the SAM template locally. |
| Local readiness | Vite serves the welcome screen, proxies the API, and the health endpoint queries PostgreSQL. |

The API suite covers bulk issuance, non-consuming previews, invalid/expired invitations, concurrent starts, cross-browser isolation, registration and permissions, stable randomisation, revisions, persisted review flags, immutable assessment versions, scores at both sides of the threshold, deadline reconciliation while disconnected, event deduplication, staff grading, replacement, export escaping and session termination.

The browser journey verifies the email-link homepage, disabled Start Assessment before successful checks, audio and video interruptions, sound count, ABC elimination, marked-question review and return, timed round transitions, offline autosave retry, refresh recovery and lockout after submission. Browser permission denials and audio amplitude are simulated for reproducibility. Actual camera/microphone behavior across supported browsers remains a production acceptance check.

## k6 results

Four local Uvicorn workers, eight database connections maximum per worker, PostgreSQL 16 on the same Mac and k6 1.4.2. Each virtual user receives a unique synthetic invitation, looks it up, starts, resumes, saves 10 MCQs, qualifies, starts the written round, saves five responses and submits. These are compressed API journeys with short think times. Media processing and physical browser peripherals are covered separately.

| Concurrent users | Completed assessments | HTTP requests | Failed HTTP requests | Request p95 |
| ---: | ---: | ---: | ---: | ---: |
| 50 | 50 | 1,050 | 0 | 26 ms |
| 100 | 100 | 2,100 | 0 | 57 ms |
| 250 | 250 | 5,250 | 0 | 149 ms |
| 500 | 500 | 10,500 | 0 | 318 ms |
| 1,000 | 982 | 20,640 | 18 (0.087%) | 625 ms |

The final stress run failed the all-journeys-complete assertion. All 18 failures were connection resets on the initial invitation request. An earlier 1,000-user run recorded 63 resets. The logs identify the failing connection phase; they do not establish a precise operating-system or database limit. Earlier runs at 50 through 500 also completed. Inspect `.local/final-*.json` for the per-request summary and `.local/final-*.log` for k6 output. AWS, API Gateway, geographic network latency and Supabase quotas require staging measurement.

## Repeat locally

Start the local database via the README. Create the isolated test and load databases once:

```sh
createdb -h /tmp -p 55439 beyondsure_test
createdb -h /tmp -p 55439 beyondsure_load
source .venv/bin/activate
set -a
source .env
set +a
export DATABASE_URL='postgresql:///beyondsure_test?host=/tmp&port=55439'
pytest -q tests
npm --prefix frontend run build
```

The API suite provisions test-only staff accounts. For Chrome tests, keep the following test services running in separate terminals from the project root, using the same virtual environment:

```sh
ENVIRONMENT=local PUBLIC_ORIGIN=http://localhost:5176 DATABASE_URL='postgresql:///beyondsure_test?host=/tmp&port=55439' .venv/bin/uvicorn app:app --app-dir backend --port 8176 --no-access-log
HIRING_UI_PORT=5176 HIRING_API_ORIGIN=http://127.0.0.1:8176 npm --prefix frontend run dev
```

Run `cd frontend && npx playwright test` with Chrome installed. The suite uses Chrome's fake device and permission flags, and a test-only analyser signal. Keep test data separate from the preview and production databases.

For k6, use a fresh synthetic batch for every run. In the first terminal:

```sh
export ENVIRONMENT=local PUBLIC_ORIGIN=http://localhost:5174 DB_POOL_SIZE=8
export DATABASE_URL='postgresql:///beyondsure_load?host=/tmp&port=55439'
.venv/bin/python backend/manage.py migrate
.venv/bin/uvicorn app:app --app-dir backend --port 8175 --workers 4 --no-access-log
```

In a second terminal with the same environment, use an installed k6 executable:

```sh
for count in 50 100 250 500 1000
do
  .venv/bin/python load/prepare.py "$count" || exit 1
  VUS="$count" k6 run --summary-export=".local/result-$count.json" load/scenario.js
done
```

The load fixture contains one-time synthetic tokens and scoring keys solely for test traffic. It is created under the private, ignored local state directory.

