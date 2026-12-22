import { describe, expect, it } from "vitest";

import { buildCsp, createNonce } from "@/lib/csp";

/**
 * The Content-Security-Policy (task 2.3). Whether the app actually runs under
 * it is the e2e suite's job (it fails any page that logs a violation); this
 * pins the policy's shape, where a stray source quietly undoes the point.
 */

function directive(csp: string, name: string): string[] {
  const found = csp
    .split(";")
    .map((part) => part.trim().split(/\s+/))
    .find(([head]) => head === name);
  if (!found) throw new Error(`no ${name} directive`);
  return found.slice(1);
}

describe("buildCsp", () => {
  it("allows scripts only by nonce, transitively", () => {
    const scripts = directive(buildCsp("abc123=="), "script-src");
    expect(scripts).toContain("'nonce-abc123=='");
    expect(scripts).toContain("'strict-dynamic'");
    expect(scripts).not.toContain("'unsafe-inline'");
    expect(scripts).not.toContain("'unsafe-eval'");
  });

  it("adds 'unsafe-eval' in development only", () => {
    expect(directive(buildCsp("n", { dev: true }), "script-src")).toContain("'unsafe-eval'");
    expect(directive(buildCsp("n", { dev: false }), "script-src")).not.toContain("'unsafe-eval'");
  });

  it("puts the nonce where Next.js looks for it", () => {
    // Next reads the first 'nonce-…' source of script-src (falling back to
    // default-src) and ignores malformed ones; this is its pattern.
    const nonce = createNonce();
    const source = directive(buildCsp(nonce), "script-src").find((s) => s.startsWith("'nonce-"));
    expect(source).toMatch(/^'nonce-([A-Za-z0-9+/_-]+={0,2})'$/);
  });

  it("forbids plugins, framing, and rebasing relative URLs", () => {
    const csp = buildCsp("n");
    expect(directive(csp, "object-src")).toEqual(["'none'"]);
    expect(directive(csp, "frame-ancestors")).toEqual(["'none'"]);
    expect(directive(csp, "base-uri")).toEqual(["'self'"]);
  });

  it("allows no wildcard origin for scripts or connections", () => {
    const csp = buildCsp("n");
    for (const name of ["default-src", "script-src", "connect-src"]) {
      for (const source of directive(csp, name)) {
        expect(source).not.toMatch(/^\*$|^https?:$|^https?:\/\/\*/);
      }
    }
  });
});

describe("createNonce", () => {
  it("is 128 bits and different every time", () => {
    const nonces = new Set(Array.from({ length: 100 }, createNonce));
    expect(nonces.size).toBe(100);
    for (const nonce of nonces) expect(Buffer.from(nonce, "base64")).toHaveLength(16);
  });
});
