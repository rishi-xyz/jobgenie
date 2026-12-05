import { describe, expect, it } from "vitest";

import { industries } from "@/data/industries";
import { buildIndustrySlug, slugifySegment } from "@/lib/industry-slug";

/**
 * There were three copies of this slug logic and only the one in prisma/seed.ts
 * handled punctuation. Onboarding and the dashboard used
 * `.replace(/ /g, "-")`, which leaves `/`, `&` and parentheses in place.
 *
 * The consequence was not cosmetic: the slug is the IndustryInsight primary
 * key, so for any sub-industry containing punctuation the profile's FK never
 * matched the seeded row. The user saw no industry insights, and the dashboard
 * generated a brand-new insight under the mismatched slug on every visit.
 */
describe("slugifySegment", () => {
  it("collapses punctuation runs to a single dash", () => {
    expect(slugifySegment("Artificial Intelligence/Machine Learning")).toBe(
      "artificial-intelligence-machine-learning",
    );
    expect(slugifySegment("Internet & Web Services")).toBe("internet-web-services");
    expect(slugifySegment("IoT (Internet of Things)")).toBe("iot-internet-of-things");
  });

  it("does not leave leading or trailing dashes", () => {
    expect(slugifySegment("  &Robotics!  ")).toBe("robotics");
  });
});

describe("buildIndustrySlug", () => {
  it("joins industry and sub-industry", () => {
    expect(buildIndustrySlug("tech", "Software Development")).toBe("tech-software-development");
  });

  it("returns null rather than a trailing-dash key when a half is missing", () => {
    // The old code produced "tech-" here, and then used it as a foreign key.
    expect(buildIndustrySlug("tech", "")).toBeNull();
    expect(buildIndustrySlug("tech", null)).toBeNull();
    expect(buildIndustrySlug(null, "Software Development")).toBeNull();
    // Punctuation-only input slugifies to "", which is also not a valid key.
    expect(buildIndustrySlug("tech", "///")).toBeNull();
  });

  it("produces a URL-safe key for every sub-industry in the catalogue", () => {
    // Guards the whole 286-line industries list, not just the cases above.
    for (const industry of industries) {
      for (const sub of industry.subIndustries) {
        const slug = buildIndustrySlug(industry.id, sub);
        expect(slug, `${industry.id} / ${sub}`).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
      }
    }
  });

  it("is stable across the display label and its own slug", () => {
    // /settings/profile stores the display label ("Software Development") while
    // older rows may hold the already-slugified value. Both must key the same
    // insight row, or changing a setting would silently orphan the FK.
    expect(buildIndustrySlug("tech", "Software Development")).toBe(
      buildIndustrySlug("tech", "software-development"),
    );
  });
});
