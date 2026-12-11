import type { JSONContent } from "@tiptap/react";
import type { Sketch } from "./WrittenAnswer";

export async function request(path: string, body?: unknown) {
  const res = await fetch("/api" + path, {
    method: body === undefined ? "GET" : "POST",
    cache: "no-store",
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      "X-Assessment-Request": "1",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw Error(data.detail || "The service is unavailable. Please retry.");
  }
  return res;
}
export async function api(path: string, body?: unknown) {
  return (await request(path, body)).json();
}
export async function download(path: string, name: string, body?: unknown) {
  const blob = await (await request(path, body)).blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export type Config = Record<string, number>;
export type Q = {
  id: string;
  title: string;
  prompt: string;
  options: { id: string; text: string }[];
  answer: string;
  document?: JSONContent | null;
  sketch?: Sketch | null;
  marked: boolean;
  eliminated: string[];
  revision: number;
};
export type Session = {
  stage: "mcq" | "written" | "transition" | "closed" | "finished";
  id: string;
  name: string;
  deadline: number;
  serverNow: number;
  config: Config;
  questions: Q[];
  counts: Record<string, number>;
  message?: string;
};
