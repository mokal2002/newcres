import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const BASE = process.env.QA_BASE_URL || "http://localhost:3000";
const SHOT_DIR =
  process.env.C2_SHOT_DIR ||
  path.join(
    "C:",
    "Users",
    "Swapnil Mokal",
    ".gemini",
    "antigravity",
    "brain",
    "4089558c-4286-4a81-9a4d-49d388b8ccea",
    "c2-screenshots"
  );
fs.mkdirSync(SHOT_DIR, { recursive: true });

function loadEnvPass() {
  if (process.env.QA_SEED_PASSWORD) return process.env.QA_SEED_PASSWORD;
  const envPath = path.join(process.cwd(), ".env");
  if (fs.existsSync(envPath)) {
    const m = fs.readFileSync(envPath, "utf8").match(/^QA_SEED_PASSWORD="?([^"\r\n]+)"?/m);
    if (m) return m[1];
  }
  throw new Error("QA_SEED_PASSWORD is required");
}

const PASS = loadEnvPass();

async function loginUI(page, email, password = PASS) {
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', password);
  await Promise.all([
    page.waitForURL((url) => !url.pathname.includes("/login"), { timeout: 15000, waitUntil: "commit" }),
    page.click('button[type="submit"]'),
  ]);
  await page.waitForLoadState("networkidle");
}

async function assertCleanPage(page, label) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 2
  );
  assert.equal(overflow, false, `Horizontal overflow detected on ${label}`);
  const brokenImgs = await page.evaluate(() =>
    Array.from(document.querySelectorAll("img"))
      .filter((img) => !img.complete || img.naturalWidth === 0)
      .map((img) => img.getAttribute("src"))
  );
  assert.deepEqual(brokenImgs, [], `Broken images on ${label}: ${brokenImgs.join(", ")}`);
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const consoleErrors = [];
  const serverErrors = [];

  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    page.on("pageerror", (err) => consoleErrors.push(`pageerror: ${err.message}`));
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(`console.error: ${msg.text()}`);
    });
    page.on("response", (res) => {
      if (res.status() >= 500) serverErrors.push(`${res.status()} ${res.url()}`);
    });

    // 1. Public Marketplace: Desktop Light & Dark
    await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
    await assertCleanPage(page, "Home Desktop Light");
    await page.screenshot({ path: path.join(SHOT_DIR, "01-home-desktop-light.png") });

    // Toggle dark theme if theme button exists
    const themeBtn = page.locator('button[aria-label*="theme" i], button[title*="theme" i]').first();
    if ((await themeBtn.count()) > 0) {
      await themeBtn.click();
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(SHOT_DIR, "02-home-desktop-dark.png") });
      await themeBtn.click();
      await page.waitForTimeout(200);
    }

    // Services discovery & detail
    await page.goto(`${BASE}/services`, { waitUntil: "networkidle" });
    await assertCleanPage(page, "Services Desktop");
    await page.screenshot({ path: path.join(SHOT_DIR, "03-services-desktop.png") });

    const firstSvcLink = page.locator('a[href^="/services/"]').first();
    assert.ok((await firstSvcLink.count()) > 0, "At least one service link must exist");
    await firstSvcLink.click();
    await page.waitForLoadState("networkidle");
    await assertCleanPage(page, "Service Detail Desktop");
    await page.screenshot({ path: path.join(SHOT_DIR, "04-service-detail.png") });

    // Tablet & Mobile checks
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.goto(`${BASE}/services`, { waitUntil: "networkidle" });
    await assertCleanPage(page, "Services Tablet 768");
    await page.screenshot({ path: path.join(SHOT_DIR, "05-services-tablet.png") });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
    await assertCleanPage(page, "Home Mobile 390");
    await page.screenshot({ path: path.join(SHOT_DIR, "06-home-mobile.png") });

    await page.setViewportSize({ width: 1440, height: 900 });

    // 2. Customer Dashboard
    await loginUI(page, "qa-customer-1@crescent.local");
    await page.goto(`${BASE}/dashboard`, { waitUntil: "networkidle" });
    await assertCleanPage(page, "Customer Dashboard");
    await page.screenshot({ path: path.join(SHOT_DIR, "07-customer-dashboard.png") });

    // 3. Provider Dashboard (Services, Bookings, Availability, Staff, Wallet)
    await loginUI(page, "qa-provider-a@crescent.local");
    await page.goto(`${BASE}/dashboard`, { waitUntil: "networkidle" });
    await assertCleanPage(page, "Provider Dashboard");
    await page.screenshot({ path: path.join(SHOT_DIR, "08-provider-dashboard.png") });

    // 4. Staff Dashboard
    await loginUI(page, "qa-staff-a1@crescent.local");
    await page.goto(`${BASE}/dashboard`, { waitUntil: "networkidle" });
    await assertCleanPage(page, "Staff Dashboard");
    await page.screenshot({ path: path.join(SHOT_DIR, "09-staff-dashboard.png") });

    // 5. Super Admin Control Panel
    await loginUI(page, "qa-superadmin@crescent.local");
    await page.goto(`${BASE}/admin`, { waitUntil: "networkidle" });
    await assertCleanPage(page, "Super Admin Dashboard");
    await page.screenshot({ path: path.join(SHOT_DIR, "10-superadmin-dashboard.png") });

    await page.goto(`${BASE}/admin/bookings`, { waitUntil: "networkidle" });
    await assertCleanPage(page, "Admin Bookings");
    await page.goto(`${BASE}/admin/verifications`, { waitUntil: "networkidle" });
    await assertCleanPage(page, "Admin Verifications");
    await page.goto(`${BASE}/admin/audit-logs`, { waitUntil: "networkidle" });
    await assertCleanPage(page, "Admin Audit Logs");
    await page.screenshot({ path: path.join(SHOT_DIR, "11-superadmin-audit-logs.png") });

    assert.deepEqual(serverErrors, [], `5xx responses observed: ${serverErrors.join("; ")}`);
    assert.deepEqual(consoleErrors, [], `Console/page errors observed: ${consoleErrors.join("; ")}`);
    console.log("ALL PHASE C2 BROWSER ACCEPTANCE CHECKS PASSED (11 screenshots saved).");
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error("Phase C2 browser acceptance failed:", err);
  process.exit(1);
});
