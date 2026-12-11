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
        data: { username: "browser-fixture@beyondsure.in", password: "local-test-fixture" },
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
  await context.grantPermissions(["camera"]);
  await page.addInitScript(() => {
    const getUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      if (constraints?.audio) throw new Error("The assessment must only request video");
      return getUserMedia(constraints);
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
  const age = page.getByLabel("Age (years)", { exact: true });
  await expect(age).toHaveAttribute("required", "");
  await age.fill("23");
  await page.getByRole("checkbox").check();
  const start = page.getByRole("button", {
    name: "Start Assessment",
    exact: true,
  });
  await expect(start).toBeDisabled();
  await page.getByRole("button", { name: "Verify camera" }).click();
  await expect(start).toBeEnabled();
  await start.click();
  await expect(
    page.getByRole("heading", { name: "Multiple-choice round", exact: true }),
  ).toBeVisible();
  await expect(page).toHaveURL(origin + "/assessment");
  await page.evaluate(() => {
    const preview = document.querySelector(".sat-camera video") as HTMLVideoElement;
    (preview.srcObject as MediaStream).getVideoTracks()[0].stop();
  });
  await expect(page.getByRole("radio").first()).toBeDisabled();
  await page.getByRole("button", { name: "Verify camera" }).click();
  await expect(page.getByRole("radio").first()).toBeEnabled();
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
  await expect(page.getByRole("heading", { name: "Round 2 — Written Assessment" })).toBeVisible();
  await expect(page.getByText("Question 1 of 4", { exact: true })).toBeVisible();
  await expect(area).toBeEditable();
  await context.setOffline(true);
  const answer = "Partial written answer in a local draft.";
  await area.fill(answer);
  await area.press("ControlOrMeta+a");
  for (const shortcut of ["b", "i", "u"]) {
    await area.press("ControlOrMeta+" + shortcut);
  }
  await expect(area.locator("strong em u")).toHaveText(answer);
  await area.press("ControlOrMeta+z");
  await expect(area.locator("u")).toHaveCount(0);
  await area.press("ControlOrMeta+Shift+z");
  await expect(area.locator("strong em u")).toHaveText(answer);
  await area.dispatchEvent("paste", { clipboardData: await page.evaluateHandle(() => {
    const clipboard = new DataTransfer();
    clipboard.setData("text/plain", "unauthorised paste");
    return clipboard;
  }) });
  await expect(area).not.toContainText("unauthorised paste");
  await expect(page.getByText(/Unsaved changes/)).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByText("All changes saved")).toBeVisible();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await area.fill("Bullet response");
  await page.getByRole("button", { name: "Bullet list", exact: true }).click();
  await expect(area.locator("ul li")).toHaveText("Bullet response");
  await page.getByRole("button", { name: "Numbered list", exact: true }).click();
  await expect(area.locator("ol li")).toHaveText("Bullet response");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Insert table", exact: true }).click();
  await expect(area.locator("table tr")).toHaveCount(3);
  await area.locator("th p").first().click();
  await page.keyboard.type("Table text");
  await page.getByText("Add a sketch (optional)", { exact: true }).click();
  const canvas = page.getByLabel("Draw a sketch");
  const bounds = (await canvas.boundingBox())!;
  await page.mouse.move(bounds.x + 15, bounds.y + 15);
  await page.mouse.down();
  await page.mouse.move(bounds.x + 70, bounds.y + 40, { steps: 4 });
  await page.mouse.up();
  await expect(page.getByRole("button", { name: "Undo stroke" })).toBeEnabled();
  await expect(page.getByText("All changes saved")).toBeVisible();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(area.locator("ol li")).toHaveText("Bullet response");
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(area.locator("strong em u")).toHaveText(answer);
  await page.reload();
  await expect(area.locator("strong em u")).toHaveText(answer);
  await expect(page.getByText(/Word count: 7 \/ 250–400 words/)).toBeVisible();
  await expect(area).toBeDisabled();
  await expect(page.getByRole("button", { name: "Bold", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Verify camera" }).click();
  await expect(area).toBeEnabled();
  await page.getByRole("button", { name: /^Question .* of / }).click();
  await page.getByRole("button", { name: "Go to Review Page" }).click();
  await expect(
    page.getByRole("heading", { name: "Check Your Work" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Final Submit", exact: true }).click();
  await page.getByRole("button", { name: "Confirm submission" }).click();
  await expect(
    page.getByRole("heading", { name: "Assessment complete" }),
  ).toBeVisible();
  await page.goto(url);
  await expect(
    page.getByRole("heading", { name: "Invitation unavailable" }),
  ).toBeVisible();
  await page.goto("/beyond-sure-admin-portal");
  await page.getByLabel("Email address", { exact: true }).fill("browser-fixture@beyondsure.in");
  await page.getByLabel("Password", { exact: true }).fill("local-test-fixture");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("button", { name: "Candidates", exact: true }).click();
  await page.getByRole("button", { name: "Browser Candidate", exact: true }).first().click();
  await expect(page.getByText("Total written words · 11")).toBeVisible();
  await expect(page.getByText("Age (years) · 23", { exact: true })).toBeVisible();
  const writtenReviews = page.locator("details").filter({ has: page.getByText("Word count ·", { exact: false }) });
  await expect(writtenReviews).toHaveCount(4);
  for (const review of await writtenReviews.all()) await review.locator("summary").click();
  await expect(page.locator(".written-review strong em u")).toHaveText(answer);
  await expect(page.locator(".written-review ol li")).toHaveText("Bullet response");
  await expect(page.locator(".written-review table")).toContainText("Table text");
  await expect(page.getByLabel("Candidate sketch")).toBeVisible();

});
test("Camera denial leaves the invitation unused", async ({ page }) => {
  const { url } = await fixture();
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException("Denied", "NotAllowedError");
    };
  });
  await page.goto(url);
  await page.getByRole("button", { name: "Verify camera" }).click();
  await expect(page.getByRole("alert")).toContainText("Allow camera access");
  await expect(page.getByRole("button", { name: "Start Assessment", exact: true })).toBeDisabled();
  await page.reload();
  await expect(page.getByLabel("Email address")).toHaveValue("browser@example.invalid");
});

test("Recruiter dashboard shows monitoring counts, invitation CSV and version controls", async ({
  page,
}) => {
  await page.goto("/beyond-sure-admin-portal");
  await page.getByLabel("Email address", { exact: true }).fill("browser-fixture@beyondsure.in");
  await page.getByLabel("Password", { exact: true }).fill("local-test-fixture");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await page.getByRole("button", { name: "Generate Links" }).click();
  await page.getByLabel("Batch name").fill("Browser batch");
  await page.getByLabel("Expiry (local time)").fill("2099-12-31T23:00");
  await page.locator("form").getByRole("button", { name: "Generate Links" }).click();
  const downloaded = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download CSV" }).click();
  expect((await downloaded).suggestedFilename()).toBe("assessment-links.csv");
  await page.getByRole("button", { name: "Assessment Management" }).click();
  await expect(page.getByRole("heading", { name: "Assessment editor" })).toBeVisible();
  await page.getByRole("button", { name: "Logout" }).click();
  await expect(page.getByRole("heading", { name: "Admin Portal" })).toBeVisible();
});

test("Public landing, private portal and invalid invitations survive direct access and refresh", async ({ page }) => {
  for (const [path, title] of [["/", "Recruitment Assessment Portal"], ["/beyond-sure-admin-portal", "Admin Portal"], ["/admin", "Invitation unavailable"], ["/test/invalid-token", "Invitation unavailable"]]) {
    await page.goto(path);
    for (let pass = 0; pass < 2; pass++) {
      if (pass) await page.reload();
      await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
      if (path === "/") {
        await expect(page.getByRole("img", {name: "BeyondSure"})).toBeVisible();
        await expect(page.locator("footer")).toHaveText("© 2026 BeyondSure. All rights reserved.");
        await expect(page.locator("a,button,input,form")).toHaveCount(0);
      }
    }
  }
});
