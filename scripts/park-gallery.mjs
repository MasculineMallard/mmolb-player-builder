// Park diagram gallery: builds scripts/park-gallery/ with Vite, serves it with `vite preview`,
// and screenshots ParkDiagram for every case in main.tsx at 1280 and 390 wide.
// Usage: node scripts/park-gallery.mjs <outDir> [--scale 2] [--case <id>] [--width 1280] [--wall straight]
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build, preview } from "vite";
import { chromium } from "playwright";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const GALLERY = path.join(ROOT, "scripts", "park-gallery");
const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : def;
};
const flagValues = new Set(["--scale", "--case", "--width", "--wall"].flatMap((f) => (args.indexOf(f) >= 0 ? [args.indexOf(f) + 1] : [])));
const outArg = args.find((a, i) => !a.startsWith("--") && !flagValues.has(i));
if (!outArg) {
  console.error("Usage: node scripts/park-gallery.mjs <outDir> [--scale 2] [--case <id>] [--width 1280] [--wall straight]");
  process.exit(2);
}
const OUT = path.resolve(outArg);
const SCALE = Number(opt("scale", "2"));
const ONLY = opt("case", null);
const STRAIGHT = opt("wall", "curved") === "straight";
const WIDTHS = opt("width", null) ? [Number(opt("width"))] : [1280, 390];
const DIST = path.join(OUT, "_dist");

const config = {
  root: GALLERY,
  base: "./",
  logLevel: "warn",
  resolve: { alias: { "@": path.join(ROOT, "src") } },
  build: { outDir: DIST, emptyOutDir: true },
  preview: { port: Number(process.env.GALLERY_PORT || 4179), strictPort: true },
};

let server;
let exitCode = 1;
try {
  mkdirSync(OUT, { recursive: true });
  await build(config);
  server = await preview(config);
  const base = server.resolvedUrls.local[0];
  const browser = await chromium.launch({ channel: "chrome", chromiumSandbox: true });
  const problems = [];
  for (const width of WIDTHS) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: SCALE });
    page.on("response", (r) => {
      if (r.status() >= 400 && !r.url().endsWith("/favicon.ico")) problems.push(`${width}: HTTP ${r.status()} ${r.url()}`);
    });
    page.on("console", (m) => {
      if (m.type() === "error" && !m.text().startsWith("Failed to load resource")) problems.push(`${width}: console error: ${m.text()}`);
    });
    page.on("pageerror", (e) => problems.push(`${width}: page error: ${e.message}`));
    const query = new URLSearchParams();
    if (ONLY) query.set("case", ONLY);
    if (STRAIGHT) query.set("wall", "straight");
    await page.goto(query.size ? `${base}?${query}` : base, { waitUntil: "load" });
    await page.waitForSelector("[data-case] svg");
    await page.waitForTimeout(500);
    const ids = await page.$$eval("[data-case]", (els) => els.map((e) => e.getAttribute("data-case")));
    for (const id of ids) {
      const stage = page.locator(`[data-case='${id}'] [data-testid='park-stage']`);
      await stage.screenshot({ path: path.join(OUT, `${id}${STRAIGHT ? "-straight" : ""}-${width}.png`) });
    }
    console.log(`${width}: ${ids.length} cases`);
    await page.close();
  }
  await browser.close();
  if (problems.length) console.error("Problems:\n" + problems.map((p) => `  - ${p}`).join("\n"));
  else {
    console.log(`OK: shots in ${OUT}`);
    exitCode = 0;
  }
} catch (err) {
  console.error(`gallery failed: ${err.stack || err.message}`);
} finally {
  if (server) await new Promise((r) => server.httpServer.close(r));
}
process.exit(exitCode);
