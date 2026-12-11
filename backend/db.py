import atexit
import hashlib
import os
import secrets
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

from psycopg.rows import dict_row
from psycopg.types.json import Jsonb
from psycopg_pool import ConnectionPool

ROOT = Path(__file__).resolve().parent
LOCAL = os.getenv("ENVIRONMENT") == "local"
USE_IAM = not LOCAL or os.getenv("DB_AUTH_MODE") == "iam"


def _db_settings():
    host = os.environ["DB_HOST"]
    port = int(os.getenv("DB_PORT", "5432"))
    dbname = os.getenv("DB_NAME", "postgres")
    user = os.getenv("DB_USER", "postgres")
    region = (
        os.getenv("DB_REGION")
        or os.getenv("AWS_REGION")
        or os.getenv("AWS_DEFAULT_REGION")
    )
    return host, port, dbname, user, region


def generate_iam_token():
    """Return a short-lived AWS RDS IAM authentication token without logging it."""
    import boto3

    host, port, _, user, region = _db_settings()
    client_kwargs = {"region_name": region} if region else {}
    rds = boto3.client("rds", **client_kwargs)
    return rds.generate_db_auth_token(
        DBHostname=host,
        Port=port,
        DBUsername=user,
    )


def _iam_connect_kwargs():
    """Build psycopg connection parameters with a fresh IAM token for each new connection."""
    host, port, dbname, user, _ = _db_settings()
    return {
        "host": host,
        "port": port,
        "dbname": dbname,
        "user": user,
        "password": generate_iam_token(),
        "sslmode": "require",
        "row_factory": dict_row,
        "prepare_threshold": None,
    }


def _build_pool():
    max_size = int(os.getenv("DB_POOL_SIZE", "3"))
    if not USE_IAM:
        return ConnectionPool(
            os.environ["DATABASE_URL"],
            min_size=0,
            max_size=max_size,
            open=False,
            kwargs={"row_factory": dict_row, "prepare_threshold": None},
            timeout=10,
        )
    return ConnectionPool(
        "",
        min_size=0,
        max_size=max_size,
        open=False,
        kwargs=_iam_connect_kwargs,
        check=ConnectionPool.check_connection,
        max_lifetime=600,
        timeout=float(os.getenv("DB_POOL_TIMEOUT", "25")),
    )


pool = _build_pool()

atexit.register(pool.close)


def connection():
    pool.open()
    return pool.connection()


def uid():
    return str(uuid4())


def now():
    return datetime.now(timezone.utc)


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def password_hash(value, salt=None):
    salt = salt or secrets.token_hex(16)
    key = hashlib.scrypt(value.encode(), salt=salt.encode(), n=16384, r=8, p=1)
    return salt + "." + key.hex()


def audit(c, actor, action, target):
    c.execute(
        "insert into hiring.audit(actor,action,target) values(%s,%s,%s)",
        (actor, action, str(target)),
    )


def create_version(c, title, config, questions, assessment=None):
    if not assessment:
        assessment = uid()
        c.execute("insert into hiring.assessments values(%s,%s)", (assessment, title))
    version = uid()
    c.execute(
        "insert into hiring.versions(id,assessment,config) values(%s,%s,%s)",
        (version, assessment, Jsonb(config)),
    )
    for pos, q in enumerate(questions):
        c.execute(
            "insert into hiring.questions values(%s,%s,%s,%s,%s)",
            (uid(), version, q["kind"], pos, Jsonb(q)),
        )
    return version
