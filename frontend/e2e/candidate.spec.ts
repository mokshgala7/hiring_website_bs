import { test, expect, request } from "@playwright/test";
const origin = "http://localhost:5176";
async function fixture() {
  const http = await request.newContext({
    baseURL: origin,
    extraHTTPHeaders: { Origin: origin, "X-Assessment-Request": "1" },
  });
  expect(
    (
      await http.post("/api/admin/login", {
        data: { username: "browser-fixture", password: "local-test-fixture" },
      })
    ).status(),
  ).toBe(200);
  const v = (await (await http.get("/api/admin/versions")).json())[0];
  const bank = await (await http.get("/api/admin/versions/" + v.id)).json();
  const res = await http.post("/api/admin/invitations", {
    data: {
      version: v.id,
      csv: "name,email\nBrowser Candidate,browser@example.invalid",
    },
  });
  expect(res.status()).toBe(200);
  const url = (await res.text()).trim().split(",").pop()!;
  await http.dispose();
  return { url, bank };
}
test("Invitation homepage, verification, interruptions, autosave and both rounds", async ({
  page,
  context,
}) => {
  const { url, bank } = await fixture();
  await context.grantPermissions(["camera", "microphone"]);
  // Deterministic local amplitude for testing the sound threshold and visible count.
  await page.addInitScript(() => {
    AnalyserNode.prototype.getFloatTimeDomainData = function (samples) {
      samples.fill(0.24);
    };
  });
  await page.goto(url);
  await expect(
    page.getByRole("heading", { name: "Recruitment assessment", exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Full name")).toHaveValue("Browser Candidate");
  for (const [label, value] of [
    ["Mobile number", "9876543210"],
    ["College or university", "Test College"],
    ["Degree or qualification", "BSc"],
    ["Specialisation", "Math"],
    ["Graduation year", "2026"],
    ["Current city", "Pune"],
  ])
    await page.getByLabel(label, { exact: true }).fill(value);
  await page.getByRole("checkbox").check();
  const start = page.getByRole("button", {
    name: "Start Assessment",
    exact: true,
  });
  await expect(start).toBeDisabled();
  await page.getByRole("button", { name: "Verify devices" }).click();
  await expect(start).toBeEnabled();
  await start.click();
  await expect(
    page.getByRole("heading", { name: "Multiple-choice round", exact: true }),
  ).toBeVisible();
  await expect(page).toHaveURL(origin + "/assessment");
  for (const device of ["audio", "video"]) {
    await page.evaluate((kind) => {
      const media = document.querySelector("video")!.srcObject as MediaStream;
      media
        .getTracks()
        .find((t) => t.kind === kind)!
        .stop();
    }, device);
    await expect(page.getByRole("radio").first()).toBeDisabled();
    await page.getByRole("button", { name: "Verify devices" }).click();
    await expect(page.getByRole("radio").first()).toBeEnabled();
  }
  await expect
    .poll(
      async () =>
        Number(await page.getByLabel("Times sound detected").textContent()),
      { timeout: 10000 },
    )
    .toBeGreaterThan(0);
  const mark = page.getByRole("button", { name: "Mark for Review" });
  await mark.click();
  await expect(mark).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Toggle answer elimination" }).click();
  await page.getByRole("button", { name: "Eliminate A", exact: true }).click();
  await expect(page.getByRole("radio").first()).toBeDisabled();
  await page.getByRole("button", { name: "Restore A", exact: true }).click();
  await page.getByRole("button", { name: "Question 1 of 10" }).click();
  await page.getByRole("button", { name: "Go to Review Page" }).click();
  await expect(page.getByText(/1 marked for review/)).toBeVisible();
  await page
    .getByRole("button", { name: "Question 1, unanswered, for review" })
    .click();
  await expect(mark).toHaveAttribute("aria-pressed", "true");
  for (let i = 0; i < 10; i++) {
    await expect(
      page.getByText("Question " + (i + 1) + " of 10", { exact: true }),
    ).toBeVisible();
    const prompt = await page.locator(".prompt").textContent();
    const q = bank.find((q: any) => q.prompt === prompt);
    await page
      .getByRole("radio", { name: q.options[q.correct], exact: true })
      .check();
    if (i < 9) await page.getByRole("button", { name: "Next" }).click();
  }
  await page.getByRole("button", { name: /^Question .* of / }).click();
  await page.getByRole("button", { name: "Go to Review Page" }).click();
  await expect(
    page.getByRole("heading", { name: "Check Your Work" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Submit Test", exact: true }).click();
  await page.getByRole("button", { name: "Confirm submission" }).click();
  await page.getByRole("button", { name: "Start Written Assessment" }).click();
  const area = page.getByRole("textbox", {
    name: "Written response",
    exact: true,
  });
  await context.setOffline(true);
  await area.fill("Partial written answer in a local draft.");
  await expect(page.getByText(/Unsaved changes/)).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByText("All changes saved")).toBeVisible();
  await page.reload();
  await expect(area).toHaveValue("Partial written answer in a local draft.");
  await expect(area).toBeDisabled();
  await page.getByRole("button", { name: "Verify devices" }).click();
  await expect(area).toBeEnabled();
  await page.getByRole("button", { name: /^Question .* of / }).click();
  await page.getByRole("button", { name: "Go to Review Page" }).click();
  await expect(
    page.getByRole("heading", { name: "Check Your Work" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Submit Test", exact: true }).click();
  await page.getByRole("button", { name: "Confirm submission" }).click();
  await expect(
    page.getByRole("heading", { name: "Assessment complete" }),
  ).toBeVisible();
  await page.goto(url);
  await expect(
    page.getByRole("heading", { name: "Invitation unavailable" }),
  ).toBeVisible();
});
for (const missing of ["camera", "microphone"]) {
  test(missing + " denial leaves the invitation unused", async ({ page }) => {
    const { url } = await fixture();
    await page.addInitScript((missing) => {
      const original = navigator.mediaDevices.getUserMedia.bind(
        navigator.mediaDevices,
      );
      navigator.mediaDevices.getUserMedia = async (constraints) => {
        if (missing === "camera" ? constraints?.video : constraints?.audio)
          throw new DOMException("Denied", "NotAllowedError");
        return original(constraints);
      };
    }, missing);
    await page.goto(url);
    await page.getByRole("button", { name: "Verify devices" }).click();
    await expect(page.getByRole("alert")).toContainText(
      "Allow camera and microphone",
    );
    await expect(
      page.getByRole("button", { name: "Start Assessment", exact: true }),
    ).toBeDisabled();
    await page.reload();
    await expect(page.getByLabel("Email address")).toHaveValue(
      "browser@example.invalid",
    );
  });
}

test("Recruiter dashboard shows monitoring counts, invitation CSV and version controls", async ({
  page,
}) => {
  await page.goto("/admin");
  await page.getByLabel("Username", { exact: true }).fill("browser-fixture");
  await page.getByLabel("Password", { exact: true }).fill("local-test-fixture");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(
    page.getByRole("heading", { name: "Recruitment dashboard" }),
  ).toBeVisible();
  await expect(
    page.getByRole("columnheader", { name: "Times sound detected" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Invitations", exact: true }).click();
  await page
    .getByLabel("Candidate list", { exact: true })
    .fill("name,email\nAdmin UI Candidate,admin-ui@example.invalid");
  const downloaded = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Generate links and download CSV" })
    .click();
  expect((await downloaded).suggestedFilename()).toBe("invitations.csv");
  await page.getByRole("button", { name: "Assessments", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Assessment editor" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(
    page.getByRole("heading", { name: "Administrator sign-in" }),
  ).toBeVisible();
});
