import { test, expect, type Page } from "@playwright/test";
test("demo question connects to accepted peer and restores edits", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByText("Explore demo").click();
  await page.getByText("Inbox", { exact: true }).click();
  await page.getByRole("button", { name: /Maya Sen/ }).click();
  await page.getByText("Accept request").click();
  await expect(page.getByText("Send message")).toBeVisible();
  await page.getByText("Course feed").click();
  await page.getByText("Start doubt room").first().click();
  await page.getByText("Open with Maya Sen").click();
  const editor = page.locator(".cm-content");
  await editor.click();
  await page.keyboard.type("print(42)");
  await expect(page.getByText("Synced", { exact: true })).toBeVisible();
  await page.getByText("All rooms").click();
  await page
    .getByRole("button", { name: /log of the likelihood.*Maya/ })
    .click();
  await expect(editor).toContainText("print(42)");
  expect(
    await page.evaluate(() => document.body.scrollWidth <= innerWidth),
  ).toBe(true);
});

test("two isolated browser sessions merge code and drawing after a dropped connection", async ({
  browser,
  baseURL,
}) => {
  const rows: { seq: number; delta: string; nonce: string }[] = [];
  let disconnected = false;
  const pages: Page[] = [];
  try {
    for (const name of ["Asha", "Dev"]) {
      const page = await browser.newPage({ baseURL });
      pages.push(page);
      await page.route("https://campus.test/auth/v1/**", async (route) => {
        const path = new URL(route.request().url()).pathname;
        const user = { id: name, email: name + "@north.test" };
        if (path.endsWith("/authorize"))
          return route.fulfill({
            status: 302,
            headers: { location: baseURL + "/?code=test" },
          });
        return route.fulfill({
          json: path.endsWith("/token")
            ? {
                user,
                access_token: name,
                refresh_token: "test",
                expires_in: 3600,
                token_type: "bearer",
              }
            : user,
        });
      });
      await page.route("**/api/**", async (route) => {
        const req = route.request();
        const path = new URL(req.url()).pathname;
        if (path === "/api/me")
          return route.fulfill({
            json: {
              id: name,
              name,
              role: "student",
              institution: "North",
              programme: "",
              department: "",
              batch: "",
              bio: "",
              interests: "",
            },
          });
        if (path === "/api/community")
          return route.fulfill({ json: { people: [] } });
        if (path === "/api/rooms") {
          const cmd = req.postDataJSON();
          if (cmd.action === "list")
            return route.fulfill({
              json: [
                {
                  id: "r",
                  title: "Shared problem",
                  body: "Find x",
                  name: name === "Asha" ? "Dev" : "Asha",
                },
              ],
            });
          if (disconnected && name === "Dev") return route.abort();
          if (cmd.action === "pull")
            return route.fulfill({
              json: rows.slice(cmd.after, cmd.after + 25),
            });
          if (!rows.some((r) => r.nonce === cmd.nonce))
            rows.push({ ...cmd, seq: rows.length + 1 });
        }
        return route.fulfill({ json: { ok: true } });
      });
      await page.goto("/");
      await page.getByText("Sign in with Google").click();
      await page.getByText("Rooms", { exact: true }).click();
      await page.getByRole("button", { name: /Shared problem/ }).click();
      await expect(page.locator(".cm-content")).toBeVisible();
    }
    const [a, b] = pages;
    disconnected = true;
    for (const [i, p] of pages.entries()) {
      await p.locator(".cm-content").click();
      await p.keyboard.type(i ? "Beta" : "Alpha");
    }
    await expect(b.getByText(/Unsynced edits/)).toBeVisible();
    const svg = a.locator(".sketch");
    await svg.scrollIntoViewIfNeeded();
    const box = (await svg.boundingBox())!;
    await a.mouse.move(box.x + 8, box.y + 8);
    await a.mouse.down();
    await a.mouse.move(box.x + 110, box.y + 80, { steps: 6 });
    await a.mouse.up();
    await expect(a.getByText("Synced", { exact: true })).toBeVisible();
    disconnected = false;
    await b.getByText("Sync now").click();
    await expect(b.locator(".sketch polyline")).toHaveCount(1);
    await expect(b.getByText("Synced", { exact: true })).toBeVisible();
    await a.getByText("Sync now").click();
    await expect(a.locator(".cm-content")).toContainText("Beta");
    await expect(b.locator(".cm-content")).toContainText("Alpha");
    expect(await a.locator(".cm-content").innerText()).toBe(
      await b.locator(".cm-content").innerText(),
    );
  } finally {
    await Promise.all(pages.map((p) => p.close()));
  }
});
