import { test, expect } from "@playwright/test";
test("demo profile edits stay in this tab", async ({ page }, info) => {
  await page.goto("/");
  await expect(page.locator("img")).toBeVisible();
  await page.screenshot({
    path: "test-results/" + info.project.name + ".png",
    fullPage: true,
  });
  const open = page.getByRole("button", { name: "Explore demo" });
  await open.click();
  const name = page.getByLabel("Display name");
  await name.fill("Updated Student");
  await page.getByText("Discard").click();
  await expect(name).toHaveValue("Aditi Rao");
  await name.fill("Asha Das");
  await page.getByText("Save changes").click();
  await expect(page.getByRole("status")).toHaveText("Profile saved");
  await expect(page.getByRole("heading", { name: "Asha Das" })).toBeVisible();
  expect(
    await page.evaluate(() => document.body.scrollWidth <= innerWidth),
  ).toBe(true);
  await page.getByText("Exit demo").click();
  await page.reload();
  await open.click();
  await expect(name).toHaveValue("Asha Das");
});
test("OAuth redirect, membership and profile save with simulated network", async ({
  page,
}) => {
  const account = { id: "student-1", email: "student@north.test" };
  const profile = {
    id: account.id,
    institution: "North",
    name: "Student",
    role: "student",
    programme: "",
    department: "",
    batch: "",
    bio: "",
    interests: "",
  };
  await page.route("https://campus.test/auth/v1/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/authorize")) {
      expect(url.searchParams.get("provider")).toEqual("google");
      expect(url.searchParams.get("code_challenge")).toBeTruthy();
      return route.fulfill({
        status: 302,
        headers: { location: "http://127.0.0.1:5190/?code=mock" },
      });
    }
    if (url.pathname.endsWith("/token")) {
      expect(route.request().postDataJSON().auth_code).toBe("mock");
      return route.fulfill({
        json: {
          access_token: "mock-access",
          refresh_token: "mock-refresh",
          expires_in: 3600,
          token_type: "bearer",
          user: account,
        },
      });
    }
    return route.fulfill({ json: account });
  });
  let joined = false;
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    expect(req.headers().authorization).toBe("Bearer mock-access");
    if (req.url().endsWith("/join")) {
      joined = true;
      return route.fulfill({ json: { joined: true } });
    }
    expect(joined).toBe(true);
    if (req.method() === "PUT") Object.assign(profile, req.postDataJSON());
    return route.fulfill({ json: profile });
  });
  await page.goto("/");
  await page.getByText("Sign in with Google").click();
  await page.getByLabel("Display name").fill("Student One", { timeout: 8000 });
  await page.getByText("Save changes").click();
  await expect(page.getByRole("status")).toHaveText("Profile saved");
  expect(profile.name).toBe("Student One");
  await page.getByText("Sign out").click();
  await expect(page.getByText("Explore demo")).toBeVisible();
});
