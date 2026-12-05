import { describe, expect, it } from "vitest";

import arbeitnowFixture from "../fixtures/jobs/arbeitnow.json";
import jobicyFixture from "../fixtures/jobs/jobicy.json";
import remoteokFixture from "../fixtures/jobs/remoteok.json";
import remotiveFixture from "../fixtures/jobs/remotive.json";
import { parseArbeitnowPage } from "@/server/jobs/sources/arbeitnow";
import { parseJobicyPage } from "@/server/jobs/sources/jobicy";
import { parseRemoteOkPage } from "@/server/jobs/sources/remoteok";
import { parseRemotivePage } from "@/server/jobs/sources/remotive";
import { JOB_SOURCES, attributionFor } from "@/server/jobs/sources";

/**
 * The four feed normalisers, against **recorded live payloads**.
 *
 * The fixtures in tests/fixtures/jobs were captured from the real endpoints,
 * trimmed but not reshaped. That matters: every one of these feeds differs
 * from its own documentation somewhere — Jobicy's v2 endpoint now answers with
 * a migration notice and a cursor, Arbeitnow sends epoch seconds, RemoteOK
 * puts its legal notice in the first array slot — and a normaliser written
 * from documentation alone would quietly yield zero jobs.
 *
 * Re-record a fixture when a feed changes shape; that diff is the early
 * warning that ingestion is about to return nothing.
 */

describe("Arbeitnow", () => {
  const page = parseArbeitnowPage(arbeitnowFixture);

  it("normalises every posting in the recorded page", () => {
    expect(page.jobs.length).toBeGreaterThan(0);
    expect(page.skipped).toBe(0);
  });

  it("maps the fields the schema needs", () => {
    const [job] = page.jobs;

    expect(job.source).toBe("ARBEITNOW");
    expect(job.sourceId).toBeTruthy();
    expect(job.url).toMatch(/^https:\/\/www\.arbeitnow\.com\//);
    expect(job.title).toBeTruthy();
    expect(job.company).toBeTruthy();
    expect(job.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    // created_at is epoch seconds, so a misread shows up as 1970.
    expect(job.publishedAt?.getUTCFullYear()).toBeGreaterThan(2020);
  });

  it("turns the description into indexable text, escaped markup included", () => {
    const [job] = page.jobs;

    /**
     * Some Arbeitnow postings arrive entity-escaped — the recorded one does:
     * its description holds `&lt;div class=&quot;…` instead of real tags.
     * A single html-to-text pass decodes the entities and leaves literal
     * `<div>` text behind, which would be indexed as prose.
     */
    expect(job.descriptionHtml).toContain("&lt;");
    expect(job.descriptionText).not.toMatch(/<\/?(p|div|li|strong)\b/i);
    expect(job.descriptionText).not.toContain("&lt;");
    expect(job.descriptionText).not.toContain("&nbsp;");
    expect(job.descriptionText?.length).toBeGreaterThan(50);
  });

  it("follows the feed's own next-page link", () => {
    // Pagination is a URL, not a page number we construct.
    expect(page.nextCursor).toMatch(/\?page=2$/);
  });
});

describe("Remotive", () => {
  const page = parseRemotivePage(remotiveFixture);

  it("normalises the recorded page and reports no second page", () => {
    expect(page.jobs.length).toBeGreaterThan(0);
    expect(page.skipped).toBe(0);
    // `?limit=N` returns everything in one call; there is no cursor.
    expect(page.nextCursor).toBeNull();
  });

  it("treats every posting as remote, which is what the board is", () => {
    expect(page.jobs.every((job) => job.isRemote)).toBe(true);
  });

  it("parses the free-text salary when there is one", () => {
    const withSalary = page.jobs.find((job) => job.salaryMin !== null || job.salaryMax !== null);

    if (withSalary) {
      expect(withSalary.salaryCurrency).toMatch(/^[A-Z]{3}$/);
      expect(withSalary.salaryMin ?? withSalary.salaryMax).toBeGreaterThan(999);
    }
  });

  it("reads the timezone-less publication date as UTC", () => {
    const [job] = page.jobs;
    expect(job.publishedAt).toBeInstanceOf(Date);
    expect(job.publishedAt?.getUTCFullYear()).toBeGreaterThan(2020);
  });

  it("ignores the legal notice and warning keys in the envelope", () => {
    // The payload's first two keys are prose, not jobs.
    expect(page.jobs.every((job) => job.title.length < 300)).toBe(true);
  });
});

describe("Jobicy", () => {
  const page = parseJobicyPage(jobicyFixture);

  it("normalises the recorded page", () => {
    expect(page.jobs.length).toBeGreaterThan(0);
    expect(page.skipped).toBe(0);
  });

  it("flattens the array-valued fields the other feeds send as scalars", () => {
    const [job] = page.jobs;

    // jobIndustry and jobType are lists here.
    expect(Array.isArray(job.tags)).toBe(true);
    expect(job.tags.length).toBeGreaterThan(0);
    expect(job.employmentType).not.toBeUndefined();
  });

  it("prefers the full description over the truncated excerpt", () => {
    const [job] = page.jobs;

    // jobExcerpt ends in an HTML entity mid-sentence; jobDescription is whole.
    expect(job.descriptionText).toBeTruthy();
    expect(job.descriptionText).not.toContain("&hellip;");
  });

  it("carries the cursor forward only while the feed says there is more", () => {
    expect(page.nextCursor).toBeTruthy();
    expect(parseJobicyPage({ ...jobicyFixture, hasMore: false }).nextCursor).toBeNull();
  });

  it("points apply at the source URL, as its terms require", () => {
    const [job] = page.jobs;
    expect(job.applyUrl).toBe(job.url);
  });
});

describe("Remote OK", () => {
  const page = parseRemoteOkPage(remoteokFixture);

  it("drops the legal notice in the first array slot", () => {
    // It has no `position`, so counting it as a job would either skip it
    // silently or store a nameless posting.
    expect(page.jobs.length).toBe(remoteokFixture.length - 1);
    expect(page.skipped).toBe(0);
    expect(page.jobs.every((job) => job.title.trim().length > 0)).toBe(true);
  });

  it("turns a zero salary into no salary", () => {
    // The feed sends salary_min: 0 for "not stated".
    for (const job of page.jobs) {
      expect(job.salaryMin === null || job.salaryMin > 0).toBe(true);
      expect(job.salaryMax === null || job.salaryMax > 0).toBe(true);
      if (job.salaryMin === null && job.salaryMax === null) {
        expect(job.salaryCurrency).toBeNull();
      }
    }
  });

  it("does not store the company logo", () => {
    // Their logo is a registered trademark requiring written permission.
    expect(page.jobs.every((job) => job.companyLogo === null)).toBe(true);
  });

  it("prefers apply_url when the feed supplies one", () => {
    const [job] = page.jobs;
    expect(job.applyUrl).toBeTruthy();
  });
});

describe("malformed input", () => {
  it("skips a bad item instead of losing the page", () => {
    // A run of 1,200 postings cannot be lost to one malformed entry.
    const page = parseArbeitnowPage({
      data: [
        { slug: "ok", company_name: "Acme", title: "Engineer", url: "https://x.test/1" },
        {},
        null,
        42,
      ],
      links: { next: null },
    });

    expect(page.jobs).toHaveLength(1);
    expect(page.skipped).toBe(3);
  });

  it("returns an empty page when the envelope itself is wrong", () => {
    // What a feed redesign looks like: no crash, zero jobs, visible in the
    // IngestionRun row.
    for (const parse of [
      parseArbeitnowPage,
      parseRemotivePage,
      parseJobicyPage,
      parseRemoteOkPage,
    ]) {
      expect(parse({ unexpected: true })).toEqual({ jobs: [], skipped: 0, nextCursor: null });
    }
  });
});

describe("the source registry", () => {
  it("has all four feeds", () => {
    expect(JOB_SOURCES.map((adapter) => adapter.source).sort()).toEqual([
      "ARBEITNOW",
      "JOBICY",
      "REMOTEOK",
      "REMOTIVE",
    ]);
  });

  it("carries each source's terms as data the UI can honour", () => {
    // RemoteOK: "link back (with follow, and without nofollow!)… If you do not
    // we'll have to suspend API access."
    expect(attributionFor("REMOTEOK")).toMatchObject({
      name: "Remote OK",
      requiresFollowedLink: true,
      applyMustUseSourceUrl: true,
    });

    // Jobicy: "all application buttons redirect to the original job URL".
    expect(attributionFor("JOBICY")?.applyMustUseSourceUrl).toBe(true);

    for (const adapter of JOB_SOURCES) {
      expect(adapter.attribution.url).toMatch(/^https:\/\//);
      expect(adapter.attribution.notice).toContain(adapter.attribution.name);
    }
  });

  it("has no adapter for a manually entered job", () => {
    // Nothing to fetch, and ingestion must never prune a row a person typed.
    expect(attributionFor("MANUAL")).toBeNull();
  });

  it("encodes each source's rate limit and retention", () => {
    const byName = Object.fromEntries(JOB_SOURCES.map((a) => [a.source, a]));

    // Remotive advises at most four calls a day and blocks excess.
    expect(byName.REMOTIVE.minIntervalMs).toBeGreaterThanOrEqual(6 * 60 * 60 * 1_000);
    // Jobicy's feed only exposes about a week, so holding more would mean
    // serving listings the source itself has dropped.
    expect(byName.JOBICY.retentionDays).toBe(7);

    for (const adapter of JOB_SOURCES) {
      expect(adapter.minIntervalMs).toBeGreaterThan(0);
      expect(adapter.maxPages).toBeGreaterThan(0);
      expect(adapter.retentionDays).toBeGreaterThan(0);
    }
  });
});
