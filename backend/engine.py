import os
import secrets
from datetime import timedelta
from fastapi import HTTPException
from db import LOCAL, Jsonb, audit, connection, digest, now, uid

rng = secrets.SystemRandom()
ACTIVE = ("mcq", "transition", "written")
FINALS = {
    "closed": "Thank you for completing the BeyondSure Recruitment Assessment. Our recruitment team will contact you regarding any further updates.",
    "finished": "Thank you for completing the BeyondSure Recruitment Assessment. Your responses have been successfully submitted. Our recruitment team will review your application and contact you regarding the next steps.",
}
BASE = """select a.*, i.name, i.email, i.version, v.config from hiring.attempts a
          join hiring.invitations i on i.id=a.invitation join hiring.versions v on v.id=i.version """


def invitation(c, token, lock=False):
    row = c.execute(
        """select i.*,v.config from hiring.invitations i join hiring.versions v on v.id=i.version
                     where token=%s"""
        + (" for update of i" if lock else ""),
        (digest(token),),
    ).fetchone()
    if not row or row["revoked"] or row["expires"] <= now():
        raise HTTPException(410, "This invitation is unavailable or has expired.")
    return row


def start(c, data, cookie):
    i = invitation(c, data.token, True)
    session = digest(cookie)
    existing = c.execute(BASE + "where a.invitation=%s", (i["id"],)).fetchone()
    if existing:
        if existing["session"] == session and existing["stage"] in ACTIVE:
            return
        raise HTTPException(409, "This invitation has already been used.")
    ident = uid()
    at = now()
    c.execute(
        """insert into hiring.attempts(id,invitation,session,profile,stage,started,deadline)
                 values(%s,%s,%s,%s,'mcq',%s,%s)""",
        (
            ident,
            i["id"],
            session,
            Jsonb(data.profile.model_dump()),
            at,
            at + timedelta(minutes=i["config"]["mcq_minutes"]),
        ),
    )
    bank = c.execute(
        "select id,kind,data from hiring.questions where version=%s", (i["version"],)
    ).fetchall()
    rng.shuffle(bank)
    mcq = [q for q in bank if q["kind"] == "mcq"][: i["config"]["question_count"]]
    written = [q for q in bank if q["kind"] == "written"]
    rows = []
    for pos, q in enumerate(mcq + written):
        keys = list(q["data"]["options"])
        rng.shuffle(keys)
        rows.append((ident, q["id"], pos, Jsonb(keys)))
    with c.cursor() as cur:
        cur.executemany(
            "insert into hiring.items(attempt,qid,position,options) values(%s,%s,%s,%s)",
            rows,
        )
    audit(c, "candidate", "start", ident)


def advance(c, a, at, forced=False):
    stage = a["stage"]
    cfg = a["config"]
    if stage == "mcq":
        result = c.execute(
            """select count(*) as n, count(*) filter(where t.answer=q.data->>'correct') as correct
                            from hiring.items t join hiring.questions q on q.id=t.qid
                            where t.attempt=%s and q.kind='mcq'""",
            (a["id"],),
        ).fetchone()
        qualified = result["correct"] * 100 >= cfg["threshold"] * result["n"]
        a.update(
            stage="transition" if qualified else "closed",
            score=result["correct"] * cfg["marks"],
            qualified=qualified,
            mcq_end=at,
            deadline=at + timedelta(minutes=cfg["transition_minutes"]),
            finished=None if qualified else at,
        )
    elif stage == "transition":
        a.update(
            stage="written",
            written_start=at,
            deadline=at + timedelta(minutes=cfg["written_minutes"]),
        )
    elif stage == "written":
        a.update(stage="finished", finished=at)
    a["timed_out"] = a["timed_out"] or (forced and stage != "transition")
    c.execute(
        """update hiring.attempts set stage=%(stage)s,deadline=%(deadline)s,score=%(score)s,qualified=%(qualified)s,
                 mcq_end=%(mcq_end)s,written_start=%(written_start)s,finished=%(finished)s,timed_out=%(timed_out)s where id=%(id)s""",
        a,
    )
    audit(
        c, "deadline" if forced else "candidate", stage + " to " + a["stage"], a["id"]
    )


def sync(c, a):
    while a["stage"] in ACTIVE and a["deadline"] <= now():
        advance(c, a, a["deadline"], True)
    return a


def authorized(c, cookie):
    a = c.execute(
        BASE + "where a.session=%s for update of a", (digest(cookie),)
    ).fetchone()
    if not a or a["stage"] == "replaced":
        raise HTTPException(
            401, "Open your personal assessment invitation in the authorised browser."
        )
    return sync(c, a)


def state(c, a):
    stage = a["stage"]
    if stage in FINALS:
        return {"stage": stage, "message": FINALS[stage]}
    cfg = a["config"]
    data = {
        "stage": stage,
        "id": str(a["id"]),
        "name": a["name"],
        "deadline": a["deadline"].timestamp() * 1000,
        "serverNow": now().timestamp() * 1000,
        "config": cfg,
        "questions": [],
    }
    data["counts"] = {
        r["kind"]: r["n"]
        for r in c.execute(
            "select kind,count(*) n from hiring.events where attempt=%s group by kind",
            (a["id"],),
        )
    }
    if stage != "transition":
        for row in c.execute(
            """select t.*,q.data from hiring.items t join hiring.questions q on q.id=t.qid
                                where t.attempt=%s and q.kind=%s order by t.position""",
            (a["id"], stage),
        ):
            q = row["data"]
            data["questions"].append(
                dict(
                    id=str(row["qid"]),
                    title=q["title"],
                    prompt=q["prompt"],
                    options=[
                        {"id": k, "text": q["options"][k]} for k in row["options"]
                    ],
                    answer=row["answer"],
                    revision=row["revision"],
                    marked=row["marked"],
                    eliminated=row["eliminated"],
                    **(
                        {
                            "practice_answer": q["options"][q["correct"]],
                            "practice_explanation": q["guidance"],
                        }
                        if LOCAL
                        and stage == "mcq"
                        and a["email"].startswith("demo-")
                        and a["email"].endswith("@example.invalid")
                        else {}
                    ),
                )
            )
    return data


def reconcile():
    while True:
        with connection() as c:
            rows = c.execute(
                BASE
                + """where a.stage in ('mcq','transition','written') and a.deadline<=clock_timestamp()
                                   limit 100 for update of a skip locked"""
            ).fetchall()
            for a in rows:
                sync(c, a)
        if len(rows) < 100:
            break
    with connection() as c:
        c.execute("delete from hiring.admin_sessions where expires<=now()")
        c.execute("delete from hiring.rate_limits where until<=now()")
        c.execute(
            """delete from hiring.invitations i where greatest(i.expires,coalesce(
        (select a.finished from hiring.attempts a where a.invitation=i.id),i.expires)) < now()-make_interval(days=>%s)
        and not exists(select 1 from hiring.attempts a where a.invitation=i.id and stage in ('mcq','transition','written'))""",
            (max(1, int(os.getenv("RETENTION_DAYS", "180"))),),
        )
