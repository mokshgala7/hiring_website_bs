import http from "k6/http";
import { check, fail, sleep } from "k6";
import { SharedArray } from "k6/data";
const n = Number(__ENV.VUS || 50);
const tokens = new SharedArray(
  "synthetic invitations",
  () => JSON.parse(open("../.local/load-fixture.json")).tokens,
);
const answers = JSON.parse(open("../.local/load-fixture.json")).answers;
export const options = {
  scenarios: {
    assessment: {
      executor: "per-vu-iterations",
      vus: n,
      iterations: 1,
      maxDuration: "10m",
    },
  },
  thresholds: { checks: ["rate==1"], http_req_failed: ["rate<0.01"] },
};
const base = "http://127.0.0.1:8175/api";
const params = {
  headers: {
    Origin: "http://localhost:5174",
    "X-Assessment-Request": "1",
    "Content-Type": "application/json",
  },
};
function post(path, body) {
  const r = http.post(base + path, JSON.stringify(body), params);
  if (!check(r, { [path + " accepted"]: (v) => v.status === 200 }))
    fail(path + " status " + r.status);
  return r.json();
}
export default function () {
  const token = tokens[__VU - 1];
  post("/invitation", { token });
  sleep(0.25);
  const s = post("/start", {
    token,
    acknowledged: true,
    camera: true,
    microphone: true,
    profile: {
      mobile: "9876543210",
      college: "Fixture",
      degree: "BA",
      specialisation: "Business",
      year: 2026,
      city: "Pune",
    },
  });
  const r = http.get(base + "/session", params);
  check(r, { "session restored": r.status === 200 });
  for (const q of s.questions) {
    post("/answer", {
      stage: "mcq",
      qid: q.id,
      value: answers[q.prompt],
      revision: 0,
    });
    sleep(0.1);
  }
  post("/submit", { stage: "mcq" });
  const w = post("/submit", { stage: "transition" });
  for (const q of w.questions) {
    post("/answer", {
      stage: "written",
      qid: q.id,
      value: "Synthetic written assessment response.",
      revision: 0,
    });
    sleep(0.1);
  }
  const final = post("/submit", { stage: "written" });
  check(final, { "assessment finished": final.stage === "finished" });
}
