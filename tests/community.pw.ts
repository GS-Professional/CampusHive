import { test, expect } from "@playwright/test";
test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.getByText("Explore demo").click();
});
test("chat consent, rich message, attachment, recovery and blocking", async ({
  page,
}) => {
  await page.getByText("Inbox", { exact: true }).click();
  await page.getByText("Notifications", { exact: true }).click();
  await page.getByText("Mark all read").click();
  await expect(page.getByText("0 unread")).toBeVisible();
  const maya = page.getByRole("button", { name: /Maya Sen/ });
  await maya.click();
  await expect(page.getByLabel("Private message")).toHaveCount(0);
  await page.getByText("Accept request").click();
  await page.getByLabel("Private message").fill("**Recap** $x^2$");
  await page
    .getByLabel("Attach PDF")
    .setInputFiles({
      name: "x.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4"),
    });
  await page.getByText("Send message").click();
  await expect(page.locator(".history .katex")).toHaveCount(1);
  await page.getByText("Profile", { exact: true }).click();
  await page.getByText("Inbox", { exact: true }).click();
  await maya.click();
  await expect(page.getByText("Recap")).toBeVisible();
  const event = page.waitForEvent("download");
  await page.getByText("Download attachment").click();
  expect((await event).suggestedFilename()).toBe("attachment.pdf");
  await page.getByText("Block", { exact: true }).click();
  await expect(page.getByText("Recap")).toHaveCount(0);
  await page.getByText("Unblock", { exact: true }).click();
  await page.getByText("Request chat").click();
  await expect(page.getByText("Waiting for approval.")).toBeVisible();
  expect(
    await page.evaluate(() => document.body.scrollWidth <= innerWidth),
  ).toBe(true);
});
test("anonymous questions disable attachments and mask follow-ups", async ({
  page,
}) => {
  await page.getByText("Course feed").click();
  await page.getByText("New post").click();
  await page.getByLabel("Title").fill("Anonymous test");
  await page.getByLabel("Message").fill("My question");
  await page.getByLabel("Ask anonymously").check();
  await expect(page.getByLabel("Attachment")).toBeDisabled();
  await page.getByText("Publish").click();
  const card = page.locator("article").filter({ hasText: "Anonymous test" });
  await card.getByText("0 replies").click();
  await page.getByLabel("Your reply").fill("Follow up");
  await page.getByText("Send reply").click();
  await expect(card.getByText(/Anonymous asker/)).toHaveCount(2);
  await expect(card).not.toContainText("Aditi Rao");
});
