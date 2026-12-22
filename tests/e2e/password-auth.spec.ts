import { E2E_BASE_URL } from "./support/env";
import { expect, test } from "./support/fixtures";

/**
 * Email and password, end to end through Better Auth: the real sign-up and
 * sign-in endpoints, the real hash, the real cookie. The OAuth buttons cannot
 * be exercised offline; everything else about signing in can.
 *
 * Three auth requests in all, because Better Auth allows 3 sign-in/sign-up
 * attempts per 10 seconds from one address.
 */
test("a visitor can create an account with a password, and sign back in with it", async ({
  page,
  context,
  db,
}) => {
  const email = `e2e-password-${Date.now()}@example.test`;
  const password = "correct horse battery staple";
  const field = (name: string) => page.getByLabel(name, { exact: true });
  const formError = page.locator("p[role=alert].text-destructive");

  try {
    await page.goto("/sign-in?callbackUrl=%2Fsettings");
    await page.getByRole("button", { name: "Create one" }).click();
    await field("Name").fill("Password Person");
    await field("Email").fill(email);
    await field("Password").fill(password);
    await page.getByRole("button", { name: "Create account" }).click();

    // Signed in by sign-up, and sent where the visitor was headed.
    await page.waitForURL("**/settings");

    const [account] = (
      await db.query<{ providerId: string; password: string | null; role: string }>(
        `SELECT a."providerId", a.password, u.role
           FROM account a JOIN "user" u ON u.id = a."userId"
          WHERE u.email = $1`,
        [email],
      )
    ).rows;
    expect(account.providerId).toBe("credential");
    expect(account.password).not.toContain(password);
    expect(account.role).toBe("user");

    await context.clearCookies();

    await page.goto("/sign-in?callbackUrl=%2F%2Fevil.example");
    await field("Email").fill(email);
    await field("Password").fill("not the password at all");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(formError).toContainText("do not match");

    // Upper case: addresses are matched without regard to case. And the
    // protocol-relative callback is ignored in favour of the dashboard.
    await field("Password").fill(password);
    await field("Email").fill(email.toUpperCase());
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL((url) => !url.pathname.startsWith("/sign-in"));
    expect(new URL(page.url()).origin).toBe(new URL(E2E_BASE_URL).origin);
  } finally {
    await db.query(`DELETE FROM "user" WHERE email = $1`, [email]);
  }
});

test("/login is an alias for the sign-in page, query string kept", async ({ request }) => {
  const response = await request.get("/login?callbackUrl=%2Fjobs", { maxRedirects: 0 });
  expect(response.status()).toBe(307);
  expect(response.headers().location).toBe("/sign-in?callbackUrl=%2Fjobs");
});

test("an OAuth error sent back to the sign-in page is explained", async ({ page }) => {
  await page.goto("/sign-in?error=account_not_linked");
  await expect(page.locator("p[role=alert].text-destructive")).toContainText(
    "already has a password account",
  );
});
