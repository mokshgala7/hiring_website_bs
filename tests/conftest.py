import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
assert (
    os.environ.get("ENVIRONMENT") == "local"
    and "beyondsure_test?" in os.environ["DATABASE_URL"]
), "Point tests to the dedicated beyondsure_test database."
import pytest
from fastapi.testclient import TestClient
from app import app, ORIGIN
from db import connection, password_hash
from manage import migrate

HEAD = {"Origin": ORIGIN, "X-Assessment-Request": "1"}


@pytest.fixture(scope="session", autouse=True)
def setup():
    migrate()
    with connection() as c:
        c.execute(
            "insert into hiring.admins values('fixture',%s) on conflict(username) do update set password=excluded.password",
            (password_hash("local-test-fixture"),),
        )
        c.execute(
            "insert into hiring.admins values('browser-fixture',%s) on conflict(username) do update set password=excluded.password",
            (password_hash("local-test-fixture"),),
        )


@pytest.fixture
def client():
    return TestClient(app, headers=HEAD)


@pytest.fixture(scope="session")
def admin():
    client = TestClient(app, headers=HEAD)
    assert (
        client.post(
            "/api/admin/login",
            json={"username": "fixture", "password": "local-test-fixture"},
        ).status_code
        == 200
    )
    return client
