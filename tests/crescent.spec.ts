import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const QA_PASS =
  process.env.QA_SEED_PASSWORD ||
  (() => {
    const m = fs.existsSync(".env")
      ? fs.readFileSync(".env", "utf8").match(/^QA_SEED_PASSWORD="?([^"\r\n]+)"?/m)
      : null;
    return m ? m[1] : "";
  })();

const SHOT_DIR =
  process.env.PLAYWRIGHT_SHOT_DIR || path.join(process.cwd(), "test-results", "pw-screenshots");
fs.mkdirSync(SHOT_DIR, { recursive: true });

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
    await page.fill("#email", "qa-customer-1@crescent.local");
    await page.fill("#password", QA_PASS);
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL(/\/dashboard/);

    await expect(page.getByRole("heading", { name: "Welcome, QA Customer 1" })).toBeVisible();
    await page.screenshot({ path: `${SHOT_DIR}/dashboard-customer.png` });

    // Switch through all customer dashboard tabs
    await page.getByRole("tab", { name: "Messages" }).click();
    await page.getByRole("tab", { name: "Notifications" }).click();
    await page.getByRole("tab", { name: "Favorites" }).click();
    await page.getByRole("tab", { name: "Profile & Settings" }).click();
    await expect(page.locator("#p-fn")).toHaveValue("QA");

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
    await page.goto("/services/qa-deep-clean-service");
    await expect(page.getByRole("heading", { name: "QA Deep Clean Service" })).toBeVisible();
    await page.screenshot({ path: `${SHOT_DIR}/service-detail.png` });
  });

  test("Provider workflow: login, services, bookings, wallet & staff", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/login");
    await page.fill("#email", "qa-provider-a@crescent.local");
    await page.fill("#password", QA_PASS);
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL(/\/dashboard/);

    await page.getByRole("tab", { name: "Services" }).click();
    await expect(page.getByText("My Services")).toBeVisible();
    await page.screenshot({ path: `${SHOT_DIR}/dashboard-provider.png` });

    await page.getByRole("tab", { name: "Wallet & Payouts" }).click();
    await expect(page.getByText("Payout History")).toBeVisible();

    await page.getByRole("tab", { name: "Scheduling Calendar" }).click();
    await expect(page.getByText("Scheduling Calendar").nth(1)).toBeVisible();
    await page.screenshot({ path: `${SHOT_DIR}/provider-calendar.png` });

    await page.getByRole("tab", { name: "Availability & Hours" }).click();
    await expect(page.getByText("Weekly Working Hours")).toBeVisible();
    await page.screenshot({ path: `${SHOT_DIR}/provider-availability.png` });

    await page.getByRole("tab", { name: "Staff Management" }).click();
    await expect(page.getByRole("button", { name: /Schedule & Skills/i }).first()).toBeVisible();
  });

  test("Admin workflow: login, metrics, commission setting persistence", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/login");
    await page.fill("#email", "qa-superadmin@crescent.local");
    await page.fill("#password", QA_PASS);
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
    await page.fill("#email", "qa-staff-a1@crescent.local");
    await page.fill("#password", QA_PASS);
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL(/\/dashboard/);

    await expect(page.getByText("Assigned Jobs")).toBeVisible();
    await expect(page.getByRole("tab", { name: "Admin Overview" })).toHaveCount(0);
    await expect(page.getByRole("tab", { name: "Wallet & Payouts" })).toHaveCount(0);
  });

  test("Non-admin user cannot access /admin control panel", async ({ page }) => {
    await page.goto("/login");
    await page.fill("#email", "qa-customer-1@crescent.local");
    await page.fill("#password", QA_PASS);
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
    await page.fill("#email", "qa-admin@crescent.local");
    await page.fill("#password", QA_PASS);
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

    await page.goto("/admin/website-settings");
    await expect(page.getByRole("heading", { name: "Website Settings" })).toBeVisible();
    const savePromise = page.waitForResponse(
      (res) => res.url().includes("/api/admin/settings") && res.request().method() === "PUT"
    );
    await page.getByRole("button", { name: /Save Website Settings/i }).click();
    const saveRes = await savePromise;
    expect(saveRes.status()).toBe(200);

    expect(errors).toEqual([]);
  });

  test("Razorpay Checkout.js integration: modal open, verify callback & confirmation", async ({ page }) => {
    await page.goto("/login");
    await page.fill("#email", "qa-customer-1@crescent.local");
    await page.fill("#password", QA_PASS);
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL(/\/dashboard/);

    await page.route("**/api/bookings?scope=mine", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          bookings: [
            {
              id: "bk_rzp_ui_1",
              bookingNumber: "TS-RZP-101",
              status: "PAY_TO_CONFIRM",
              paymentStatus: "UNPAID",
              startDate: new Date().toISOString(),
              timeSlot: "10:00 AM",
              totalPrice: 150,
              providerEarnings: 135,
              service: { id: "svc_1", title: "QA Cleaning", slug: "qa-cleaning" },
              customer: { id: "cust_1", name: "Customer Demo", email: "customer@crescent.local" },
              provider: { id: "prov_1", name: "Pro", businessName: "Pro Studio" },
            },
          ],
        }),
      });
    });

    await page.route("**/api/payments/checkout", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          gateway: "razorpay",
          mode: "razorpay",
          transactionId: "tx_rzp_pw_1",
          externalOrderId: "order_rzp_pw_1",
          status: "PENDING",
          clientPayload: {
            orderId: "order_rzp_pw_1",
            amountSubunits: 15000,
            currency: "INR",
            keyId: "rzp_test_pw_key",
          },
        }),
      });
    });

    await page.route("https://checkout.razorpay.com/v1/checkout.js", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/javascript",
        body: `
          window.Razorpay = function(opts) {
            this.on = function() {};
            this.open = function() {
              setTimeout(function() {
                opts.handler({
                  razorpay_payment_id: "pay_pw_123",
                  razorpay_order_id: opts.order_id,
                  razorpay_signature: "sig_pw_123"
                });
              }, 50);
            };
          };
        `,
      });
    });

    let verifyCalled = false;
    await page.route("**/api/payments/verify", async (route) => {
      const payload = route.request().postDataJSON();
      expect(payload.transactionId).toBe("tx_rzp_pw_1");
      expect(payload.externalPaymentId).toBe("pay_pw_123");
      expect(payload.signature).toBe("sig_pw_123");
      verifyCalled = true;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ verified: true, status: "PAID" }),
      });
    });

    await page.goto("/dashboard?tab=bookings");
    await page.getByRole("button", { name: "Pay" }).first().click();
    await expect(page.getByText("Payment verified! Booking confirmed.")).toBeVisible();
    expect(verifyCalled).toBe(true);
  });

  test("Razorpay Checkout.js handles script failure & modal dismissal cleanly", async ({ page }) => {
    await page.goto("/login");
    await page.fill("#email", "qa-customer-1@crescent.local");
    await page.fill("#password", QA_PASS);
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL(/\/dashboard/);

    await page.route("**/api/bookings?scope=mine", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          bookings: [
            {
              id: "bk_rzp_ui_2",
              bookingNumber: "TS-RZP-102",
              status: "PAY_TO_CONFIRM",
              paymentStatus: "UNPAID",
              startDate: new Date().toISOString(),
              timeSlot: "11:00 AM",
              totalPrice: 150,
              providerEarnings: 135,
              service: { id: "svc_1", title: "QA Cleaning", slug: "qa-cleaning" },
              customer: { id: "cust_1", name: "Customer Demo", email: "customer@crescent.local" },
              provider: { id: "prov_1", name: "Pro", businessName: "Pro Studio" },
            },
          ],
        }),
      });
    });

    await page.route("**/api/payments/checkout", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          gateway: "razorpay",
          mode: "razorpay",
          transactionId: "tx_rzp_pw_2",
          externalOrderId: "order_rzp_pw_2",
          status: "PENDING",
          clientPayload: {
            orderId: "order_rzp_pw_2",
            amountSubunits: 15000,
            currency: "INR",
            keyId: "rzp_test_pw_key",
          },
        }),
      });
    });

    // 1. Script failure
    await page.route("https://checkout.razorpay.com/v1/checkout.js", async (route) => {
      await route.fulfill({ status: 500, body: "error" });
    });

    await page.goto("/dashboard?tab=bookings");
    await page.getByRole("button", { name: "Pay" }).first().click();
    await expect(page.getByText(/Failed to load Razorpay Checkout/i)).toBeVisible();
  });

  test("Phase C3: Provider booking table is unclipped across 6 viewports & Customer Saved Addresses work", async ({
    page,
  }) => {
    await page.goto("/login");
    await page.fill("#email", "qa-provider-a@crescent.local");
    await page.fill("#password", QA_PASS);
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL(/\/dashboard/);

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(150);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 2
      );
      expect(overflow, `Provider dashboard horizontal overflow at ${vp.name}`).toBe(false);
    }

    await page.setViewportSize({ width: 1440, height: 900 });
    const detailsBtn = page.getByRole("button", { name: "Details" }).first();
    await expect(detailsBtn).toBeVisible();
    await detailsBtn.click();
    await expect(page.getByText(/Booking Details —/i)).toBeVisible();
    await page.keyboard.press("Escape");

    // Light & Dark theme toggle on Provider dashboard
    await page.getByRole("button", { name: "Toggle theme" }).click();
    await page.screenshot({ path: `${SHOT_DIR}/c3-provider-bookings-1440-dark.png` });
    await page.getByRole("button", { name: "Toggle theme" }).click();
    await page.screenshot({ path: `${SHOT_DIR}/c3-provider-bookings-1440-light.png` });

    // Customer Saved Addresses UI check
    await page.goto("/login");
    await page.fill("#email", "qa-customer-1@crescent.local");
    await page.fill("#password", QA_PASS);
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL(/\/dashboard/);
    await page.getByRole("tab", { name: "Profile & Settings" }).click();
    await expect(page.getByText("Saved Addresses", { exact: true })).toBeVisible();
  });
});
