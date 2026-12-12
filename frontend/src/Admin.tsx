import { useEffect, useState } from "react";
import { api, download } from "./api";
import { FormattedResponse } from "./WrittenAnswer";
type Row = Record<string, any>;
type Criterion = { label: string; maximum: number };
const historicalRubric: Criterion[] = [
  { label: "Understanding", maximum: 2 },
  { label: "Reasoning", maximum: 3 },
  { label: "Practicality", maximum: 3 },
  { label: "Clarity & structure", maximum: 2 },
];
const decisions = ["Pending review", "Shortlisted", "On hold", "Rejected"];
const cols: Record<string, string> = {
  name: "Name",
  email: "Email",
  age: "Age (years)",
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
  written_seconds: "Stage 2 time (s)",
  tab: "Tab switches",
  blur: "Focus losses",
  fullscreen: "Fullscreen exits",
  camera: "Camera interruptions",
};
async function exportQualifiers(rows: Row[], format: string) {
  const keys = Object.keys(cols);
  const table = [
    Object.values(cols),
    ...rows.map(row => keys.map(key => row[key] ?? "")),
  ];
  const filename = "stage-1-qualifiers." + format;
  if (format === "xlsx") {
    const { default: writeExcelFile } = await import("write-excel-file/universal");
    saveExport(await writeExcelFile(table).toBlob(), filename);
    return;
  }
  const csv = table.map(row => row.map(value => {
    const text = String(value);
    const safe = /^\s*[=+@-]/.test(text) ? "'" + text : text;
    return '"' + safe.replaceAll('"', '""') + '"';
  }).join(",")).join("\r\n");
  saveExport(new Blob(["\uFEFF", csv], {type: "text/csv;charset=utf-8"}), filename);
}

function saveExport(blob: Blob, filename: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function Grading({
  q,
  attempt,
  rubric,
  run,
}: {
  q: Row;
  attempt: string;
  rubric: Criterion[];
  run: (fn: () => Promise<void>) => void;
}) {
  const [marks, set] = useState<number[]>(q.marks || rubric.map(() => 0)),
    [remarks, comment] = useState(q.remarks || "");
  return (
    <div>
      <div className="fields">
        {rubric.map(({ label, maximum }, i) => (
          <label key={i}>
            {label} / {maximum}
            <input
              type="number"
              min="0"
              max={maximum}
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
  const [tab, setTab] = useState(c.qualified ? "Written answers" : "Stage 1 answers");
  const sections = ["Stage 1 answers", ...(c.qualified ? ["Written answers"] : []), "Student details", "Activity"];
  const time = (value: string) => value ? new Date(value).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) : "—";
  function facts(values: Record<string, unknown>) {
    return <dl className="review-facts">{Object.entries(values).map(([label,value]) =>
      <div key={label}><dt>{label}</dt><dd>{String(value ?? "—")}</dd></div>)}</dl>;
  }
  return (
    <div className="student-review">
      <button className="review-back" onClick={back}>← Back to candidates</button>
      <div className="student-heading">
        <div><h2>{c.name || "Unassigned invitation"}</h2><p>{c.email}</p></div>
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
      {facts({
        "Stage 1 score": c.score == null ? "—" : c.score + " / " + c.mcq_max,
        "Stage 1 result": c.qualified == null ? "Pending" : c.qualified ? "Passed" : "Did not pass",
        "Written evaluation": c.evaluation_status ?? "—",
        "Written marks": c.written_marks
      })}
      <div className="review-tabs">{sections.map(label =>
        <button key={label} aria-pressed={tab === label} onClick={() => setTab(label)}>{label}</button>)}</div>
      <section hidden={tab !== "Student details"}>
        {facts({"Age (years)":c.age, Mobile:c.mobile, College:c.college, Qualification:c.degree,
          Specialisation:c.specialisation, Year:c.year, City:c.city, Invitation:c.invitation_status,
          "Round status":c.stage, "Total time (s)":c.seconds, "Written start (IST)":time(c.written_start),
          "Written submitted (IST)":c.stage === "finished" ? time(c.finished) : "—", "Written time (s)":c.written_seconds})}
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
      </section>
      <section hidden={tab !== "Activity"}>
        {facts({"Tab switches":c.tab,"Focus losses":c.blur,"Fullscreen exits":c.fullscreen,"Camera interruptions":c.camera})}
        <h3>Activity log · {detail.events.length}</h3>
        {!detail.events.length && <p>No activity recorded.</p>}
        {detail.events.map((event:Row,i:number) => <div className="overview-line" key={i}><span>{event.kind}</span><span>{time(event.at)} IST</span></div>)}
      </section>
      {sections.slice(0,c.qualified ? 2 : 1).map(label => {
        const written = label === "Written answers";
        const questions = detail.questions.filter((q:Row) => q.data.kind === (written ? "written" : "mcq"));
        return <section key={label} hidden={tab !== label}>
          <p className="review-count">{questions.length} questions {written && " · " + (c.total_written_words ?? 0) + " words in total"}</p>
          {questions.map((q:Row,i:number) => {
            const correct = q.answer === q.data.correct;
            const result = !q.answer ? "Unanswered" : correct ? "Correct" : "Incorrect";
            return <details key={q.qid} className="review-question" open={i===0}>
              <summary><span>{i+1}. {q.data.title}</span><small>{written ? (q.word_count ?? 0) + " words" : result + " · " + (correct ? c.mcq_marks : 0) + " / " + c.mcq_marks}</small></summary>
              <div className="review-body">
                <p className="review-prompt">{q.data.prompt}</p>
                <h3>Candidate response</h3>
                {q.document ? <FormattedResponse document={q.document} sketch={q.sketch}/> :
                  <p className="review-answer">{q.data.options?.[q.answer] || q.answer || "Unanswered"}</p>}
                {!written && <><h3>Correct answer</h3><p>{q.data.options[q.data.correct]}</p></>}
                {q.data.guidance && <><h3>{written ? "Expected response" : "Explanation"}</h3><p>{q.data.guidance}</p></>}
                {written && c.stage === "finished" && <div className="review-grade"><Grading q={q} attempt={c.attempt} rubric={c.written_rubric ?? historicalRubric} run={run}/></div>}
              </div>
            </details>
          })}
        </section>
      })}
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
        {Object.keys(config).filter((k) => k !== "written_rubric").map((k) => (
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
      <details>
        <summary>Manual marking criteria</summary>
        <p>Add criteria to score written responses in this assessment version. Leave the list empty for remarks-only review.</p>
        {(config.written_rubric ?? historicalRubric).map((criterion: Criterion, index: number, all: Criterion[]) => (
          <div key={index} className="fields">
            <label>
              Criterion
              <input value={criterion.label} onChange={(event) => setConfig({
                ...config, written_rubric: all.map((entry, row) => row === index ? { ...entry, label: event.target.value } : entry),
              })} />
            </label>
            <label>
              Maximum marks
              <input type="number" min="1" max="100" value={criterion.maximum} onChange={(event) => setConfig({
                ...config, written_rubric: all.map((entry, row) => row === index ? { ...entry, maximum: Number(event.target.value) } : entry),
              })} />
            </label>
            <button className="secondary" onClick={() => setConfig({
              ...config, written_rubric: all.filter((_, row) => row !== index),
            })}>Remove criterion</button>
          </div>
        ))}
        <button className="secondary" disabled={(config.written_rubric ?? historicalRubric).length >= 12} onClick={() => setConfig({
          ...config, written_rubric: [...(config.written_rubric ?? historicalRubric), { label: "", maximum: 1 }],
        })}>Add criterion</button>
      </details>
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
export function Admin({section, invitation}: {section?: string; invitation?:string}) {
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
  useEffect(() => {
    if (section) {
      setTab(section === "Assessment Management" ? "Assessments" : "Candidates");
      setFilter(section === "Shortlisted Candidates" ? "Shortlisted" :
        section === "Selected for Stage 2" ? "" : "Attempted");
      setDetail(null);
    }
    if (invitation) api("/admin/candidate/"+invitation).then(setDetail).catch(e=>setMsg(e.message));
  },[section, invitation]);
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
  const stage2Only = section === "Selected for Stage 2";
  const base = stage2Only ? rows.filter((r) => r.attempt && r.qualified === true) : rows;
  const visible = base.filter(
    (r) =>
      (r.name + " " + r.email + " " + (r.college || ""))
        .toLowerCase()
        .includes(search.toLowerCase()) &&
      (!filter ||
        (filter === "Attempted" ? !!r.attempt : filter === "Selected for Stage 2"
          ? r.qualified === true
          : [r.stage, r.review, r.invitation_status].includes(filter))),
  );
  const metrics: Record<string, number> = stage2Only
    ? {
        "Selected for Stage 2": base.length,
        "Transition pending": base.filter((r) => r.stage === "transition").length,
        "Written in progress": base.filter((r) => r.stage === "written").length,
        "Written completed": base.filter((r) => r.stage === "finished").length,
        Shortlisted: base.filter((r) => r.review === "Shortlisted").length,
        Rejected: base.filter((r) => r.review === "Rejected").length,
      }
    : {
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
      {!section && <>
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
      </>}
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
                    {stage2Only ? <>
                      <option value="">All Stage 1 qualifiers</option>
                      <option value="transition">Waiting for Stage 2</option>
                      <option value="written">Written in progress</option>
                      <option value="finished">Written completed</option>
                      {decisions.map(d => <option key={d}>{d}</option>)}
                    </> : <>
                    <option value="">All candidates</option>
                    <option>Attempted</option>
                    {[
                      "Selected for Stage 2",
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
                    </>}
                  </select>
                </label>
              </div>
              <div className="actions">
                {["csv", "xlsx"].map((f) => (
                  <button
                    className="secondary"
                    key={f}
                    onClick={() =>
                      (stage2Only
                        ? exportQualifiers(visible, f)
                        : download("/admin/export/" + f, "assessment-results." + f)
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
                    {visible.map((r) => (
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
                {!visible.length && (
                  <p>
                    {!rows.length
                      ? "No invitations have been generated yet."
                      : stage2Only && !base.length
                        ? "No candidates have qualified for Stage 2 yet."
                        : "No matching candidates."}
                  </p>
                )}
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
                    {v.title} · {new Date(v.created).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} ·{" "}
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
