#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
mkdir -p .local
if [[ ! -e .env ]]; then cp .env.example .env; fi
set -a
source .env
set +a
[[ "$ENVIRONMENT" == local && "$PUBLIC_ORIGIN" == http://localhost:5174 ]] || { echo "Use the local development environment for this script."; exit 1; }
if [[ ! -x .venv/bin/python ]]; then python3 -m venv .venv; fi
.venv/bin/python -m pip install -r backend/requirements-dev.txt
if [[ ! -d frontend/node_modules ]]; then npm --prefix frontend ci; fi
if [[ ! -f .local/postgres/PG_VERSION ]]; then initdb -D .local/postgres --auth-local=trust --auth-host=scram-sha-256 > .local/init.log; fi
if ! pg_ctl -D .local/postgres status >/dev/null; then
  pg_ctl -D .local/postgres -l .local/postgres.log -o "-k /tmp -p 55439 -h '' -c unix_socket_permissions=0700" start
fi
if ! psql -h /tmp -p 55439 -d postgres -Atc "select 1 from pg_database where datname='beyondsure'" | grep -qx 1; then createdb -h /tmp -p 55439 beyondsure; fi
.venv/bin/python backend/local_setup.py
.venv/bin/uvicorn app:app --app-dir backend --port 8174 --host 127.0.0.1 --no-access-log --reload --reload-dir backend &
api_pid=$!
trap 'kill "$api_pid" 2>/dev/null || true' EXIT
npm --prefix frontend run dev

