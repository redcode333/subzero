// Films the real app with Playwright: one continuous take from the landing page through the demo.
// Run with: node --experimental-strip-types video/film.mjs
// Needs the replay server (video/replay-server.mjs) and the dev server pointed at it.
import { mkdirSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
// playwright-core lives in the filming workspace (outside the project so the app's dependencies stay clean).
const { chromium } = await import(pathToFileURL("D:/Temp/claude/s/512374640344/scratchpad/e2e/node_modules/playwright-core/index.mjs").href);
import { detectSubscriptions } from "../src/lib/detect.ts";
import { sampleTransactions } from "../src/lib/sample.ts";
import { reminderKey } from "../src/lib/google.ts";

const BASE = "http://localhost:3001";
const RAW = "C:/Users/abhinav/OneDrive/Desktop/subzero/video/raw";
mkdirSync(RAW, { recursive: true });

// The Netflix reminder is shown as already in the calendar, so seed the key the app uses.
const netflix = detectSubscriptions(sampleTransactions()).find((s) => s.id === "netflix");
const seededReminders = { [reminderKey(netflix)]: "exists" };

const cursorAndStyle = `
(() => {
  const setup = () => {
    if (!document.body) return setTimeout(setup, 20);
    const style = document.createElement('style');
    style.textContent = 'nextjs-portal{display:none!important}';
    document.documentElement.appendChild(style);
    const c = document.createElement('div');
    c.id = 'sz-cursor';
    c.style.cssText = 'position:fixed;left:-40px;top:-40px;width:26px;height:26px;margin:-13px 0 0 -13px;border:3px solid #111;border-radius:50%;background:#ffd23f;box-shadow:3px 3px 0 #111;pointer-events:none;z-index:2147483647;transition:transform .12s ease;';
    document.body.appendChild(c);
    document.addEventListener('mousemove', (e) => { c.style.left = e.clientX + 'px'; c.style.top = e.clientY + 'px'; }, true);
    document.addEventListener('mousedown', () => { c.style.transform = 'scale(.7)'; }, true);
    document.addEventListener('mouseup', () => { c.style.transform = 'scale(1)'; }, true);
  };
  setup();
})();`;

const browser = await chromium.launch({ channel: "chrome", headless: true });
const context = await browser.newContext({
  viewport: { width: 1920, height: 1080 },
  recordVideo: { dir: RAW, size: { width: 1920, height: 1080 } },
  acceptDownloads: true,
});
await context.addInitScript(cursorAndStyle);
const page = await context.newPage();
const t0 = Date.now();
const marks = {};
const boxes = {}; // screen positions (1920x1080 page space) for the storyboard pencil marks
const mark = (name) => { marks[name] = +((Date.now() - t0) / 1000).toFixed(2); console.log(`${String(marks[name]).padStart(6)}s  ${name}`); };
const wait = (s) => page.waitForTimeout(s * 1000);

/** Smooth, visible cursor move to the centre of a locator, then click it. */
async function moveAndClick(locator, { steps = 35 } = {}) {
  await locator.first().scrollIntoViewIfNeeded();
  const box = await locator.first().boundingBox();
  if (!box) throw new Error("no box for locator");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps });
  await wait(0.25);
  await page.mouse.down();
  await page.mouse.up();
}
async function hover(locator, { steps = 30 } = {}) {
  await locator.first().scrollIntoViewIfNeeded();
  const box = await locator.first().boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps });
}
async function typeSlowly(text) {
  await page.keyboard.type(text, { delay: 65 });
}

try {
  // 1. Landing page: slow scroll from the hero to the features, then Launch App.
  await page.goto(`${BASE}/`, { waitUntil: "networkidle", timeout: 300000 });
  await page.evaluate((r) => localStorage.setItem("subzero.reminders", JSON.stringify(r)), seededReminders);
  mark("landing");
  await wait(2);
  await page.mouse.move(960, 540, { steps: 10 });
  await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight * 0.45, behavior: "smooth" }));
  await wait(3);
  await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight * 0.9, behavior: "smooth" }));
  await wait(3);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
  await wait(2);
  mark("launch_click");
  await moveAndClick(page.getByRole("link", { name: "Launch App" }));
  await page.waitForURL("**/app", { timeout: 120000 });
  await page.waitForLoadState("networkidle");
  await wait(1.5);

  // 2. Try sample data: the overview streams in.
  mark("sample_click");
  const [overviewResp] = await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/chat"), { timeout: 300000 }),
    moveAndClick(page.locator(".onboard button", { hasText: "Try sample data" })),
  ]);
  await overviewResp.text();
  await page.locator(".render-wrap").waitFor({ timeout: 120000 });
  await wait(2);
  mark("overview_ready");

  // 3. Price hike: hover the Netflix row.
  mark("hover_netflix");
  await hover(page.locator(".render-wrap table tbody tr", { hasText: "Netflix" }));
  await wait(3);
  boxes.wasPrice = await page.locator(".render-wrap").getByText(/was ₹499/).first().boundingBox();

  // 4. Chip: savings simulator, then toggle two subscriptions.
  mark("cut_chip");
  const [cutResp] = await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/chat"), { timeout: 300000 }),
    moveAndClick(page.locator(".chip", { hasText: "What can I cut to save money?" })),
  ]);
  await cutResp.text();
  await page.locator(".sim").waitFor({ timeout: 120000 });
  await wait(1.5);
  mark("toggle_start");
  await moveAndClick(page.locator(".sim .toggle", { hasText: "Swiggy One" }));
  await wait(1.2);
  await moveAndClick(page.locator(".sim .toggle", { hasText: "Notion" }));
  await wait(1.2);
  mark("toggle_done");
  await wait(2);
  boxes.savings = await page.locator(".sim-big").boundingBox();
  const saving = await page.locator(".sim-big").innerText();
  console.log(`      simulator shows: ${saving.replace(/\s+/g, " ")}`);

  // 5. Remind: typed question, checklist shows Netflix already in the calendar.
  mark("remind_type");
  await moveAndClick(page.getByPlaceholder("Ask about your subscriptions…"));
  await typeSlowly("Remind me before every renewal over ₹500");
  await wait(0.6);
  const [remindResp] = await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/chat"), { timeout: 300000 }),
    moveAndClick(page.getByRole("button", { name: "Go", exact: true })),
  ]);
  await remindResp.text();
  await page.locator(".checklist").waitFor({ timeout: 120000 });
  await wait(2.5);
  mark("remind_add");
  boxes.alreadyInCalendar = await page.getByText("Already in calendar").first().boundingBox();
  await moveAndClick(page.getByRole("button", { name: /Add \d+ reminders?/ }));
  await wait(3);

  // 6. Cancel: typed question, then "I cancelled it".
  mark("cancel_type");
  await moveAndClick(page.getByPlaceholder("Ask about your subscriptions…"));
  await typeSlowly("How do I cancel Cult.fit?");
  await wait(0.5);
  const [cancelResp] = await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/chat"), { timeout: 300000 }),
    moveAndClick(page.getByRole("button", { name: "Go", exact: true })),
  ]);
  await cancelResp.text();
  await page.locator(".steps").waitFor({ timeout: 120000 });
  await wait(2.5);
  mark("cancelled");
  await moveAndClick(page.getByRole("button", { name: "I cancelled it" }));
  await wait(2);

  // 7. AI model panel: Ollama (local), offline-capable.
  mark("panel");
  await moveAndClick(page.locator(".ai-card button", { hasText: "Change" }));
  await wait(1);
  await page.locator(".ai-panel select").selectOption("ollama");
  await wait(4);
  mark("panel_close");
  await moveAndClick(page.locator(".ai-panel button", { hasText: "Close" }));
  await wait(1);
  mark("end");
} finally {
  await page.close();
  const video = await page.video()?.path();
  await context.close();
  await browser.close();
  writeFileSync(`${RAW}/marks.json`, JSON.stringify({ marks, boxes, video }, null, 2), "utf8");
  console.log("video:", video);
}
