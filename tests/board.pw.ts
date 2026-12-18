import { test, expect } from "@playwright/test";
test("publish, answer, accept, search and save a course question", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByText("Explore demo").click();
  await page.getByText("Course feed").click();
  await page.getByRole("button", { name: /CS402/ }).click();
  await page.getByText("New post").click();
  await page.getByLabel("Title").fill("Path length");
  await page.getByLabel("Message").fill("**Distance** $d$");
  await page
    .getByLabel("Attachment")
    .setInputFiles({
      name: "sample.png",
      mimeType: "image/png",
      buffer: Buffer.from("test"),
    });
  await page.getByText("Preview", { exact: true }).click();
  await expect(page.locator(".katex")).toHaveCount(1);
  await page.getByText("Publish").click();
  const card = page.locator("article").filter({ hasText: "Path length" });
  await card.getByText("0 replies").click();
  await page.getByLabel("Your reply").fill("Count edges.");
  await page.getByText("Send reply").click();
  await card.getByText("Accept answer").click();
  await expect(card.getByText("Accepted answer")).toBeVisible();
  await card.getByRole("button", { name: "Upvote" }).click();
  await expect(card.getByRole("button", { name: "Upvote" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await card.getByText("Save", { exact: true }).click();
  await expect(card.getByText("Saved")).toBeVisible();
  await page.getByLabel("Filter").selectOption("saved");
  await page.getByLabel("Search").fill("edges");
  await expect(page.locator("article")).toHaveCount(1);
  await expect(card.getByText("Solved")).toBeVisible();
  const event = page.waitForEvent("download");
  await card.getByText("Download attachment").click();
  expect((await event).suggestedFilename()).toBe("attachment.png");
  expect(
    await page.evaluate(() => document.body.scrollWidth <= innerWidth),
  ).toBe(true);
});
