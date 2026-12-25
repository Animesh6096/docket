// Records docs/walkthrough.mp4, spoken, and the README picture from an app with an empty database. Needs ffmpeg and uv.
// VOICE=folder of the voice model, see voice.py   BASE=http://localhost:8000   node scripts/walkthrough.mjs
import { chromium } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";

const base = process.env.BASE ?? "http://localhost:8000";
const lines = [...readFileSync(import.meta.filename, "utf8").matchAll(/^await say\("(.+?)"/gm)].map(([, line]) => line);
const lengths = JSON.parse(execFileSync("uv", ["run", "scripts/voice.py", process.env.VOICE, "test-results/voice"], { input: JSON.stringify(lines) }));

const env = Object.fromEntries(
  readFileSync("../.env", "utf8").split("\n").filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).replace(/^["']|["']$/g, "")]),
);
const size = { width: 1440, height: 900 };
const samples = (set, ...names) => names.map((name) => `../api/evals/data/${set}/${name}`);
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
    document.documentElement.style.overflowY = "auto";
    document.body.style.overflow = "clip"; // or the browser scrolls a zoomed page back to the active field
    const pointer = add("pointer", "width:30px;height:30px;transition:left .36s cubic-bezier(.3,0,.1,1),top .36s cubic-bezier(.3,0,.1,1);filter:drop-shadow(0 2px 3px #0006)");
    pointer.innerHTML = '<svg viewBox="0 0 24 24" fill="#16233f" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"><path d="M1 1v18l4.6-4.3 3 7 3.4-1.5-3-6.8H16z"/></svg>';
    const place = ([x, y]) => Object.assign(pointer.style, { left: `${x}px`, top: `${y}px` });
    place(JSON.parse(sessionStorage.getItem("pointer") ?? "[1000,600]"));
    add("caption", "left:50%;bottom:28px;transform:translateX(-50%);max-width:1000px;padding:14px 24px;background:#16233f;color:#fff;font:500 21px/1.4 'IBM Plex Sans',sans-serif;border-radius:4px;border-bottom:4px solid #ffe46b;text-align:center;text-wrap:balance;visibility:hidden");
    addEventListener("mousemove", (e) => {
      place([e.clientX, e.clientY]);
      sessionStorage.setItem("pointer", JSON.stringify([e.clientX, e.clientY]));
    });
    addEventListener("mousedown", (e) => {
      const ring = add("ring", `left:${e.clientX - 30}px;top:${e.clientY - 30}px;width:60px;height:60px;border-radius:50%;border:4px solid #ffcf24;background:#ffe46b66`);
      ring.animate([{ transform: "scale(.2)", opacity: 1 }, { transform: "scale(1.3)", opacity: 0 }], { duration: 600, easing: "ease-out", fill: "forwards" });
      pointer.animate([{ transform: "scale(1)" }, { transform: "scale(.78)" }, { transform: "scale(1)" }], 260);
    }, true);
    const said = sessionStorage.getItem("caption");
    if (said) globalThis.say(said);
  });
  globalThis.say = (text) => {
    sessionStorage.setItem("caption", text);
    const node = document.getElementById("caption");
    node.textContent = text;
    node.style.visibility = text ? "visible" : "hidden";
  };
  let scale = 1;
  globalThis.zoom = (at, by) => { // moves the page like a camera; the caption and the pointer stay as they are
    const root = document.getElementById("root");
    const seen = root.getBoundingClientRect();
    const shift = (middle, size, whole, start) => Math.min(0, Math.max(size - whole * by, middle)) - start;
    const x = at && shift(innerWidth / 2 - ((at.x + Math.min(at.width, 500) / 2 - seen.left) / scale) * by, innerWidth, root.offsetWidth, root.offsetLeft - scrollX);
    const y = at && shift(innerHeight * 0.42 - ((at.y + at.height / 2 - seen.top) / scale) * by, innerHeight, root.offsetHeight, root.offsetTop - scrollY);
    Object.assign(root.style, { transformOrigin: "0 0", transition: "transform .55s cubic-bezier(.4,0,.1,1)", transform: at ? `translate(${x}px,${y}px) scale(${by})` : "translate(0,0) scale(1)" });
    scale = at ? by : 1;
  };
});
const page = await context.newPage();
const began = Date.now();
const clock = () => (Date.now() - began) / 1000;
const pause = (seconds) => page.waitForTimeout(seconds * 1000);
const spoken = []; // when each line starts
const say = async (text, during = () => {}) => {
  await page.evaluate((t) => globalThis.say(t), text);
  const end = clock() + lengths[spoken.push(clock()) - 1] + 0.15;
  await during();
  await pause(Math.max(0, end - clock()));
};
let near = false;
const zoom = async (target, by = 1.6) => {
  if (!target && !near) return;
  near = !!target;
  await page.evaluate(([at, by]) => globalThis.zoom(at, by), [target && (await target.boundingBox()), by]);
  await pause(0.55);
};
const show = (heading) => page.getByRole("heading", { name: heading }).evaluate((h) => scrollTo({ top: h.getBoundingClientRect().top + scrollY - 60, behavior: "smooth" }));
const click = async (target) => {
  await zoom();
  await target.hover();
  await pause(0.38);
  await target.click();
};
const focus = (name) => field(name).evaluate((input) => input.focus({ preventScroll: true }));
const row = (name) => page.getByRole("listitem").filter({ hasText: name }).getByRole("link");
const go = (name) => click(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name }));
const field = (name) => page.getByLabel(name, { exact: true });

await page.request.post(`${base}/api/login`, { data: { email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD } });
await page.goto(base);
await say("Meet Docket! Drop in an invoice, any invoice, and it shows exactly where every value was printed.", async () => {
  await pause(1.2);
  await zoom(page.getByAltText("An invoice from Northwind Paper Co to Delmar Construction"), 1.3);
});
await zoom();
await say("Clean PDFs, rough scans, Bangla challans, spreadsheets. Send them all!", () => show("Send it however it came"));

await page.goto(`${base}/documents`);
await say("Let's upload eleven files at once. Two are broken on purpose!", () => page.getByRole("button", { name: "Upload files" }).hover());
await page.locator("input[type=file]").setInputFiles([
  ...samples("synthetic", "bundle-0.pdf", "ledger.xlsx", "fault-total_mismatch.pdf", "scan-harsh-08.jpg", "scan-many.tiff", "register-1.xls", "digital-01.pdf", "resent.jpg", "broken-locked.pdf", "broken-fake.pdf"),
  ...samples("bangla", "memo-1.pdf"),
]);
await say("Each strip is a document, filling up as its pages are read. The AI key is a free one, so let's skip the wait.");
const waiting = clock();
await page.waitForFunction(() => !/Working/.test(document.querySelector("main").innerText), null, { timeout: 400_000 });
await page.request.get(`${base}/api/search?q=frozen+fruit`); // the first search loads its model, which nobody needs to watch
const finished = clock();
await say("Done! Yellow needs a person, and broken files say why.", () => zoom(page.getByText("The PDF is password protected."), 1.5));

await click(row("bundle-0.pdf"));
await field("Total").waitFor();
await say("This PDF hid eight invoices between a cover letter and terms. Docket found every one.");
await say("Each value sits right beside the ink it was read from.", async () => {
  await zoom(field("Supplier name"), 1.6);
  for (const name of ["Invoice number", "Supplier name", "Customer name"]) {
    await field(name).hover();
    await focus(name);
    await pause(0.5);
  }
});
await say("And the highlighter shows it on the page. Not printed there? Then it never passes silently.", async () => {
  await zoom(page.getByTestId("highlight"), 1.8);
  for (const name of ["Invoice date", "Supplier name", "Invoice number"]) {
    await focus(name);
    await pause(0.9);
  }
});
await zoom();
await page.evaluate(() => globalThis.say(""));
const pointer = (visibility) => page.evaluate((v) => (document.getElementById("pointer").style.visibility = v), visibility);
await pointer("hidden");
await page.screenshot({ path: "../docs/images/review.png" });
await pointer("visible");

await go("Documents");
await click(row("scan-harsh-08.jpg"));
await page.getByAltText(/^Page 1 of/).first().waitFor();
await say("Now a bad scan. The AI reads the picture, OCR reads it again, and only values both agree on pass.", async () => {
  await focus("Invoice number");
  await zoom(page.getByTestId("highlight"), 1.8);
});

await go("Documents");
await click(row("memo-1.pdf"));
await field("Total").focus();
await say("A cash memo in Bangla? No problem. Bangla digits become real numbers.", async () => {
  await pause(0.8); // the page is still scrolling to the total
  await zoom(page.getByTestId("highlight"), 1.9);
  await pause(1.2);
  await zoom(field("Total"), 1.9);
});

await go("Documents");
await click(row("fault-total_mismatch.pdf"));
await field("Total").focus();
await field("Total").evaluate((input) => input.scrollIntoView({ block: "center" }));
await say("This total is wrong! Subtotal and tax don't add up to it, and Docket caught that.", () => zoom(field("Total"), 1.7));
const [subtotal, tax] = [await field("Subtotal").inputValue(), await field("Tax").inputValue()];
await field("Total").fill((Number(subtotal) + Number(tax)).toFixed(2));
await say("Fix it, save it, and every check runs again.", async () => {
  await pause(0.6);
  await click(page.getByRole("button", { name: "Save", exact: true }));
});
await page.getByText("Checks passed").waitFor();
await click(page.getByRole("button", { name: "Approve" }));
await click(page.getByText("History"));
await page.getByText(/Total changed from/).scrollIntoViewIfNeeded();
await say("Old value, new value, and who changed it: all on record.", () => zoom(page.getByText(/Total changed from/), 1.7));

await go("Documents");
await click(row("resent.jpg"));
await say("The same invoice, sent again as a photo? Caught as a duplicate!", () => zoom(page.getByText(/^Same supplier and number/), 1.7));

await go("Compare");
await field("First document").selectOption({ label: "bundle-0.pdf (8 invoices)" });
await field("Second document").selectOption({ label: "ledger.xlsx (8 invoices)" });
await say("Now a PDF against an Excel ledger. One total differs, one date differs, and each side misses one invoice.", async () => {
  await pause(2);
  await zoom(page.getByRole("listitem").filter({ hasText: "Halden" }).locator("dl"), 1.6);
});

await go("Invoices");
await page.getByLabel("Search inside documents").pressSequentially("frozen fruit", { delay: 35 });
await page.getByLabel("Search inside documents").press("Enter");
await page.getByText("Frozen berries 5kg").first().waitFor();
await say("Search by meaning: type frozen fruit, and it finds frozen berries.", async () => {
  await pause(1.2);
  await zoom(page.getByText("Frozen berries 5kg").first(), 1.5);
});
await click(page.getByRole("button", { name: "Clear" }));
await page.getByLabel("Supplier").fill("Tidemark");
await page.getByLabel("Lowest total").fill("30000");
await click(page.getByRole("button", { name: "Search" }));
await say("Or filter by supplier, date, amount and currency.");

await page.goto(`${base}/api/docs`);
await say("Everything here is also a documented REST API, built on FastAPI and Postgres.");
await page.evaluate(() => globalThis.say(""));
await page.goto(base);
await page.getByRole("heading", { name: "Measured, not promised" }).waitFor();
await say("And it's measured, not promised: 99.6% of fields right on public scans. That's Docket. Thanks for watching!", async () => {
  await show("Measured, not promised");
  await pause(1.5);
  await zoom(page.getByText("99.6%", { exact: true }), 1.25);
});
await pause(0.8);

const video = await page.video().path();
await context.close();
await browser.close();
const starts = spoken.map((at) => Math.round(1000 * (at > waiting ? at - (finished - waiting) : at)));
const filter = [
  `[0:v]select='not(between(t,${waiting},${finished}))',setpts=N/FRAME_RATE/TB[v]`,
  ...starts.map((at, n) => `[${n + 1}:a]adelay=${at}[a${n}]`),
  `${starts.map((_, n) => `[a${n}]`).join("")}amix=inputs=${starts.length}:normalize=0,loudnorm=I=-16:TP=-1.5,aresample=44100[a]`,
];
execFileSync("ffmpeg", [
  "-y", "-loglevel", "error", "-i", video, ...starts.flatMap((_, n) => ["-i", `test-results/voice/${n}.wav`]),
  "-filter_complex", filter.join(";"), "-map", "[v]", "-map", "[a]",
  "-c:v", "libx264", "-crf", "26", "-preset", "slow", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", "../docs/walkthrough.mp4",
]);
rmSync("test-results/voice", { recursive: true });
rmSync("test-results/video", { recursive: true });
