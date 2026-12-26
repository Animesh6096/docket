// Records docs/walkthrough.mp4, spoken, and the README picture from an app with an empty database. Needs ffmpeg, uv and an Apple Silicon Mac.
// VOICE=name or folder of the voice model, see voice.py   BASE=http://localhost:8000   node scripts/walkthrough.mjs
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
await context.addInitScript((icon) => {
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
    add("caption", "left:50%;bottom:28px;transform:translateX(-50%);max-width:1000px;padding:14px 24px;background:#16233f;color:#fff;font:500 21px/1.4 'Funnel Display Variable',sans-serif;border-radius:4px;border-bottom:4px solid #ffe46b;text-align:center;text-wrap:balance;visibility:hidden");
    addEventListener("mousemove", (e) => {
      place([e.clientX, e.clientY]);
      sessionStorage.setItem("pointer", JSON.stringify([e.clientX, e.clientY]));
    });
    addEventListener("mousedown", (e) => {
      globalThis.clicked();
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
  globalThis.logo = (tagline) => { // the three sheets land one by one, then the name and its underline
    const make = (tag, css, ...inside) => {
      const node = document.createElement(tag);
      node.style.cssText = css; // the app's security policy refuses styles written in HTML
      node.append(...inside);
      return node;
    };
    const svg = new DOMParser().parseFromString(icon, "image/svg+xml").documentElement;
    svg.style.cssText = "width:190px;height:190px;overflow:visible";
    const name = make("b", "display:block;font:600 128px/1.05 'Funnel Display Variable';letter-spacing:-.03em", "Docket");
    const line = make("i", "display:block;height:9px;border-radius:5px;background:#ffe46b;transform-origin:0 0");
    const text = make("p", "color:#c3cbdc", tagline);
    const stage = make("div", "position:fixed;inset:0;z-index:100;display:grid;place-content:center;justify-items:center;gap:34px;background:#16233f;color:#fff;font:400 32px 'Funnel Display Variable',sans-serif",
      make("div", "display:flex;align-items:center;gap:24px", svg, make("div", "", name, line)), text);
    stage.id = "logo";
    document.body.append(stage);
    const enter = (node, delay, duration, from, easing = "cubic-bezier(.2,.9,.25,1)") => node.animate([from, {}], { delay, duration, easing, fill: "backwards" });
    const [pink, canary, white, hole] = svg.querySelectorAll("path");
    [pink, canary, white].forEach((sheet, n) => enter(sheet, n * 160, 420, { transform: "translate(22px,-5px) rotate(14deg)", opacity: 0 }, "cubic-bezier(.2,1.25,.35,1)"));
    hole.style.cssText = "transform-box:fill-box;transform-origin:center";
    enter(hole, 640, 380, { transform: "scale(0)" }, "cubic-bezier(.3,1.7,.5,1)");
    enter(name, 760, 620, { clipPath: "inset(0 100% 0 0)", transform: "translateX(-28px)" });
    enter(line, 1150, 520, { transform: "scaleX(0)" });
    enter(text, 1450, 500, { opacity: 0, transform: "translateY(14px)" });
  };
  globalThis.lift = () => document.getElementById("logo").animate([{}, { transform: "translateY(-100%)" }], { duration: 650, easing: "cubic-bezier(.7,0,.2,1)", fill: "forwards" });
}, readFileSync("public/icon.svg", "utf8"));
const page = await context.newPage();
const began = Date.now();
const clock = () => (Date.now() - began) / 1000;
const pause = (seconds) => page.waitForTimeout(seconds * 1000);
const heard = { lines: [], clicks: [], keys: [], logos: [] }; // when each sound starts
await context.exposeBinding("clicked", () => heard.clicks.push(clock()));
const cuts = []; // waits that nobody needs to watch
const cut = async (work) => {
  const from = clock();
  await work();
  cuts.push([from - 0.05, clock() + 0.05]); // a frame more on each side, or the empty page flashes
};
const say = async (text, during = () => {}) => {
  await page.evaluate((t) => globalThis.say(t), text);
  const end = clock() + lengths[heard.lines.push(clock()) - 1];
  await during();
  await pause(Math.max(0, end - clock()) + 0.5); // a breath
};
const logo = async (tagline, hold) => {
  await page.evaluate((t) => globalThis.logo(t), tagline);
  heard.logos.push(clock());
  await pause(hold);
};
let near = false;
const zoom = async (target, by = 1.6) => {
  if (!target && !near) return;
  near = !!target;
  await page.evaluate(([at, by]) => globalThis.zoom(at, by), [target && (await target.boundingBox()), by]);
  await pause(0.55);
};
const press = async (target) => { // shows and sounds a click without doing one, for controls that open a system window
  await target.hover();
  await pause(0.38);
  const { x, y, width, height } = await target.boundingBox();
  await target.dispatchEvent("mousedown", { clientX: x + width / 2, clientY: y + height / 2 });
};
const click = async (target) => {
  await zoom();
  await target.hover();
  await pause(0.38);
  await target.click();
};
const type = async (target, text) => {
  await target.fill("");
  for (const letter of text) {
    heard.keys.push(clock());
    await target.press(letter === " " ? "Space" : letter);
    await pause(0.045);
  }
};
const show = (heading, above = 60) => page.getByRole("heading", { name: heading }).evaluate((h, above) => scrollTo({ top: h.getBoundingClientRect().top + scrollY - above, behavior: "smooth" }), above);
const focus = (name) => field(name).evaluate((input) => input.focus({ preventScroll: true }));
const row = (name) => page.getByRole("listitem").filter({ hasText: name }).getByRole("link");
const go = (name) => click(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name }));
const field = (name) => page.getByLabel(name, { exact: true });

await page.request.post(`${base}/api/login`, { data: { email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD } });
await cut(async () => {
  await page.goto(base, { waitUntil: "networkidle" });
});
await logo("Reads invoices and shows its work", 2.7);
await page.evaluate(() => globalThis.lift());
await pause(0.5);
await say("Invoices come in every shape. Docket reads them all, and shows you where each value was printed.", async () => {
  await pause(1.6);
  await zoom(page.getByAltText("An invoice from Northwind Paper Co to Delmar Construction"), 1.3);
});
await zoom();
await say("Clean PDFs, rough scans, Bangla bills, spreadsheets. Just send them in.", () => show("PDFs, scans, challans and ledgers in one list", 120));

await page.evaluate(() => globalThis.say(""));
await cut(() => page.goto(`${base}/documents`, { waitUntil: "networkidle" }));
await say("Let's upload eleven files at once. Two are broken, on purpose.", async () => {
  await pause(1.2);
  await press(page.getByRole("button", { name: "Upload files" }));
});
await page.locator("input[type=file]").setInputFiles([
  ...samples("synthetic", "bundle-0.pdf", "ledger.xlsx", "fault-total_mismatch.pdf", "scan-harsh-08.jpg", "scan-many.tiff", "register-1.xls", "digital-01.pdf", "resent.jpg", "broken-locked.pdf", "broken-fake.pdf"),
  ...samples("bangla", "memo-1.pdf"),
]);
await cut(() => page.getByText(/Reading page/).first().waitFor());
await say("Each strip is a document, filling up as its pages are read. Let's skip the wait.");
await cut(async () => {
  await page.waitForFunction(() => !/Working/.test(document.querySelector("main").innerText), null, { timeout: 400_000 });
  await page.request.get(`${base}/api/search?q=frozen+fruit`); // the first search loads its model
});
await say("And, done. Pink means a person should look. The broken files? They tell you why.", async () => {
  await pause(1.6);
  await zoom(page.getByText("The PDF is password protected."), 1.5);
});

await say("This PDF hid eight invoices behind a cover letter. Docket found every one.", () => click(row("bundle-0.pdf")));
await say("Every value sits right beside the ink it was read from.", async () => {
  await zoom(field("Supplier name"), 1.6);
  for (const name of ["Invoice number", "Customer name"]) {
    await field(name).hover();
    await pause(0.38);
      await page.mouse.down();
    await page.mouse.up();
    await pause(0.5);
  }
});
await say("Pick a field, and the highlighter shows it on the page. Not printed there? Then it never passes silently.", async () => {
  await zoom(page.getByTestId("highlight"), 1.8);
  for (const name of ["Invoice date", "Supplier name", "Invoice number"]) {
    await focus(name);
    await pause(1);
  }
});
await cut(async () => {
  await zoom();
  await page.evaluate(() => globalThis.say(""));
  const pointer = (visibility) => page.evaluate((v) => (document.getElementById("pointer").style.visibility = v), visibility);
  await pointer("hidden");
  await page.screenshot({ path: "../docs/images/review.png" });
  await pointer("visible");
});

await say("Now, a really bad scan. The AI reads it, OCR reads it again, and a value only passes when both agree.", async () => {
  await go("Documents");
  await click(row("scan-harsh-08.jpg"));
  await page.getByAltText(/^Page 1 of/).first().waitFor();
  await focus("Invoice number");
  await pause(0.5);
  await zoom(page.getByTestId("highlight"), 1.8);
});

await say("What about a cash memo in Bangla? No problem. Bangla digits become real numbers.", async () => {
  await go("Documents");
  await click(row("memo-1.pdf"));
  await field("Total").focus();
  await pause(0.8); // the page is still scrolling to the total
  await zoom(page.getByTestId("highlight"), 1.9);
  await pause(1);
  await zoom(field("Total"), 1.9);
});

await say("This one's interesting. The total is wrong. It doesn't add up, and Docket caught that.", async () => {
  await go("Documents");
  await click(row("fault-total_mismatch.pdf"));
  await field("Total").focus();
  await field("Total").evaluate((input) => input.scrollIntoView({ block: "center" }));
  await pause(0.4);
  await zoom(field("Total"), 1.7);
});
const amount = async (name) => Number((await field(name).inputValue()).replaceAll(",", ""));
await say("So we fix it, save it, and every check runs again.", async () => {
  await type(field("Total"), (await amount("Subtotal") + await amount("Tax")).toFixed(2));
  await click(page.getByRole("button", { name: "Save", exact: true }));
});
await page.getByText("Checks passed").waitFor();
await say("The old value, the new value, and who changed it. All on record.", async () => {
  await click(page.getByRole("button", { name: "Approve" }));
  await click(page.getByText("History"));
  await page.getByText(/Total changed from/).scrollIntoViewIfNeeded();
  await zoom(page.getByText(/Total changed from/), 1.7);
});

await say("Here's the same invoice, sent again as a photo. Caught, as a duplicate.", async () => {
  await go("Documents");
  await click(row("resent.jpg"));
  await zoom(page.getByText(/^Same supplier and number/).first(), 1.7);
});

await say("Now, a PDF against an Excel ledger. One total differs, one date differs, and each side is missing an invoice.", async () => {
  await go("Compare");
  for (const [side, label] of [["First document", "bundle-0.pdf (8 invoices)"], ["Second document", "ledger.xlsx (8 invoices)"]]) {
    await press(field(side));
    await field(side).selectOption({ label });
  }
  await pause(0.7);
  await zoom(page.getByRole("listitem").filter({ hasText: "Halden" }).locator("dl"), 1.6);
});

await say("You can search by meaning, too. Type frozen fruit, and it finds frozen berries.", async () => {
  await go("Invoices");
  await type(page.getByLabel("Search inside documents"), "frozen fruit");
  await page.getByLabel("Search inside documents").press("Enter");
  await page.getByText("Frozen berries 5kg").first().waitFor();
  await pause(0.3);
  await zoom(page.getByText("Frozen berries 5kg").first(), 1.5);
});
await say("Or filter by supplier, date, amount and currency.", async () => {
  await click(page.getByRole("button", { name: "Clear" }));
  await type(page.getByLabel("Supplier"), "Tidemark");
  await type(page.getByLabel("Lowest total"), "30000");
  await click(page.getByRole("button", { name: "Search" }));
});

await page.evaluate(() => globalThis.say(""));
await cut(async () => {
  await page.goto(`${base}/api/docs`);
  await page.getByText("/api/login").waitFor();
});
await say("And all of it is a documented API too, built on FastAPI and Postgres.");
await page.evaluate(() => globalThis.say(""));
await cut(() => page.goto(base, { waitUntil: "networkidle" }));
await say("Best of all, it's measured. On public scans, 99.6% of fields came out right.", async () => {
  await show("518 values read, 2 marked wrong");
  await pause(1.6);
  await zoom(page.getByText("99.6%", { exact: true }), 1.25);
});
await page.evaluate(() => globalThis.say(""));
await logo("Thanks for watching", 1.3);
await say("That's Docket. Thanks for watching.");
await pause(1.2);

const video = await page.video().path();
await context.close();
await browser.close();
const kept = (at) => at - cuts.reduce((lost, [from, to]) => lost + Math.max(0, Math.min(at, to) - from), 0);
const length = kept(clock());
const plan = Object.fromEntries(Object.entries(heard).map(([sound, times]) => [sound, times.map(kept)]));
plan.lines = plan.lines.map((at, n) => [`test-results/voice/${n}.wav`, at]);
execFileSync("uv", ["run", "scripts/sound.py", "test-results/sound.wav"], { input: JSON.stringify({ length, ...plan }) });
const drop = cuts.map(([from, to]) => `between(t,${from},${to})`).join("+");
execFileSync("ffmpeg", [
  "-y", "-loglevel", "error", "-i", video, "-i", "test-results/sound.wav",
  "-filter_complex", `[0:v]select='not(${drop})',setpts=N/FRAME_RATE/TB,fade=out:st=${length - 0.8}:d=0.8[v];[1:a]loudnorm=I=-16:TP=-1.5,aresample=48000[a]`,
  "-map", "[v]", "-map", "[a]", "-t", length,
  "-c:v", "libx264", "-crf", "24", "-preset", "slow", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", "../docs/walkthrough.mp4",
]);
for (const made of ["voice", "video", "sound.wav"]) rmSync(`test-results/${made}`, { recursive: true });
