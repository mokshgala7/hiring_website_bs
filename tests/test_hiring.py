import csv
import io
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4
import pytest
from openpyxl import load_workbook
from fastapi.testclient import TestClient
from app import app
from conftest import HEAD
from db import connection
from engine import reconcile

PROFILE = {
    "mobile": "9876543210",
    "college": "Campus",
    "degree": "BSc",
    "specialisation": "Math",
    "year": 2026,
    "city": "Pune",
}


def invite(admin, name="Test Applicant", n=1):
    v = admin.get("/api/admin/versions").json()[0]["id"]
    data = "name,email\n" + "".join(f"{name},user{i}@example.org\n" for i in range(n))
    res = admin.post("/api/admin/invitations", json={"version": v, "csv": data})
    assert res.status_code == 200, res.text
    return [
        r["assessment_link"].split("/")[-1]
        for r in csv.DictReader(io.StringIO(res.content.decode("utf-8-sig")))
    ]


def browser(token):
    c = TestClient(app, headers=HEAD)
    assert c.post("/api/invitation", json={"token": token}).status_code == 200
    return c


def begin(c, t, **changes):
    return c.post(
        "/api/start",
        json=dict(
            dict(
                token=t,
                profile=PROFILE,
                acknowledged=True,
                camera=True,
                microphone=True,
            ),
            **changes,
        ),
    )


def response(c, q, stage, value):
    return c.post(
        "/api/answer",
        json={
            "qid": q["id"],
            "stage": stage,
            "value": value,
            "revision": q["revision"],
        },
    )


def key(q):
    with connection() as c:
        return c.execute(
            "select data->>'correct' k from hiring.questions where id=%s", (q["id"],)
        ).fetchone()["k"]


def grade_mcq(c, s, n):
    for q in s["questions"][:n]:
        assert response(c, q, "mcq", key(q)).status_code == 200
    return c.post("/api/submit", json={"stage": "mcq"}).json()


def expire(id, minutes=1):
    with connection() as c:
        c.execute(
            "update hiring.attempts set deadline=now()-make_interval(mins=>%s) where id=%s",
            (minutes, id),
        )


def test_bulk_links_and_preview(admin):
    tokens = invite(admin, n=500)
    assert len(set(tokens)) == 500
    for t in [tokens[0], tokens[-1]]:
        a = browser(t)
        b = browser(t)
        assert (
            a.post("/api/invitation", json={"token": t}).json()
            == b.post("/api/invitation", json={"token": t}).json()
        )
    assert a.post("/api/invitation", json={"token": "invalid"}).status_code == 410
    with connection() as c:
        c.execute(
            "update hiring.invitations set expires=now()-interval '1 hour' where email='user499@example.org'"
        )
    assert begin(b, tokens[-1]).status_code == 410


def test_atomic_start_and_refresh(admin):
    token = invite(admin)[0]
    browsers = [browser(token), browser(token)]
    with ThreadPoolExecutor(2) as pool:
        res = list(pool.map(lambda c: begin(c, token), browsers))
    assert sorted(r.status_code for r in res) == [200, 409]
    idx = next(i for i, r in enumerate(res) if r.status_code == 200)
    s = res[idx].json()
    again = browsers[idx].get("/api/session").json()
    assert again["deadline"] == s["deadline"] and again["questions"] == s["questions"]
    assert browsers[1 - idx].get("/api/session").status_code == 401
    assert (
        browsers[1 - idx].post("/api/invitation", json={"token": token}).status_code
        == 410
    )


@pytest.mark.parametrize(
    "change",
    [
        {"camera": False},
        {"microphone": False},
        {"acknowledged": False},
        {"profile": {**PROFILE, "college": ""}},
    ],
)
def test_verification(admin, change):
    t = invite(admin)[0]
    c = browser(t)
    assert begin(c, t, **change).status_code == 422
    assert c.get("/api/session").status_code == 401


def test_randomization_and_isolation(admin):
    x, y = invite(admin, n=2)
    a, b = browser(x), browser(y)
    first, second = begin(a, x).json(), begin(b, y).json()
    assert [q["id"] for q in first["questions"]] != [
        q["id"] for q in second["questions"]
    ]
    opt = {q["id"]: q["options"] for q in second["questions"]}
    assert any(q["options"] != opt[q["id"]] for q in first["questions"])
    q = first["questions"][0]
    assert not {"correct", "guidance"} & q.keys()
    assert response(a, q, "mcq", key(q)).status_code == 200
    assert response(a, q, "mcq", key(q)).status_code == 200
    assert all(not q["answer"] for q in b.get("/api/session").json()["questions"])
    assert a.get("/api/admin/candidates").status_code == 401


@pytest.mark.parametrize("correct,expected", [(7, "closed"), (8, "transition")])
def test_rounds_and_review(admin, correct, expected):
    t = invite(admin)[0]
    c = browser(t)
    s = begin(c, t).json()
    result = grade_mcq(c, s, correct)
    assert result["stage"] == expected and "score" not in result
    if expected == "transition":
        assert (
            c.post("/api/submit", json={"stage": "mcq"}).json()["stage"] == "transition"
        )
        w = c.post("/api/submit", json={"stage": "transition"}).json()
        assert len(w["questions"]) == 5
        q = w["questions"][0]
        assert response(c, q, "written", "Partial response").status_code == 200
        for kind in ["camera", "microphone", "sound", "tab", "fullscreen", "restored"]:
            b = {"id": str(uuid4()), "kind": kind}
            assert c.post("/api/event", json=b).status_code == 200
            c.post("/api/event", json=b)
        assert c.get("/api/session").json()["counts"]["camera"] == 1
        assert (
            c.post("/api/submit", json={"stage": "written"}).json()["stage"]
            == "finished"
        )
        url = f"/api/admin/grade/{s['id']}/{q['id']}"
        assert (
            admin.post(url, json={"marks": [3, 3, 3, 2], "remarks": ""}).status_code
            == 422
        )
        assert (
            admin.post(
                url, json={"marks": [2, 2, 3, 1], "remarks": "Reviewed"}
            ).status_code
            == 200
        )
    assert c.get("/api/session").status_code == 401
    with connection() as db:
        assert (
            db.execute(
                "select score from hiring.attempts where id=%s", (s["id"],)
            ).fetchone()["score"]
            == correct * 10
        )


def test_disconnected_deadlines(admin):
    t = invite(admin)[0]
    c = browser(t)
    s = begin(c, t).json()
    expire(s["id"])
    assert (
        response(c, s["questions"][0], "mcq", key(s["questions"][0])).status_code == 409
    )
    reconcile()
    assert c.get("/api/session").json()["stage"] == "closed"
    t = invite(admin)[0]
    c = browser(t)
    s = begin(c, t).json()
    grade_mcq(c, s, 8)
    expire(s["id"], 30)
    reconcile()
    assert c.get("/api/session").json()["stage"] == "finished"


def test_exports_and_replacement(admin):
    t = invite(admin, name="=FORMULA")[0]
    c = browser(t)
    s = begin(c, t).json()
    rows = admin.get("/api/admin/candidates").json()
    r = next(r for r in rows if r["attempt"] == s["id"])
    assert admin.get("/api/admin/candidate/" + r["id"]).status_code == 200
    repl = admin.post(
        "/api/admin/replace/" + r["id"], json={"reason": "Hardware failure"}
    )
    assert repl.status_code == 200
    assert c.get("/api/session").status_code == 401
    assert "'=FORMULA" in admin.get("/api/admin/export/csv").text
    wb = load_workbook(io.BytesIO(admin.get("/api/admin/export/xlsx").content))
    assert wb.active["A1"].value == "name"


def test_origin_and_admin_guard(client):
    assert client.get("/api/admin/export/csv").status_code == 401
    assert (
        client.post(
            "/api/admin/invitations",
            json={},
            headers={"Origin": "https://other.example"},
        ).status_code
        == 403
    )


def test_review_flags_elimination_and_immutable_versions(admin):
    t = invite(admin)[0]
    c = browser(t)
    s = begin(c, t).json()
    q = s["questions"][0]
    patch = {
        "qid": q["id"],
        "stage": "mcq",
        "value": "",
        "marked": True,
        "eliminated": [q["options"][0]["id"]],
        "revision": 0,
    }
    assert c.post("/api/answer", json=patch).status_code == 200
    stored = c.get("/api/session").json()["questions"][0]
    assert stored["marked"] and stored["eliminated"] == patch["eliminated"]
    original = admin.get("/api/admin/versions").json()[0]
    questions = admin.get("/api/admin/versions/" + original["id"]).json()
    questions[0]["prompt"] += " Updated."
    payload = {
        "assessment": original["assessment"],
        "title": original["title"],
        "config": original["config"],
        "questions": questions,
    }
    version = admin.post("/api/admin/versions", json=payload)
    assert version.status_code == 200
    assert version.json()["version"] != original["id"]
    assert (
        admin.get("/api/admin/versions/" + original["id"]).json()[0]["prompt"]
        != questions[0]["prompt"]
    )
    assert c.get("/api/session").json()["questions"] == [stored, *s["questions"][1:]]


def test_invitation_visit_never_displaces_active_session(admin):
    t, other = invite(admin, n=2)
    c = browser(t)
    s = begin(c, t).json()
    assert c.post("/api/invitation", json={"token": other}).status_code == 200
    assert c.get("/api/session").json()["id"] == s["id"]
    with connection() as db:
        db.execute(
            "update hiring.invitations set expires=now()-interval '1 second' where id=(select invitation from hiring.attempts where id=%s)",
            (s["id"],),
        )
    assert c.post("/api/invitation", json={"token": t}).json() == {"resume": True}
