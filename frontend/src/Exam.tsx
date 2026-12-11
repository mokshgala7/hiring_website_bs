import { useEffect, useRef, useState } from "react";
import { SatRound } from "./SatRound";
import { api, type Q, type Session } from "./api";
import { DevicePanel, type Devices } from "./Devices";
type Draft = Pick<Q, "answer" | "marked" | "eliminated" | "revision" | "document" | "sketch">;
export function Exam({
  s,
  dev,
  accept,
  counts,
}: {
  s: Session;
  dev: Devices;
  accept: (s: Session) => void;
  counts: Record<string, number>;
}) {
  const key = "bs-drafts-" + s.id + "-" + s.stage;
  const [cached] = useState<Record<string, Draft>>(() => {
    try {
      const data = JSON.parse(sessionStorage.getItem(key) || "{}");
      return data && typeof data === "object" ? data : {};
    } catch {
      return {};
    }
  });
  const [idx, setIdx] = useState(() =>
      Math.max(
        0,
        Math.min(
          s.questions.length - 1,
          Number(sessionStorage.getItem(key + "-index")) || 0,
        ),
      ),
    ),
    [qs, setQs] = useState<Q[]>(() => s.questions.map((q) => ({ ...q, ...cached[q.id] }))),
    [status, setStatus] = useState("All changes saved"),
    [busy, setBusy] = useState(false);
  const drafts = useRef(cached),
    chain = useRef<Promise<boolean>>(Promise.resolve(true)),
    timer = useRef(0),
    origin = useRef(performance.now());
  const [seconds, setSeconds] = useState(() =>
      Math.max(0, Math.ceil((s.deadline - s.serverNow) / 1000)),
    ),
    [online, setOnline] = useState(navigator.onLine),
    [full, setFull] = useState(!!document.fullscreenElement);
  function cache() {
    try {
      if (Object.keys(drafts.current).length)
        sessionStorage.setItem(key, JSON.stringify(drafts.current));
      else sessionStorage.removeItem(key);
    } catch {
      // Continue saving to the server if the browser's storage quota is exhausted.
    }
  }
  function edit(patch: Partial<Draft>) {
    if (seconds <= 0 || !dev.ready || busy) return;
    const item = qs[idx];
    const next = { ...item, ...drafts.current[item.id], ...patch };
    drafts.current[item.id] = {
      answer: next.answer,
      marked: next.marked,
      eliminated: next.eliminated,
      revision: next.revision,
      document: next.document,
      sketch: next.sketch,
    };
    setQs((prev) => prev.map((q) => (q.id === item.id ? next : q)));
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
            ...(s.stage === "written" && s.config.rich_text
              ? { document: d.document ?? { type: "doc", content: [{ type: "paragraph" }] }, sketch: d.sketch }
              : { value: d.answer }),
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
    if (Object.keys(drafts.current).length) void flush();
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
    if (s.stage === "written") dev.stop();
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
      <h1>BeyondSure — Written Recruitment Assessment</h1>
      <div className="twocol">
        <section className="panel stack">
          <h2>You qualified for the written round</h2>
          {s.config.rich_text ? (
            <>
              <p>
                Answer all {s.config.written_count === 4 ? "four" : s.config.written_count} questions in {s.config.written_min_words} to {s.config.written_max_words} words each. State your assumptions, use numbers wherever you can, and say what you would check first. Bullets, rough tables and sketches are welcome. We are judging your thinking, not your polish.
              </p>
              <p>You may use any tools you like, subject to the assessment's browser restrictions, but expect to defend every answer live.</p>
              <h3>Assessment rules</h3>
              <ul>
                <li>You have {s.config.written_minutes} minutes to complete all {s.config.written_count === 4 ? "four" : s.config.written_count} questions.</li>
                <li>The timer will begin when you start the written assessment.</li>
                <li>The timer cannot be paused or restarted.</li>
                <li>You may navigate between questions during the assessment.</li>
                <li>Your responses will be saved automatically.</li>
                <li>Local camera monitoring will remain active.</li>
                <li>Responses will be submitted automatically when the timer expires.</li>
                <li>You cannot edit your responses after final submission.</li>
              </ul>
            </>
          ) : (
            <p>You have {s.config.written_minutes} minutes to respond to workplace scenarios. You can revisit questions and submit partial answers for manual review.</p>
          )}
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
