import { expect, test } from "@playwright/test";

/**
 * The signed-out surface (task 7.1).
 */

/** Every page behind sign-in that takes no id. */
const PROTECTED = [
  "/dashboard",
  "/onboarding",
  "/jobs",
  "/applications",
  "/resume",
  "/ai-cover-letter",
  "/ai-cover-letter/new",
  "/interview",
  "/interview/mock",
  "/interview/live",
  "/learn",
  "/settings/profile",
  "/settings/account",
  "/settings/models",
  "/admin",
];

test("landing page renders and exposes security headers", async ({ page }) => {
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);

  // Asserts the next.config.ts headers() block, which is easy to break silently.
  const headers = response!.headers();
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");

  await expect(page).toHaveTitle(/JobGenie/i);
});

test("the health endpoint answers for a container healthcheck", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.status()).toBe(200);
  expect(response.headers()["cache-control"]).toBe("no-store");

  const body = await response.json();
  expect(body.database.ok).toBe(true);
  expect(["ok", "degraded"]).toContain(body.status);
});

test.describe("an anonymous visitor", () => {
  for (const path of PROTECTED) {
    test(`is sent from ${path} to sign-in, with the way back`, async ({ page }) => {
      await page.goto(path);
      await expect(page).toHaveURL((url) => url.pathname === "/sign-in");
      expect(new URL(page.url()).searchParams.get("callbackUrl")).toBe(path);
    });
  }
});

/**
 * The proxy only checks that a session cookie is present, which anyone can
 * forge; the page's own requireUser() is the boundary. A forged cookie gets
 * past the proxy, so this is what proves every page checks for itself, and
 * that it redirects rather than rendering or throwing into the error screen.
 */
test.describe("a visitor with a forged session cookie", () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await context.addCookies([
      { name: "better-auth.session_token", value: "forged.signature", url: baseURL! },
    ]);
  });

  for (const path of PROTECTED) {
    test(`is sent from ${path} to sign-in`, async ({ page }) => {
      await page.goto(path);
      await expect(page).toHaveURL((url) => url.pathname === "/sign-in");
    });
  }
});
