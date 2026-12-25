import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const files = (...names: string[]) => names.map((name) => `test-results/samples/${name}`);
const row = (page: Page, name: string) => page.getByRole("listitem").filter({ hasText: name });

let page: Page;
const complaints: string[] = [];

test.describe.configure({ mode: "serial" });

test.beforeAll(async ({ browser }) => {
  page = await (await browser.newContext()).newPage();
  page.on("pageerror", (error) => complaints.push(error.message));
  page.on("console", (line) => line.type() === "error" && !/status of 4(01|09)/.test(line.text()) && complaints.push(line.text()));
});

test("signs in, and says when the password is wrong", async () => {
  await page.goto("/");
  await page.getByLabel("Email").fill("reviewer@example.com");
  await page.getByLabel("Password").fill("not-the-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert")).toHaveText("Email or password is wrong.");
  await page.getByLabel("Email").fill("reviewer@example.com");
  await page.getByLabel("Password").fill("a-password-for-tests");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Drop invoices anywhere on this page")).toBeVisible();
});

test("uploads many files, refuses the broken one and shows progress to the end", async () => {
  await page.locator("input[type=file]").setInputFiles(
    files("bundle-0.pdf", "ledger.xlsx", "fault-total_mismatch.pdf", "scan-clean-00.jpg", "digital-01.pdf", "broken-cut.pdf", "broken-fake.pdf"),
  );
  await expect(page.getByRole("status").filter({ hasText: "1 file not added" })).toContainText("not a valid PDF");
  await expect(row(page, "bundle-0.pdf").getByRole("progressbar")).toBeVisible();
  await expect(row(page, "bundle-0.pdf")).toContainText("8 invoices in", { timeout: 45_000 });
  await expect(row(page, "scan-clean-00.jpg")).toContainText("1 invoice in", { timeout: 45_000 });
  await expect(row(page, "broken-cut.pdf")).toContainText("The PDF is damaged.");
});

test("filters documents by status and name", async () => {
  await page.getByLabel("Status").selectOption("failed");
  await expect(page.getByRole("main").getByRole("listitem").filter({ has: page.getByRole("progressbar") })).toHaveCount(1);
  await page.getByLabel("Status").selectOption("");
  await page.getByLabel("Find by file name").fill("fault");
  await expect(row(page, "bundle-0.pdf")).toHaveCount(0);
  await row(page, "fault-total_mismatch.pdf").getByRole("link").click();
});

test("shows the fault, marks the value on the page, and accepts a correction", async () => {
  const total = page.getByLabel("Total", { exact: true });
  await expect(page.getByText(/Subtotal, tax and charges come to/)).toBeVisible();
  await total.focus();
  await expect(page.getByTestId("highlight")).toBeVisible();
  const [subtotal, tax] = await Promise.all(["Subtotal", "Tax"].map((name) => page.getByLabel(name, { exact: true }).inputValue()));
  const right = (Number(subtotal) + Number(tax)).toFixed(2);
  await total.fill(right);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Checks passed")).toBeVisible();
  await page.reload();
  await expect(total).toHaveValue(right);
  await page.getByText("History").click();
  await expect(page.getByText(/Total changed from/)).toContainText(right);
});

test("approves an invoice and then protects the work", async () => {
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText("Approved").first()).toBeVisible();
  await page.getByRole("button", { name: "Process again" }).click();
  await expect(page.getByRole("alert")).toContainText("would lose their work");
});

test("asks before unsaved changes are dropped", async () => {
  await page.getByRole("link", { name: "Documents", exact: true }).click();
  await row(page, "bundle-0.pdf").getByRole("link").click();
  await page.getByRole("textbox", { name: "Customer name" }).fill("Someone else");
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.getByRole("navigation", { name: "Invoices in this document" }).getByRole("button").last().click();
  await expect(page.getByRole("textbox", { name: "Customer name" })).toHaveValue("Someone else");
  await page.reload();
});

test("compares a PDF bundle with an Excel ledger", async () => {
  await page.getByRole("link", { name: "Compare", exact: true }).click();
  await page.getByLabel("Find first document by name").fill("bundle");
  await page.getByLabel("First document", { exact: true }).selectOption({ label: "bundle-0.pdf (8 invoices)" });
  await page.getByLabel("Second document", { exact: true }).selectOption({ label: "ledger.xlsx (8 invoices)" });
  for (const text of ["2Differs", "1Only in first", "1Only in second", "5Match"])
    await expect(page.getByRole("group", { name: "Show results" })).toContainText(text);
  await page.getByRole("button", { name: /Differs/ }).click();
  await expect(page.getByRole("main").getByRole("listitem")).toHaveCount(2);
});

test("finds invoices by meaning, by number and by filter", async () => {
  await page.getByRole("link", { name: "Invoices", exact: true }).click();
  const box = page.getByLabel("Search inside documents");
  await box.fill("frozen fruit");
  await box.press("Enter");
  await expect(page.getByText("similar in meaning").first()).toBeVisible();
  await box.fill("SI-11506");
  await box.press("Enter");
  await expect(page.locator("mark").first()).toBeVisible();
  await page.getByRole("button", { name: "Clear" }).click();
  await page.getByLabel("Currency").fill("JPY");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page.getByText("No invoice matches")).toBeVisible();
});

test("marks the cell a value came from", async () => {
  await page.goto("/");
  await row(page, "ledger.xlsx").getByRole("link").click();
  await page.getByLabel("Total", { exact: true }).focus();
  await expect(page.locator("td.bg-canary")).toHaveText(/^\d+(\.\d+)?$/);
  const supplier = page.getByLabel("Supplier name", { exact: true });
  await supplier.focus(); // a second cell: moving the mark once blanked the page
  await expect(page.locator("td.bg-canary")).toHaveText(await supplier.inputValue());
});

test("every page fits every screen and passes the accessibility rules", async () => {
  test.setTimeout(180_000);
  await page.goto("/");
  const bundle = await row(page, "bundle-0.pdf").getByRole("link").getAttribute("href");
  const ledger = await row(page, "ledger.xlsx").getByRole("link").getAttribute("href");
  const id = (href: string | null) => href!.split("/").pop();
  const places = ["/", bundle!, ledger!, "/invoices", "/invoices?q=frozen+fruit", `/compare?left=${id(bundle)}&right=${id(ledger)}`, "/nowhere"];
  for (const width of [375, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const place of places) {
      await page.goto(place);
      await page.waitForLoadState("networkidle");
      const spill = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(spill, `${place} at ${width}`).toBeLessThanOrEqual(0);
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect.soft(violations.map((v) => `${v.id}: ${v.nodes[0]?.html.slice(0, 160)}`), `${place} at ${width}`).toEqual([]);
    }
  }
});

test("signs out", async () => {
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  expect(complaints).toEqual([]);
});
