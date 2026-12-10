import { describe, expect, it } from "vitest";

import { auditResume, failedChecks } from "@/server/resume/ats";

/**
 * The ATS audit.
 *
 * Tested hard because it is the one score in the product that claims to be
 * objective: a user fixes one thing and expects the number to move for that
 * reason. Every check here is a fact about the document, so every one of them
 * can be pinned down.
 */

const GOOD = `## Jane Developer

### Contact Information

- Email: jane@example.com
- Phone: +49 151 2345 6789
- LinkedIn: https://linkedin.com/in/janedev

### Professional Summary

Backend engineer with seven years on payments systems.

### Skills

TypeScript, Go, Postgres, Kubernetes, Terraform, gRPC

### Work Experience

**Senior Engineer** at Acme — 2021 - Present

- Led the migration of 40 services to Kubernetes, cutting deploy time by 70%
- Reduced p99 latency from 1.2s to 180ms across the payments API
- Built an idempotency layer that eliminated $40k of duplicate charges a month
- Mentored 4 engineers, two of whom were promoted
- Introduced contract testing, dropping integration failures by 60%

**Engineer** at Globex — Jan 2018 – Dec 2020

- Shipped a billing service handling 2m events a day
- Automated reconciliation, saving 15 hours a week

**Junior Engineer** at Initech — Sep 2015 - Dec 2017

- Developed internal tooling in Python that cut the monthly close from 3 days to 4 hours
- Maintained the reporting pipeline feeding 12 downstream teams, raising freshness to 15 minutes
- Documented the deployment runbook that the on-call rotation still uses
- Tested and released the customer portal rewrite, which lifted conversion by 8%
- Coordinated with 3 vendor teams through a payment provider migration

### Projects

**pgqueue** — an open-source Postgres job queue

- Designed the advisory-lock claim strategy that holds 20k jobs a minute on one node
- Grew adoption to 400 stars and 11 outside contributors, reviewing every patch
- Established the benchmark suite that gates releases against a 5% regression budget

### Education

**BSc Computer Science** — University of Leeds, 2014 - 2017

- Graduated with first class honours, dissertation on distributed consensus
- Ran the systems reading group for 2 years, averaging 20 attendees a session
`;

function check(markdown: string, id: string) {
  return auditResume(markdown).checks.find((item) => item.id === id)!;
}

describe("a well-formed resume", () => {
  it("passes every check", () => {
    const audit = auditResume(GOOD);

    expect(failedChecks(audit)).toEqual([]);
    expect(audit.score).toBe(100);
  });

  it("counts words and records the headings it found", () => {
    const audit = auditResume(GOOD);

    expect(audit.wordCount).toBeGreaterThan(100);
    expect(audit.sections).toContain("work experience");
    expect(audit.sections).toContain("skills");
  });
});

describe("contact details", () => {
  it("requires an email address, weighted heavily", () => {
    // A resume a system cannot attach to a contact is a resume nobody reads.
    const audit = auditResume(GOOD.replace("jane@example.com", "ask me for it"));
    const email = audit.checks.find((item) => item.id === "email")!;

    expect(email.passed).toBe(false);
    expect(email.severity).toBe("HIGH");
    expect(audit.score).toBeLessThan(90);
  });

  it("accepts international phone formats", () => {
    for (const phone of [
      "+49 151 2345 6789",
      "(020) 7946 0958",
      "+1-415-555-0132",
      "07700 900123",
    ]) {
      expect(check(`- Phone: ${phone}`, "phone").passed).toBe(true);
    }
  });

  it("accepts a bare LinkedIn or GitHub path as a link", () => {
    expect(check("linkedin.com/in/janedev", "links").passed).toBe(true);
    expect(check("github.com/janedev", "links").passed).toBe(true);
    expect(check("No links at all here", "links").passed).toBe(false);
  });
});

describe("section headings", () => {
  it("accepts the synonyms people actually write", () => {
    const resume = GOOD.replace("### Work Experience", "### Employment History")
      .replace("### Skills", "### Technical Skills")
      .replace("### Professional Summary", "### Profile")
      .replace("### Education", "### Academic Qualifications");

    expect(check(resume, "sections").passed).toBe(true);
  });

  it("reads headings typed in capitals, as pasted from Word", () => {
    const resume = `Jane Developer
jane@example.com
+49 151 2345 6789
linkedin.com/in/janedev

SUMMARY
Backend engineer.

SKILLS
TypeScript, Go, Postgres, Kubernetes, Terraform

EXPERIENCE
Senior Engineer, Acme, 2021 - Present
- Led the migration of 40 services, cutting deploy time by 70%

EDUCATION
BSc Computer Science, 2014 - 2017
`;

    expect(check(resume, "sections").passed).toBe(true);
  });

  it("names the headings that are missing", () => {
    const resume = GOOD.replace("### Education", "### Hobbies");
    const sections = check(resume, "sections");

    expect(sections.passed).toBe(false);
    expect(sections.detail).toContain("education");
  });
});

describe("dates", () => {
  it("accepts the range formats a parser can read", () => {
    for (const range of [
      "2021 - 2024",
      "2021 – Present",
      "Jan 2021 - Dec 2023",
      "March 2019 to current",
      "2018 — now",
    ]) {
      expect(check(`**Engineer** at Acme — ${range}`, "dates").passed).toBe(true);
    }
  });

  it("rejects a lone year, which says nothing about tenure", () => {
    expect(check("**Engineer** at Acme — 2021", "dates").passed).toBe(false);
  });
});

describe("parseability", () => {
  it("flags tables, images and embedded HTML", () => {
    // These are the classic reasons a resume arrives at the far end empty.
    expect(
      check(`${GOOD}\n| Skill | Level |\n| --- | --- |\n| Go | 5 |`, "parseable").detail,
    ).toContain("table");
    expect(check(`${GOOD}\n![headshot](me.png)`, "parseable").detail).toContain("image");
    expect(check(`${GOOD}\n<table><tr><td>Go</td></tr></table>`, "parseable").detail).toContain(
      "HTML",
    );
    expect(check(`${GOOD}\n┌──────────┐`, "parseable").detail).toContain("box-drawing");
  });

  it("does not mistake a markdown link or a dash for markup", () => {
    const audit = auditResume(`${GOOD}\nSee [my portfolio](https://jane.dev) — built in Astro.`);
    expect(audit.checks.find((item) => item.id === "parseable")!.passed).toBe(true);
  });
});

describe("quantified achievements", () => {
  it("counts percentages, money, multiples and plain counts", () => {
    const resume = `### Work Experience

**Engineer** at Acme — 2021 - 2024

- Cut latency by 70%
- Saved $40k a year
- Scaled throughput 3x
- Mentored 4 engineers
- Rewrote the scheduler
`;

    expect(check(resume, "quantified").detail).toContain("4 of 5");
  });

  it("does not count a year as an achievement", () => {
    // "Joined in 2021" is a date, not a result — and date-matching was the
    // easiest way to make this check pass on a resume with no metrics at all.
    const resume = `### Work Experience

**Engineer** at Acme — 2021 - 2024

- Joined the team in 2021
- Worked on the platform through 2022 and 2023
- Left in 2024
`;

    expect(check(resume, "quantified").passed).toBe(false);
  });
});

describe("skills", () => {
  it("counts skills from the skills section, not the whole document", () => {
    const resume = `### Skills

TypeScript, Go, Postgres

### Work Experience

- Used Rust, Kafka, Redis, Terraform, Kubernetes, gRPC and Python daily
`;

    // Three in the section, despite seven more elsewhere: keyword matching
    // runs against the section first.
    expect(check(resume, "skills").detail).toContain("3 skills");
    expect(check(resume, "skills").passed).toBe(false);
  });

  it("handles bullet and pipe separated lists", () => {
    expect(check("### Skills\n\n- Go\n- Rust\n- Postgres\n- Redis\n- Kafka", "skills").passed).toBe(
      true,
    );
    expect(check("### Skills\n\nGo | Rust | Postgres | Redis | Kafka", "skills").passed).toBe(true);
  });
});

describe("length", () => {
  it("flags a resume that is too thin and one that runs long", () => {
    expect(check("### Skills\n\nGo, Rust", "length").detail).toContain("thin");
    expect(check(`${GOOD}\n${"word ".repeat(1_200)}`, "length").detail).toContain("past two pages");
  });
});

describe("scoring", () => {
  it("is reproducible", () => {
    // The point of doing this in code: fix one thing, watch the number move
    // for that reason.
    expect(auditResume(GOOD).score).toBe(auditResume(GOOD).score);
  });

  it("falls when a check fails and rises when it is fixed", () => {
    const broken = GOOD.replace("- Email: jane@example.com", "- Email: ask me");
    const before = auditResume(broken).score;
    const after = auditResume(broken.replace("- Email: ask me", "- Email: jane@example.com")).score;

    expect(after).toBeGreaterThan(before);
  });

  it("survives an empty document without dividing by zero", () => {
    for (const input of ["", "   ", "\n\n"]) {
      const audit = auditResume(input);
      expect(audit.score).toBe(0);
      expect(audit.wordCount).toBe(0);
      expect(Number.isFinite(audit.score)).toBe(true);
    }
  });

  it("orders failures by severity, so the fix list leads with what breaks parsing", () => {
    const audit = auditResume("Jane Developer\n\nI am a developer looking for work.");
    const failures = failedChecks(audit);

    expect(failures[0].severity).toBe("HIGH");
    expect(failures.at(-1)!.severity).not.toBe("HIGH");
  });
});
