import asyncio
import os
import secrets
from contextlib import asynccontextmanager, suppress
from datetime import datetime
from typing import Literal
from uuid import UUID
from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, RedirectResponse
from mangum import Mangum
from config import Model, Save, Start
from db import LOCAL, Jsonb, connection, digest, now, pool
from engine import ACTIVE, advance, authorized, invitation, reconcile, start, state

ORIGIN = os.environ["PUBLIC_ORIGIN"].rstrip("/")
if not LOCAL and not ORIGIN.startswith("https://"):
    raise ValueError("Production requires an HTTPS public origin")
CAND = "bs_candidate"
ADMIN = "bs_recruiter"


@asynccontextmanager
async def lifespan(app):
    async def sweep():
        while True:
            try:
                await asyncio.to_thread(reconcile)
            except Exception:
                import logging

                logging.getLogger("hiring").error("DatabaseReconciliationFailure")
            await asyncio.sleep(30)

    task = asyncio.create_task(sweep()) if LOCAL else None
    yield
    if task:
        task.cancel()
        with suppress(asyncio.CancelledError):
            await task


app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)


@app.exception_handler(RequestValidationError)
async def invalid(request, exc):
    return JSONResponse({"detail": "Check the required fields and values."}, 422)


@app.middleware("http")
async def protect(req, call_next):
    if req.method not in ("GET", "HEAD") and (
        req.headers.get("origin") != ORIGIN
        or req.headers.get("x-assessment-request") != "1"
    ):
        return JSONResponse({"detail": "Request origin rejected."}, 403)
    try:
        res = await call_next(req)
    except Exception as exc:
        import logging
        import psycopg
        from psycopg_pool import PoolTimeout

        if isinstance(exc, (psycopg.Error, PoolTimeout)):
            logging.getLogger("hiring").error("DatabaseFailure")
        if req.url.path == "/api/submit":
            logging.getLogger("hiring").error("SubmissionFailure")
        logging.getLogger("hiring").error("RequestFailure %s", type(exc).__name__)
        return JSONResponse(
            {
                "detail": "The assessment service is temporarily unavailable. Retry shortly."
            },
            503,
            headers={"Cache-Control": "no-store"},
        )
    if req.url.path == "/api/submit" and res.status_code >= 500:
        import logging

        logging.getLogger("hiring").error("SubmissionFailure")
    res.headers.update(
        {
            "Cache-Control": "no-store",
            "Referrer-Policy": "no-referrer",
            "X-Content-Type-Options": "nosniff",
        }
    )
    return res


def cookie(res, key, value, age):
    res.set_cookie(
        key,
        value,
        max_age=age,
        httponly=True,
        secure=not LOCAL,
        samesite="strict",
        path="/api",
    )


def limit(c, key, maximum):
    r = c.execute(
        """insert into hiring.rate_limits values(%s,1,now()+interval '1 minute')
        on conflict(key) do update set hits=case when rate_limits.until<=now() then 1 else rate_limits.hits+1 end,
        until=case when rate_limits.until<=now() then now()+interval '1 minute' else rate_limits.until end
        returning hits""",
        (digest(key),),
    ).fetchone()
    if r["hits"] > maximum:
        raise HTTPException(429, "Too many requests. Try again in a minute.")


class Token(Model):
    token: str


@app.get("/api/health")
def health():
    with connection() as c:
        c.execute("select 1")
    return {"ready": True}


if LOCAL:

    @app.get("/api/local-demo", include_in_schema=False)
    def local_demo(code: Literal["moksh", "kunal"] | None = None):
        from admin import issue
        from db import uid

        with connection() as c:
            version = c.execute(
                "select id from hiring.versions order by created desc limit 1"
            ).fetchone()
            if not version:
                raise HTTPException(503, "Seed the local assessment first.")
            invitation = issue(
                c,
                version["id"],
                1,
                code.title() if code else "Demo Candidate",
                f"demo-{uid()}@example.invalid",
            )
        return RedirectResponse(
            invitation["assessment_link"] + ("#registration" if code else ""),
            status_code=303,
        )


@app.post("/api/invitation")
def peek(body: Token, req: Request, res: Response):
    with connection() as c:
        existing = c.execute(
            """select a.stage,a.session,i.revoked from hiring.attempts a join hiring.invitations i
                              on i.id=a.invitation where i.token=%s""",
            (digest(body.token),),
        ).fetchone()
        seed = req.cookies.get("bs_browser", "")
        key = digest(seed + ":" + body.token)
        if existing:
            if (
                not existing["revoked"]
                and existing["stage"] in ACTIVE
                and (
                    existing["session"] == digest(req.cookies.get(CAND, ""))
                    or (seed and existing["session"] == digest(key))
                )
            ):
                if seed and existing["session"] == digest(key):
                    cookie(res, CAND, key, 86400)
                return {"resume": True}
            raise HTTPException(410, "This invitation has already been used.")
        i = invitation(c, body.token)
        if not seed:
            cookie(res, "bs_browser", secrets.token_urlsafe(32), 86400)
        return {"name": i["name"], "email": i["email"], "config": i["config"]}


@app.post("/api/start")
def begin(body: Start, req: Request, res: Response):
    seed = req.cookies.get("bs_browser", "")
    key = digest(seed + ":" + body.token)
    if not seed:
        raise HTTPException(401, "Reopen your invitation.")
    with connection() as c:
        start(c, body, key)
        cookie(res, CAND, key, 86400)
        return state(c, authorized(c, key))


def view(c, a, res):
    if a["stage"] not in ACTIVE:
        res.delete_cookie(CAND, path="/api")
    return state(c, a)


@app.get("/api/session")
def session(req: Request, res: Response):
    with connection() as c:
        return view(c, authorized(c, req.cookies.get(CAND, "")), res)


@app.post("/api/answer")
def save(b: Save, req: Request):
    with connection() as c:
        a = authorized(c, req.cookies.get(CAND, ""))
        if a["stage"] != b.stage:
            raise HTTPException(409, "Round closed.")
        item = c.execute(
            """select t.* from hiring.items t join hiring.questions q on q.id=t.qid
                          where t.qid::text=%s and t.attempt=%s and q.kind=%s""",
            (b.qid, a["id"], b.stage),
        ).fetchone()
        if (
            not item
            or (b.stage == "mcq" and b.value and b.value not in item["options"])
            or any(x not in item["options"] for x in b.eliminated)
        ):
            raise HTTPException(422, "Invalid question or option.")
        if item["revision"] != b.revision:
            if (item["answer"], item["marked"], item["eliminated"]) == (
                b.value,
                b.marked,
                b.eliminated,
            ):
                return {"revision": item["revision"]}
            raise HTTPException(
                409, "Answer changed in another tab. Refresh to continue."
            )
        updated = c.execute(
            """update hiring.items set answer=%s,marked=%s,eliminated=%s,revision=revision+1
                     where attempt=%s and qid=%s and clock_timestamp()<%s returning revision""",
            (
                b.value,
                b.marked,
                Jsonb(b.eliminated),
                a["id"],
                item["qid"],
                a["deadline"],
            ),
        )
        if not updated.fetchone():
            raise HTTPException(409, "Round closed.")
        return {"revision": b.revision + 1}


class Round(Model):
    stage: Literal["mcq", "transition", "written"]


@app.post("/api/submit")
def submit(b: Round, req: Request, res: Response):
    with connection() as c:
        a = authorized(c, req.cookies.get(CAND, ""))
        if b.stage == a["stage"]:
            advance(c, a, now())
        return view(c, a, res)


class Event(Model):
    id: UUID
    observed_at: datetime | None = None
    kind: Literal[
        "sound", "tab", "fullscreen", "blur", "camera", "microphone", "restored"
    ]


@app.post("/api/event")
def event(b: Event, req: Request):
    with connection() as c:
        a = authorized(c, req.cookies.get(CAND, ""))
        if a["stage"] not in ACTIVE:
            raise HTTPException(409, "Assessment closed.")
        limit(c, "activity" + str(a["id"]), 180)
        c.execute(
            "insert into hiring.events(id,attempt,kind,observed_at) values(%s,%s,%s,%s) on conflict do nothing",
            (b.id, a["id"], b.kind, b.observed_at),
        )
    return {"saved": True}


from admin import router

app.include_router(router)
adapter = Mangum(app, lifespan="off")


def handler(event, context):
    if event.get("source") == "aws.events":
        reconcile()
        return {"ok": True}
    return adapter(event, context)
