import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The admin gate (task 7.2). The session lookup and the user row are mocked;
 * what is under test is the decision: no session redirects to sign-in, a
 * non-admin gets a 404, and only `role: "admin"` gets through.
 */

class NotFound extends Error {}
class Redirect extends Error {}

const getSession = vi.fn<() => Promise<unknown>>();
const findUnique = vi.fn<() => Promise<unknown>>();

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new NotFound();
  },
  redirect: (to: string) => {
    throw new Redirect(to);
  },
}));
vi.mock("@/lib/auth", () => ({ auth: { api: { getSession } } }));
vi.mock("@/lib/prisma", () => ({ client: { user: { findUnique } } }));

// react's cache() is a no-op outside a server request, so each call re-reads.
const { requireAdmin } = await import("@/server/auth/require-user");

function signedInAs(role: "user" | "admin" | null) {
  getSession.mockResolvedValue({ user: { id: "u1" } });
  findUnique.mockResolvedValue({ id: "u1", role, profile: null });
}

beforeEach(() => {
  getSession.mockReset();
  findUnique.mockReset();
});

describe("requireAdmin", () => {
  it("sends a signed-out visitor to sign-in, with the way back", async () => {
    getSession.mockResolvedValue(null);
    await expect(requireAdmin("/admin")).rejects.toThrow("/sign-in?callbackUrl=%2Fadmin");
  });

  it("gives a signed-in non-admin a 404", async () => {
    signedInAs("user");
    await expect(requireAdmin("/admin")).rejects.toBeInstanceOf(NotFound);
  });

  it("treats a null role as a non-admin", async () => {
    signedInAs(null);
    await expect(requireAdmin("/admin")).rejects.toBeInstanceOf(NotFound);
  });

  it("lets an admin through", async () => {
    signedInAs("admin");
    await expect(requireAdmin("/admin")).resolves.toMatchObject({ id: "u1", role: "admin" });
  });
});
