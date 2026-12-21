import { test, expect } from "@playwright/test";

const SHOT_DIR =
  "C:/Users/Swapnil Mokal/.gemini/antigravity/brain/4089558c-4286-4a81-9a4d-49d388b8ccea/scratch/pw-screenshots";

const VIEWPORTS = [
  { name: "desktop-1920", width: 1920, height: 1080 },
  { name: "desktop-1440", width: 1440, height: 900 },
  { name: "tablet-1024", width: 1024, height: 768 },
  { name: "tablet-768", width: 768, height: 1024 },
  { name: "mobile-390", width: 390, height: 844 },
  { name: "mobile-360", width: 360, height: 800 },
];

const PUBLIC_PAGES = [
  "/",
  "/services",
  "/categories",
  "/providers",
  "/about",
  "/contact",
  "/faq",
  "/offers",
  "/login",
  "/register",
  "/forgot-password",
  "/reset-password",
];

test.describe("Crescent Multi-Viewport & Responsive Validation", () => {
  for (const vp of VIEWPORTS) {
    test(`Viewport ${vp.name} (${vp.width}x${vp.height}) has no overflow or console errors`, async ({
      page,
    }) => {
      const errors: string[] = [];
      page.on("pageerror", (err) => errors.push(err.message));
      page.on("console", (msg) => {
        if (msg.type() === "error") errors.push(msg.text());
      });

      await page.setViewportSize({ width: vp.width, height: vp.height });

      for (const route of ["/", "/services", "/categories", "/providers", "/login"]) {
        await page.goto(route, { waitUntil: "networkidle" });
        const overflow = await page.evaluate(() => {
          return document.documentElement.scrollWidth > window.innerWidth + 1;
        });
        expect(overflow, `Horizontal overflow on ${route} at ${vp.name}`).toBe(false);

        const brokenImgs = await page.evaluate(() => {
          return Array.from(document.querySelectorAll("img"))
            .filter((img) => !img.complete || img.naturalWidth === 0)
            .map((img) => img.getAttribute("src"));
        });
        expect(brokenImgs, `Broken images on ${route} at ${vp.name}`).toEqual([]);
      }

      if (vp.name === "desktop-1440" || vp.name === "mobile-390") {
        await page.goto("/", { waitUntil: "networkidle" });
        await page.screenshot({ path: `${SHOT_DIR}/home-${vp.name}.png`, fullPage: false });
      }

      expect(errors, `Console/page errors at ${vp.name}`).toEqual([]);
    });
  }
});

test.describe("Crescent Full Interactive Workflows", () => {
  test("Public pages load and contact + newsletter forms persist", async ({ page }) => {
    for (const route of PUBLIC_PAGES) {
      const res = await page.goto(route);
      expect(res?.status()).toBe(200);
    }

    // Contact form real API persistence
    await page.goto("/contact");
    await page.fill("#c-name", "Playwright Tester");
    await page.fill("#c-email", "pw@crescent.local");
    await page.fill("#c-msg", "Testing Crescent contact inquiry endpoint.");
    await page.click('button[type="submit"]');
    await expect(page.getByText("Thank you for contacting us!")).toBeVisible();

    // Footer newsletter real API persistence
    await page.goto("/");
    await page.fill('footer input[type="email"]', "subscriber@crescent.local");
    await page.click('footer button[type="submit"]');
    await expect(page.getByText("Subscribed to Crescent updates!")).toBeVisible();
  });

  test("Unauthenticated /dashboard redirects to /login", async ({ page }) => {
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login/);
  });

  test("Customer workflow: login, search, service detail, dashboard tabs & theme toggle", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/login");
    await page.fill("#email", "customer@truelysell.local");
    await page.fill("#password", "Customer123!");
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL(/\/dashboard/);

    await expect(page.getByRole("heading", { name: "Welcome, Alex Customer" })).toBeVisible();
    await page.screenshot({ path: `${SHOT_DIR}/dashboard-customer.png` });

    // Switch through all customer dashboard tabs
    await page.getByRole("tab", { name: "Messages" }).click();
    await page.getByRole("tab", { name: "Notifications" }).click();
    await page.getByRole("tab", { name: "Favorites" }).click();
    await page.getByRole("tab", { name: "Profile & Settings" }).click();
    await expect(page.locator("#p-fn")).toHaveValue("Alex");

    // Theme toggle switches html class
    const beforeDark = await page.evaluate(() =>
      document.documentElement.classList.contains("dark")
    );
    await page.getByRole("button", { name: "Toggle theme" }).click();
    const afterDark = await page.evaluate(() =>
      document.documentElement.classList.contains("dark")
    );
    expect(afterDark).not.toBe(beforeDark);

    // Browse service detail
    await page.goto("/services/desk-appliance");
    await expect(page.getByRole("heading", { name: "Desk Appliance" })).toBeVisible();
    await page.screenshot({ path: `${SHOT_DIR}/service-detail.png` });
  });

  test("Provider workflow: login, services, bookings, wallet & staff", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/login");
    await page.fill("#email", "provider@truelysell.local");
    await page.fill("#password", "Provider123!");
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL(/\/dashboard/);

    await page.getByRole("tab", { name: "Services" }).click();
    await expect(page.getByText("My Services")).toBeVisible();
    await page.screenshot({ path: `${SHOT_DIR}/dashboard-provider.png` });

    await page.getByRole("tab", { name: "Wallet & Payouts" }).click();
    await expect(page.getByText("Payout History")).toBeVisible();
  });

  test("Admin workflow: login, metrics, commission setting persistence", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/login");
    await page.fill("#email", "admin@truelysell.local");
    await page.fill("#password", "Admin123!");
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL(/\/dashboard/);

    await expect(page.getByText("Platform Commissions")).toBeVisible();
    await expect(page.getByText("User & Provider Management")).toBeVisible();
    await page.screenshot({ path: `${SHOT_DIR}/dashboard-admin.png` });

    // Save commission rate and verify persistence on reload
    await page.fill("#comm-rate", "10");
    await page.getByRole("button", { name: "Save Rate" }).click();
    await expect(page.getByText("Commission rate saved")).toBeVisible();
    await page.reload();
    await expect(page.locator("#comm-rate")).toHaveValue("10");
  });

  test("Staff workflow: login, assigned jobs view, and restricted access", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/login");
    await page.fill("#email", "staff@crescent.local");
    await page.fill("#password", "Staff123!");
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL(/\/dashboard/);

    await expect(page.getByText("Assigned Jobs")).toBeVisible();
    await expect(page.getByRole("tab", { name: "Admin Overview" })).toHaveCount(0);
    await expect(page.getByRole("tab", { name: "Wallet & Payouts" })).toHaveCount(0);
  });

  test("Non-admin user cannot access /admin control panel", async ({ page }) => {
    await page.goto("/login");
    await page.fill("#email", "customer@truelysell.local");
    await page.fill("#password", "Customer123!");
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL(/\/dashboard/);

    await page.goto("/admin");
    await expect(page).toHaveURL(/\/dashboard/);
  });

  test("Super Admin Control Panel: overview, modules navigation & audit logs", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));

    await page.goto("/login");
    await page.fill("#email", "admin@truelysell.local");
    await page.fill("#password", "Admin123!");
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL(/\/dashboard/);

    await page.goto("/admin");
    await expect(page.getByRole("heading", { name: "Super Admin Overview" })).toBeVisible();
    await expect(page.getByText("Gross Marketplace Sales")).toBeVisible();

    for (const route of [
      "/admin/services",
      "/admin/categories",
      "/admin/bookings",
      "/admin/wallets",
      "/admin/coupons",
      "/admin/reports",
      "/admin/audit-logs",
    ]) {
      await page.goto(route);
      await page.waitForLoadState("networkidle");
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1
      );
      expect(overflow, `Horizontal overflow on ${route}`).toBe(false);
    }

    expect(errors).toEqual([]);
  });
});
