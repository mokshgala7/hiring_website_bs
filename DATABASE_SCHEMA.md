# PostgreSQL schema

Run `python backend/manage.py migrate` with the project virtual environment active and `DATABASE_URL` set to the dedicated database. This idempotently creates the private `hiring` schema and seeds the supplied ten MCQs and five written prompts.

| Relation | Purpose and integrity |
| --- | --- |
| assessments | Stable identity and title |
| versions | Immutable settings and parent assessment |
| questions | Version-owned bank entries with kind and display position. JSONB stores the prompt, named options, key and staff guidance as a single immutable document. |
| invitations | Candidate identity at issuance, version, unique token digest, expiration, replacement reason and previous invitation |
| attempts | Unique invitation, unique browser-session digest, registration snapshot, current stage, deadlines, round timestamps, qualification and staff review |
| items | One row per attempt/question pair, position, stable option permutation, answer, mark-for-review flag, eliminated options and revision |
| events | Unique request ID, owning attempt, event type, reported observation time and server receipt time |
| evaluations | Composite foreign key to the candidate’s item, four bounded rubric scores and reviewer comments |
| admins / admin_sessions | Password hash plus salt and expiring hashed staff sessions |
| audit | Time, actor, action and target ID |
| rate_limits | Expiring shared counters for sign-in and monitoring requests |

Indexes cover token/session lookup, available questions, expiring rounds and event aggregation. Replacement revokes the prior invitation without removing historical answers. Recruitment outcomes remain independent of assessment scores. Retention cleanup cascades from expired invitation records to attempts, answers, events and grades. The audit log contains identifiers and administrative action metadata.

