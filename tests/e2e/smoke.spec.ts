import { expect, test } from "./support/fixtures";

/**
 * The signed-out surface (task 7.1), and the Content-Security-Policy (task 2.3).
 */

/** Every page behind sign-in that takes no id. */
const PROTECTED = [
  "/dashboard",
  "/onboarding",
  "/jobs",
  "/applications",
  "/resume",
  "/interview",
  "/interview/mock",
  "/interview/live",
  "/interview/resume",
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

test("the landing page offers a visitor an account, and re-scores its jobs", async ({ page }) => {
  await page.goto("/");
  const banner = page.getByRole("banner");
  await expect(banner.getByRole("link", { name: "Log in" })).toHaveAttribute("href", "/sign-in");
  await expect(banner.getByRole("link", { name: "Get started" })).toBeVisible();
  await expect(banner.getByRole("link", { name: "Dashboard" })).toHaveCount(0);

  // Choosing a person re-sorts the list, and stops it moving on by itself.
  await page.getByRole("button", { name: "Data analyst" }).click();
  await expect(page.getByText("Data Analyst comes first.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Play" })).toBeVisible();
  await page.getByRole("button", { name: /Rub the lamp/ }).click();
  await expect(page.getByText("Senior Backend Engineer comes first.")).toBeVisible();
});

test.describe("the Content-Security-Policy", () => {
  test("is sent with a fresh nonce on every page load", async ({ request }) => {
    const nonceOf = async () => {
      const csp = (await request.get("/sign-in")).headers()["content-security-policy"];
      expect(csp).toContain("'strict-dynamic'");
      return csp.match(/'nonce-([^']+)'/)?.[1];
    };
    const [first, second] = [await nonceOf(), await nonceOf()];
    expect(first).toBeTruthy();
    expect(first).not.toBe(second);
  });

  test("is stamped on every script the page ships", async ({ page }) => {
    const response = await page.goto("/");
    const nonce = response!.headers()["content-security-policy"].match(/'nonce-([^']+)'/)![1];

    // The browser hides a nonce from getAttribute once it has applied it, so
    // read the `.nonce` property instead.
    const scripts = await page
      .locator("script")
      .evaluateAll((nodes) => nodes.map((node) => (node as HTMLScriptElement).nonce));
    expect(scripts.length).toBeGreaterThan(0);
    for (const value of scripts) expect(value).toBe(nonce);
  });

  /**
   * The XSS this policy exists for is injected markup: a stored or reflected
   * string rendered as HTML, carrying an inline handler. (A script that is
   * already running can still add scripts; 'strict-dynamic' allows that by
   * design, so it is not what is tested.) Without the policy this handler runs.
   */
  test("blocks an inline event handler in injected markup", async ({
    page,
    browser,
    baseURL,
    cspViolations,
  }) => {
    const inject = () =>
      document.body.insertAdjacentHTML(
        "beforeend",
        `<img src="/does-not-exist.png" onerror="window.__injected = true">`,
      );
    const injected = (target: typeof page) =>
      target.evaluate(() => (window as { __injected?: boolean }).__injected === true);

    // Control: the same page with the policy bypassed runs the handler, so the
    // assertion below is not passing for some other reason.
    const unprotected = await browser.newContext({ baseURL, bypassCSP: true });
    const control = await unprotected.newPage();
    await control.goto("/");
    await control.evaluate(inject);
    await expect.poll(() => injected(control)).toBe(true);
    await unprotected.close();

    await page.goto("/");
    await page.evaluate(inject);
    await expect.poll(() => cspViolations.length).toBeGreaterThan(0);
    expect(await injected(page)).toBe(false);
    expect(cspViolations.join("\n")).toMatch(/script-src/);
    cspViolations.length = 0;
  });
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
