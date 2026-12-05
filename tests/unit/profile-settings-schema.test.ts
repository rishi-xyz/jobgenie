import { describe, expect, it } from "vitest";

import { profileSettingsSchema } from "@/lib/schema";

const valid = {
  industry: "tech",
  subIndustry: "Software Development",
  experience: "6",
};

describe("profileSettingsSchema", () => {
  it("coerces blank optional text to undefined rather than empty strings", () => {
    // The columns are nullable. Writing "" would make "cleared" and "never
    // set" two different states that render identically.
    const result = profileSettingsSchema.parse({
      ...valid,
      headline: "",
      bio: "   ",
      location: "",
    });
    expect(result.headline).toBeUndefined();
    expect(result.bio).toBeUndefined();
    expect(result.location).toBeUndefined();
  });

  it("splits, trims and dedupes comma lists", () => {
    const result = profileSettingsSchema.parse({
      ...valid,
      skills: " TypeScript , Postgres ,, TypeScript ",
      targetRoles: "",
    });
    expect(result.skills).toEqual(["TypeScript", "Postgres"]);
    expect(result.targetRoles).toEqual([]);
  });

  it("accepts a grouped salary and rejects a non-numeric one", () => {
    expect(
      profileSettingsSchema.parse({ ...valid, salaryExpectation: "2,500,000" }).salaryExpectation,
    ).toBe(2_500_000);

    expect(profileSettingsSchema.safeParse({ ...valid, salaryExpectation: "a lot" }).success).toBe(
      false,
    );
  });

  it("upper-cases a currency code and rejects a malformed one", () => {
    expect(profileSettingsSchema.parse({ ...valid, salaryCurrency: "inr" }).salaryCurrency).toBe(
      "INR",
    );
    expect(profileSettingsSchema.safeParse({ ...valid, salaryCurrency: "rupees" }).success).toBe(
      false,
    );
  });

  it("treats a cleared enum select as not-specified", () => {
    const result = profileSettingsSchema.parse({ ...valid, seniority: "", workMode: "" });
    expect(result.seniority).toBe("");
    expect(result.workMode).toBe("");
  });

  it("rejects an enum value outside the schema", () => {
    expect(profileSettingsSchema.safeParse({ ...valid, seniority: "OVERLORD" }).success).toBe(
      false,
    );
  });

  it("still requires industry, specialization and experience", () => {
    expect(profileSettingsSchema.safeParse({ ...valid, subIndustry: "" }).success).toBe(false);
    expect(profileSettingsSchema.safeParse({ ...valid, industry: "" }).success).toBe(false);
    expect(profileSettingsSchema.safeParse({ ...valid, experience: "" }).success).toBe(false);
    expect(profileSettingsSchema.safeParse({ ...valid, experience: "51" }).success).toBe(false);
    expect(profileSettingsSchema.safeParse({ ...valid, experience: "-1" }).success).toBe(false);
  });
});
