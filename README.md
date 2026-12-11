# BeyondSure Hiring Website

The candidate homepage is at [localhost:5174](http://localhost:5174/). The [recruitment dashboard](http://localhost:5174/admin) manages candidates, assessments and invitations.

## Run locally

Install Python 3.12 or newer, Node.js 22 or newer with npm, and PostgreSQL 16 command-line tools. From this folder run:

```sh
bash scripts/start-local.sh
```

This creates a private local PostgreSQL cluster under `.local/postgres`, migrates the hiring database, seeds the supplied question bank and starts the API and Vite with live reload. If the preview is already running, open its URL directly. Ctrl+C stops the web processes started by the script. To stop the dedicated database once finished, run `pg_ctl -D .local/postgres stop`.

The first local setup creates a randomly generated admin password in `.local/admin-login.txt` and a sample candidate URL in `.local/preview-invitation.csv`. Both are private to this checkout. The sample invitation follows real assessment rules and can be consumed.

[Start a fresh local demo](http://localhost:5174/api/local-demo) creates a new practice invitation on each visit. Reload the assessment page to resume the current attempt.

## Issue the campaign

1. Sign in to **Admin → Assessments**. Choose the version to distribute. Save edits as a new immutable version.
2. Open **Invitations** and select that version. Upload a candidate CSV with exactly the headers `name,email`, or paste its contents. An import supports up to 2,000 rows.
3. Click **Generate links and download CSV**. Keep this file for the email team. Each row includes the candidate name, email and personal homepage URL. Only token hashes are stored, so the original URLs can only be downloaded at issuance.
4. Each recipient sees the same branded homepage with their assigned details. They complete registration, verify local media and acknowledge the instructions on that page. **Start Assessment** consumes their invitation and starts the first deadline in one transaction.
5. Use **Candidates** to inspect responses, monitoring counts and elapsed time, grade each written question with its rubric, record the recruitment decision or export CSV/XLSX. A replacement invitation requires a reason and revokes the original.

Localhost URLs work on the computer running the site. Generate the real distribution CSV after the production hostname is live and the production candidate list is available.

## Migrate Aurora PostgreSQL (IAM authentication)

Ensure your AWS CLI session is authenticated (`aws sts get-caller-identity --profile beyondsure`) and the Python virtual environment has `boto3` (`pip install -r backend/requirements-dev.txt`). Then run the Aurora IAM migration command:

```sh
.venv/bin/python backend/manage.py migrate-aurora --profile beyondsure
```

This generates a temporary RDS IAM authentication token without printing it, connects over TLS (`sslmode=require`), applies the SQL migrations (starting with `backend/migrations/001.sql`), and seeds `backend/bank.json`. Optional flags (`--host`, `--port`, `--dbname`, `--user`, `--region`) default to the Aurora cluster settings (`example.cluster-identifier.ap-south-1.rds.amazonaws.com`, port `5432`, database `postgres`, user `postgres`, region `ap-south-1`). To provision a staff account over IAM authentication, pass `--iam`:

```sh
.venv/bin/python backend/manage.py admin --iam --profile beyondsure --username recruitment
```

## Project files

| Path | Contents |
| --- | --- |
| `frontend/src/` | Welcome, registration, devices, SAT round workspace, timers, review and recruitment dashboard |
| `frontend/public/beyondsure.png` | Official supplied logo |
| `backend/app.py`, `engine.py`, `admin.py` | Candidate API, transitions and staff operations |
| `backend/db.py`, `config.py`, `manage.py` | Connections, data validation, migration and account commands |
| `backend/migrations/`, `backend/bank.json` | PostgreSQL schema and 15 seeded questions |
| `tests/`, `frontend/e2e/`, `load/` | API tests, Chrome workflow tests and k6 scenarios |
| `infra/template.yaml` | AWS SAM stack |
| `.env.example`, `scripts/` | Local configuration and startup |

See [architecture](ARCHITECTURE.md), [schema](DATABASE_SCHEMA.md), [security](SECURITY.md), [AWS deployment](DEPLOYMENT_GUIDE.md), [test results](TESTING.md) and the [implementation report](DEVELOPMENT_LOG.md).

