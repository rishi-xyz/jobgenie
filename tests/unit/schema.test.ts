import { describe, expect, it } from "vitest";

import { entrySchema, onboardingSchema } from "@/lib/schema";

/**
 * These assert the two validation bugs fixed during the zod 4 migration, so a
 * regression fails the suite rather than resurfacing in the UI.
 */
describe("onboardingSchema", () => {
  it("rejects an empty subIndustry", () => {
    // The form calls setValue("subIndustry", "") whenever the industry
    // changes. A bare z.string() accepted that and produced a trailing-dash
    // industry key such as "tech-", which then became the IndustryInsight FK.
    const result = onboardingSchema.safeParse({
      industry: "tech",
      subIndustry: "",
      experience: "3",
      skills: "go, rust",
    });
    expect(result.success).toBe(false);
  });

  it("transforms experience to a number and skills to a trimmed array", () => {
    const result = onboardingSchema.parse({
      industry: "tech",
      subIndustry: "software-development",
      experience: "5",
      skills: " go ,  rust ,,  ",
    });
    expect(result.experience).toBe(5);
    expect(result.skills).toEqual(["go", "rust"]);
  });

  it("rejects experience outside 0-50", () => {
    for (const experience of ["-1", "51"]) {
      expect(
        onboardingSchema.safeParse({
          industry: "tech",
          subIndustry: "software-development",
          experience,
          skills: "go",
        }).success,
      ).toBe(false);
    }
  });
});

describe("entrySchema", () => {
  const base = {
    title: "Engineer",
    organization: "Acme",
    startDate: "2020-01",
    description: "Did things",
  };

  it("requires an endDate unless the entry is current", () => {
    expect(entrySchema.safeParse({ ...base, current: false }).success).toBe(false);
    expect(entrySchema.safeParse({ ...base, current: true }).success).toBe(true);
    expect(entrySchema.safeParse({ ...base, endDate: "2022-01" }).success).toBe(true);
  });

  it("defaults current to false on output", () => {
    const parsed = entrySchema.parse({ ...base, endDate: "2022-01" });
    expect(parsed.current).toBe(false);
  });
});
