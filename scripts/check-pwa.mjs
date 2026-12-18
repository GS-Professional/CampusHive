import { chromium } from "@playwright/test";
import { preview } from "vite";
import assert from "node:assert/strict";
const server = await preview({
  root: "apps/web",
  preview: { host: "127.0.0.1", port: 0 },
});
const url = server.resolvedUrls.local[0];
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
});
try {
  const context = await browser.newContext({
    viewport: { width: 375, height: 812 },
  });
  const page = await context.newPage();
  await page.goto(url);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller)
      await new Promise((resolve) =>
        navigator.serviceWorker.addEventListener("controllerchange", resolve, {
          once: true,
        }),
      );
  });
  const keys = await page.evaluate(async () => {
    await fetch("/api/me", { headers: { Authorization: "Bearer test" } });
    await fetch("/?code=example");
    const cache = await caches.open(
      (await caches.keys()).find((k) => k.startsWith("campushive-static-")),
    );
    return (await cache.keys()).map(
      (req) => new URL(req.url).pathname + new URL(req.url).search,
    );
  });
  assert.ok(keys.includes("/index.html") && keys.includes("/icon-512.png"));
  assert.ok(keys.every((k) => !k.includes("?") && !k.startsWith("/api")));
  await page.getByLabel("Theme", { exact: true }).selectOption("AMOLED");
  await context.setOffline(true);
  await page.reload();
  assert.equal(
    await page
      .locator("body")
      .evaluate((el) => getComputedStyle(el).backgroundColor),
    "rgb(0, 0, 0)",
  );
  await page.getByText("Explore demo").click();
  await page.getByText("Course feed").click();
  await page
    .getByText("Why take the log of the likelihood?")
    .waitFor({ timeout: 8000 });
  assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
  console.log(
    "Offline demo, cache boundaries, AMOLED persistence and mobile layout passed",
  );
} finally {
  await browser.close();
  await server.close();
}
