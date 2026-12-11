import { useEffect, useRef, useState } from "react";
import { api, type Config } from "./api";
export function useDevices(config: Config, onEvent: (kind: string) => void) {
  const [ready, setReady] = useState(false),
    [error, setError] = useState(""),
    [level, setLevel] = useState(0),
    [stream, setStream] = useState<MediaStream | null>(null),
    [busy, setBusy] = useState(false);
  const cleanup = useRef<() => void>(() => {}),
    event = useRef(onEvent),
    generation = useRef(0);
  event.current = onEvent;
  function stop() {
    generation.current++;
    cleanup.current();
    cleanup.current = () => {};
    setReady(false);
    setStream(null);
    setLevel(0);
  }
  useEffect(() => {
    const leave = () => stop();
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      generation.current++;
      cleanup.current();
    };
  }, []);
  async function verify() {
    stop();
    const id = generation.current;
    setBusy(true);
    setError("");
    let media: MediaStream | undefined,
      ctx: AudioContext | undefined,
      timer = 0;
    try {
      if (
        !window.isSecureContext ||
        !navigator.mediaDevices?.getUserMedia ||
        !window.AudioContext ||
        !document.fullscreenEnabled ||
        /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent)
      )
        throw Error(
          "Use a desktop or laptop browser with camera, microphone and fullscreen support.",
        );
      await api("/health");
      media = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: true,
      });
      if (id !== generation.current) {
        media.getTracks().forEach((t) => t.stop());
        return;
      }
      ctx = new AudioContext();
      await ctx.resume();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      ctx.createMediaStreamSource(media).connect(analyser);
      const buf = new Float32Array(analyser.fftSize);
      const live = media;
      const context = ctx;
      cleanup.current = () => {
        clearInterval(timer);
        live.getTracks().forEach((t) => t.stop());
        void context.close().catch(() => {});
      };
      const has = (kind: string) =>
        live
          .getTracks()
          .some(
            (t) =>
              t.kind === kind &&
              t.enabled &&
              !t.muted &&
              t.readyState === "live",
          );
      if (!has("audio") || !has("video"))
        throw Error("Both live camera and microphone inputs are required.");
      let since = 0,
        last = -Infinity,
        interrupted = false;
      function inspect() {
        if (interrupted) return;
        const camera = has("video"),
          mic = has("audio");
        if (!camera || !mic) {
          interrupted = true;
          if (!camera) event.current("camera");
          if (!mic) event.current("microphone");
          setReady(false);
          setError(
            "Device access was interrupted. Restore permissions and verify both devices to continue. The timer keeps running.",
          );
          return;
        }
        analyser.getFloatTimeDomainData(buf);
        const rms = Math.sqrt(
          buf.reduce((sum, v) => sum + v * v, 0) / buf.length,
        );
        setLevel(rms);
        const t = performance.now();
        if (rms >= config.sound_threshold) {
          if (!since) since = t;
          if (
            t - since >= config.sound_duration_ms &&
            t - last >= config.sound_cooldown_ms
          ) {
            last = t;
            event.current("sound");
          }
        } else since = 0;
      }
      live.getTracks().forEach((track) => {
        track.onended = inspect;
        track.onmute = inspect;
      });
      timer = window.setInterval(inspect, 150);
      setStream(live);
      setReady(true);
      event.current("restored");
    } catch (e) {
      clearInterval(timer);
      media?.getTracks().forEach((t) => t.stop());
      if (ctx?.state !== "closed") void ctx?.close().catch(() => {});
      setError(
        e instanceof DOMException
          ? "Allow camera and microphone access in your browser’s site settings, connect both devices, then verify again."
          : String((e as Error).message),
      );
    } finally {
      setBusy(false);
    }
  }
  return { ready, error, level, stream, busy, verify, stop };
}
export type Devices = ReturnType<typeof useDevices>;
export function DevicePanel({ dev }: { dev: Devices }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.srcObject = dev.stream;
  }, [dev.stream]);
  return (
    <div className="panel">
      <h3>Device verification</h3>
      <p className="small">
        Your preview stays on this device. Audio and video are never recorded or
        transmitted.
      </p>
      <video
        ref={ref}
        muted
        autoPlay
        playsInline
        aria-label="Local camera preview"
      />
      <div className="small">
        Camera · {dev.ready ? "Connected" : "Verification required"}
        <br />
        Microphone · {dev.ready ? "Connected" : "Verification required"}
      </div>
      <meter
        aria-label="Microphone input level"
        min={0}
        max={1}
        value={Math.min(1, dev.level * 4)}
      />
      {dev.error && <p role="alert">{dev.error}</p>}
      {!dev.ready && (
        <button className="secondary" onClick={dev.verify} disabled={dev.busy}>
          {dev.busy ? "Checking devices…" : "Verify devices"}
        </button>
      )}
    </div>
  );
}
