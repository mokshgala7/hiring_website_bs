import { useState } from "react";
import {
  MonitorCheck,
  ListChecks,
  PenLine,
  Clock3,
  ShieldCheck,
  ChevronRight,
} from "lucide-react";

export function Welcome({
  name,
  config,
  onContinue,
}: {
  name?: string;
  config?: Record<string, number>;
  onContinue?: () => void;
}) {
  const [open, setOpen] = useState(false),
    [link, setLink] = useState(""),
    [error, setError] = useState("");
  function follow(e: React.FormEvent) {
    e.preventDefault();
    const code = link.trim().toLowerCase();
    if (import.meta.env.DEV && (code === "moksh" || code === "kunal")) {
      location.assign("/api/local-demo?code=" + code);
      return;
    }
    try {
      const url = new URL(link, location.origin);
      if (
        url.origin !== location.origin ||
        !/^\/test\/[\w-]{32,128}$/.test(url.pathname)
      )
        throw Error();
      location.assign(url.pathname);
    } catch {
      setError(
        "Paste the complete invitation link from your recruitment email.",
      );
    }
  }
  return (
    <main className="wrap">
      <div className="crumb">
        Candidate portal <ChevronRight size={14} /> Assessment overview
      </div>
      <div className="welcome">
        <div>
          <div className="eyeline">BEYONDSURE CAREERS</div>
          <h1>
            Recruitment
            <br />
            assessment
          </h1>
          <p className="lead">
            {name ? "Welcome, " + name + ". " : "Welcome to BeyondSure. "}
            Complete your assessment to take the next step in our recruitment
            process.
          </p>
          {onContinue ? (
            <button onClick={onContinue}>Continue to registration</button>
          ) : sessionStorage.getItem("bs-active") ? (
            <button onClick={() => location.assign("/assessment")}>
              Resume assessment
            </button>
          ) : (
            <button onClick={() => setOpen(!open)}>Open my invitation</button>
          )}
          {open && (
            <form className="linkform" onSubmit={follow}>
              <label>
                Personal invitation link
                <input
                  type="text"
                  autoFocus
                  required
                  value={link}
                  onChange={(e) => setLink(e.target.value)}
                  placeholder="Paste the link from your email"
                />
              </label>
              <button>Continue</button>
              {error && <p role="alert">{error}</p>}
            </form>
          )}
        </div>
        <aside className="overview">
          <img src="/beyondsure.png" alt="BeyondSure. Click. Cover. Relax." />
          <h2>Assessment overview</h2>
          <dl>
            <div>
              <dt>
                <ListChecks />
                Evaluation rounds
              </dt>
              <dd>2 rounds</dd>
            </div>
            <div>
              <dt>
                <Clock3 />
                Round time limits
              </dt>
              <dd>
                {config?.mcq_minutes ?? 35} + {config?.written_minutes ?? 20}{" "}
                min
              </dd>
            </div>
            <div>
              <dt>
                <MonitorCheck />
                Device required
              </dt>
              <dd>Desktop or laptop</dd>
            </div>
            <div>
              <dt>
                <ShieldCheck />
                Attempts allowed
              </dt>
              <dd>One</dd>
            </div>
          </dl>
        </aside>
      </div>
      <section className="stages">
        <h2>Your assessment stages</h2>
        <div className="stagegrid">
          {[
            [
              MonitorCheck,
              "01",
              "Registration & checks",
              "Confirm your details and verify your camera and microphone before starting.",
            ],
            [
              ListChecks,
              "02",
              "Multiple-choice round",
              "Answer questions on reasoning, business judgement and problem-solving.",
            ],
            [
              PenLine,
              "03",
              "Written round",
              "Qualified candidates respond to workplace scenarios in their own words.",
            ],
          ].map(([Icon, num, title, desc]: any) => (
            <article key={num}>
              <div className="stagetop">
                <Icon size={22} />
                <span>STAGE {num}</span>
              </div>
              <h3>{title}</h3>
              <p>{desc}</p>
            </article>
          ))}
        </div>
      </section>
    </main>
  );
}
