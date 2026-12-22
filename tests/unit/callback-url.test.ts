import { describe, expect, it } from "vitest";

import { DEFAULT_CALLBACK_PATH, safeCallbackPath } from "@/lib/callback-url";

describe("safeCallbackPath", () => {
  it("keeps a path on this site, query included", () => {
    expect(safeCallbackPath("/jobs/abc?tab=match")).toBe("/jobs/abc?tab=match");
    expect(safeCallbackPath("/settings")).toBe("/settings");
  });

  it("falls back to the dashboard when there is nothing", () => {
    expect(safeCallbackPath(null)).toBe(DEFAULT_CALLBACK_PATH);
    expect(safeCallbackPath(undefined)).toBe(DEFAULT_CALLBACK_PATH);
    expect(safeCallbackPath("")).toBe(DEFAULT_CALLBACK_PATH);
  });

  it.each([
    ["an absolute URL", "https://evil.example/phish"],
    ["another app's absolute callback on this host", "http://localhost:3000/chat"],
    ["a protocol-relative URL", "//evil.example"],
    ["a backslash that browsers read as a slash", "/\\evil.example"],
    ["a tab that URL parsers strip", "/\t/evil.example"],
    ["a newline", "/\n/evil.example"],
    ["a javascript: URL", "javascript:alert(1)"],
    ["a bare word", "dashboard"],
  ])("refuses %s", (_label, raw) => {
    expect(safeCallbackPath(raw)).toBe(DEFAULT_CALLBACK_PATH);
  });

  it("does not send a signed-in user back to the sign-in page", () => {
    expect(safeCallbackPath("/sign-in")).toBe(DEFAULT_CALLBACK_PATH);
    expect(safeCallbackPath("/sign-in?callbackUrl=%2Fjobs")).toBe(DEFAULT_CALLBACK_PATH);
  });
});
