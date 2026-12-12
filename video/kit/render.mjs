// Renders the storyboard panels frame by frame (15 fps) with Playwright at 1920x1080.
// Shots pull their frames from the recorded take (video/raw/frames, 30 fps, made by:
//   ffmpeg -i <take>.webm -vf "fps=30,scale=1360:765" -q:v 4 video/raw/frames/f%05d.jpg).
// Usage: node video/kit/render.mjs [panelId ...]   (no ids = every segment)
import { existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// playwright-core lives in the filming workspace, outside the project.
const { chromium } = await import(pathToFileURL("D:/Temp/claude/s/512374640344/scratchpad/e2e/node_modules/playwright-core/index.mjs").href);

const KIT = dirname(fileURLToPath(import.meta.url));
const VIDEO = join(KIT, "..");
const FRAMES = join(VIDEO, "raw", "frames");
const OUT = join(VIDEO, "raw", "storyboard");
const scenes = JSON.parse(readFileSync(join(KIT, "scenes.json"), "utf8"));
const RENDER_FPS = scenes.render_fps;
const TAKE_FPS = 30;
const takeFrames = readdirSync(FRAMES).filter((f) => f.endsWith(".jpg")).length;
const only = process.argv.slice(2);

const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.goto(pathToFileURL(join(KIT, "sketch", "index.html")).href, { waitUntil: "load" });
await page.evaluate((s) => window.setScene(s), scenes);

try {
  for (const seg of scenes.segments) {
    if (only.length && !only.includes(seg.id)) continue;
    const dir = join(OUT, seg.id);
    mkdirSync(dir, { recursive: true });
    const n = Math.round(seg.dur * RENDER_FPS);
    const speed = seg.kind === "shot" ? (seg.take.to - seg.take.from) / seg.dur : 0;
    for (let i = 0; i < n; i++) {
      const t = i / RENDER_FPS;
      let url = null;
      if (seg.kind === "shot") {
        const src = seg.take.from + t * speed;
        const idx = Math.min(takeFrames - 1, Math.max(0, Math.round(src * TAKE_FPS)));
        url = pathToFileURL(join(FRAMES, `f${String(idx + 1).padStart(5, "0")}.jpg`)).href;
      }
      await page.evaluate(([id, tt, u]) => window.renderAt(id, tt, u), [seg.id, t, url]);
      await page.screenshot({ path: join(dir, `${String(i).padStart(5, "0")}.jpg`), type: "jpeg", quality: 90 });
    }
    console.log(`panel ${seg.id}: ${n} frames`);
  }
} finally {
  console.log(errors.length ? `page errors: ${errors.join(" | ")}` : "page errors: none");
  await browser.close();
}
