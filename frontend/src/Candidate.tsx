import { useEffect, useRef, useState } from "react";
import { Welcome } from "./Welcome";
import { api, type Config, type Session } from "./api";
import { useDevices, DevicePanel } from "./Devices";
import { Exam } from "./Exam";
const defaults = {
  mcq_minutes: 35,
  written_minutes: 20,
  sound_threshold: 0.12,
  sound_duration_ms: 700,
  sound_cooldown_ms: 5000,
};
export function Candidate() {
  const token = location.pathname.match(/^\/test\/([\w-]+)\/?$/)?.[1];
  const [invite, setInvite] = useState<{
      name: string;
      email: string;
      config: Config;
    } | null>(null),
    [s, setSession] = useState<Session | null>(null),
    [err, setErr] = useState(""),
    [busy, setBusy] = useState(false),
    [ack, setAck] = useState(false),
    [counts, setCounts] = useState<Record<string, number>>({}),
    [notice, setNotice] = useState("");
  const live = useRef<Session | null>(null),
    events = useRef<{ id: string; kind: string; observed_at: string }[]>([]),
    sending = useRef(false);
  async function send() {
    if (sending.current) return;
    sending.current = true;
    try {
      while (events.current.length && live.current?.id) {
        await api("/event", events.current[0]);
        events.current.shift();
        if (live.current?.id)
          sessionStorage.setItem(
            "bs-events-" + live.current.id,
            JSON.stringify(events.current),
          );
      }
    } catch {
    } finally {
      sending.current = false;
    }
  }
  function record(kind: string) {
    if (!live.current?.id) return;
    events.current.push({
      id: crypto.randomUUID(),
      kind,
      observed_at: new Date().toISOString(),
    });
    sessionStorage.setItem(
      "bs-events-" + live.current.id,
      JSON.stringify(events.current),
    );
    setCounts((c) => ({ ...c, [kind]: (c[kind] || 0) + 1 }));
    if (kind === "sound")
      setNotice("Sound detected. Please keep your surroundings quiet.");
    void send();
  }
  const dev = useDevices(s?.config || invite?.config || defaults, record);
  function accept(next: Session) {
    const previous = live.current;
    if (next.id && previous?.id !== next.id) {
      try {
        events.current = JSON.parse(
          sessionStorage.getItem("bs-events-" + next.id) || "[]",
        );
      } catch {
        events.current = [];
      }
    }
    if (previous?.id && next.message)
      sessionStorage.removeItem("bs-events-" + previous.id);
    live.current = next;
    setSession(next);
    setCounts(next.counts || {});
    if (next.id) sessionStorage.setItem("bs-active", "1");
    if (next.message) sessionStorage.removeItem("bs-active");
    setErr("");
    if (next.message) {
      dev.stop();
      sessionStorage.setItem("bs-receipt", next.message);
      history.replaceState(null, "", "/complete");
      if (document.fullscreenElement)
        void document.exitFullscreen().catch(() => {});
    } else
      history.replaceState(
        null,
        "",
        location.hash === "#review" && !previous && next.stage !== "transition"
          ? "/assessment#review"
          : "/assessment",
      );
    window.scrollTo(0, 0);
  }
  useEffect(() => {
    let mounted = true;
    async function load() {
      try {
        if (location.pathname === "/assessment") {
          const session = await api("/session");
          if (mounted) accept(session);
        } else if (token) {
          const i = await api("/invitation", { token });
          if (!mounted) return;
          if (i.resume) accept(await api("/session"));
          else setInvite(i);
        } else if (location.pathname === "/complete")
          setSession({
            message:
              sessionStorage.getItem("bs-receipt") ||
              "Your assessment session has ended.",
          } as Session);
        else if (location.pathname !== "/")
          setErr("Open your personal invitation link to begin.");
      } catch (e) {
        if (mounted) setErr((e as Error).message);
      }
    }
    void load();
    return () => {
      mounted = false;
    };
  }, []);
  useEffect(() => {
    if (!s?.id) return;
    const vis = () => {
      if (document.hidden) record("tab");
    };
    const blur = () => record("blur");
    const fs = () => {
      if (!document.fullscreenElement) record("fullscreen");
    };
    document.addEventListener("visibilitychange", vis);
    window.addEventListener("blur", blur);
    document.addEventListener("fullscreenchange", fs);
    window.addEventListener("online", send);
    const retry = setInterval(() => void send(), 6000);
    return () => {
      document.removeEventListener("visibilitychange", vis);
      window.removeEventListener("blur", blur);
      document.removeEventListener("fullscreenchange", fs);
      window.removeEventListener("online", send);
      clearInterval(retry);
    };
  }, [s?.id]);
  async function start(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!dev.ready || !ack || busy) return;
    setBusy(true);
    setErr("");
    const profile = Object.fromEntries(new FormData(e.currentTarget));
    try {
      await document.documentElement.requestFullscreen();
      const next = await api("/start", {
        token,
        profile: { ...profile, year: Number(profile.year) },
        acknowledged: true,
        camera: dev.stream
          ?.getVideoTracks()
          .some((t) => t.readyState === "live" && !t.muted),
        microphone: dev.stream
          ?.getAudioTracks()
          .some((t) => t.readyState === "live" && !t.muted),
      });
      sessionStorage.removeItem("bs-receipt");
      accept(next);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (invite && location.hash === "#registration") {
      document.getElementById("registration")?.scrollIntoView();
    }
  }, [invite]);
  if (s?.message)
    return (
      <main className="wrap page">
        <div className="kicker">BeyondSure careers</div>
        <h1>Assessment complete</h1>
        <p className="lead">{s.message}</p>
      </main>
    );
  if (s)
    return (
      <Exam
        key={s.id + s.stage}
        s={s}
        dev={dev}
        accept={accept}
        counts={counts}
        notice={notice}
      />
    );
  if (!invite && (token || location.pathname !== "/"))
    return (
      <main className="wrap page">
        <h1>{err ? "Invitation unavailable" : "Opening your assessment…"}</h1>
        <p>{err || "Checking your invitation and session."}</p>
        {err && <button onClick={() => location.reload()}>Retry</button>}
      </main>
    );
  return (
    <>
      <Welcome
        name={invite?.name}
        config={invite?.config}
        onContinue={
          invite
            ? () => document.getElementById("registration")?.scrollIntoView()
            : undefined
        }
      />
      {invite && (
        <main id="registration" className="wrap page">
          <div className="kicker">Stage 01</div>
          <h1>Registration & device checks</h1>
          <div className="twocol">
            <form className="panel stack" onSubmit={start}>
              <h2>Candidate details</h2>
              <div className="fields">
                <label>
                  Full name
                  <input readOnly value={invite.name} />
                </label>
                <label>
                  Email address
                  <input readOnly value={invite.email} />
                </label>
                {[
                  ["mobile", "Mobile number"],
                  ["college", "College or university"],
                  ["degree", "Degree or qualification"],
                  ["specialisation", "Specialisation"],
                  ["year", "Graduation year"],
                  ["city", "Current city"],
                ].map(([id, label]) => (
                  <label key={id}>
                    {label}
                    <input
                      name={id}
                      required
                      type={
                        id === "year"
                          ? "number"
                          : id === "mobile"
                            ? "tel"
                            : "text"
                      }
                      min={id === "year" ? 1950 : undefined}
                      max={id === "year" ? 2100 : undefined}
                      maxLength={id === "mobile" ? 19 : 120}
                      minLength={id === "college" ? 2 : 1}
                    />
                  </label>
                ))}
              </div>
              <h2>Before you start</h2>
              <ul>
                <li>
                  Complete the multiple-choice round to qualify for the written
                  round. Each round has its own time limit.
                </li>
                <li>
                  You have one attempt. Once started, the timer runs
                  continuously, including while you are disconnected.
                </li>
                <li>
                  Work independently on a desktop or laptop with a stable
                  connection. Copying and pasting are restricted.
                </li>
                <li>
                  Keep your camera and microphone connected. Tab switches,
                  fullscreen exits, focus loss, sound events and device
                  interruptions are logged.
                </li>
              </ul>
              <h3>Candidate privacy</h3>
              <p>
                The recruitment team may review your registration details,
                answers, timing and activity events. Camera and microphone
                processing stays on your device. No audio, video or photographs
                are recorded or transmitted. Sound events alone do not determine
                recruitment outcomes.
              </p>
              <label className="row">
                <input
                  type="checkbox"
                  checked={ack}
                  onChange={(e) => setAck(e.target.checked)}
                  required
                />
                I have read the instructions and acknowledge the privacy notice.
              </label>
              <button disabled={!ack || !dev.ready || busy}>
                {busy ? "Starting…" : "Start Assessment"}
              </button>
              <p className="small">
                Starting uses your personal invitation and begins the first
                round timer.
              </p>
              {err && <p role="alert">{err}</p>}
            </form>
            <DevicePanel dev={dev} />
          </div>
        </main>
      )}
    </>
  );
}
