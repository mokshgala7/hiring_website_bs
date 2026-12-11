import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { Bookmark, ChevronUp, Camera, Maximize, ArrowLeft, CircleHelp, Timer } from "lucide-react";
import type { Session, Q } from "./api";
import { DevicePanel, type Devices } from "./Devices";
const WrittenAnswer = lazy(() => import("./WrittenAnswer").then((module) => ({ default: module.WrittenAnswer })));
type Props = {
  s: Session;
  dev: Devices;
  qs: Q[];
  idx: number;
  seconds: number;
  busy: boolean;
  online: boolean;
  full: boolean;
  status: string;
  counts: Record<string, number>;
  edit: (p: Partial<Q>) => void;
  move: (i: number) => Promise<void>;
  flush: () => Promise<boolean>;
  submit: () => Promise<void>;
};
function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dlg = ref.current!;
    dlg.showModal();
    return () => dlg.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="sat-dialog"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="row">
        <h2 className="grow">{title}</h2>
        <button className="textbtn" onClick={close}>
          Close
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function SatRound({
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
}: Props) {
  const [modal, setModal] = useState<
      "" | "questions" | "directions" | "submit"
    >(""),
    [review, setReview] = useState(location.hash === "#review"),
    [hidden, hide] = useState(sessionStorage.getItem("bs-hide-time") === "yes"),
    [eliminate, toggle] = useState(false),
    [split, resize] = useState(50),
    [fsError, setFsError] = useState("");
  const panes = useRef<HTMLDivElement>(null),
    q = qs[idx],
    answered = qs.filter((q) => q.answer.trim() || q.sketch?.length).length,
    marked = qs.filter((q) => q.marked).length,
    disabled = busy || !dev.ready || seconds <= 0;
  const mcq = s.stage === "mcq",
    round = mcq ? "Multiple-choice round" : "Round 2 — Written Assessment";
  useEffect(() => {
    const fn = () => setReview(location.hash === "#review");
    window.addEventListener("hashchange", fn);
    return () => window.removeEventListener("hashchange", fn);
  }, []);
  async function showReview() {
    if (await flush()) {
      setModal("");
      setReview(true);
      history.replaceState(null, "", "/assessment#review");
    }
  }
  function returnToQuestions() {
    setReview(false);
    setModal("");
    history.replaceState(null, "", "/assessment");
  }
  async function visit(n: number) {
    await move(n);
    returnToQuestions();
  }
  const grid = (
    <>
      <p className="sat-legend">
        <span>◎ Current</span>
        <span>■ Answered</span>
        <span>□ Unanswered</span>
        <span>⚑ For review</span>
      </p>
      <div className="navgrid">
        {qs.map((v, i) => (
          <button
            key={v.id}
            disabled={busy}
            aria-current={idx === i ? "step" : undefined}
            className={
              ((v.answer || v.sketch?.length) ? "" : "secondary") + (idx === i ? " active" : "")
            }
            aria-label={`Question ${i + 1}, ${(v.answer || v.sketch?.length) ? "answered" : "unanswered"}${v.marked ? ", for review" : ""}`}
            onClick={() => visit(i)}
          >
            {i + 1}
            {v.marked && <Bookmark size={12} fill="currentColor" />}
          </button>
        ))}
      </div>
    </>
  );
  return (
    <main
      className="sat-shell"
      onCopy={(e) => {
        if (mcq || !(e.target as HTMLElement).closest(".written-answer .tiptap")) e.preventDefault();
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="sat-top">
        <div className="sat-heading">
          <h1>{round}</h1>
          <div className="sat-header-actions">
            <button className="textbtn" onClick={() => setModal("directions")}>
              <CircleHelp size={15} aria-hidden="true" /> Directions
            </button>
            <button
              className="textbtn"
              disabled={busy}
              onClick={async () => {
                if (await flush()) location.assign("/");
              }}
            >
              <ArrowLeft size={15} aria-hidden="true" /> Back to home
            </button>
          </div>
        </div>
        <div className="sat-save">
          <div className="sat-progress-label">
            <span>{answered} of {qs.length} answered</span>
            <span role="status">{status}</span>
          </div>
          <progress aria-label="Questions answered" value={answered} max={qs.length} />
          <div className="sat-activity">
            <span>Tab switches {counts.tab || 0}</span>
            <span>Fullscreen exits {counts.fullscreen || 0}</span>
          </div>
        </div>
        <div className="sat-clock">
          <div className="sat-time">
            <Timer size={18} aria-hidden="true" />
            {!hidden && (
              <time aria-label="Remaining time">
                {String(Math.floor(seconds / 60)).padStart(2, "0")}:
                {String(seconds % 60).padStart(2, "0")}
              </time>
            )}
          </div>
          <button
            className="textbtn"
            onClick={() => {
              hide(!hidden);
              sessionStorage.setItem("bs-hide-time", hidden ? "no" : "yes");
            }}
          >
            {hidden ? "Show timer" : "Hide timer"}
          </button>
        </div>
        <div className="sat-camera">
          {dev.ready ? (
            <video
              aria-label="Local camera preview"
              autoPlay
              muted
              playsInline
              ref={(node) => {
                if (node && node.srcObject !== dev.stream) node.srcObject = dev.stream;
              }}
            />
          ) : (
            <div className="sat-camera-placeholder" aria-hidden="true"><Camera size={20} /></div>
          )}
          <span>{dev.ready ? "Local camera preview" : seconds === 0 ? "Camera stopped" : "Camera disconnected"}</span>
        </div>
      </div>
      {!online && (
        <p className="notice">
          Connection interrupted. Unsaved responses will retry after
          reconnection.
        </p>
      )}
      {!dev.ready && seconds > 0 && (
        <div className="sat-verify">
          <div>
            <h3>Restore device access</h3>
            <p>Answer entry is paused. Your assessment timer continues.</p>
          </div>
          <DevicePanel dev={dev} />
        </div>
      )}
      {!full && (
        <div className="sat-alert">
          <button
            className="textbtn"
            onClick={() =>
              document.documentElement
                .requestFullscreen()
                .catch(() =>
                  setFsError("Allow fullscreen in your browser settings."),
                )
            }
          >
            <Maximize size={15} aria-hidden="true" /> Enter fullscreen
          </button>{" "}
          {fsError}
        </div>
      )}
      {review ? (
        <section className="sat-review">
          <div className="kicker">Stage {mcq ? "2" : "3"}</div>
          <h2>Check Your Work</h2>
          <p>
            Review your answers and return to any question before time expires.
            You may submit with unanswered questions.
          </p>
          <p>
            <strong>{qs.length} questions</strong> · {answered} answered ·{" "}
            {qs.length - answered} unanswered · {marked} marked for review
          </p>
          {grid}
          <div className="actions">
            <button className="secondary" onClick={returnToQuestions}>
              Return to assessment
            </button>
            <button disabled={disabled} onClick={() => setModal("submit")}>
              {mcq ? "Submit Test" : "Final Submit"}
            </button>
          </div>
        </section>
      ) : (
        <div
          ref={panes}
          className="sat-panes"
          style={
            {
              "--split": split + "fr",
              "--rest": 100 - split + "fr",
            } as CSSProperties
          }
        >
          <section className="sat-material">
            <div className="kicker">Question {idx + 1}</div>
            {!mcq && <h2 className="sat-question-title">{q.title}</h2>}
            <p className={mcq ? "prompt" : "prompt written-prompt"}>{q.prompt}</p>
            <span className="sat-watermark">
              {s.name} · {s.id.slice(0, 8)}
            </span>
          </section>
          <div
            className="sat-divider"
            tabIndex={0}
            role="separator"
            aria-label="Adjust panel widths"
            aria-valuemin={32}
            aria-valuemax={68}
            aria-valuenow={Math.round(split)}
            aria-orientation="vertical"
            onKeyDown={(e) => {
              if (["ArrowLeft", "ArrowRight"].includes(e.key)) {
                e.preventDefault();
                resize(
                  Math.max(
                    32,
                    Math.min(68, split + (e.key === "ArrowLeft" ? -2 : 2)),
                  ),
                );
              }
            }}
            onPointerDown={(e) =>
              e.currentTarget.setPointerCapture(e.pointerId)
            }
            onPointerMove={(e) => {
              if (
                e.currentTarget.hasPointerCapture(e.pointerId) &&
                panes.current
              ) {
                const r = panes.current.getBoundingClientRect();
                resize(
                  Math.max(
                    32,
                    Math.min(68, (100 * (e.clientX - r.left)) / r.width),
                  ),
                );
              }
            }}
          >
            ⋮
          </div>
          <section className="sat-response">
            <div className="sat-tools">
              {mcq ? <b>{idx + 1}</b> : <span className="sat-response-label">Your response</span>}
              <button
                className="textbtn"
                disabled={disabled}
                aria-pressed={q.marked}
                onClick={() => edit({ marked: !q.marked })}
              >
                <Bookmark size={17} fill={q.marked ? "currentColor" : "none"} />{" "}
                Mark for Review
              </button>
              {mcq && (
                <button
                  className="abc"
                  aria-label="Toggle answer elimination"
                  aria-pressed={eliminate}
                  onClick={() => toggle(!eliminate)}
                >
                  ABC
                </button>
              )}
            </div>
            {mcq ? (
              <>
                <p>Select one answer.</p>

                {q.options.map((o, i) => {
                  const gone = q.eliminated.includes(o.id),
                    sel = q.answer === o.id,
                    letter = String.fromCharCode(65 + i);
                  return (
                    <div className="sat-option-row" key={o.id}>
                      <button
                        role="radio"
                        aria-checked={sel}
                        aria-label={o.text}
                        disabled={disabled || gone}
                        className={
                          "sat-option" +
                          (gone ? " eliminated" : "") +
                          (sel ? " selected" : "")
                        }
                        onClick={() => edit({ answer: sel ? "" : o.id })}
                      >
                        <b>{letter}</b>
                        <span>{o.text}</span>
                      </button>
                      {eliminate && (
                        <button
                          className="secondary strike"
                          disabled={disabled}
                          aria-label={
                            (gone ? "Restore " : "Eliminate ") + letter
                          }
                          onClick={() =>
                            edit({
                              answer: sel ? "" : q.answer,
                              eliminated: gone
                                ? q.eliminated.filter((k) => k !== o.id)
                                : [...q.eliminated, o.id],
                            })
                          }
                        >
                          {gone ? "Undo" : letter}
                        </button>
                      )}
                    </div>
                  );
                })}
              </>
            ) : s.config.rich_text ? (
              <Suspense fallback={<p>Loading answer editor…</p>}>
                <WrittenAnswer
                  key={q.id}
                  question={q}
                  disabled={disabled}
                  edit={edit}
                  minimum={s.config.written_min_words}
                  maximum={s.config.written_max_words}
                />
              </Suspense>
            ) : (
              <label>
                Your response
                <textarea
                  aria-label="Written response"
                  rows={10}
                  disabled={disabled}
                  maxLength={20000}
                  onPaste={(e) => e.preventDefault()}
                  onDrop={(e) => e.preventDefault()}
                  value={q.answer}
                  onChange={(e) => edit({ answer: e.target.value })}
                />
                <small>
                  {
                    q.answer
                      .trim()
                      .split(/\s+/u)
                      .filter((w) => /[\p{L}\p{N}]/u.test(w)).length
                  }{" "}
                  words
                </small>
              </label>
            )}
            {mcq && <p className="small">Category · {q.title}</p>}
          </section>
        </div>
      )}
      <div className="sat-foot">
        <div>
          <b>{s.name}</b>
          <small>Assessment {s.id.slice(0, 8)}</small>
        </div>
        <button onClick={() => setModal("questions")}>
          Question {idx + 1} of {qs.length} <ChevronUp size={16} />
        </button>
        <div className="row">
          <button
            className="secondary"
            disabled={busy || (!review && idx === 0)}
            onClick={() => (review ? returnToQuestions() : visit(idx - 1))}
          >
            Back
          </button>
          {!review && (
            <button
              disabled={busy}
              onClick={() =>
                idx === qs.length - 1 ? showReview() : visit(idx + 1)
              }
            >
              {idx === qs.length - 1 ? "Review" : "Next"}
            </button>
          )}
        </div>
      </div>
      {modal && (
        <Modal
          title={
            modal === "questions"
              ? "Questions"
              : modal === "directions"
                ? "Assessment directions"
                : "Submit your test?"
          }
          close={() => {
            if (!busy) setModal("");
          }}
        >
          {modal === "questions" ? (
            <>
              {grid}
              <button onClick={showReview}>Go to Review Page</button>
            </>
          ) : modal === "directions" ? (
            <>
              <p>
                You have {mcq ? s.config.mcq_minutes : s.config.written_minutes}{" "}
                minutes. Use Back and Next to navigate. Mark for Review flags a
                question in the navigator and on Check Your Work.
              </p>
              <p>
                {mcq
                  ? "Select one answer per question. Select it again to clear it. Use ABC to eliminate and restore options. Incorrect and unanswered questions receive zero marks."
                  : "Write your own responses. Partial answers are saved for manual review."}
              </p>
              <p>
                The timer continues during review and while disconnected. Submit
                Test locks the round.
              </p>
            </>
          ) : (
            <>
              <p>
                You have answered {answered} of {qs.length} questions.{" "}
                {qs.length - answered} unanswered · {marked} marked for review.
              </p>
              <p>Submitting locks your responses for this round.</p>
              <button disabled={disabled} onClick={submit}>
                Confirm submission
              </button>
            </>
          )}
        </Modal>
      )}
    </main>
  );
}
