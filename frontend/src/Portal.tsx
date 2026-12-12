import { useEffect, useState } from "react";
import { LayoutDashboard, Link2, PlusCircle, Users, ClipboardList, FileText, ListChecks, Star, UserCog, History, Settings, LogOut, SlidersHorizontal, ChevronDown } from "lucide-react";
import "./dashboard.css";
import { Admin } from "./Admin";
import { api, download } from "./api";
type Row = Record<string, any>;
type Submit = React.FormEvent<HTMLFormElement>;
const data = (e: Submit) => {
  e.preventDefault();
  return Object.fromEntries(new FormData(e.currentTarget)) as Record<
    string,
    string
  >;
};
const icons: Record<string, typeof Users> = {
  Dashboard: LayoutDashboard, "Generate Links": PlusCircle, "Link Management": Link2,
  Candidates: Users, "Assessment Management": ClipboardList, "Results and Responses": FileText,
  "Selected for Stage 2": ListChecks, "Shortlisted Candidates": Star,
  "Administrator Management": UserCog, "Activity Logs": History, Settings,
};
const pages = [
  "Dashboard",
  "Generate Links",
  "Link Management",
  "Candidates",
  "Assessment Management",
  "Results and Responses",
  "Selected for Stage 2",
  "Shortlisted Candidates",
  "Administrator Management",
  "Activity Logs",
  "Settings",
];
const stamp = (value: string) =>
  value
    ? new Date(value).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })
    : "—";
const code = (r: Row) => "BS-" + String(r.serial_no).padStart(6, "0");
function status(r: Row) {
  if (r.revoked) return "Revoked";
  const stage: Record<string, string> = {
    mcq: "In Progress — Round 1",
    transition: "Qualified — Round 2 Pending",
    written: "In Progress — Round 2",
    closed: "Completed — Not Qualified",
    finished: "Completed — All Rounds",
  };
  return (
    stage[r.stage] ||
    (Date.parse(r.expires) <= Date.now()
      ? "Expired"
      : r.first_opened
        ? "Opened — Not Started"
        : "Unused")
  );
}
function input(label: string, name: string, type = "text", required = true) {
  return (
    <label>
      {label}
      <input name={name} type={type} required={required} />
    </label>
  );
}
export function Portal() {
  const [me, setMe] = useState<Row | null>(null),
    [loading, load] = useState(true),
    [view, go] = useState("Dashboard"),
    [message, msg] = useState(""),
    [busy, lock] = useState(false),
    [show, toggle] = useState(false);
  const [rows, setRows] = useState<Row[]>([]),
    [versions, setVersions] = useState<Row[]>([]),
    [batches, setBatches] = useState<Row[]>([]),
    [users, setUsers] = useState<Row[]>([]),
    [logs, setLogs] = useState<Row[]>([]);
  const [filters, filter] = useState<Record<string, string>>({}),
    [page, setPage] = useState(0),
    [sort, setSort] = useState("newest"),
    [selected, select] = useState<string[]>([]),
    [opened, open] = useState(""),
    [batch, setBatch] = useState(""),
    [requestId, request] = useState(crypto.randomUUID()),
    [account, editAccount] = useState<Row | null>(null),
    [logPage, setLogPage] = useState(0);
  const [attemptedOnly, setAttemptedOnly] = useState(true);
  const [updated, setUpdated] = useState<Date>();
  async function refresh() {
    const [r, v, b] = await Promise.all([
      api("/admin/candidates"),
      api("/admin/versions"),
      api("/admin/batches"),
    ]);
    setRows(r);
    setVersions(v);
    setBatches(b);
    setUpdated(new Date());
  }
  useEffect(() => {
    api("/admin/me")
      .then(setMe)
      .catch(() => {})
      .finally(() => load(false));
  }, []);
  useEffect(() => {
    if (!me || me.must_change) return;
    const update = () => refresh().catch((e) => msg(e.message));
    void update();
    const id = setInterval(update, 30000);
    return () => clearInterval(id);
  }, [me]);
  useEffect(() => {
    if (view === "Administrator Management")
      api("/admin/users")
        .then(setUsers)
        .catch((e) => msg(e.message));
    if (view === "Activity Logs")
      api("/admin/audit?offset=" + 100 * logPage)
        .then(setLogs)
        .catch((e) => msg(e.message));
  }, [view, logPage]);
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    lock(true);
    msg("");
    try {
      await fn();
    } catch (e) {
      msg((e as Error).message);
    } finally {
      lock(false);
    }
  }
  function navigate(s: string) {
    go(s);
    msg("");
    open("");
    setPage(0);
    select([]);
  }
  const feedback = <p role="status">{message}</p>;
  if (loading) return <main className="wrap page">Loading portal…</main>;
  if (!me)
    return (
      <main className="wrap page">
        <h1>Admin Portal</h1>
        <form
          className="panel stack portal-login"
          onSubmit={(e) => {
            const b = data(e);
            void run(async () => {
              await api("/admin/login", b);
              setMe(await api("/admin/me"));
            });
          }}
        >
          {input("Email address", "username", "email")}
          {input("Password", "password", show ? "text" : "password")}
          <label>
            <input
              type="checkbox"
              checked={show}
              onChange={(e) => toggle(e.target.checked)}
            />{" "}
            Show password
          </label>
          <button disabled={busy}>Sign in</button>
          {feedback}
        </form>
      </main>
    );
  const passwordForm = (
    <form
      className="panel stack portal-login"
      onSubmit={(e) => {
        const b = data(e);
        void run(async () => {
          if (b.password !== b.confirm) throw Error("Passwords must match.");
          await api("/admin/change-password", {
            current: b.current,
            password: b.password,
          });
          setMe(null);
          go("Dashboard");
          msg("Password changed. Sign in again.");
        });
      }}
    >
      <h2>Change password</h2>
      {input("Current password", "current", "password")}
      {input("New password (at least 14 characters)", "password", "password")}
      {input("Confirm new password", "confirm", "password")}
      <button disabled={busy}>Change password</button>
    </form>
  );
  if (me.must_change)
    return (
      <main className="wrap page">
        {passwordForm}
        {feedback}
      </main>
    );
  function field(key: string, value: string) {
    filter({ ...filters, [key]: value });
    setPage(0);
    select([]);
  }
  const invitations = rows.filter(
    (r) =>
      (!filters.version || r.version === filters.version) &&
      (!filters.batch || r.batch === filters.batch) &&
      (!filters.start ||
        Date.parse(r.created) >=
          Date.parse(filters.start + "T00:00:00+05:30")) &&
      (!filters.end ||
        Date.parse(r.created) <
          Date.parse(filters.end + "T00:00:00+05:30") + 86400000),
  );
  const matching = view === "Dashboard" && attemptedOnly ? invitations.filter(r => !!r.attempt) : invitations;
  const filtered = matching
    .filter(
      (r) =>
        (!filters.status || status(r) === filters.status) &&
        (!filters.expiry ||
          new Date(r.expires).toLocaleDateString("en-CA", {
            timeZone: "Asia/Kolkata",
          }) === filters.expiry) &&
        (!filters.query ||
          [r.name, r.email, code(r)]
            .join(" ")
            .toLowerCase()
            .includes(filters.query.toLowerCase())) &&
        (!filters.score || String(r.score) === filters.score) &&
        (!filters.qualified || String(r.qualified) === filters.qualified),
    )
    .sort((a, b) =>
      sort === "name"
        ? String(a.name).localeCompare(String(b.name))
        : sort === "oldest"
          ? a.serial_no - b.serial_no
          : b.serial_no - a.serial_no,
    );
  const names = Object.fromEntries(versions.map((v) => [v.id, v.title])),
    batchNames = Object.fromEntries(batches.map((b) => [b.id, b.name]));
  const controls = (
    <div className="fields">
      <label>
        Assessment
        <select
          value={filters.version || ""}
          onChange={(e) => field("version", e.target.value)}
        >
          <option value="">All assessments</option>
          {versions.map((v) => (
            <option key={v.id} value={v.id}>
              {v.title} · {stamp(v.created)}
            </option>
          ))}
        </select>
      </label>
      <label>
        Generation batch
        <select
          value={filters.batch || ""}
          onChange={(e) => field("batch", e.target.value)}
        >
          <option value="">All batches</option>
          {batches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
      </label>
      {["start", "end"].map((k) => (
        <label key={k}>
          {k === "start" ? "Generated from" : "Generated through"} (IST)
          <input
            type="date"
            value={filters[k] || ""}
            onChange={(e) => field(k, e.target.value)}
          />
        </label>
      ))}
    </div>
  );
  const states = [
    "Unused",
    "Opened — Not Started",
    "In Progress — Round 1",
    "Qualified — Round 2 Pending",
    "In Progress — Round 2",
    "Completed — Not Qualified",
    "Completed — All Rounds",
    "Expired",
    "Revoked",
  ];
  const count = (f: (r: Row) => boolean) => matching.filter(f).length;
  const metrics: Record<string, number | string> = {
    "Total links": matching.length,
    ...Object.fromEntries(
      states.map((s) => [s, count((r) => status(r) === s)]),
    ),
    "Assessments in progress": count(r => ["mcq", "transition", "written"].includes(r.stage)),
    "Assessments completed": count(r => ["closed", "finished"].includes(r.stage)),
    "Registered candidates": count((r) => !!r.attempt),
    "Round 1 completed": count((r) => r.score != null),
    "Qualified for Round 2": count((r) => r.qualified === true),
    "Awaiting review": count(
      (r) => r.stage === "finished" && r.review === "Pending review",
    ),
    Shortlisted: count((r) => r.review === "Shortlisted"),
    Rejected: count((r) => r.review === "Rejected"),
    "Link utilisation":
      (matching.length
        ? (100 * count((r) => !!r.attempt)) / matching.length
        : 0
      ).toFixed(1) + "%",
  };
  function exportsFor(id: string) {
    return (
      <div className="actions">
        {["csv", "xlsx"].map((f) => (
          <button
            className="secondary"
            key={f}
            disabled={busy}
            onClick={() =>
              void run(() =>
                download(
                  "/admin/batches/" + id + "/export/" + f,
                  "assessment-links." + f,
                  {},
                ),
              )
            }
          >
            Download {f.toUpperCase()}
          </button>
        ))}
      </div>
    );
  }
  return (
    <main className="portal-layout">
      <aside>
        <strong>{me.full_name || me.username}</strong>
        <small>{me.username}</small>
        <nav>
          {pages
            .filter(
              (p) =>
                me.role === "super" ||
                !["Administrator Management", "Activity Logs"].includes(p),
            )
            .map((p) => {
              const Icon = icons[p];
              return <button key={p} aria-current={view === p ? "page" : undefined}
                className={["Generate Links","Candidates","Administrator Management","Settings"].includes(p) ? "group-start" : ""}
                onClick={() => navigate(p)}>
                <Icon size={17} aria-hidden />{p}
              </button>
            })}
          <button
            onClick={() =>
              void run(async () => {
                await api("/admin/logout", {});
                location.reload();
              })
            }
          >
            <LogOut size={17} aria-hidden /> Logout
          </button>
        </nav>
      </aside>
      <section className="portal-content">
        <div className="dashboard-title">
          <h1>{view}</h1>
          {view === "Dashboard" && <button onClick={() => navigate("Generate Links")}>＋ Generate links</button>}
        </div>
        {feedback}
        {view === "Dashboard" && (
          <div className="overview-board">
            <details className="overview-filters">
              <summary><SlidersHorizontal size={16}/> Filters
                <span>{[attemptedOnly ? "Attempted" : "All invitations", names[filters.version] || "All assessments",batchNames[filters.batch] || "All batches",filters.start,filters.end].filter(Boolean).join(" · ")}</span>
                <ChevronDown size={16}/>
              </summary>
              <label>Participation
                <select value={attemptedOnly ? "Attempted" : "All invitations"} onChange={e => setAttemptedOnly(e.target.value === "Attempted")}>
                  <option>Attempted</option>
                  <option>All invitations</option>
                </select>
              </label>
              {controls}
              <button className="secondary" onClick={() => {setAttemptedOnly(false);filter({});setPage(0);select([]);}}>Clear filters</button>
            </details>
            {updated ? <>
              <div className="overview-totals">
                {(attemptedOnly ? ["Registered candidates","Assessments in progress","Assessments completed","Awaiting review"] : ["Total links","Registered candidates","Assessments in progress","Assessments completed"]).map((key) =>
                  <div key={key}><span>{key === "Registered candidates" ? "Attempted" : key}</span><strong>{metrics[key]}</strong></div>)}
              </div>
              <div className="overview-grid">
                <section>
                  <h2>Candidate progress</h2>
                  {["Registered candidates","Round 1 completed","Qualified for Round 2","Completed — All Rounds"].map((key,index) =>
                    <div className="progress-step" key={key}>
                      <div><span>{["Started","Completed Round 1","Qualified for Round 2","Completed Round 2"][index]}</span><b>{metrics[key]}</b></div>
                      <progress aria-label={key} value={Number(metrics[key])} max={Number(metrics["Registered candidates"]) || 1}/>
                    </div>)}
                </section>
                {!attemptedOnly && <section>
                  <h2>Invitation links</h2>
                  <div className="usage"><strong>{metrics["Link utilisation"]}</strong> used</div>
                  {["Unused","Opened — Not Started","Expired","Revoked"].map(key =>
                    <div key={key} className="overview-line"><span>{key}</span><b>{metrics[key]}</b></div>)}
                </section>}
                <section>
                  <h2>Assessment status</h2>
                  {states.slice(2,6).map(key => <div key={key} className="overview-line"><span>{key}</span><b>{metrics[key]}</b></div>)}
                </section>
                <section style={attemptedOnly ? {gridColumn:"1 / -1"} : undefined}>
                  <h2>Recruitment review</h2>
                  {["Awaiting review","Shortlisted","Rejected"].map(key => <div key={key} className="overview-line"><span>{key}</span><b>{metrics[key]}</b></div>)}
                  <button className="review-link" onClick={() => navigate("Results and Responses")}>Review responses →</button>
                </section>
              </div>
              <small>Updated {stamp(updated.toISOString())} IST · Refreshes every 30 seconds</small>
            </> : <p>Loading dashboard…</p>}
          </div>
        )}
        {view === "Generate Links" && (
          <>
            <form
              className="panel stack"
              onChange={() => request(crypto.randomUUID())}
              onSubmit={(e) => {
                const b = data(e);
                void run(async () => {
                  const result = await api("/admin/batches", {
                    ...b,
                    id: requestId,
                    quantity: Number(b.quantity),
                    expires: new Date(b.expires).toISOString(),
                  });
                  setBatch(result.id);
                  msg(result.quantity + " links generated.");
                  await refresh();
                });
              }}
            >
              <label>
                Assessment
                <select required name="version">
                  {versions.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.title} · {stamp(v.created)}
                    </option>
                  ))}
                </select>
              </label>
              {input("Batch name", "name")}
              <label>
                Number of links
                <input
                  required
                  type="number"
                  name="quantity"
                  defaultValue={500}
                  min="1"
                  max="5000"
                />
              </label>
              {input("Expiry (local time)", "expires", "datetime-local")}
              <button disabled={busy}>Generate Links</button>
            </form>
            {batch && exportsFor(batch)}
          </>
        )}
        {view === "Link Management" && (
          <>
            {controls}
            <div className="fields">
              <label>
                Search name, email or link ID
                <input onChange={(e) => field("query", e.target.value)} />
              </label>
              <label>
                Status
                <select onChange={(e) => field("status", e.target.value)}>
                  <option value="">All</option>
                  {states.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
              <label>
                Expiry date (IST)
                <input
                  type="date"
                  onChange={(e) => field("expiry", e.target.value)}
                />
              </label>
              <label>
                Round 1 score
                <input
                  type="number"
                  onChange={(e) => field("score", e.target.value)}
                />
              </label>
              <label>
                Qualified
                <select onChange={(e) => field("qualified", e.target.value)}>
                  <option value="">All</option>
                  <option>true</option>
                  <option>false</option>
                </select>
              </label>
              <label>
                Sort
                <select value={sort} onChange={(e) => setSort(e.target.value)}>
                  {["newest", "oldest", "name"].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
            </div>
            <p>An opening may be an automated email preview.</p>
            <div className="actions">
              <button
                disabled={!selected.length || busy}
                onClick={() =>
                  void run(async () => {
                    if (!confirm("Revoke selected unused links?")) return;
                    await api("/admin/link-action", {
                      ids: selected,
                      action: "revoke",
                    });
                    select([]);
                    await refresh();
                  })
                }
              >
                Revoke selected
              </button>
              <form
                onSubmit={(e) => {
                  const b = data(e);
                  void run(async () => {
                    await api("/admin/link-action", {
                      ids: selected,
                      action: "extend",
                      expires: new Date(b.expires).toISOString(),
                    });
                    await refresh();
                  });
                }}
              >
                {input("New expiry", "expires", "datetime-local")}
                <button disabled={!selected.length || busy}>
                  Extend selected
                </button>
              </form>
            </div>
            {filters.batch && exportsFor(filters.batch)}
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    {[
                      "Select",
                      "Link",
                      "Assessment",
                      "Batch",
                      "Creator",
                      "Generated (IST)",
                      "Expiry (IST)",
                      "First opened",
                      "Started",
                      "Candidate",
                      "Email",
                      "Status",
                      "Score",
                      "Qualified",
                      "Finished",
                      "Actions",
                    ].map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filtered.slice(page * 25, page * 25 + 25).map((r) => (
                    <tr key={r.id}>
                      <td>
                        <input
                          type="checkbox"
                          disabled={!!r.attempt || r.revoked}
                          checked={selected.includes(r.id)}
                          onChange={(e) =>
                            select(
                              e.target.checked
                                ? [...selected, r.id]
                                : selected.filter((x) => x !== r.id),
                            )
                          }
                        />
                      </td>
                      <td>{code(r)} · /test/••••</td>
                      {[
                        names[r.version],
                        batchNames[r.batch],
                        batches.find((b) => b.id === r.batch)?.creator,
                        stamp(r.created),
                        stamp(r.expires),
                        stamp(r.first_opened),
                        stamp(r.started),
                        r.name,
                        r.email,
                        status(r),
                        r.score,
                        r.qualified == null ? "—" : String(r.qualified),
                        stamp(r.finished),
                      ].map((v, i) => (
                        <td key={i}>{v ?? "—"}</td>
                      ))}
                      <td>
                        <button
                          onClick={() => {
                            navigate("Candidates");
                            open(r.id);
                          }}
                        >
                          View details
                        </button>
                        {r.can_copy && !r.attempt && !r.revoked && (
                          <button
                            onClick={() =>
                              void run(async () => {
                                const x = await api("/admin/link-action", {
                                  ids: [r.id],
                                  action: "copy",
                                });
                                await navigator.clipboard.writeText(x.url);
                                msg("Link copied.");
                              })
                            }
                          >
                            Copy link
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button disabled={!page} onClick={() => setPage(page - 1)}>
              Previous
            </button>{" "}
            {page + 1}{" "}
            <button
              disabled={(page + 1) * 25 >= filtered.length}
              onClick={() => setPage(page + 1)}
            >
              Next
            </button>
          </>
        )}
        {[
          "Candidates",
          "Assessment Management",
          "Results and Responses",
          "Selected for Stage 2",
          "Shortlisted Candidates",
        ].includes(view) && (
          <Admin key={view} section={view} invitation={opened} />
        )}
        {view === "Settings" && passwordForm}
        {view === "Activity Logs" && (
          <>
            <table>
              <tbody>
                {logs.map((l) => (
                  <tr key={l.id}>
                    {[stamp(l.at), l.actor, l.action, l.target].map((s, i) => (
                      <td key={i}>{s}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <button disabled={!logPage} onClick={() => setLogPage(logPage - 1)}>
              Previous
            </button>
            <button
              disabled={logs.length < 100}
              onClick={() => setLogPage(logPage + 1)}
            >
              Next
            </button>
          </>
        )}
        {view === "Administrator Management" && (
          <>
            <button onClick={() => editAccount({})}>Add administrator</button>
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    {[
                      "Name",
                      "Email",
                      "Role",
                      "Active",
                      "Created",
                      "Last login",
                      "Created by",
                      "",
                    ].map((s, i) => (
                      <th key={i}>{s}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {users.map((u) => (
                    <tr key={u.username}>
                      {[
                        u.full_name,
                        u.username,
                        u.role,
                        String(u.active),
                        stamp(u.created_at),
                        stamp(u.last_login),
                        u.created_by,
                      ].map((x, i) => (
                        <td key={i}>{x}</td>
                      ))}
                      <td>
                        <button onClick={() => editAccount(u)}>Manage</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {account && (
              <form
                className="panel stack"
                key={account.username || "add"}
                onSubmit={(e) => {
                  const b = data(e);
                  void run(async () => {
                    if (b.password !== b.confirm)
                      throw Error("Temporary passwords must match.");
                    await api("/admin/users", {
                      email: b.email.toLowerCase(),
                      role: b.role,
                      name: b.name,
                      active: b.active === "on",
                      action: b.action,
                      current: b.current,
                      password: b.password || null,
                    });
                    setUsers(await api("/admin/users"));
                    editAccount(null);
                    msg("Account updated.");
                  });
                }}
              >
                <label>
                  Email
                  <input
                    name="email"
                    type="email"
                    defaultValue={account.username}
                    readOnly={!!account.username}
                    required
                  />
                </label>
                <label>
                  Full name
                  <input
                    name="name"
                    defaultValue={account.full_name}
                    required
                  />
                </label>
                <label>
                  Action
                  <select name="action">
                    {(account.username
                      ? ["edit", "reset", "revoke"]
                      : ["add"]
                    ).map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Role
                  <select name="role" defaultValue={account.role || "admin"}>
                    <option>admin</option>
                    <option>super</option>
                  </select>
                </label>
                <label>
                  <input
                    type="checkbox"
                    name="active"
                    defaultChecked={account.active ?? true}
                  />{" "}
                  Active
                </label>
                {input("Temporary password", "password", "password", false)}
                {input(
                  "Confirm temporary password",
                  "confirm",
                  "password",
                  false,
                )}
                {input("Your password", "current", "password")}
                <button disabled={busy}>Save administrator</button>
              </form>
            )}
          </>
        )}
      </section>
    </main>
  );
}
