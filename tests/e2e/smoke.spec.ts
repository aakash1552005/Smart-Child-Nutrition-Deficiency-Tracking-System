import { test, expect } from "@playwright/test";

test.describe("CNIT Portal Smoke & Security Suite", () => {
  test("redirects root / to /auth and enforces SSR middleware on /dashboard", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/auth$/);

    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/auth/);

    await page.goto("/dashboard/admin");
    await expect(page).toHaveURL(/\/auth/);
  });

  test("auth UI supports Sign In, Create Account, Forgot Password & accessibility", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    await page.goto("/auth");
    await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();

    await page.getByLabel("Email Address").fill("officer@wcd.karnataka.gov.in");
    await page.getByLabel("Password", { exact: true }).fill("TestPass123!");

    await page.getByRole("button", { name: "Show password" }).click();
    await expect(page.getByLabel("Password", { exact: true })).toHaveAttribute("type", "text");

    await page.getByRole("button", { name: "Forgot password?" }).click();
    await expect(page.getByRole("heading", { name: "Reset your password" })).toBeVisible();

    await page.getByRole("button", { name: "Back to Sign In" }).click();
    await page.getByRole("button", { name: "Create Account" }).click();
    await expect(page.getByLabel("Full Name")).toBeVisible();

    // Every input on the active view has an explicit id/aria-label
    const unlabeledCount = await page.evaluate(() => {
      const els = Array.from(document.querySelectorAll("input, select"));
      return els.filter((el) => {
        const htmlEl = el as HTMLElement;
        return !htmlEl.id && !htmlEl.getAttribute("aria-label");
      }).length;
    });
    expect(unlabeledCount).toBe(0);
    expect(consoleErrors).toEqual([]);
  });

  test("serves PWA manifest, icon.svg, and service worker cleanly", async ({ request }) => {
    const manifestRes = await request.get("/manifest.webmanifest");
    expect(manifestRes.status()).toBe(200);
    const manifestJson = await manifestRes.json();
    expect(manifestJson.short_name).toBe("CNIT Portal");
    expect(manifestJson.start_url).toBe("/dashboard");

    const iconRes = await request.get("/icon.svg");
    expect(iconRes.status()).toBe(200);

    const swRes = await request.get("/sw.js");
    expect(swRes.status()).toBe(200);
  });
});
