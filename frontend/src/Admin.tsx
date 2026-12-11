import { useEffect, useState } from "react";
import { api, download } from "./api";
type Row = Record<string, any>;
const decisions = ["Pending review", "Shortlisted", "On hold", "Rejected"];
const cols: Record<string, string> = {
  name: "Name",
  email: "Email",
  mobile: "Mobile",
  college: "College",
  degree: "Qualification",
  invitation_status: "Invitation",
  stage: "Round status",
  score: "MCQ marks",
  qualified: "Qualified",
  written_marks: "Written marks",
  review: "Final review",
  seconds: "Time (s)",
  sound: "Times sound detected",
  tab: "Tab switches",
  fullscreen: "Fullscreen exits",
  camera: "Camera interruptions",
  microphone: "Mic interruptions",
};
function Grading({
  q,
  attempt,
  run,
}: {
  q: Row;
  attempt: string;
  run: (fn: () => Promise<void>) => void;
}) {
  const [marks, set] = useState<number[]>(q.marks || [0, 0, 0, 0]),
    [remarks, comment] = useState(q.remarks || "");
  return (
    <div>
      <div className="fields">
        {[
          "Understanding / 2",
          "Reasoning / 3",
          "Practicality / 3",
          "Clarity & structure / 2",
        ].map((l, i) => (
          <label key={l}>
            {l}
            <input
              type="number"
              min="0"
              max={[2, 3, 3, 2][i]}
              value={marks[i]}
              onChange={(e) =>
                set(marks.map((n, j) => (i === j ? Number(e.target.value) : n)))
              }
            />
          </label>
        ))}
      </div>
      <label>
        Reviewer remarks
        <textarea value={remarks} onChange={(e) => comment(e.target.value)} />
      </label>
      <button
        onClick={() =>
          run(() =>
            api("/admin/grade/" + attempt + "/" + q.qid, { marks, remarks }),
          )
        }
      >
        Save evaluation
      </button>
    </div>
  );
}
function Profile({
  detail,
  run,
  back,
}: {
  detail: Row;
  run: (fn: () => Promise<void>) => void;
  back: () => void;
}) {
  const c = detail.candidate,
    [reason, setReason] = useState("");
  return (
    <div className="stack">
      <button className="secondary" onClick={back}>
        Back to candidates
      </button>
      <div className="panel">
        <h2>{c.name}</h2>
        <p>{c.email}</p>
        <div className="fields">
          {Object.entries(cols)
            .slice(2)
            .map(([k, l]) => (
              <div key={k}>
                {l} · {String(c[k] ?? "—")}
              </div>
            ))}
        </div>
        <p>{[c.specialisation, c.year, c.city].filter(Boolean).join(" · ")}</p>
        {c.attempt && (
          <label>
            Final review
            <select
              value={c.review}
              onChange={(e) =>
                run(() =>
                  api("/admin/review/" + c.attempt, { status: e.target.value }),
                )
              }
            >
              {decisions.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
        )}
      </div>
      {!c.revoked && (
        <details className="panel">
          <summary>Issue replacement invitation</summary>
          <p>
            This closes access through the original invitation and preserves the
            attempt history.
          </p>
          <label>
            Reason
            <input value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          <button
            disabled={reason.trim().length < 5}
            onClick={() =>
              run(() =>
                download("/admin/replace/" + c.id, "replacement.csv", {
                  reason,
                }),
              )
            }
          >
            Issue and download replacement
          </button>
        </details>
      )}
      {detail.questions.map((q: Row, i: number) => (
        <details className="panel" key={q.qid}>
          <summary>
            {i + 1}. {q.data.title}
          </summary>
          <p>{q.data.prompt}</p>
          <h3>Candidate response</h3>
          <p style={{ whiteSpace: "pre-wrap" }}>
            {q.data.options[q.answer] || q.answer || "Unanswered"}
          </p>
          {q.data.kind === "mcq" && (
            <p>
              <b>Correct answer</b> · {q.data.options[q.data.correct]}
              <br />
              <b>Marks</b> · {q.answer === q.data.correct ? c.mcq_marks : 0}
            </p>
          )}
          <p>
            <b>{q.data.kind === "mcq" ? "Explanation" : "Expected response"}</b>{" "}
            · {q.data.guidance}
          </p>
          {q.data.kind === "written" && c.stage === "finished" && (
            <Grading q={q} attempt={c.attempt} run={run} />
          )}
        </details>
      ))}
      <details className="panel">
        <summary>Activity log ({detail.events.length})</summary>
        {detail.events.map((e: Row, i: number) => (
          <div key={i}>
            {new Date(e.at).toLocaleString()} · {e.kind}
          </div>
        ))}
      </details>
    </div>
  );
}
function Editor({
  v,
  questions,
  run,
}: {
  v: Row;
  questions: Row[];
  run: (fn: () => Promise<void>) => void;
}) {
  const [config, setConfig] = useState(v.config),
    [qs, setQs] = useState(questions),
    [title, setTitle] = useState(v.title),
    [mode, setMode] = useState("version");
  const edit = (i: number, patch: Row) =>
    setQs(qs.map((q, j) => (i === j ? { ...q, ...patch } : q)));
  return (
    <div className="panel stack">
      <h2>Assessment editor</h2>
      <label>
        Save as
        <select value={mode} onChange={(e) => setMode(e.target.value)}>
          <option value="version">New version of this assessment</option>
          <option value="new">New assessment</option>
        </select>
      </label>
      {mode === "new" && (
        <label>
          Assessment title
          <input value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
      )}
      <div className="fields">
        {Object.keys(config).map((k) => (
          <label key={k}>
            {k.replaceAll("_", " ")}
            <input
              type="number"
              step="any"
              value={config[k]}
              onChange={(e) =>
                setConfig({ ...config, [k]: Number(e.target.value) })
              }
            />
          </label>
        ))}
      </div>
      {qs.map((q, i) => (
        <details key={i} className="panel">
          <summary>
            {i + 1}. {q.title || "New question"}
          </summary>
          <label>
            Title
            <input
              value={q.title}
              onChange={(e) => edit(i, { title: e.target.value })}
            />
          </label>
          <label>
            Question
            <textarea
              value={q.prompt}
              onChange={(e) => edit(i, { prompt: e.target.value })}
            />
          </label>
          {q.kind === "mcq" && (
            <>
              {Object.entries(q.options).map(([k, v]) => (
                <label key={k}>
                  Option {k}
                  <input
                    value={String(v)}
                    onChange={(e) =>
                      edit(i, {
                        options: { ...q.options, [k]: e.target.value },
                      })
                    }
                  />
                </label>
              ))}
              <label>
                Correct option
                <select
                  value={q.correct}
                  onChange={(e) => edit(i, { correct: e.target.value })}
                >
                  {Object.keys(q.options).map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
              </label>
            </>
          )}
          <label>
            {q.kind === "mcq" ? "Explanation" : "Expected response"}
            <textarea
              value={q.guidance}
              onChange={(e) => edit(i, { guidance: e.target.value })}
            />
          </label>
          <button
            className="secondary"
            onClick={() => setQs(qs.filter((_, j) => i !== j))}
          >
            Remove question
          </button>
        </details>
      ))}
      <div className="actions">
        {["mcq", "written"].map((kind) => (
          <button
            className="secondary"
            key={kind}
            onClick={() =>
              setQs([
                ...qs,
                {
                  kind,
                  title: "",
                  prompt: "",
                  guidance: "",
                  options: kind === "mcq" ? { A: "", B: "", C: "", D: "" } : {},
                  correct: kind === "mcq" ? "A" : "",
                },
              ])
            }
          >
            Add {kind === "mcq" ? "MCQ" : "written question"}
          </button>
        ))}
        <button
          onClick={() =>
            run(() =>
              api("/admin/versions", {
                assessment: mode === "new" ? null : v.assessment,
                title,
                config,
                questions: qs,
              }),
            )
          }
        >
          Save assessment version
        </button>
      </div>
    </div>
  );
}
export function Admin() {
  const [rows, setRows] = useState<Row[]>([]),
    [versions, setVersions] = useState<Row[]>([]),
    [version, selectVersion] = useState(""),
    [bank, setBank] = useState<Row[]>([]),
    [authorized, auth] = useState(false),
    [tab, setTab] = useState("Candidates"),
    [detail, setDetail] = useState<Row | null>(null),
    [msg, setMsg] = useState(""),
    [busy, setBusy] = useState(false),
    [search, find] = useState(""),
    [filter, setFilter] = useState(""),
    [csv, setCsv] = useState("");
  async function refresh() {
    const [r, v] = await Promise.all([
      api("/admin/candidates"),
      api("/admin/versions"),
    ]);
    setRows(r);
    setVersions(v);
    selectVersion((prev) => prev || v[0]?.id);
    auth(true);
  }
  useEffect(() => {
    refresh().catch(() => {});
  }, []);
  useEffect(() => {
    let active = true;
    if (version)
      api("/admin/versions/" + version)
        .then((q) => {
          if (active) setBank(q);
        })
        .catch((e) => setMsg(e.message));
    return () => {
      active = false;
    };
  }, [version]);
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setMsg("");
    try {
      await fn();
      await refresh();
      if (detail)
        setDetail(await api("/admin/candidate/" + detail.candidate.id));
      setMsg("Saved successfully.");
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (!authorized)
    return (
      <main className="wrap page">
        <div className="kicker">Recruitment team</div>
        <h1>Administrator sign-in</h1>
        <form
          className="panel"
          style={{ maxWidth: 460 }}
          onSubmit={(e) => {
            e.preventDefault();
            const b = Object.fromEntries(new FormData(e.currentTarget));
            void run(() => api("/admin/login", b));
          }}
        >
          <label>
            Username
            <input name="username" autoComplete="username" required />
          </label>
          <label>
            Password
            <input
              type="password"
              autoComplete="current-password"
              name="password"
              required
            />
          </label>
          <button disabled={busy}>Sign in</button>
          <p role="alert">{msg}</p>
        </form>
      </main>
    );
  const metrics: Record<string, number> = {
    Invitations: rows.length,
    "Not attempted": rows.filter((r) => !r.attempt).length,
    "In progress": rows.filter((r) =>
      ["mcq", "transition", "written"].includes(r.stage),
    ).length,
    "MCQ completed": rows.filter((r) => r.score != null).length,
    Qualified: rows.filter((r) => r.qualified).length,
    "Not qualified": rows.filter((r) => r.qualified === false).length,
    "Written in progress": rows.filter((r) => r.stage === "written").length,
    "Written completed": rows.filter((r) => r.stage === "finished").length,
    Expired: rows.filter(
      (r) => r.invitation_status === "Expired" || r.timed_out,
    ).length,
    Shortlisted: rows.filter((r) => r.review === "Shortlisted").length,
    Rejected: rows.filter((r) => r.review === "Rejected").length,
  };
  const v = versions.find((v) => v.id === version);
  return (
    <main className="wrap page stack">
      <div className="row">
        <span className="kicker grow">Recruitment team</span>
        <button
          className="secondary"
          onClick={async () => {
            await api("/admin/logout", {});
            location.reload();
          }}
        >
          Sign out
        </button>
      </div>
      <h1>Recruitment dashboard</h1>
      <nav className="actions">
        {["Candidates", "Invitations", "Assessments"].map((t) => (
          <button
            className={tab === t ? "" : "secondary"}
            key={t}
            onClick={() => {
              setTab(t);
              setDetail(null);
              setMsg("");
            }}
          >
            {t}
          </button>
        ))}
      </nav>
      {msg && (
        <p role="status" className="notice">
          {msg}
        </p>
      )}
      <fieldset disabled={busy} style={{ border: 0, padding: 0, minWidth: 0 }}>
        {tab === "Candidates" ? (
          detail ? (
            <Profile detail={detail} run={run} back={() => setDetail(null)} />
          ) : (
            <>
              <div className="metrics">
                {Object.entries(metrics).map(([k, n]) => (
                  <div className="metric" key={k}>
                    <strong>{n}</strong>
                    {k}
                  </div>
                ))}
              </div>
              <div className="fields">
                <label>
                  Search candidates
                  <input
                    value={search}
                    onChange={(e) => find(e.target.value)}
                    placeholder="Name, email or college"
                  />
                </label>
                <label>
                  Filter by status
                  <select
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                  >
                    <option value="">All candidates</option>
                    {[
                      "Invited",
                      "Used",
                      "Expired",
                      "Replaced",
                      "mcq",
                      "transition",
                      "written",
                      "finished",
                      "closed",
                      ...decisions,
                    ].map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="actions">
                {["csv", "xlsx"].map((f) => (
                  <button
                    className="secondary"
                    key={f}
                    onClick={() =>
                      download(
                        "/admin/export/" + f,
                        "assessment-results." + f,
                      ).catch((e) => setMsg(e.message))
                    }
                  >
                    Export {f.toUpperCase()}
                  </button>
                ))}
              </div>
              <div className="scroll">
                <table>
                  <thead>
                    <tr>
                      {Object.values(cols).map((l) => (
                        <th key={l}>{l}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows
                      .filter(
                        (r) =>
                          (r.name + " " + r.email + " " + (r.college || ""))
                            .toLowerCase()
                            .includes(search.toLowerCase()) &&
                          (!filter ||
                            [r.stage, r.review, r.invitation_status].includes(
                              filter,
                            )),
                      )
                      .map((r) => (
                        <tr key={r.id}>
                          {Object.keys(cols).map((k) => (
                            <td key={k}>
                              {k === "name" ? (
                                <button
                                  className="textbtn"
                                  onClick={() =>
                                    api("/admin/candidate/" + r.id)
                                      .then(setDetail)
                                      .catch((e) => setMsg(e.message))
                                  }
                                >
                                  {r.name}
                                </button>
                              ) : (
                                String(r[k] ?? "—")
                              )}
                            </td>
                          ))}
                        </tr>
                      ))}
                  </tbody>
                </table>
                {!rows.length && <p>No invitations have been generated yet.</p>}
              </div>
            </>
          )
        ) : (
          <div className="stack">
            <label>
              Assessment version
              <select
                value={version}
                onChange={(e) => selectVersion(e.target.value)}
              >
                {versions.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.title} · {new Date(v.created).toLocaleString()} ·{" "}
                    {v.id.slice(0, 8)}
                  </option>
                ))}
              </select>
            </label>
            {tab === "Invitations" ? (
              <div className="panel">
                <h2>Generate personal invitations</h2>
                <p>
                  Upload a CSV with name and email columns. Each row receives a
                  unique link to the assessment homepage. Save the generated CSV
                  for your email team.
                </p>
                <label>
                  Candidate CSV
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    onChange={async (e) =>
                      setCsv((await e.target.files?.[0]?.text()) || "")
                    }
                  />
                </label>
                <label>
                  Candidate list
                  <textarea
                    rows={6}
                    value={csv}
                    placeholder={"name,email\nAsha Patel,asha@example.org"}
                    onChange={(e) => setCsv(e.target.value)}
                  />
                </label>
                <button
                  disabled={!csv.trim()}
                  onClick={() =>
                    run(() =>
                      download("/admin/invitations", "invitations.csv", {
                        version,
                        csv,
                      }),
                    )
                  }
                >
                  Generate links and download CSV
                </button>
              </div>
            ) : (
              v &&
              bank.length > 0 && (
                <Editor
                  key={version + bank[0].prompt}
                  v={v}
                  questions={bank}
                  run={run}
                />
              )
            )}
          </div>
        )}
      </fieldset>
    </main>
  );
}
