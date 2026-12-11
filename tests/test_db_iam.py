import logging
from types import SimpleNamespace
import db


def test_iam_token_and_fresh_connection_kwargs(monkeypatch, caplog):
    tokens = iter(["token-1", "token-2"])
    calls = []

    class FakeRDS:
        def generate_db_auth_token(self, **kwargs):
            calls.append(kwargs)
            return next(tokens)

    monkeypatch.setenv("DB_HOST", "example.cluster-identifier.ap-south-1.rds.amazonaws.com")
    monkeypatch.setenv("DB_PORT", "5432")
    monkeypatch.setenv("DB_NAME", "postgres")
    monkeypatch.setenv("DB_USER", "postgres")
    monkeypatch.setenv("DB_REGION", "ap-south-1")

    import boto3

    monkeypatch.setattr(
        boto3,
        "client",
        lambda service, region_name=None: FakeRDS()
        if (service == "rds" and region_name == "ap-south-1")
        else None,
    )

    with caplog.at_level(logging.DEBUG):
        first = db._iam_connect_kwargs()
        second = db._iam_connect_kwargs()

    assert calls == [
        {
            "DBHostname": "example.cluster-identifier.ap-south-1.rds.amazonaws.com",
            "Port": 5432,
            "DBUsername": "postgres",
        },
        {
            "DBHostname": "example.cluster-identifier.ap-south-1.rds.amazonaws.com",
            "Port": 5432,
            "DBUsername": "postgres",
        },
    ]
    assert first["password"] == "token-1"
    assert second["password"] == "token-2"
    assert first["sslmode"] == "require"
    assert first["user"] == "postgres"
    assert first["dbname"] == "postgres"
    assert first["host"] == "example.cluster-identifier.ap-south-1.rds.amazonaws.com"
    assert first["port"] == 5432
    assert "token-1" not in caplog.text
    assert "token-2" not in caplog.text


def test_iam_pool_config(monkeypatch):
    monkeypatch.setattr(db, "USE_IAM", True)
    pool = db._build_pool()
    try:
        assert pool.conninfo == ""
        assert callable(pool.kwargs)
        assert pool._check is db.ConnectionPool.check_connection
        assert pool.max_lifetime == 600
    finally:
        pool.close()
    assert isinstance(SimpleNamespace(local=db.LOCAL), SimpleNamespace)
