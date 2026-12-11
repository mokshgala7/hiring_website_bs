import { useEffect, useRef, useState } from "react";
import { SatRound } from "./SatRound";
import { api, type Q, type Session } from "./api";
import { DevicePanel, type Devices } from "./Devices";
type Draft = Pick<Q, "answer" | "marked" | "eliminated" | "revision">;
export function Exam({
  s,
  dev,
  accept,
  counts,
  notice,
}: {
  s: Session;
  dev: Devices;
  accept: (s: Session) => void;
  counts: Record<string, number>;
  notice: string;
}) {
  const key = "bs-drafts-" + s.id + "-" + s.stage;
  const [idx, setIdx] = useState(() =>
      Math.max(
        0,
        Math.min(
          s.questions.length - 1,
          Number(sessionStorage.getItem(key + "-index")) || 0,
        ),
      ),
    ),
    [qs, setQs] = useState<Q[]>(s.questions),
    [status, setStatus] = useState("All changes saved"),
    [busy, setBusy] = useState(false);
  const drafts = useRef<Record<string, Draft>>({}),
    saved = useRef(s.questions),
    chain = useRef<Promise<boolean>>(Promise.resolve(true)),
    timer = useRef(0),
    origin = useRef(performance.now());
  const [seconds, setSeconds] = useState(() =>
      Math.max(0, Math.ceil((s.deadline - s.serverNow) / 1000)),
    ),
    [online, setOnline] = useState(navigator.onLine),
    [full, setFull] = useState(!!document.fullscreenElement);
  function cache() {
    if (Object.keys(drafts.current).length)
      sessionStorage.setItem(key, JSON.stringify(drafts.current));
    else sessionStorage.removeItem(key);
  }
  function edit(patch: Partial<Draft>) {
    const item = qs[idx];
    const next = { ...item, ...patch };
    drafts.current[item.id] = {
      answer: next.answer,
      marked: next.marked,
      eliminated: next.eliminated,
      revision: next.revision,
    };
    setQs(qs.map((q) => (q.id === item.id ? next : q)));
    cache();
    setStatus("Saving…");
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void flush(), 550);
  }
  function flush() {
    const run = async () => {
      try {
        for (const [id] of Object.entries(drafts.current)) {
          const d = drafts.current[id];
          if (!d) continue;
          const res = await api("/answer", {
            stage: s.stage,
            qid: id,
            value: d.answer,
            marked: d.marked,
            eliminated: d.eliminated,
            revision: d.revision,
          });
          if (drafts.current[id] === d) delete drafts.current[id];
          else if (drafts.current[id])
            drafts.current[id].revision = res.revision;
          setQs((prev) =>
            prev.map((q) =>
              q.id === id ? { ...q, revision: res.revision } : q,
            ),
          );
          cache();
        }
        setStatus(
          Object.keys(drafts.current).length ? "Saving…" : "All changes saved",
        );
        return true;
      } catch (e) {
        setStatus("Unsaved changes · " + (e as Error).message);
        return false;
      }
    };
    chain.current = chain.current.then(run, run);
    return chain.current;
  }
  useEffect(() => {
    try {
      drafts.current = JSON.parse(sessionStorage.getItem(key) || "{}");
      setQs(saved.current.map((q) => ({ ...q, ...drafts.current[q.id] })));
      if (Object.keys(drafts.current).length) void flush();
    } catch {
      sessionStorage.removeItem(key);
    }
    const tick = setInterval(
      () =>
        setSeconds(
          Math.max(
            0,
            Math.ceil(
              (s.deadline -
                s.serverNow -
                (performance.now() - origin.current)) /
                1000,
            ),
          ),
        ),
      250,
    );
    const autosave = setInterval(() => {
      if (Object.keys(drafts.current).length) void flush();
    }, 5000);
    const net = () => {
      setOnline(navigator.onLine);
      if (navigator.onLine) void flush();
    };
    const fs = () => setFull(!!document.fullscreenElement);
    window.addEventListener("online", net);
    window.addEventListener("offline", net);
    document.addEventListener("fullscreenchange", fs);
    return () => {
      clearInterval(tick);
      clearInterval(autosave);
      clearTimeout(timer.current);
      window.removeEventListener("online", net);
      window.removeEventListener("offline", net);
      document.removeEventListener("fullscreenchange", fs);
    };
  }, [key]);
  useEffect(() => {
    if (seconds !== 0) return;
    let alive = true;
    const check = async () => {
      try {
        const next = await api("/session");
        if (alive && next.stage !== s.stage) {
          sessionStorage.removeItem(key);
          accept(next);
        }
      } catch {
        if (alive) setStatus("Reconnecting to confirm the round outcome…");
      }
    };
    void check();
    const t = setInterval(check, 3000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [seconds === 0]);
  async function submit() {
    setBusy(true);
    try {
      if (!(await flush())) return;
      const next = await api("/submit", { stage: s.stage });
      sessionStorage.removeItem(key);
      accept(next);
    } catch (e) {
      setStatus((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function move(n: number) {
    if (busy) return;
    setBusy(true);
    await flush();
    setIdx(n);
    sessionStorage.setItem(key + "-index", String(n));
    setBusy(false);
  }
  if (s.stage !== "transition")
    return (
      <SatRound
        {...{
          s,
          dev,
          qs,
          idx,
          seconds,
          busy,
          online,
          full,
          status,
          counts,
          notice,
          edit,
          move,
          flush,
          submit,
        }}
      />
    );
  return (
    <main className="wrap page">
      <div className="kicker">Stage 3 · {s.name}</div>
      <h1>Written round instructions</h1>
      <div className="twocol">
        <section className="panel stack">
          <h2>You qualified for the written round</h2>
          <p>
            You have {s.config.written_minutes} minutes to respond to workplace
            scenarios. You can revisit questions and submit partial answers for
            manual review.
          </p>
          <p>
            Automatic start in{" "}
            <strong>
              {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
            </strong>
          </p>
          <button disabled={!dev.ready || busy} onClick={submit}>
            Start Written Assessment
          </button>
          <p role="status">{status}</p>
        </section>
        <DevicePanel dev={dev} />
      </div>
    </main>
  );
}
