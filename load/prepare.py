"""Prepare synthetic invitations in the dedicated local load database."""

import csv
import json
import os
import secrets
import sys
from datetime import timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
from db import ROOT, connection, digest, now, uid
from manage import migrate

assert (
    os.environ["ENVIRONMENT"] == "local"
    and "beyondsure_load?" in os.environ["DATABASE_URL"]
)
migrate()
n = int(sys.argv[1])
with connection() as c:
    v = c.execute(
        "select id from hiring.versions order by created desc limit 1"
    ).fetchone()["id"]
    tokens = [secrets.token_urlsafe(32) for _ in range(n)]
    with c.cursor() as cur:
        cur.executemany(
            "insert into hiring.invitations(id,version,name,email,token,expires) values(%s,%s,%s,%s,%s,%s)",
            [
                (
                    uid(),
                    v,
                    "Load Fixture",
                    f"fixture{i}@example.invalid",
                    digest(t),
                    now() + timedelta(hours=3),
                )
                for i, t in enumerate(tokens)
            ],
        )
    answers = {
        q["prompt"]: q["correct"]
        for q in json.loads((ROOT / "bank.json").read_text())
        if q["kind"] == "mcq"
    }
out = ROOT.parent / ".local" / "load-fixture.json"
out.write_text(json.dumps({"tokens": tokens, "answers": answers}))
