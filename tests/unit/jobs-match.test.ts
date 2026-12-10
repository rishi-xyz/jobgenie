import { describe, expect, it } from "vitest";

import {
  WEIGHTS,
  inferSeniority,
  jobSkills,
  mentionsSkill,
  normaliseSkill,
  scoreJob,
  type MatchCandidate,
  type MatchJob,
} from "@/server/jobs/match";

/**
 * The match score.
 *
 * This is the number a user judges the whole product by — a 94% match that is
 * plainly wrong costs more trust than an empty list — so the weights are
 * argued with here rather than discovered in production.
 */

const candidate: MatchCandidate = {
  skills: ["TypeScript", "React", "Node.js", "Postgres"],
  targetRoles: ["Frontend Engineer", "Full Stack Engineer"],
  seniority: "SENIOR",
  yearsExperience: 7,
  location: "Berlin, Germany",
  workMode: "REMOTE",
  // Minor units: €90,000.
  salaryExpectation: 9_000_000,
  salaryCurrency: "EUR",
};

function job(overrides: Partial<MatchJob> = {}): MatchJob {
  return {
    id: "job-1",
    title: "Senior Frontend Engineer",
    company: "Acme",
    tags: ["typescript", "react", "graphql"],
    descriptionText: "We build a React and TypeScript product on Postgres.",
    location: "Remote",
    isRemote: true,
    workMode: "REMOTE",
    salaryMin: 90_000,
    salaryMax: 120_000,
    salaryCurrency: "EUR",
    ...overrides,
  };
}

describe("normaliseSkill", () => {
  it("keeps the characters that distinguish real skill names", () => {
    // Stripping these is how "c++", "c#" and ".net" all become "c".
    expect(normaliseSkill("C++")).toBe("c++");
    expect(normaliseSkill(".NET")).toBe(".net");
    expect(normaliseSkill("Node.js")).toBe("node.js");
    expect(normaliseSkill("  React   Native ")).toBe("react native");
    expect(normaliseSkill("Développeur")).toBe("developpeur");
  });
});

describe("mentionsSkill", () => {
  it("requires a word boundary", () => {
    // Substring matching makes "go" hit "going", "google" and "cargo", and
    // every posting ever written contains "r".
    expect(mentionsSkill("We are going to Google", "Go")).toBe(false);
    expect(mentionsSkill("Built in Go and Rust", "Go")).toBe(true);
    expect(mentionsSkill("Experience with cargo", "R")).toBe(false);
  });

  it("matches skills whose edges are not word characters", () => {
    // `\b` does not work on either side of "c++" or ".net".
    expect(mentionsSkill("Strong C++ background", "C++")).toBe(true);
    expect(mentionsSkill("ASP.NET shop", ".NET")).toBe(true);
    expect(mentionsSkill("We use C# heavily", "C#")).toBe(true);
  });

  it("is case-insensitive and ignores single characters", () => {
    expect(mentionsSkill("postgres and REDIS", "Redis")).toBe(true);
    expect(mentionsSkill("anything", "x")).toBe(false);
  });
});

describe("jobSkills", () => {
  it("drops the tags that are not skills", () => {
    /**
     * The feeds mix both into one array — Remote OK sends "senior", "usa" and
     * "rust" side by side — so without this the user is told to go and learn
     * "full-time" and "europe".
     */
    expect(
      jobSkills({ tags: ["Rust", "senior", "usa", "full-time", "Postgres", "remote"] }),
    ).toEqual(["Rust", "Postgres"]);
  });

  it("de-duplicates and ignores absurd tags", () => {
    expect(jobSkills({ tags: ["React", "react", "x", "y".repeat(40)] })).toEqual(["React"]);
  });
});

describe("inferSeniority", () => {
  it("reads the title", () => {
    expect(inferSeniority("Senior Backend Engineer")).toBe("SENIOR");
    expect(inferSeniority("Staff Engineer")).toBe("STAFF");
    expect(inferSeniority("Werkstudent Marketing")).toBe("INTERN");
    expect(inferSeniority("Head of Engineering")).toBe("DIRECTOR");
  });

  it("prefers the more senior marker when a title carries two", () => {
    // Matched in order, longest marker first: this is "staff", not "senior".
    expect(inferSeniority("Senior Staff Engineer")).toBe("STAFF");
    expect(inferSeniority("Senior Engineering Manager")).toBe("MANAGER");
  });

  it("is null rather than guessing", () => {
    expect(inferSeniority("Software Engineer")).toBeNull();
  });
});

describe("scoreJob", () => {
  it("scores a close match highly and explains every point", () => {
    const result = scoreJob(candidate, job(), 0.72);

    expect(result.score).toBeGreaterThan(80);
    expect(result.reasons.map((reason) => reason.kind).sort()).toEqual([
      "LOCATION",
      "ROLE",
      "SALARY",
      "SEMANTIC",
      "SENIORITY",
      "SKILLS",
    ]);
    // The weights are the score: a number with no explanation is one users
    // correctly refuse to trust.
    const sum = result.reasons.reduce((total, reason) => total + reason.weight, 0);
    expect(Math.abs(sum - result.score)).toBeLessThan(0.6);
    // Strongest first, for the two or three the card shows.
    expect(result.reasons[0].weight).toBeGreaterThanOrEqual(result.reasons[1].weight);
    for (const reason of result.reasons) expect(reason.detail.length).toBeGreaterThan(10);
  });

  it("scores an unrelated posting low", () => {
    const result = scoreJob(
      candidate,
      job({
        title: "Registered Nurse (Night Shift)",
        tags: ["nursing", "healthcare"],
        descriptionText: "Provide bedside care on a 12-hour night rotation.",
        location: "Leeds, UK",
        isRemote: false,
        workMode: "ONSITE",
        salaryMin: 30_000,
        salaryMax: 36_000,
        salaryCurrency: "EUR",
      }),
      0.18,
    );

    expect(result.score).toBeLessThan(20);
  });

  it("does not punish a posting for the fields its source omits", () => {
    /**
     * Two thirds of ingested postings carry no salary and most carry no
     * explicit seniority. Scoring those components as zero would rank a
     * perfect match below a worse posting that merely published more fields.
     */
    const sparse = scoreJob(
      candidate,
      job({ title: "Frontend Engineer", salaryMin: null, salaryMax: null, salaryCurrency: null }),
      0.72,
    );

    expect(sparse.reasons.map((reason) => reason.kind)).not.toContain("SALARY");
    expect(sparse.reasons.map((reason) => reason.kind)).not.toContain("SENIORITY");
    expect(sparse.score).toBeGreaterThan(80);
  });

  it("works with no embedding at all", () => {
    // On the free tier a posting may simply not be indexed yet. That is a
    // normal state, not an error, and the deterministic signals still rank.
    const withVector = scoreJob(candidate, job(), 0.72);
    const without = scoreJob(candidate, job(), null);

    expect(without.reasons.map((reason) => reason.kind)).not.toContain("SEMANTIC");
    // The remaining weights are renormalised, not left summing to 0.6 — but
    // damped, because fewer signals is less certainty.
    expect(without.score).toBeGreaterThan(70);
    expect(without.score).toBeLessThan(withVector.score);
  });

  it("does not hand out a flat 100% on two or three signals", () => {
    /**
     * A run against the real corpus produced "100% match" on three signals —
     * tags, title and location — because renormalising over what is available
     * makes a perfect score cheap when little is available. A full score has
     * to mean "everything we could check, we checked, and it matched".
     */
    const thin: MatchCandidate = {
      ...candidate,
      seniority: null,
      yearsExperience: null,
      salaryExpectation: null,
    };
    const perfectOnThin = scoreJob(
      thin,
      job({ title: "Frontend Engineer", salaryMin: null, salaryMax: null }),
      null,
    );

    expect(perfectOnThin.reasons).toHaveLength(3);
    expect(perfectOnThin.score).toBeLessThan(85);

    // Everything checkable, all matching: that is what 100 is for.
    const everything = scoreJob(candidate, job(), 1);
    expect(everything.score).toBe(100);
  });

  it("reports what the posting wants and the profile lacks", () => {
    const result = scoreJob(
      candidate,
      job({ tags: ["TypeScript", "Kubernetes", "Terraform", "senior", "remote"] }),
      0.6,
    );

    expect(result.missingSkills).toEqual(["Kubernetes", "Terraform"]);
    expect(result.matchedSkills).toContain("TypeScript");
  });

  it("does not report a skill the profile already covers under another spelling", () => {
    const result = scoreJob({ ...candidate, skills: ["React"] }, job({ tags: ["react.js"] }), null);
    expect(result.missingSkills).toEqual([]);
  });

  it("penalises an on-site job for someone who wants remote", () => {
    const remote = scoreJob(candidate, job(), 0.6);
    const onsite = scoreJob(
      candidate,
      job({ isRemote: false, workMode: "ONSITE", location: "Austin, TX" }),
      0.6,
    );

    expect(onsite.score).toBeLessThan(remote.score);
    expect(onsite.reasons.find((reason) => reason.kind === "LOCATION")?.detail).toContain(
      "you want remote",
    );
  });

  it("treats one level of seniority as a stretch, not a mismatch", () => {
    const staff = scoreJob(candidate, job({ title: "Staff Frontend Engineer" }), 0.6);
    const intern = scoreJob(candidate, job({ title: "Frontend Intern" }), 0.6);

    expect(staff.reasons.find((reason) => reason.kind === "SENIORITY")?.detail).toContain(
      "One level",
    );
    expect(staff.score).toBeGreaterThan(intern.score + 10);
  });

  it("compares salary across the unit mismatch in the schema", () => {
    /**
     * `Profile.salaryExpectation` is in minor units; `Job.salaryMin` is in
     * major units. Taken at face value, every posting looks like a 99% pay cut
     * — and every candidate would see "below your target" on a job paying
     * twice what they asked for.
     */
    const above = scoreJob(candidate, job({ salaryMin: 95_000, salaryMax: 130_000 }), 0.6);
    const below = scoreJob(candidate, job({ salaryMin: 40_000, salaryMax: 50_000 }), 0.6);

    expect(above.reasons.find((reason) => reason.kind === "SALARY")?.detail).toContain(
      "above your target",
    );
    expect(below.reasons.find((reason) => reason.kind === "SALARY")?.detail).toContain(
      "below your target",
    );
    expect(above.score).toBeGreaterThan(below.score);
  });

  it("ignores a salary in another currency rather than comparing it", () => {
    // No rate is being fetched, so $140,000 against a €90,000 target is not a
    // comparison — it is a guess with a number attached.
    const result = scoreJob(candidate, job({ salaryCurrency: "USD" }), 0.6);
    expect(result.reasons.map((reason) => reason.kind)).not.toContain("SALARY");
  });

  it("scores zero when there is nothing at all to go on", () => {
    const empty: MatchCandidate = {
      skills: [],
      targetRoles: [],
      seniority: null,
      yearsExperience: null,
      location: null,
      workMode: null,
      salaryExpectation: null,
      salaryCurrency: null,
    };

    const result = scoreJob(
      empty,
      job({ title: "Engineer", salaryMin: null, salaryMax: null }),
      null,
    );

    // Zero is the honest answer; a default of 50 would be a fabricated match.
    expect(result.score).toBe(0);
    expect(result.reasons).toEqual([]);
  });

  it("keeps the score inside 0-100 for every combination", () => {
    const titles = ["Senior Frontend Engineer", "Nurse", "Werkstudent", "Head of Data"];
    for (const title of titles) {
      for (const similarity of [null, 0, 0.5, 1]) {
        const result = scoreJob(candidate, job({ title }), similarity);
        expect(result.score).toBeGreaterThanOrEqual(0);
        expect(result.score).toBeLessThanOrEqual(100);
      }
    }
  });

  it("has weights that sum to one", () => {
    const total = Object.values(WEIGHTS).reduce((sum, weight) => sum + weight, 0);
    expect(total).toBeCloseTo(1, 10);
  });
});

describe("job functions are not skills", () => {
  it("drops the industry labels Jobicy sends in the tags array", () => {
    /**
     * Jobicy's `jobIndustry` lands in the same array as the tech tags, so
     * "Software Engineering" and "Sales" arrive beside "Kubernetes". As a
     * skill overlap they are worthless — every engineering posting matches
     * "software engineering" — and the learning plan, which reads the same
     * tags, offered a backend engineer two articles on sales.
     */
    const skills = jobSkills({
      tags: [
        "Software Engineering",
        "Sales",
        "Any",
        "Midweight",
        "Kubernetes",
        "Go",
      ],
    });

    expect(skills).toEqual(["Kubernetes", "Go"]);
  });
});
