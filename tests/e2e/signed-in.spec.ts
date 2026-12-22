import { expect, test } from "./support/fixtures";

/**
 * Signed-in flows (task 7.1): onboarding gates, the admin gate, and the daily
 * allowance refusing a request in the browser.
 */

test.describe("onboarding", () => {
  test("a new user is sent from an onboarded-only page to onboarding", async ({ page, signIn }) => {
    await signIn();
    await page.goto("/jobs");
    await expect(page).toHaveURL((url) => url.pathname === "/onboarding");
  });

  test("an onboarded user gets the page, and is sent on from onboarding", async ({
    page,
    signIn,
  }) => {
    await signIn({ onboarded: true });

    await page.goto("/jobs");
    await expect(page.getByRole("heading", { level: 1, name: "Jobs" })).toBeVisible();

    // Checked at the redirect rather than by following it: the dashboard
    // generates industry insights on a first visit, which is a provider call.
    const response = await page.request.get("/onboarding", { maxRedirects: 0 });
    expect(response.status()).toBe(307);
    expect(new URL(response.headers().location, page.url()).pathname).toBe("/dashboard");
  });
});

test.describe("the admin page", () => {
  test("is a 404 to a signed-in user who is not an admin", async ({ page, signIn }) => {
    await signIn({ onboarded: true });
    const response = await page.goto("/admin");
    expect(response?.status()).toBe(404);
  });

  test("shows an admin the feeds and the health summary", async ({ page, signIn }) => {
    await signIn({ role: "admin", onboarded: true });
    const response = await page.goto("/admin");
    expect(response?.status()).toBe(200);

    await expect(page.getByRole("heading", { level: 1, name: "Admin" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Job feeds" })).toBeVisible();
    await expect(page.getByText("Database", { exact: true })).toBeVisible();
  });

  test("is linked from the account menu for an admin only", async ({ page, signIn }) => {
    await signIn({ role: "admin", onboarded: true });
    await page.goto("/jobs");
    await page.getByRole("button", { name: "Account menu" }).click();
    await expect(page.getByRole("menuitem", { name: "Admin" })).toBeVisible();
  });

  test("is not in the account menu for anyone else", async ({ page, signIn }) => {
    await signIn({ onboarded: true });
    await page.goto("/jobs");
    await page.getByRole("button", { name: "Account menu" }).click();
    await expect(page.getByRole("menuitem", { name: "Account settings" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Admin" })).toHaveCount(0);
  });
});

test.describe("the daily allowance", () => {
  /** Large enough that the per-feature share never trips first. */
  const LIMIT = 1_000_000;

  test("is shown spent in the header", async ({ page, signIn }) => {
    await signIn({ onboarded: true, spentAllowance: LIMIT });
    await page.goto("/jobs");
    await expect(
      page.getByRole("link", { name: /AI usage: 100% of today's allowance/ }),
    ).toBeVisible();
  });

  test("refuses a generation with the reason and a way out, and charges nothing", async ({
    page,
    signIn,
    db,
  }) => {
    const user = await signIn({ onboarded: true, spentAllowance: LIMIT });
    await page.goto("/interview/mock");
    await page.getByRole("button", { name: "Start Quiz" }).click();

    // The quota's own message, not a generic failure, and the toast's route to
    // the fix. Digits are matched loosely: the server formats with its locale.
    await expect(page.getByText(/You have used .+ tokens today/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Add a key" })).toBeVisible();

    // Refused before reserving: nothing was charged and no call was metered.
    const usage = await db.query(`SELECT "tokensUsed" FROM daily_usage WHERE "userId" = $1`, [
      user.id,
    ]);
    expect(usage.rows[0].tokensUsed).toBe(LIMIT);
    const ledger = await db.query(
      `SELECT count(*)::int AS n FROM usage_ledger WHERE "userId" = $1`,
      [user.id],
    );
    expect(ledger.rows[0].n).toBe(0);
  });
});

test.describe("the dashboard on a first visit", () => {
  // A first visit generates the industry insight. These are the two ways that
  // fails with nothing older to fall back on; both used to crash the page.
  //
  // `visible: true` because the page streams through the layout's Suspense:
  // for a moment the resolved content also sits in a hidden node before React
  // swaps it in, and strict mode counts that copy.

  test("explains a spent allowance instead of crashing", async ({ page, signIn }) => {
    await signIn({ onboarded: true, spentAllowance: 1_000_000 });
    const response = await page.goto("/dashboard");

    expect(response?.status()).toBe(200);
    await expect(
      page.getByText("Industry insights are not available yet").filter({ visible: true }),
    ).toBeVisible();
    await expect(
      page.getByText(/You have used .+ tokens today/).filter({ visible: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Add your own API key" }).filter({ visible: true }),
    ).toBeVisible();
  });

  test("explains an unreachable provider instead of crashing", async ({ page, signIn }) => {
    // With allowance left the request reaches the provider, which this suite's
    // server cannot reach (see playwright.config.ts).
    await signIn({ onboarded: true });
    const response = await page.goto("/dashboard");

    expect(response?.status()).toBe(200);
    await expect(
      page.getByText("Industry insights are not available yet").filter({ visible: true }),
    ).toBeVisible();
    await expect(page.getByText(/unavailable right now/).filter({ visible: true })).toBeVisible();
  });
});

test("a first visit to /resume opens a new resume", async ({ page, signIn, db }) => {
  // This created the resume through the createResume action, which calls
  // revalidatePath during render; Next 16 refuses that, so the page was a 500
  // for every user who had not made a resume yet.
  const user = await signIn({ onboarded: true });
  const response = await page.goto("/resume");

  expect(response?.status()).toBe(200);
  await expect(page).toHaveURL(/\/resume\/[^/]+$/);
  const rows = await db.query(`SELECT title FROM resume WHERE "userId" = $1`, [user.id]);
  expect(rows.rows).toEqual([{ title: "My resume" }]);
});

/**
 * Every page without an id, for an onboarded user, under the CSP (task 2.3).
 * The automatic violation watcher in the fixtures is what this is for: each
 * page pulls in different client libraries (recharts, dnd-kit, the editors,
 * the audio player), and any of them could need something the policy forbids.
 * Pages that would call a provider on render get the offline server's fast
 * failure, which they already handle.
 */
test.describe("every page, within the Content-Security-Policy", () => {
  const PAGES = [
    "/",
    "/dashboard",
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
  ];

  for (const path of PAGES) {
    test(`${path} renders with no violation`, async ({ page, signIn }) => {
      await signIn({ onboarded: true });
      const response = await page.goto(path);
      expect(response?.status()).toBe(200);
      await expect(page.locator("h1").first()).toBeVisible();
      // Long enough for hydration and lazily loaded chunks to run.
      await page.waitForLoadState("networkidle");
    });
  }
});
