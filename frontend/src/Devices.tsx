import { useEffect, useRef, useState } from "react";
import { api } from "./api";

export function useDevices(onEvent: (kind: string) => void) {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [busy, setBusy] = useState(false);
  const cleanup = useRef<() => void>(() => {});
  const event = useRef(onEvent);
  const generation = useRef(0);
  event.current = onEvent;

  function stop() {
    generation.current++;
    cleanup.current();
    cleanup.current = () => {};
    setReady(false);
    setStream(null);
    setBusy(false);
  }

  useEffect(() => {
    window.addEventListener("pagehide", stop);
    return () => {
      window.removeEventListener("pagehide", stop);
      generation.current++;
      cleanup.current();
    };
  }, []);

  async function verify() {
    stop();
    const id = generation.current;
    setBusy(true);
    setError("");
    try {
      if (
        !window.isSecureContext ||
        !navigator.mediaDevices?.getUserMedia ||
        !document.fullscreenEnabled ||
        /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent)
      )
        throw Error("Use a desktop or laptop browser with camera and fullscreen support.");

      await api("/health");
      if (id !== generation.current) return;
      const media = await navigator.mediaDevices.getUserMedia({ video: true });
      if (id !== generation.current) {
        media.getTracks().forEach((track) => track.stop());
        return;
      }

      const tracks = media.getVideoTracks();
      let timer = 0;
      cleanup.current = () => {
        clearInterval(timer);
        for (const track of tracks) {
          track.onended = null;
          track.onmute = null;
        }
        media.getTracks().forEach((track) => track.stop());
      };
      const hasCamera = () => tracks.some(
        (track) => track.enabled && !track.muted && track.readyState === "live",
      );
      if (!hasCamera()) throw Error("A working camera is required.");

      function inspect() {
        if (id === generation.current && !hasCamera()) {
          stop();
          event.current("camera");
          setError("Camera access was interrupted. Restore permission and verify your camera to continue.");
        }
      }
      for (const track of tracks) {
        track.onended = inspect;
        track.onmute = inspect;
      }
      timer = window.setInterval(inspect, 250);
      setStream(media);
      setReady(true);
      event.current("restored");
    } catch (error) {
      if (id !== generation.current) return;
      stop();
      setError(
        error instanceof DOMException
          ? "Allow camera access in your browser’s site settings, then verify again."
          : (error as Error).message,
      );
    } finally {
      if (id === generation.current) setBusy(false);
    }
  }

  return { ready, error, stream, busy, verify, stop };
}

export type Devices = ReturnType<typeof useDevices>;

export function DevicePanel({ dev }: { dev: Devices }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.srcObject = dev.stream;
  }, [dev.stream]);
  return (
    <div className="panel">
      <h3>Camera verification</h3>
      <p className="small">Your camera preview stays on this device.</p>
      <video ref={ref} muted autoPlay playsInline aria-label="Local camera preview" />
      {dev.ready && <p className="small">Camera connected</p>}
      {dev.error && <p role="alert">{dev.error}</p>}
      {!dev.ready && (
        <button className="secondary" onClick={dev.verify} disabled={dev.busy}>
          {dev.busy ? "Checking camera…" : "Verify camera"}
        </button>
      )}
    </div>
  );
}
