import argparse
import getpass
import json
import os
from config import Settings

DEFAULT_AURORA_HOST = "example.cluster-identifier.ap-south-1.rds.amazonaws.com"
DEFAULT_AURORA_PORT = "5432"
DEFAULT_AURORA_DB = "postgres"
DEFAULT_AURORA_USER = "postgres"
DEFAULT_AURORA_REGION = "ap-south-1"


def _configure_iam_env(args):
    os.environ["DB_AUTH_MODE"] = "iam"
    os.environ["DB_HOST"] = args.host or os.getenv("DB_HOST") or DEFAULT_AURORA_HOST
    os.environ["DB_PORT"] = str(args.port or os.getenv("DB_PORT") or DEFAULT_AURORA_PORT)
    os.environ["DB_NAME"] = args.dbname or os.getenv("DB_NAME") or DEFAULT_AURORA_DB
    os.environ["DB_USER"] = args.user or os.getenv("DB_USER") or DEFAULT_AURORA_USER
    os.environ["DB_REGION"] = (
        args.region
        or os.getenv("DB_REGION")
        or os.getenv("AWS_REGION")
        or DEFAULT_AURORA_REGION
    )
    if args.profile:
        os.environ["AWS_PROFILE"] = args.profile


def migrate():
    from db import ROOT, connection, create_version

    with connection() as c:
        c.execute("select pg_advisory_xact_lock(84209031)")
        c.execute("create schema if not exists hiring")
        c.execute(
            "create table if not exists hiring.migrations(name text primary key, applied timestamptz default now())"
        )
        for migration in sorted((ROOT / "migrations").glob("*.sql")):
            if not c.execute(
                "select 1 from hiring.migrations where name=%s", (migration.name,)
            ).fetchone():
                c.execute(migration.read_text())
                c.execute(
                    "insert into hiring.migrations(name) values(%s)", (migration.name,)
                )
        if not c.execute("select 1 from hiring.versions limit 1").fetchone():
            create_version(
                c,
                "Recruitment Assessment",
                Settings().model_dump(),
                json.loads((ROOT / "bank.json").read_text()),
            )


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument(
        "action", choices=["migrate", "migrate-aurora", "admin", "reconcile"]
    )
    p.add_argument("--username", default="recruitment")
    p.add_argument("--iam", action="store_true")
    p.add_argument("--host")
    p.add_argument("--port", type=int)
    p.add_argument("--dbname")
    p.add_argument("--user")
    p.add_argument("--region")
    p.add_argument("--profile")
    a = p.parse_args()
    if a.action == "migrate-aurora" or a.iam:
        _configure_iam_env(a)
    if a.action in ("migrate", "migrate-aurora"):
        migrate()
        if a.action == "migrate-aurora":
            print("Aurora migration and question bank seed complete.")
    elif a.action == "admin":
        from db import audit, connection, password_hash

        password = os.getenv("BOOTSTRAP_PASSWORD") or getpass.getpass(
            "New administrator password: "
        )
        if len(password) < 14:
            p.error("Use at least 14 characters")
        with connection() as c:
            c.execute(
                "insert into hiring.admins values(%s,%s) on conflict(username) do update set password=excluded.password",
                (a.username, password_hash(password)),
            )
            c.execute(
                "delete from hiring.admin_sessions where username=%s", (a.username,)
            )
            audit(c, a.username, "admin credential provisioned", a.username)
    else:
        from engine import reconcile

        reconcile()
