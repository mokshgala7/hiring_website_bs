# Architecture

Vite serves a same-origin React/TypeScript application. Locally it proxies `/api` to FastAPI. In production CloudFront serves objects from private S3 and forwards API traffic to HTTP API Gateway and a Mangum Lambda. All candidate and recruitment data lives in the private PostgreSQL `hiring` schema. The assessment service has no dependency on the education project.

## Attempt lifecycle

An invitation lookup returns the preassigned identity and settings and establishes a browser credential. An explicit start locks the invitation row, validates registration and device acknowledgements, creates one attempt, persists question and option order and sets a server deadline. An invitation has at most one attempt. Lost start responses can be recovered by the originating browser.

The candidate API authenticates an HttpOnly cookie and scopes every answer and monitoring event to its attempt. Candidates receive their questions, option labels and own responses. Scores, keys, explanations, expected answers, rubrics and decisions are returned through staff routes.

MCQ submission locks the attempt and counts matching stable option IDs. Default qualification is eight correct answers out of ten. Passing starts a configurable three-minute transition. The written round starts on an explicit click or when that transition expires. Both rounds use server timestamps. Late reconciliation advances from the original deadline even when multiple round boundaries have passed.

Each changed answer carries its server revision. Debounced writes, navigation flushes and retries serialize in the browser. Unacknowledged answer drafts survive refresh in session storage. The backend accepts an identical replay after a lost response and rejects a conflicting stale edit. Confirmed submission permanently locks the round.

## Monitoring and capacity

Web Audio computes local RMS amplitude. The defaults are a threshold of 0.12, a sustained 700 milliseconds and a five-second cooldown. A qualifying event increments the visible counter. Long continuous noise can produce at most one event per cooldown. An event never changes qualification. Device loss pauses entry and leaves the deadline running.

A local server worker reconciles deadlines every 30 seconds. EventBridge invokes the same reconciler every minute on AWS. Indexed deadline lookups use row locks and SKIP LOCKED for parallel workers. Separate pooled connections bound database concurrency. The admin dashboard retrieves campaign rows on demand, with client-side filtering suited to this campaign size. Candidate clients synchronize on actions and deadline boundaries.

