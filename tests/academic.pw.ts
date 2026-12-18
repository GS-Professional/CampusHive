import { test, expect } from "@playwright/test";
function handout() {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count 2 /Kids [3 0 R 4 0 R] >>",
    ...[5, 6].map(
      (i) =>
        "<< /Type /Page /Parent 2 0 R /Resources << >> /MediaBox [0 0 320 220] /Contents " +
        i +
        " 0 R >>",
    ),
    ...[30, 100].map((x) => {
      const content = x + " 50 120 40 re f\n";
      return (
        "<< /Length " + content.length + " >>\nstream\n" + content + "endstream"
      );
    }),
  ];
  let pdf = "%PDF-1.4\n",
    xref = "xref\n0 7\n0000000000 65535 f \n";
  objects.forEach((o, i) => {
    xref += String(pdf.length).padStart(10, "0") + " 00000 n \n";
    pdf += i + 1 + " 0 obj\n" + o + "\nendobj\n";
  });
  return Buffer.from(
    pdf +
      xref +
      "trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n" +
      pdf.length +
      "\n%%EOF",
  );
}
test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.getByText("Explore demo").click();
});
test("mentor and project discovery", async ({ page }) => {
  await page.getByText("Mentors & teams", { exact: true }).click();
  await page.getByText("Request mentorship").click();
  await expect(page.getByText("Request pending")).toBeVisible();
  await page.getByText("Projects", { exact: true }).click();
  await page.getByText("Recruit teammates").click();
  await page.getByLabel("Listing title").fill("Test team");
  await page.getByLabel(/Open roles/).fill("React and SQL");
  await page.getByText("Publish listing").click();
  await page.getByText("Pause requests").click();
  await expect(page.getByText("Resume requests")).toBeVisible();
});
test("revise a topic, see similar questions and retain post history", async ({
  page,
}) => {
  await page.getByText("Course feed").click();
  await page.getByRole("button", { name: /CS501/ }).click();
  await page.getByText(/Exam revision/).click();
  await page.getByRole("checkbox", { name: "Maximum likelihood" }).check();
  await expect(page.getByText(/Exam revision · 1/)).toBeVisible();
  await page.getByText("New post").click();
  await page.getByLabel("Title").fill("Why use logarithm of likelihood?");
  await expect(page.getByText("Related questions")).toBeVisible();
  await page.getByRole("button", { name: /Why take the log/ }).click();
  await expect(page.getByText("Close preview")).toBeVisible();
  await page.getByText("Close preview").click();
  await expect(page.getByLabel("Title")).toHaveValue(
    "Why use logarithm of likelihood?",
  );
  await page.getByLabel("Message").fill("Original message");
  await page.getByText("Publish", { exact: true }).click();
  const card = page.locator("article").filter({ hasText: "Why use logarithm" });
  await card.getByText("Edit & history").click();
  await card.getByLabel("Edit content").fill("New message");
  await card.getByText("Save revision").click();
  await expect(card.locator(".rich")).toContainText("New message");
  await expect(card).toContainText("Original message");
});
test("mark page two and reopen the original PDF", async ({ page }) => {
  await page.getByText("Course feed").click();
  await page.getByText("New post").click();
  await page.getByLabel("Title").fill("Sample handout");
  await page.getByLabel("Message").fill("Practice");
  await page.getByLabel("Attachment").setInputFiles({
    name: "sample.pdf",
    mimeType: "application/pdf",
    buffer: handout(),
  });
  await page.getByText("Publish", { exact: true }).click();
  await page.getByText("Annotate PDF").click();
  await page.getByText("Next page").click();
  const area = page.locator(".pdfarea");
  await expect(area).toBeVisible();
  await area.scrollIntoViewIfNeeded();
  const b = (await area.boundingBox())!;
  await page.mouse.move(b.x + b.width * 0.2, b.y + b.height * 0.2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width * 0.6, b.y + b.height * 0.5, {
    steps: 5,
  });
  await page.mouse.up();
  await page
    .getByLabel("Annotation", { exact: true })
    .fill("Check the second diagram");
  await page.getByText("Save annotation").click();
  await expect(page.getByText("Check the second diagram")).toBeVisible();
  await page.getByText("Close PDF").click();
  await page.getByText("Annotate PDF").click();
  await expect(page.getByLabel("PDF page 1")).toBeVisible();
  await expect(page.getByText("Check the second diagram")).toHaveCount(0);
  await page.getByText("Next page").click();
  await expect(page.getByText("Check the second diagram")).toBeVisible();
  await expect(area.locator("span")).toHaveCount(1);
  expect(
    await page.evaluate(() => document.body.scrollWidth <= innerWidth),
  ).toBe(true);
});
