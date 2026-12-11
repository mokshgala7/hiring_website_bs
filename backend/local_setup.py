"""Bootstrap one private administrator credential and one real local preview invitation."""

import csv
import io
import os
import secrets
from pathlib import Path
from db import LOCAL, ROOT, connection, password_hash, uid, digest, now
from datetime import timedelta
from manage import migrate

if not LOCAL or os.environ["PUBLIC_ORIGIN"] != "http://localhost:5174":
    raise SystemExit("Use this helper only with the local preview configuration.")
migrate()
state = ROOT.parent / ".local"
state.mkdir(exist_ok=True, mode=0o700)


def private(path, text):
    with os.fdopen(
        os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w"
    ) as f:
        f.write(text)


with connection() as c:
    if not c.execute("select 1 from hiring.admins limit 1").fetchone():
        pw = secrets.token_urlsafe(24)
        private(
            state / "admin-login.txt", "Username: recruitment\nPassword: " + pw + "\n"
        )
        c.execute(
            "insert into hiring.admins values('recruitment',%s)", (password_hash(pw),)
        )
    if not (state / "preview-invitation.csv").exists():
        version = c.execute(
            "select id from hiring.versions order by created desc limit 1"
        ).fetchone()["id"]
        token = secrets.token_urlsafe(32)
        name, email = "Preview Candidate", "preview@example.invalid"
        c.execute(
            "insert into hiring.invitations(id,version,name,email,token,expires) values(%s,%s,%s,%s,%s,%s)",
            (uid(), version, name, email, digest(token), now() + timedelta(days=7)),
        )
        data = io.StringIO()
        w = csv.writer(data)
        w.writerow(["name", "email", "assessment_link"])
        w.writerow([name, email, os.environ["PUBLIC_ORIGIN"] + "/test/" + token])
        private(state / "preview-invitation.csv", data.getvalue())
print(
    "Local setup ready. See .local/admin-login.txt and .local/preview-invitation.csv."
)
