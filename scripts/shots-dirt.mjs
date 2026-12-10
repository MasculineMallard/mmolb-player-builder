// Screenshots of the Debonair DIRT Diary (/pop/dirt) for visual review.
// Boots `next start` (needs a prior `next build`), shoots the page at 1280 and 390 wide
// plus a few named parks, checks console errors and horizontal overflow, then stops the server.
// Usage: node scripts/shots-dirt.mjs [outDir] [--mockup <path to options-r5/dirt-diary.html>]
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const mockIdx = args.indexOf("--mockup");
const MOCKUP = mockIdx >= 0 ? args[mockIdx + 1] : null;
const positional = args.filter((a, i) => !a.startsWith("--") && (mockIdx < 0 || i !== mockIdx + 1));
const OUT = path.resolve(positional[0] ?? path.join(ROOT, "shots-dirt"));
const PORT = process.env.VERIFY_PORT || "3101";
const BASE = `http://localhost:${PORT}/pop/dirt`;
const NEXT_BIN = path.join(ROOT, "node_modules", "next", "dist", "bin", "next");

const CRICKET = "6805db0cac48194de3cd3fec";
const PUEBLO = "6855b2eed613545fed9fce66";
const SHINY = "6805db0cac48194de3cd3ff0";
const ROLLERSVILLE = "6808246f1f942c4511716715"; // LF 402 / CF 523 / RF 331
const HARMONY = "6805db0cac48194de3cd3ff6";
const ARLINGTON = "6a94a6e17779930f8a20152b"; // LF 270 / CF 330
const BALKS = "6805db0dac48194de3cd4186"; // uncustomized on 2026-12-08: drawn as the probable default
const MAPLE = "6805db0cac48194de3cd3feb"; // most bricks on one surface (11 Grass on 2026-12-08)

function startServer() {
  // next start runs as production, where db.ts wants MMOLDB_PASSWORD set; MMOLDB's guest login is public.
  const env = { ...process.env, MMOLDB_PASSWORD: process.env.MMOLDB_PASSWORD ?? "moldybees" };
  const child = spawn(process.execPath, [NEXT_BIN, "start", "-p", PORT], { cwd: ROOT, env, stdio: ["ignore", "pipe", "pipe"] });
  child.stdout.on("data", (d) => process.stdout.write(`[next] ${d}`));
  child.stderr.on("data", (d) => process.stderr.write(`[next] ${d}`));
  return child;
}

async function waitForServer(timeoutMs = 60000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      if ((await fetch(BASE)).status < 500) return true;
    } catch {
      /* not up yet */
    }
    await sleep(500);
  }
  return false;
}

function stopServer(child) {
  if (!child || child.pid == null) return;
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  else child.kill("SIGTERM");
}

const problems = [];

async function openPage(browser, width, url, label) {
  const page = await browser.newPage({ viewport: { width, height: width < 600 ? 844 : 900 }, deviceScaleFactor: 1 });
  page.on("console", (m) => {
    if (m.type() === "error") problems.push(`${label}: console error: ${m.text()}`);
  });
  page.on("pageerror", (e) => problems.push(`${label}: page error: ${e.message}`));
  const res = await page.goto(url, { waitUntil: "load", timeout: 60000 });
  if (res && res.status() >= 400) problems.push(`${label}: HTTP ${res.status()}`);
  return page;
}

async function settle(page) {
  await page.waitForSelector("[data-testid='park-stage'] svg", { timeout: 60000 });
  await page.waitForFunction(() => !document.body.innerText.includes("Checking equipped relics"), null, { timeout: 30000 });
  await page.waitForTimeout(600);
}

async function checkOverflow(page, label) {
  const o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  const line = `${label}: scrollWidth ${o.sw} / clientWidth ${o.cw}`;
  console.log(line);
  if (o.sw > o.cw) problems.push(`${line} (horizontal overflow)`);
}

const card = (page) => page.locator("section[aria-labelledby='ballpark-title']");

// Surface names sit in a fixed slot before their bricks; flag any name wider than the slot, or no names found at all.
async function checkBrickLabels(page, label) {
  const { found, wide } = await page.evaluate(() => {
    const names = [...document.querySelectorAll("[data-testid='surface-bricks'] [data-surface-name]")];
    return { found: names.length, wide: names.filter((el) => el.scrollWidth > el.clientWidth).map((el) => el.textContent) };
  });
  if (found === 0) problems.push(`${label}: no surface names found (markup changed?)`);
  if (wide.length) problems.push(`${label}: surface name wider than its slot: ${wide.join(", ")}`);
}

let server;
let exitCode = 1;
try {
  mkdirSync(OUT, { recursive: true });
  server = startServer();
  if (!(await waitForServer())) throw new Error(`server never became ready at ${BASE}`);
  const browser = await chromium.launch({ channel: "chrome", chromiumSandbox: true });

  for (const width of [1280, 390]) {
    const page = await openPage(browser, width, BASE, `default@${width}`);
    await settle(page);
    await checkOverflow(page, `default@${width}`);
    await checkBrickLabels(page, `default@${width}`);
    console.log(`default@${width}: url ${page.url()}`);
    await page.screenshot({ path: path.join(OUT, `dirt-${width}-full.png`), fullPage: true });
    await card(page).screenshot({ path: path.join(OUT, `dirt-${width}-card.png`) });
    await page.locator("[data-testid='surface-bricks']").screenshot({ path: path.join(OUT, `dirt-${width}-bricks.png`) });
    await page.close();
  }

  for (const [name, league, team] of [
    ["extreme-rollersville", SHINY, ROLLERSVILLE],
    ["extreme-arlington", HARMONY, ARLINGTON],
    ["default-park-balks", CRICKET, BALKS],
    ["most-bricks-maple", MAPLE, null],
  ]) {
    for (const width of [1280, 390]) {
      const label = `${name}@${width}`;
      const page = await openPage(browser, width, `${BASE}?league=${league}${team ? `&team=${team}` : ""}`, label);
      await settle(page);
      await checkOverflow(page, label);
      await checkBrickLabels(page, label);
      await card(page).screenshot({ path: path.join(OUT, `dirt-${width}-${name}-card.png`) });
      await page.locator("[data-testid='surface-bricks']").screenshot({ path: path.join(OUT, `dirt-${width}-${name}-bricks.png`) });
      await page.close();
    }
  }

  // Greater relic tooltip: hover on desktop, tap on a phone.
  for (const width of [1280, 390]) {
    const label = `greater-tip@${width}`;
    const page = await openPage(browser, width, `${BASE}?league=${CRICKET}&team=${PUEBLO}`, label);
    await settle(page);
    const greater = page.locator("[data-testid='relic-icon'][data-tier='Greater']").first();
    if ((await greater.count()) === 0) {
      problems.push(`${label}: no Greater relic on Pueblo today`);
    } else {
      if (width < 600) await greater.click();
      else await greater.hover();
      await page.waitForTimeout(300);
      const tip = await greater.locator("[data-relic-tip]").evaluate((el) => {
        const r = el.getBoundingClientRect();
        return { text: el.textContent, visible: getComputedStyle(el).display !== "none", left: r.left, right: r.right, vw: document.documentElement.clientWidth };
      });
      console.log(`${label}: ${JSON.stringify(tip)}`);
      if (!tip.visible) problems.push(`${label}: tooltip not visible`);
      if (tip.left < 0 || tip.right > tip.vw) problems.push(`${label}: tooltip off screen`);
      const box = await card(page).boundingBox();
      await page.screenshot({
        path: path.join(OUT, `dirt-${width}-greater-tip.png`),
        clip: { x: 0, y: Math.max(0, box.y - 90), width, height: Math.min(340, box.height + 90) },
      });
    }
    await page.close();
  }

  // Wall toggle: Straight redraws the fence and shows as the pressed button (Pueblo: RF 200, the most lopsided wall).
  for (const width of [1280, 390]) {
    const label = `straight-wall@${width}`;
    const page = await openPage(browser, width, `${BASE}?league=${CRICKET}&team=${PUEBLO}`, label);
    await settle(page);
    await page.getByRole("button", { name: "Straight" }).click();
    await page.waitForTimeout(300);
    const state = await page.evaluate(() => ({
      fence: document.querySelector("[data-testid='park-stage']")?.getAttribute("data-fence"),
      pressed: document.querySelector("[data-testid='wall-toggle'] [aria-pressed='true']")?.textContent,
    }));
    console.log(`${label}: ${JSON.stringify(state)}`);
    if (state.fence !== "straight" || state.pressed !== "Straight") problems.push(`${label}: the toggle did not switch to Straight`);
    await checkOverflow(page, label);
    await card(page).screenshot({ path: path.join(OUT, `dirt-${width}-straight-card.png`) });
    await page.close();
  }

  if (MOCKUP) {
    for (const width of [1280, 390]) {
      const page = await openPage(browser, width, pathToFileURL(path.resolve(MOCKUP)).href, `mockup@${width}`);
      await page.waitForTimeout(1500);
      await page.screenshot({ path: path.join(OUT, `mockup-${width}-full.png`), fullPage: true });
      await page.locator(".ballpark-card").screenshot({ path: path.join(OUT, `mockup-${width}-card.png`) });
      await page.close();
    }
  }

  await browser.close();
  if (problems.length) {
    console.error("Problems:\n" + problems.map((p) => `  - ${p}`).join("\n"));
  } else {
    console.log(`OK: shots in ${OUT}, no console errors, no horizontal overflow`);
    exitCode = 0;
  }
} catch (err) {
  console.error(`shots failed: ${err.message}`);
} finally {
  stopServer(server);
}
process.exit(exitCode);
