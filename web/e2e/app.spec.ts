import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

const files = (...names: string[]) => names.map((name) => `test-results/samples/${name}`);
const row = (page: Page, name: string) => page.getByRole("listitem").filter({ hasText: name });
const choose = async (list: string, option: string) => {
  await page.getByRole("combobox", { name: list }).click();
  await page.getByRole("option", { name: option }).click();
};

let page: Page;
const complaints: string[] = [];

test.describe.configure({ mode: "serial" });

test.beforeAll(async ({ browser }) => {
  page = await (await browser.newContext()).newPage();
  page.on("pageerror", (error) => complaints.push(error.message));
  page.on("console", (line) => line.type() === "error" && !/status of 4(01|03|09)/.test(line.text()) && complaints.push(line.text()));
});

/** Nothing wider than the window, and no accessibility rule broken. */
async function sound(place: string, width: number, on = page) {
  const spill = await on.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(spill, `${place} at ${width}`).toBeLessThanOrEqual(0);
  const { violations } = await new AxeBuilder({ page: on }).analyze();
  expect.soft(violations.map((v) => `${v.id}: ${v.nodes[0]?.html.slice(0, 160)}`), `${place} at ${width}`).toEqual([]);
}

test("introduces itself to visitors on every screen", async () => {
  for (const width of [320, 375, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const place of ["/", "/login", "/nowhere"]) {
      await page.goto(place);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await sound(place, width);
      // The landing page clips its engraving, so a cut text would not widen the page.
      const cut = await page.locator("h1, h2, h3, p, button, td").evaluateAll(
        (all) => all.map((e) => e.getBoundingClientRect()).filter(({ left, right }) => left < 0 || right > innerWidth).length,
      );
      expect(cut, `texts cut off on ${place} at ${width}`).toBe(0);
    }
  }
  const answer = await page.goto("/");
  expect(answer?.headers()["cache-control"], "an update must show without clearing the browser").toBe("no-cache");
  const marked = page.getByRole("button", { pressed: true });
  await expect(marked).toHaveText(/Customer/);
  await page.getByRole("button", { name: "Pause the movement" }).click();
  await page.waitForTimeout(3000);
  await expect(marked, "the mark stays where it was paused").toHaveText(/Customer/);
  await page.getByRole("button", { name: "Number F-82892" }).hover();
  await expect(page.getByRole("button", { name: "Number F-82892" })).toHaveAttribute("aria-pressed", "true");
});

test("signs in, and says when the password is wrong", async () => {
  await page.getByRole("link", { name: "Sign in to upload" }).click();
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
  await choose("Status", "Failed");
  await expect(page.getByRole("main").getByRole("listitem").filter({ has: page.getByRole("progressbar") })).toHaveCount(1);
  await choose("Status", "Any status");
  await page.getByRole("button", { name: /To check/ }).click();
  await expect(row(page, "digital-01.pdf")).toHaveCount(0);
  await expect(row(page, "fault-total_mismatch.pdf")).toContainText("1 to check");
  await page.getByRole("button", { name: /To check/ }).click();
  await page.getByLabel("Find by file name").fill("fault");
  await expect(row(page, "bundle-0.pdf")).toHaveCount(0);
  await row(page, "fault-total_mismatch.pdf").getByRole("link").click();
});

test("shows the fault, marks the value on the page, and accepts a correction", async () => {
  const total = page.getByLabel("Total", { exact: true });
  const reason = page.getByRole("list", { name: "To check" }).getByRole("button", { name: /Subtotal, tax and charges come to/ });
  await expect(reason, "the reason shows without scrolling").toBeInViewport({ ratio: 1 });
  await expect(total).toHaveValue(/^\d{1,3}(,\d{3})+\.\d\d$/);
  await reason.click();
  await expect(total).toBeFocused();
  await expect(total).toHaveValue(/^\d+\.\d\d$/); // no commas in the way while it is typed in
  await expect(page.getByTestId("highlight")).toBeVisible();
  const [subtotal, tax] = await Promise.all(["Subtotal", "Tax"].map((name) => page.getByLabel(name, { exact: true }).inputValue()));
  const right = [subtotal, tax].reduce((sum, value) => sum + Number(value!.replaceAll(",", "")), 0).toFixed(2);
  await total.fill(right);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Checks passed")).toBeVisible();
  await page.reload();
  await expect(total).toHaveValue(Number(right).toLocaleString("en", { minimumFractionDigits: 2 }));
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
  const other = page.getByRole("navigation", { name: "Invoices in this document" }).getByRole("button").last();
  await other.click();
  await expect(page.getByRole("alertdialog", { name: "Leave without saving?" })).toBeVisible();
  await page.getByRole("button", { name: "Keep editing" }).click();
  await expect(page.getByRole("textbox", { name: "Customer name" })).toHaveValue("Someone else");
  await other.click();
  await page.getByRole("button", { name: "Leave" }).click();
  await expect(other).toHaveAttribute("aria-current", "true");
  await expect(page.getByRole("textbox", { name: "Customer name" })).not.toHaveValue("Someone else");
});

test("compares a PDF bundle with an Excel ledger", async () => {
  await page.getByRole("link", { name: "Compare", exact: true }).click();
  await page.getByRole("combobox", { name: /^First document/ }).click();
  await page.getByLabel("Find first document by name").last().fill("bundle");
  await expect(page.getByRole("option")).toHaveCount(1); // the server has searched
  await page.getByRole("option", { name: /bundle-0.pdf.*8 invoices/ }).click();
  await choose("Second document", "ledger.xlsx");
  for (const text of ["2Differs", "1Only in first", "1Only in second", "5Match"])
    await expect(page.getByRole("group", { name: "Show results" })).toContainText(text);
  for (const title of ["First: bundle-0.pdf", "Second: ledger.xlsx"]) await expect(page.getByText(title)).toBeVisible();
  await page.getByRole("button", { name: /Differs/ }).click();
  await expect(page.getByRole("main").getByRole("listitem")).toHaveCount(2);
  await page.getByRole("button", { name: "Swap the two documents" }).click();
  await expect(page.getByText("First: ledger.xlsx")).toBeVisible();
});

test("finds invoices by meaning, by number and by filter", async () => {
  await page.getByRole("link", { name: "Invoices", exact: true }).click();
  const box = page.getByLabel("Search inside documents");
  await box.fill("frozen fruit");
  await box.press("Enter");
  await expect(page.getByText("similar in meaning").first()).toBeVisible({ timeout: 20_000 }); // the first search loads the model
  await box.fill("SI-11506");
  await box.press("Enter");
  await expect(page.locator("mark").first()).toBeVisible();
  await page.getByRole("button", { name: "Clear" }).click();
  await page.getByRole("button", { name: "Filters" }).click();
  await page.getByLabel("Currency").fill("JPY");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByText("No invoice matches")).toBeVisible();
  await page.getByRole("button", { name: "Remove currency" }).click();
  await expect(page.getByRole("row").nth(1)).toBeVisible();
});

test("folds the filters and keeps every total on the screen of a phone", async () => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/invoices");
  await expect(page.getByLabel("Currency")).toBeHidden();
  const total = await page.getByRole("row").nth(1).getByRole("cell").filter({ hasText: /\d\.\d\d/ }).boundingBox();
  expect(total!.x + total!.width).toBeLessThanOrEqual(375);
  expect(total!.y).toBeLessThan(400);
  await page.getByRole("button", { name: "Filters" }).click();
  await expect(page.getByRole("dialog", { name: "Filters" })).toHaveCSS("opacity", "1"); // faded in, so contrast can be measured
  await sound("the open filters", 375);
  await page.getByLabel("Currency").fill("JPY");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByRole("button", { name: "Filters (1)" })).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 900 });
});

test("marks the cell a value came from", async () => {
  await page.goto("/documents");
  await row(page, "ledger.xlsx").getByRole("link").click();
  await page.getByLabel("Total", { exact: true }).focus();
  await expect(page.locator("td.bg-canary")).toHaveText(/^\d+(\.\d+)?$/);
  const supplier = page.getByLabel("Supplier name", { exact: true });
  await supplier.focus(); // a second cell: moving the mark once blanked the page
  await expect(page.locator("td.bg-canary")).toHaveText(await supplier.inputValue());
});

test("every page fits every screen and passes the accessibility rules", async () => {
  test.setTimeout(180_000);
  await page.goto("/documents");
  const bundle = await row(page, "bundle-0.pdf").getByRole("link").getAttribute("href");
  const ledger = await row(page, "ledger.xlsx").getByRole("link").getAttribute("href");
  const id = (href: string | null) => href!.split("/").pop();
  const places = ["/", "/documents", bundle!, ledger!, "/invoices", "/invoices?q=frozen+fruit", `/compare?left=${id(bundle)}&right=${id(ledger)}`, "/people", "/nowhere"];
  for (const width of [375, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const place of places) {
      await page.goto(place);
      await page.waitForLoadState("networkidle");
      const moved = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
      if (place !== "/") expect(moved, `${place} at ${width} moves its top bar`).toBe(0);
      await sound(place, width);
    }
  }
});

test("scrolls the list and leaves the bars and filters where they are", async () => {
  for (const [width, height] of [[1440, 700], [800, 700]] as const) {
    await page.setViewportSize({ width, height });
    await page.goto("/invoices");
    const last = page.getByRole("row").last();
    await expect(last).not.toBeInViewport();
    const still = [page.getByRole("banner"), page.getByLabel("Search inside documents"), page.getByRole("columnheader", { name: "Number" })];
    const before = await Promise.all(still.map((part) => part.boundingBox()));
    await page.getByRole("row").nth(2).hover();
    await page.mouse.wheel(0, 5000);
    await expect(last).toBeInViewport();
    expect(await Promise.all(still.map((part) => part.boundingBox()))).toEqual(before);
  }
  await page.goto("/documents");
  await row(page, "bundle-0.pdf").getByRole("link").click();
  const strip = await page.getByRole("navigation", { name: "Invoices in this document" }).boundingBox();
  const form = await page.locator("form", { has: page.getByLabel("Invoice number") }).boundingBox();
  expect(form!.y).toBeGreaterThanOrEqual(strip!.y + strip!.height); // the strip once lay over the form
});

test("exports the invoices and deletes a document for good", async () => {
  const download = async (kind: string) => {
    await page.getByRole("button", { name: "Export" }).click();
    const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("menuitem", { name: kind }).click()]);
    expect(file.suggestedFilename()).toMatch(/^invoices-\d{4}-\d\d-\d\d\.(xlsx|csv)$/);
    return readFileSync(await file.path());
  };
  expect((await download("Excel")).subarray(0, 2).toString()).toBe("PK"); // of this document
  await page.goto("/invoices?supplier=bolt");
  await expect(page.getByRole("button", { name: "Export" })).toBeDisabled(); // nothing matches
  await page.getByRole("button", { name: "Remove supplier" }).click();
  expect((await download("CSV")).toString()).toContain("bundle-0.pdf");

  await page.goto("/documents");
  await row(page, "bundle-0.pdf").getByRole("link").click();
  await page.getByRole("button", { name: "Delete document" }).click();
  const ask = page.getByRole("alertdialog", { name: "Delete this document?" });
  await expect(ask).toContainText("8 invoices");
  await expect(ask).toHaveCSS("opacity", "1");
  await sound("the question before a delete", 1440);
  await ask.getByRole("button", { name: "Keep it" }).click();
  await expect(ask).toBeHidden();
  await page.route("**/api/documents?name=*", async (route) => {
    await new Promise((done) => setTimeout(done, 1500));
    await route.continue();
  });
  await page.getByRole("button", { name: "Delete document" }).click();
  await ask.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("Document deleted")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Documents" })).toBeVisible();
  expect(await row(page, "bundle-0.pdf").count(), "the old list is not shown while the new one is on its way").toBe(0);
  await expect(row(page, "ledger.xlsx")).toBeVisible();
  await expect(row(page, "bundle-0.pdf")).toHaveCount(0);
  await page.unroute("**/api/documents?name=*");
});

test("shows what the model used for a document", async () => {
  await page.route("**/api/documents/*-*", async (route) => {
    const answer = await route.fetch();
    await route.fulfill({ response: answer, json: { ...(await answer.json()), usage: [{ model: "a-model", input_tokens: 12000, output_tokens: 345 }] } });
  });
  await row(page, "ledger.xlsx").getByRole("link").click();
  await page.getByText("12,345 AI tokens").click();
  await expect(page.getByText("a-model read 12,000 tokens and wrote 345 to extract")).toBeVisible();
  await sound("the tokens of a document", 1440);
  await page.unroute("**/api/documents/*-*");
});

test("an admin adds a reviewer, who can work but not delete, and removes them again", async ({ browser }) => {
  await page.getByRole("button", { name: "Account" }).click();
  await page.getByRole("menuitem", { name: "People" }).click();
  await expect(page.getByRole("list", { name: "Deleted documents" }).getByRole("listitem")).toContainText(/bundle-0\.pdf.*reviewer@example\.com, with 8 invoices/s);
  const form = page.getByRole("form", { name: "Add a person" });
  const add = async (email: string) => {
    await form.getByLabel("Email").fill(email);
    await form.getByLabel("First password").fill("a-password-for-ana");
    await form.getByRole("button", { name: "Add person" }).click();
  };
  await add("reviewer@example.com");
  await expect(form.getByRole("alert")).toHaveText("This email address already has an account.");
  await expect(form.getByLabel("Email"), "nothing has to be typed again").toHaveValue("reviewer@example.com");
  await add("Ana@example.com");
  await expect(row(page, "ana@example.com")).toContainText("Reviewer");
  await expect(form.getByLabel("Email")).toHaveValue("");

  const hers = await (await browser.newContext()).newPage();
  await hers.goto("/login");
  await hers.getByLabel("Email").fill("ana@example.com");
  await hers.getByLabel("Password").fill("a-password-for-ana");
  await hers.getByRole("button", { name: "Sign in" }).click();
  await row(hers, "ledger.xlsx").getByRole("link").click();
  await expect(hers.getByRole("button", { name: "Process again" })).toBeVisible();
  await expect(hers.getByRole("button", { name: "Delete document" })).toHaveCount(0);
  await hers.getByRole("button", { name: "Account" }).click();
  await expect(hers.getByRole("menuitem")).toHaveText(["Sign out"]);
  await hers.goto("/people");
  await expect(hers.getByRole("heading", { level: 1 })).not.toHaveText("People");

  await page.getByRole("button", { name: "Remove ana@example.com" }).click();
  await expect(page.getByRole("button", { name: "Remove reviewer@example.com" })).toHaveCount(0); // not oneself
  await page.getByRole("alertdialog", { name: "Remove this account?" }).getByRole("button", { name: "Remove" }).click();
  await expect(row(page, "ana@example.com")).toHaveCount(0);
  await hers.goto("/documents");
  await expect(hers.getByRole("button", { name: "Sign in" })).toBeVisible();
  await hers.context().close();
});

test("says so when a document does not exist", async () => {
  const other = await page.context().newPage(); // the browser logs the missing answer as an error, which is right here
  for (const id of ["00000000-0000-4000-8000-000000000000", "not-an-id"]) {
    await other.goto(`/documents/${id}`);
    await expect(other.getByRole("heading", { name: "This document does not exist." })).toBeVisible();
  }
  await sound("a missing document", 1280, other);
  await other.getByRole("link", { name: "Go to documents" }).click();
  await expect(other.getByRole("heading", { name: "Documents" })).toBeVisible();
  await other.close();
});

test("signs out", async () => {
  await page.getByRole("link", { name: "Docket" }).click();
  await expect(page).toHaveURL(/\/documents$/);
  await page.goto("/"); // the landing page stays open to people who are signed in
  await page.getByRole("link", { name: "Open documents" }).last().click();
  await page.getByRole("button", { name: "Account" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page.getByRole("link", { name: "Sign in", exact: true })).toBeVisible();
  expect(complaints).toEqual([]);
});
