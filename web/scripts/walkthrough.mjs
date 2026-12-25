// Records docs/walkthrough.mp4 and the README picture from the running app on :8000. Needs ffmpeg and an empty database.
import { chromium } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";

const env = Object.fromEntries(
  readFileSync("../.env", "utf8").split("\n").filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).replace(/^["']|["']$/g, "")]),
);
const size = { width: 1440, height: 900 };
const samples = (...names) => names.map((name) => `../api/evals/data/synthetic/${name}`);
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: size, recordVideo: { dir: "test-results/video", size } });
await context.addInitScript(() => {
  addEventListener("DOMContentLoaded", () => {
    const add = (id, css) => {
      const node = document.createElement("div");
      node.id = id;
      node.style.cssText = `position:fixed;pointer-events:none;z-index:99;${css}`;
      document.body.append(node);
      return node;
    };
    const pointer = add("pointer", "width:22px;height:22px;margin:-11px;border-radius:50%;background:#2456c955;border:2px solid #2456c9;transition:all .08s");
    add("caption", "left:50%;bottom:28px;transform:translateX(-50%);max-width:1000px;padding:14px 24px;background:#16233f;color:#fff;font:500 21px/1.4 'IBM Plex Sans';border-radius:4px;border-bottom:4px solid #ffe46b;text-align:center;visibility:hidden");
    addEventListener("mousemove", (e) => Object.assign(pointer.style, { left: `${e.clientX}px`, top: `${e.clientY}px` }));
    const said = sessionStorage.getItem("caption");
    if (said) globalThis.say(said);
  });
  globalThis.say = (text) => {
    sessionStorage.setItem("caption", text);
    const node = document.getElementById("caption");
    node.textContent = text;
    node.style.visibility = text ? "visible" : "hidden";
  };
});
const page = await context.newPage();
const began = Date.now();
const clock = () => (Date.now() - began) / 1000;
const pause = (seconds) => page.waitForTimeout(seconds * 1000);
const say = async (text, seconds = Math.max(3, text.length / 16)) => {
  await page.evaluate((t) => globalThis.say(t), text);
  await pause(seconds);
};
const click = async (target) => {
  await target.hover();
  await pause(0.4);
  await target.click();
};
const row = (name) => page.getByRole("listitem").filter({ hasText: name }).getByRole("link");
const go = (name) => click(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name }));
const field = (name) => page.getByLabel(name, { exact: true });

await page.goto("http://localhost:8000/");
await say("Docket reads invoices in any format, checks them, and hands only the doubtful ones to a person.");
await page.getByLabel("Email").fill(env.ADMIN_EMAIL);
await page.getByLabel("Password").fill(env.ADMIN_PASSWORD);
await click(page.getByRole("button", { name: "Sign in" }));

await say("Upload many files at once: PDFs, scans, photos, Excel, CSV. Two of these are broken on purpose.");
await page.locator("input[type=file]").setInputFiles(
  samples("bundle-0.pdf", "ledger.xlsx", "fault-total_mismatch.pdf", "scan-harsh-08.jpg", "scan-many.tiff", "register-1.xls", "digital-01.pdf", "resent.jpg", "broken-locked.pdf", "broken-fake.pdf"),
);
await say("Each strip is a document. Outlined pages wait, grey ones are read, dark ones are extracted.", 6);
await say("The model is a free one and slow at times, so the video skips the rest of the wait.", 5);
const waiting = clock();
await page.waitForFunction(() => !/Working/.test(document.querySelector("main").innerText), null, { timeout: 240_000 });
const finished = clock();
await say("Finished. Yellow needs a person, and a broken file says why it was refused.", 6);

await click(row("bundle-0.pdf"));
await field("Total").waitFor();
await say("This PDF held a cover letter, eight invoices and terms. Docket found where each invoice starts.");
await say("Every value sits beside a cut-out of the ink it was read from.", 1);
for (const name of ["Invoice number", "Invoice date", "Supplier name", "Customer name"]) {
  await field(name).hover();
  await field(name).focus();
  await pause(1.4);
}
await say("The highlighter moves to the place on the page. A value that is not printed there is never accepted silently.");
await field("Invoice number").focus();
await pause(1);
await page.evaluate(() => globalThis.say(""));
const pointer = (visibility) => page.evaluate((v) => (document.getElementById("pointer").style.visibility = v), visibility);
await pointer("hidden");
await page.screenshot({ path: "../docs/images/review.png" });
await pointer("visible");

await go("Documents");
await click(row("scan-harsh-08.jpg"));
await field("Total").waitFor();
await say("A bad scan. The AI reads the picture, OCR reads it separately, and only values both agree on pass.");

await go("Documents");
await click(row("fault-total_mismatch.pdf"));
await field("Total").focus();
await say("Here the total on the invoice is wrong: subtotal and tax do not add up to it.");
const [subtotal, tax] = [await field("Subtotal").inputValue(), await field("Tax").inputValue()];
await field("Total").fill((Number(subtotal) + Number(tax)).toFixed(2));
await say("The reviewer corrects it. All checks run again on saving.", 2);
await click(page.getByRole("button", { name: "Save", exact: true }));
await page.getByText("Checks passed").waitFor();
await click(page.getByRole("button", { name: "Approve" }));
await click(page.getByText("History"));
await page.getByText(/Total changed from/).scrollIntoViewIfNeeded();
await say("Every change is kept with its old value, its new value and who made it.");

await go("Documents");
await click(row("resent.jpg"));
await say("The same invoice, sent again as a photo, is caught as a duplicate.");

await go("Compare");
await field("First document").selectOption({ label: "bundle-0.pdf (8 invoices)" });
await field("Second document").selectOption({ label: "ledger.xlsx (8 invoices)" });
await say("Cross verification: a PDF against an Excel ledger. One total differs, one date differs, and each side misses one.");
await click(page.getByRole("button", { name: /Differs/ }));
await pause(2.5);

await go("Invoices");
await page.getByLabel("Search inside documents").pressSequentially("frozen fruit", { delay: 60 });
await page.getByLabel("Search inside documents").press("Enter");
await say("Search by meaning: no page says “frozen fruit”, yet it finds the frozen berries.");
await click(page.getByRole("button", { name: "Clear" }));
await page.getByLabel("Supplier").fill("Tidemark");
await page.getByLabel("Lowest total").fill("30000");
await click(page.getByRole("button", { name: "Search" }));
await say("Or filter by supplier, date, amount and currency.");

await go("Documents");
await click(row("broken-locked.pdf"));
await say("A file that failed explains itself and can be processed again.");
await page.goto("http://localhost:8000/api/docs");
await say("Everything the interface does is a documented REST API.", 5);

const video = await page.video().path();
await context.close();
await browser.close();
execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", video, "-vf", `select='not(between(t,${waiting},${finished}))',setpts=N/FRAME_RATE/TB`, "-c:v", "libx264", "-crf", "26", "-preset", "slow", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "../docs/walkthrough.mp4"]);
rmSync("test-results/video", { recursive: true });
