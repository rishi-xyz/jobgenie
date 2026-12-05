import { describe, expect, it } from "vitest";

import {
  cap,
  cleanTags,
  fingerprint,
  htmlToText,
  inferWorkMode,
  isRemoteFrom,
  mapEmploymentType,
  normaliseCompany,
  normaliseLocation,
  normaliseTitle,
  parseDate,
  parseSalary,
  positiveOrNull,
} from "@/server/jobs/normalize";

/**
 * The shared normaliser.
 *
 * Every function here handles data nobody controls, and each test is a shape
 * one of the four live feeds actually sends.
 */

describe("htmlToText", () => {
  it("flattens feed HTML into text the index can use", () => {
    const text = htmlToText(
      "<p>We need a <b>Rust</b> engineer.</p><ul><li>Tokio</li><li>Postgres</li></ul>",
    );

    expect(text).toContain("We need a Rust engineer.");
    expect(text).toContain("- Tokio");
    expect(text).not.toContain("<");
  });

  it("drops a link's href, keeping its text", () => {
    // A bare URL in a search index matches nothing a user would type.
    const text = htmlToText('<p>See <a href="https://example.com/apply">our careers page</a>.</p>');

    expect(text).toContain("our careers page");
    expect(text).not.toContain("example.com");
  });

  it("drops scripts, styles and images entirely", () => {
    const text = htmlToText(
      '<script>alert(1)</script><style>p{}</style><img src="x.png" alt="Logo"><p>Real text.</p>',
    );

    expect(text).toBe("Real text.");
  });

  it("decodes entities", () => {
    expect(htmlToText("<p>R&amp;D team &mdash; 5 years&rsquo; experience</p>")).toBe(
      "R&D team — 5 years’ experience",
    );
  });

  it("returns null for nothing, rather than an empty string", () => {
    // descriptionText is nullable; "" would make an empty posting look indexed.
    expect(htmlToText(null)).toBeNull();
    expect(htmlToText("")).toBeNull();
    expect(htmlToText("<p> </p>")).toBeNull();
  });
});

describe("fingerprint", () => {
  it("is stable for the same posting", () => {
    expect(fingerprint({ company: "Acme", title: "Engineer", location: "Berlin" })).toBe(
      fingerprint({ company: "Acme", title: "Engineer", location: "Berlin" }),
    );
  });

  it("matches the same job cross-posted with a legal suffix", () => {
    // The same employer, as two feeds write it.
    expect(fingerprint({ company: "Acme GmbH", title: "Senior Engineer" })).toBe(
      fingerprint({ company: "acme", title: "senior engineer" }),
    );
  });

  it("matches across German gender markers, which only one feed adds", () => {
    expect(fingerprint({ company: "Acme", title: "Senior Engineer (m/w/d)" })).toBe(
      fingerprint({ company: "Acme", title: "Senior Engineer" }),
    );
  });

  it("treats every feed's word for anywhere as one place", () => {
    const worldwide = fingerprint({ company: "Acme", title: "Engineer", location: "Worldwide" });

    expect(fingerprint({ company: "Acme", title: "Engineer", location: "Remote" })).toBe(worldwide);
    expect(fingerprint({ company: "Acme", title: "Engineer", location: "Anywhere" })).toBe(
      worldwide,
    );
  });

  it("keeps genuinely different postings apart", () => {
    const base = fingerprint({ company: "Acme", title: "Engineer", location: "Berlin" });

    expect(fingerprint({ company: "Acme", title: "Engineer", location: "Lisbon" })).not.toBe(base);
    expect(fingerprint({ company: "Globex", title: "Engineer", location: "Berlin" })).not.toBe(
      base,
    );
    expect(fingerprint({ company: "Acme", title: "Designer", location: "Berlin" })).not.toBe(base);
  });

  it("normalises diacritics and punctuation", () => {
    expect(normaliseCompany("Zürich Versicherung AG")).toBe("zurich versicherung");
    expect(normaliseTitle("Développeur — Back-End")).toBe("developpeur back end");
    expect(normaliseLocation("  München,  Germany ")).toBe("munchen germany");
  });
});

describe("parseSalary", () => {
  it("parses the compact form Remotive sends", () => {
    // Verbatim from the live feed.
    expect(parseSalary("$20k -$35k")).toEqual({ min: 20_000, max: 35_000, currency: "USD" });
  });

  it("parses a full range with separators", () => {
    expect(parseSalary("$120,000 - $150,000 per year")).toEqual({
      min: 120_000,
      max: 150_000,
      currency: "USD",
    });
  });

  it("reads a European dot as a thousands separator, not a decimal point", () => {
    // "€60.000" is sixty thousand euro. Read as a decimal it would be 60.
    expect(parseSalary("€60.000 - €80.000")).toEqual({
      min: 60_000,
      max: 80_000,
      currency: "EUR",
    });
  });

  it("reads an explicit currency code", () => {
    expect(parseSalary("90000 - 110000 CHF")).toEqual({
      min: 90_000,
      max: 110_000,
      currency: "CHF",
    });
  });

  it("knows a ceiling from a floor", () => {
    expect(parseSalary("Up to £90k")).toEqual({ min: null, max: 90_000, currency: "GBP" });
    expect(parseSalary("from $80,000")).toEqual({ min: 80_000, max: null, currency: "USD" });
  });

  it("ignores numbers that are not money", () => {
    // A wrong salary on a job card is worse than no salary.
    expect(parseSalary("Posted 2026, 40 hours per week")).toEqual({
      min: null,
      max: null,
      currency: null,
    });
  });

  it("returns nothing for nothing", () => {
    for (const input of [null, undefined, "", "   ", "Competitive"]) {
      expect(parseSalary(input)).toEqual({ min: null, max: null, currency: null });
    }
  });
});

describe("positiveOrNull", () => {
  it("turns RemoteOK's zero into null", () => {
    // The feed sends salary_min: 0 for "not stated", which would render as $0.
    expect(positiveOrNull(0)).toBeNull();
    expect(positiveOrNull(null)).toBeNull();
    expect(positiveOrNull(120_000)).toBe(120_000);
  });
});

describe("parseDate", () => {
  it("reads Arbeitnow's epoch seconds", () => {
    expect(parseDate(1796475659)?.toISOString()).toBe("2026-12-05T13:00:59.000Z");
  });

  it("reads epoch milliseconds too", () => {
    expect(parseDate(1796475659000)?.toISOString()).toBe("2026-12-05T13:00:59.000Z");
  });

  it("treats Remotive's timezone-less timestamp as UTC", () => {
    /**
     * `2026-12-02T20:02:27` has no zone, so JavaScript reads it as local time.
     * All four feeds are UTC, and a server in another zone would otherwise
     * shift every date by hours — enough to cross a day boundary and break a
     * "posted today" filter.
     */
    expect(parseDate("2026-12-02T20:02:27")?.toISOString()).toBe("2026-12-02T20:02:27.000Z");
  });

  it("keeps an explicit offset", () => {
    expect(parseDate("2026-12-04T14:40:04+00:00")?.toISOString()).toBe("2026-12-04T14:40:04.000Z");
  });

  it("returns null for junk rather than an Invalid Date", () => {
    for (const input of [null, undefined, "", "not a date"]) {
      expect(parseDate(input)).toBeNull();
    }
  });
});

describe("mapEmploymentType", () => {
  it("reads English and German", () => {
    expect(mapEmploymentType(["Full-Time"])).toBe("FULL_TIME");
    expect(mapEmploymentType(["Vollzeit"])).toBe("FULL_TIME");
    expect(mapEmploymentType(["Teilzeit"])).toBe("PART_TIME");
    expect(mapEmploymentType(["freelance"])).toBe("FREELANCE");
  });

  it("prefers the more specific type when a posting carries two", () => {
    // A real Arbeitnow posting: an open-ended contract *and* a working-student
    // role. It is the latter.
    expect(mapEmploymentType(["Unbefristeter arbeitsvertrag", "hilfstätigkeit / student"])).toBe(
      "INTERNSHIP",
    );
  });

  it("is null when the feed said nothing, and OTHER when it said something unknown", () => {
    expect(mapEmploymentType([])).toBeNull();
    expect(mapEmploymentType([null, undefined, "  "])).toBeNull();
    expect(mapEmploymentType(["Werkvertrag mit Sonderregelung"])).toBe("OTHER");
  });
});

describe("inferWorkMode", () => {
  it("prefers an explicit hybrid over a remote flag", () => {
    expect(inferWorkMode({ isRemote: true, location: "Berlin (hybrid)" })).toBe("HYBRID");
  });

  it("trusts the remote flag", () => {
    expect(inferWorkMode({ isRemote: true, location: "Berlin" })).toBe("REMOTE");
  });

  it("reads the text when there is no flag", () => {
    expect(inferWorkMode({ location: "Worldwide" })).toBe("REMOTE");
    expect(inferWorkMode({ location: "Lisbon", text: "This role is on-site." })).toBe("ONSITE");
  });

  it("stays null rather than guessing", () => {
    // Defaulting to a value nobody stated is how demandLevel ended up seeded
    // with the string "0".
    expect(inferWorkMode({ location: "Lisbon" })).toBeNull();
    expect(inferWorkMode({})).toBeNull();
  });
});

describe("isRemoteFrom", () => {
  it("reads the flag, the location and the tags", () => {
    expect(isRemoteFrom({ flag: true })).toBe(true);
    expect(isRemoteFrom({ location: "Remote (EU)" })).toBe(true);
    expect(isRemoteFrom({ tags: ["Remote", "Rust"] })).toBe(true);
    expect(isRemoteFrom({ location: "Berlin", tags: ["Rust"] })).toBe(false);
  });
});

describe("cleanTags", () => {
  it("de-duplicates case-insensitively, keeping the first spelling", () => {
    expect(cleanTags(["Rust", "rust", "RUST", "Tokio"])).toEqual(["Rust", "Tokio"]);
  });

  it("drops blanks and absurdly long tags", () => {
    expect(cleanTags([null, "  ", "Go", "x".repeat(41)])).toEqual(["Go"]);
  });

  it("caps the list", () => {
    expect(
      cleanTags(
        Array.from({ length: 40 }, (_, i) => `tag-${i}`),
        5,
      ),
    ).toHaveLength(5);
  });
});

describe("cap", () => {
  it("keeps a value inside its column width", () => {
    expect(cap("x".repeat(400), 300)).toHaveLength(300);
    expect(cap("short", 300)).toBe("short");
  });
});

describe("htmlToText with entity-escaped markup", () => {
  it("strips tags that arrived as entities", () => {
    // A real Arbeitnow posting: the employer pasted escaped markup, so the
    // field holds &lt;p&gt; rather than <p>. One conversion pass decodes the
    // entities and leaves literal tags behind as text.
    const escaped = "&lt;p&gt;We need a &lt;strong&gt;Rust&lt;/strong&gt; engineer.&lt;/p&gt;";

    expect(htmlToText(escaped)).toBe("We need a Rust engineer.");
  });

  it("leaves prose that merely mentions a tag alone", () => {
    const text = htmlToText("<p>Experience with the &lt;canvas&gt; element.</p>");
    expect(text).toBe("Experience with the <canvas> element.");
  });
});
