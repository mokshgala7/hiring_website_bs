import csv
import io
import re
import secrets
from datetime import timedelta
from typing import Literal
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from openpyxl import Workbook
from pydantic import Field
from app import ADMIN, ORIGIN, cookie, limit
from config import Model, Version
from db import Jsonb, audit, connection, create_version, digest, now, password_hash, uid
from engine import BASE

router = APIRouter(prefix="/api/admin")


def actor(req: Request):
    with connection() as c:
        row = c.execute(
            "select username from hiring.admin_sessions where token=%s and expires>now()",
            (digest(req.cookies.get(ADMIN, "")),),
        ).fetchone()
        if not row:
            raise HTTPException(401, "Sign in to the recruitment portal.")
        return row["username"]


class Login(Model):
    username: str = Field(min_length=1, max_length=100)
    password: str = Field(min_length=1, max_length=256)


@router.post("/login")
def login(b: Login, req: Request, res: Response):
    with connection() as c:
        limit(c, "login:" + b.username.lower(), 12)
        limit(c, "login-ip:" + str(req.client.host if req.client else ""), 100)
    with connection() as c:
        a = c.execute(
            "select password from hiring.admins where username=%s", (b.username,)
        ).fetchone()
        saved = a["password"] if a else "0" * 32 + "." + "0" * 128
        if not secrets.compare_digest(
            password_hash(b.password, saved.split(".")[0]), saved
        ):
            raise HTTPException(401, "Invalid sign-in details.")
        token = secrets.token_urlsafe(32)
        c.execute(
            "insert into hiring.admin_sessions values(%s,%s,now()+interval '8 hours')",
            (digest(token), b.username),
        )
        audit(c, b.username, "login", "portal")
    cookie(res, ADMIN, token, 28800)
    return {"ok": True}


@router.post("/logout")
def logout(req: Request, res: Response, user=Depends(actor)):
    with connection() as c:
        c.execute(
            "delete from hiring.admin_sessions where token=%s",
            (digest(req.cookies[ADMIN]),),
        )
    res.delete_cookie(ADMIN, path="/api")
    return {"ok": True}


@router.get("/versions")
def versions(user=Depends(actor)):
    with connection() as c:
        return c.execute(
            """select v.*,a.title from hiring.versions v join hiring.assessments a on a.id=v.assessment order by created desc"""
        ).fetchall()


@router.get("/versions/{version}")
def bank(version: UUID, user=Depends(actor)):
    with connection() as c:
        return [
            r["data"]
            for r in c.execute(
                "select data from hiring.questions where version=%s order by position",
                (version,),
            )
        ]


@router.post("/versions")
def publish(b: Version, user=Depends(actor)):
    with connection() as c:
        if (
            b.assessment
            and not c.execute(
                "select id from hiring.assessments where id::text=%s", (b.assessment,)
            ).fetchone()
        ):
            raise HTTPException(404, "Unknown assessment.")
        v = create_version(
            c,
            b.title,
            b.config.model_dump(),
            [q.model_dump() for q in b.questions],
            b.assessment,
        )
        audit(c, user, "create version", v)
        return {"version": v}


def safe(value):
    s = "" if value is None else str(value)
    return (
        "'" + s
        if s.lstrip().startswith(("=", "+", "-", "@"))
        or s.startswith(("\t", "\r", "\n"))
        else s
    )


def download(rows, fields, fmt, filename):
    values = [[safe(r.get(k)) for k in fields] for r in rows]
    if fmt == "xlsx":
        wb = Workbook(write_only=True)
        sheet = wb.create_sheet("Candidates")
        for r in [fields, *values]:
            sheet.append(r)
        stream = io.BytesIO()
        wb.save(stream)
        content = stream.getvalue()
        mime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    else:
        stream = io.StringIO()
        writer = csv.writer(stream)
        writer.writerow(fields)
        writer.writerows(values)
        content = stream.getvalue().encode("utf-8-sig")
        mime = "text/csv"
    return Response(
        content,
        media_type=mime,
        headers={"Content-Disposition": f'attachment; filename="{filename}.{fmt}"'},
    )


def issue(c, version, days, name, email, old=None, reason=None):
    token = secrets.token_urlsafe(32)
    c.execute(
        """insert into hiring.invitations(id,version,name,email,token,expires,replaces,reason)
        values(%s,%s,%s,%s,%s,%s,%s,%s)""",
        (
            uid(),
            version,
            name,
            email,
            digest(token),
            now() + timedelta(days=days),
            old,
            reason,
        ),
    )
    return {"name": name, "email": email, "assessment_link": ORIGIN + "/test/" + token}


class Import(Model):
    version: UUID
    csv: str = Field(min_length=1, max_length=512000)


@router.post("/invitations")
def bulk(b: Import, user=Depends(actor)):
    rows = list(csv.DictReader(io.StringIO(b.csv.lstrip("\ufeff"))))
    if not 1 <= len(rows) <= 2000:
        raise HTTPException(422, "Import 1 to 2,000 rows per file.")
    seen = set()
    with connection() as c:
        version = c.execute(
            "select config from hiring.versions where id=%s", (b.version,)
        ).fetchone()
        if not version:
            raise HTTPException(404, "Unknown assessment version.")
        links = []
        for n, row in enumerate(rows, 2):
            name = (row.get("name") or "").strip()
            email = (row.get("email") or "").strip().lower()
            if (
                not name
                or len(name) > 160
                or len(email) > 254
                or not re.fullmatch(r"[^@\s,]+@[^@\s,]+\.[^@\s,]+", email)
                or email in seen
            ):
                raise HTTPException(
                    422,
                    f"Invalid or duplicate candidate on row {n}. Use name,email headers.",
                )
            seen.add(email)
            links.append(
                issue(c, b.version, version["config"]["expiry_days"], name, email)
            )
        audit(c, user, "generate invitations " + str(len(rows)), b.version)
    return download(links, ["name", "email", "assessment_link"], "csv", "invitations")


class Replacement(Model):
    reason: str = Field(min_length=5, max_length=1000)


@router.post("/replace/{inv}")
def replace(inv: UUID, b: Replacement, user=Depends(actor)):
    with connection() as c:
        i = c.execute(
            """select i.*,v.config from hiring.invitations i join hiring.versions v on v.id=i.version where i.id=%s for update of i""",
            (inv,),
        ).fetchone()
        if not i or i["revoked"]:
            raise HTTPException(409, "Invitation unavailable.")
        c.execute("update hiring.invitations set revoked=true where id=%s", (inv,))
        c.execute(
            """update hiring.attempts set stage='replaced',finished=now() where invitation=%s and stage in ('mcq','transition','written')""",
            (inv,),
        )
        link = issue(
            c,
            i["version"],
            i["config"]["expiry_days"],
            i["name"],
            i["email"],
            inv,
            b.reason,
        )
        audit(c, user, "replace invitation", inv)
    return download([link], list(link), "csv", "replacement")


REPORT = """with counts as (select attempt,kind,count(*) n from hiring.events group by attempt,kind),
 activity as (select attempt,jsonb_object_agg(kind,n) as counts from counts group by attempt),
 scores as (select attempt,sum((marks->>0)::int+(marks->>1)::int+(marks->>2)::int+(marks->>3)::int) written_marks from hiring.evaluations group by attempt)
 select i.id,i.name,i.email,i.created,i.expires,i.revoked,i.reason,i.replaces,a.id as attempt,
 case when i.revoked then 'Replaced' when a.id is not null then 'Used' when i.expires<=now() then 'Expired' else 'Invited' end as invitation_status,
 (v.config->>'marks')::int as mcq_marks,coalesce(a.stage,'invited') as stage,a.profile,a.score,a.qualified,a.timed_out,a.review,s.written_marks,
 extract(epoch from (coalesce(a.finished,now())-a.started))::int as seconds,ac.counts
 from hiring.invitations i join hiring.versions v on v.id=i.version left join hiring.attempts a on a.invitation=i.id
 left join activity ac on ac.attempt=a.id left join scores s on s.attempt=a.id"""


def flatten(row):
    row.update(row.pop("profile") or {})
    counts = row.pop("counts") or {}
    row.update(
        {
            k: counts.get(k, 0)
            for k in ["sound", "tab", "fullscreen", "camera", "microphone", "blur"]
        }
    )
    return row


@router.get("/candidates")
def candidates(user=Depends(actor)):
    with connection() as c:
        return [
            flatten(r) for r in c.execute(REPORT + " order by i.created desc,i.email")
        ]


@router.get("/export/{fmt}")
def export(fmt: Literal["csv", "xlsx"], user=Depends(actor)):
    rows = candidates(user)
    fields = "name email mobile college degree specialisation year city invitation_status stage score qualified written_marks review seconds sound tab fullscreen camera microphone timed_out".split()
    return download(rows, fields, fmt, "assessment-results")


@router.get("/candidate/{inv}")
def detail(inv: UUID, user=Depends(actor)):
    with connection() as c:
        r = c.execute(REPORT + " where i.id=%s", (inv,)).fetchone()
        if not r:
            raise HTTPException(404, "Unknown candidate.")
        qs = c.execute(
            """select t.*,q.data,e.marks,e.remarks from hiring.items t join hiring.questions q on q.id=t.qid
                        left join hiring.evaluations e using(attempt,qid) where t.attempt=%s order by position""",
            (r["attempt"],),
        ).fetchall()
        events = c.execute(
            "select kind,coalesce(observed_at,at) as at,at as received_at from hiring.events where attempt=%s order by at",
            (r["attempt"],),
        ).fetchall()
        return {"candidate": flatten(r), "questions": qs, "events": events}


class Review(Model):
    status: Literal["Pending review", "Shortlisted", "On hold", "Rejected"]


@router.post("/review/{attempt}")
def review(attempt: UUID, b: Review, user=Depends(actor)):
    with connection() as c:
        if not c.execute(
            "update hiring.attempts set review=%s where id=%s returning id",
            (b.status, attempt),
        ).fetchone():
            raise HTTPException(404, "Unknown attempt.")
        audit(c, user, "review " + b.status, attempt)
    return {"ok": True}


class Grade(Model):
    marks: list[int] = Field(min_length=4, max_length=4)
    remarks: str = Field(max_length=4000)


@router.post("/grade/{attempt}/{qid}")
def grade(attempt: UUID, qid: UUID, b: Grade, user=Depends(actor)):
    if any(not 0 <= n <= maximum for n, maximum in zip(b.marks, [2, 3, 3, 2])):
        raise HTTPException(422, "Marks exceed rubric limits.")
    with connection() as c:
        if not c.execute(
            """select 1 from hiring.items t join hiring.questions q on q.id=t.qid join hiring.attempts a on a.id=t.attempt
                            where t.attempt=%s and t.qid=%s and q.kind='written' and a.stage='finished'""",
            (attempt, qid),
        ).fetchone():
            raise HTTPException(409, "Written round must be completed before grading.")
        c.execute(
            """insert into hiring.evaluations values(%s,%s,%s,%s) on conflict(attempt,qid)
                     do update set marks=excluded.marks,remarks=excluded.remarks""",
            (attempt, qid, Jsonb(b.marks), b.remarks),
        )
        audit(c, user, "grade written response", qid)
    return {"ok": True}
