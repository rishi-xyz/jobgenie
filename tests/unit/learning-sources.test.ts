import { describe, expect, it } from "vitest";

import devtoKubernetes from "../fixtures/learning/devto-kubernetes.json";
import devtoTerraform from "../fixtures/learning/devto-terraform.json";
import hnFintech from "../fixtures/learning/hn-fintech.json";
import hnKubernetes from "../fixtures/learning/hn-kubernetes.json";
import hnPostgres from "../fixtures/learning/hn-postgres.json";
import { normaliseDevToArticle } from "@/server/learning/sources/devto";
import { classifyUpdate, normaliseHackerNewsHit } from "@/server/learning/sources/hackernews";
import { INDUSTRY_QUERIES, queriesForIndustry, tagForSkill } from "@/server/learning/topics";
import { industries } from "@/data/industries";

/**
 * The learning sources, against payloads these APIs really returned.
 *
 * Recorded rather than invented, for the same reason as the job feeds: the
 * interesting cases are the ones a hand-written fixture leaves out — a story
 * with no outbound URL, an article with no reading time, a tag list that
 * arrives as a string.
 */

describe("dev.to articles", () => {
  it("normalises a real article into a catalogue candidate", () => {
    const candidate = normaliseDevToArticle(devtoKubernetes[0], "Kubernetes");

    expect(candidate).not.toBeNull();
    expect(candidate!.url).toMatch(/^https:\/\/dev\.to\//);
    expect(candidate!.provider).toBe("dev.to");
    expect(candidate!.type).toBe("ARTICLE");
    // The publisher's own estimate: the one number here nobody made up.
    expect(candidate!.estimatedMinutes).toBeGreaterThan(0);
    expect(candidate!.publishedAt).toBeInstanceOf(Date);
  });

  it("puts the searched-for skill first, so a plan item knows its gap", () => {
    const candidate = normaliseDevToArticle(devtoTerraform[0], "Terraform");
    expect(candidate!.skills[0]).toBe("Terraform");
  });

  it("does not repeat the skill when the article is tagged with it too", () => {
    const article = { ...devtoKubernetes[0], tag_list: ["kubernetes", "devops"] };
    const candidate = normaliseDevToArticle(article, "kubernetes");

    expect(candidate!.skills).toEqual(["kubernetes", "devops"]);
  });

  it("accepts tag_list as a comma-separated string", () => {
    // Some dev.to endpoints send an array and others a CSV.
    const candidate = normaliseDevToArticle(
      { ...devtoKubernetes[0], tag_list: "go, postgres" },
      "Go",
    );

    expect(candidate!.skills).toEqual(["Go", "go", "postgres"]);
  });

  it("survives a missing reading time and a missing description", () => {
    const candidate = normaliseDevToArticle(
      { ...devtoKubernetes[0], reading_time_minutes: null, description: "   " },
      "Kubernetes",
    );

    expect(candidate!.estimatedMinutes).toBeNull();
    expect(candidate!.summary).toBeNull();
  });

  it("rejects an item with no usable URL rather than storing a broken row", () => {
    // LearningItem.url is unique and is the whole point of the row.
    expect(normaliseDevToArticle({ ...devtoKubernetes[0], url: "not a url" }, "x")).toBeNull();
    expect(normaliseDevToArticle({ title: "No url" }, "x")).toBeNull();
    expect(normaliseDevToArticle(null, "x")).toBeNull();
  });

  it("normalises every article in both fixtures", () => {
    const all = [...devtoKubernetes, ...devtoTerraform].map((article) =>
      normaliseDevToArticle(article, "Kubernetes"),
    );

    expect(all.filter(Boolean)).toHaveLength(all.length);
  });
});

describe("Hacker News updates", () => {
  it("normalises a story into an industry update", () => {
    const update = normaliseHackerNewsHit(hnKubernetes.hits[0]);

    expect(update).not.toBeNull();
    expect(update!.source).toBe("Hacker News");
    expect(update!.publishedAt).toBeInstanceOf(Date);
    expect(update!.url).toMatch(/^https?:\/\//);
  });

  it("falls back to the HN thread for a story with no outbound link", () => {
    /**
     * Ask HN and Launch HN posts have `url: null`, and IndustryUpdate.url is
     * required — the first live run hit exactly this.
     */
    const textPost = hnFintech.hits.find((hit) => !("url" in hit) || hit.url === null);
    expect(textPost).toBeDefined();

    const update = normaliseHackerNewsHit(textPost);
    expect(update!.url).toBe(`https://news.ycombinator.com/item?id=${textPost!.objectID}`);
  });

  it("summarises from the post's own text, stripped of markup", () => {
    const update = normaliseHackerNewsHit({
      objectID: "1",
      title: "Launch HN: Something",
      url: null,
      created_at: "2026-12-01T00:00:00Z",
      points: 90,
      num_comments: 12,
      story_text: "<p>We built <i>a thing</i> &amp; it works</p>",
    });

    expect(update!.summary).toBe("We built a thing & it works");
  });

  it("describes the discussion when the story has no text of its own", () => {
    // Never a generated précis of a page nobody fetched: that is a guess
    // presented as a fact.
    const update = normaliseHackerNewsHit({
      objectID: "2",
      title: "A blog post",
      url: "https://example.com/post",
      created_at: "2026-12-01T00:00:00Z",
      points: 1,
      num_comments: 1,
    });

    expect(update!.summary).toBe("1 point and 1 comment on Hacker News.");
  });

  it("rejects a hit with no title or an unparseable date", () => {
    expect(
      normaliseHackerNewsHit({ objectID: "3", created_at: "2026-12-01T00:00:00Z" }),
    ).toBeNull();
    expect(
      normaliseHackerNewsHit({ objectID: "4", title: "Fine", created_at: "not a date" }),
    ).toBeNull();
  });

  it("normalises every hit across the three fixtures", () => {
    const hits = [...hnKubernetes.hits, ...hnPostgres.hits, ...hnFintech.hits];
    const updates = hits.map(normaliseHackerNewsHit).filter(Boolean);

    expect(updates).toHaveLength(hits.length);
  });
});

describe("classifying what kind of change a story is", () => {
  it("reads a regulation story as a regulation story, release words and all", () => {
    // Order matters: a court ruling about a framework release is still
    // regulation.
    expect(classifyUpdate("EU court ruling on the release of model weights", "https://x.com")).toBe(
      "REGULATION",
    );
    expect(classifyUpdate("New GDPR guidance for processors", "https://x.com")).toBe("REGULATION");
  });

  it("recognises research by venue as well as by wording", () => {
    expect(classifyUpdate("Attention Is All You Need", "https://arxiv.org/abs/1706.03762")).toBe(
      "RESEARCH",
    );
    expect(classifyUpdate("Researchers find a faster join algorithm", "https://blog.x")).toBe(
      "RESEARCH",
    );
  });

  it("recognises the market stories", () => {
    expect(classifyUpdate("Stripe acquires Bridge for $1.1B", "https://x.com")).toBe("MARKET");
    expect(classifyUpdate("Company X announces layoffs", "https://x.com")).toBe("MARKET");
  });

  it("recognises a release from a version number alone", () => {
    expect(classifyUpdate("Postgres 18.2", "https://postgresql.org")).toBe("TOOL_RELEASE");
    expect(classifyUpdate("Show HN: my new database", "https://x.com")).toBe("TOOL_RELEASE");
  });

  it("does not read a release word in other prose as a release", () => {
    /**
     * From the first live digest: "stable" on its own classified a fusion
     * reactor as a tool release. It now has to sit next to a release word.
     */
    expect(
      classifyUpdate("Chinese fusion reactor just kept plasma stable for 3 hours", "https://x.com"),
    ).not.toBe("TOOL_RELEASE");
    expect(classifyUpdate("Node 26 moves to the stable release channel", "https://x.com")).toBe(
      "TOOL_RELEASE",
    );
  });

  it("falls back to the broadest kind rather than guessing", () => {
    expect(classifyUpdate("Investigating phantom memory in Kubernetes", "https://x.com")).toBe(
      "FRAMEWORK",
    );
  });

  it("does not throw on a malformed URL", () => {
    expect(classifyUpdate("Something happened", "::not a url::")).toBe("FRAMEWORK");
  });
});

describe("topics", () => {
  it("has queries for every industry the profile form offers", () => {
    // Otherwise a user picks an industry and the digest is permanently empty
    // with no explanation.
    for (const industry of industries) {
      expect(INDUSTRY_QUERIES[industry.id], industry.id).toBeDefined();
      expect(queriesForIndustry(industry.id).length).toBeGreaterThan(0);
    }
  });

  it("defaults an unknown industry to nothing, not to someone else's news", () => {
    expect(queriesForIndustry("underwater-basket-weaving")).toEqual([]);
  });

  it("maps skills to the tag dev.to files them under", () => {
    expect(tagForSkill("Node.js")).toBe("node");
    expect(tagForSkill("C#")).toBe("csharp");
    expect(tagForSkill("C++")).toBe("cpp");
    expect(tagForSkill(".NET")).toBe("dotnet");
    expect(tagForSkill("Machine Learning")).toBe("machinelearning");
    expect(tagForSkill("Terraform")).toBe("terraform");
  });

  it("has no tag for a skill that reduces to nothing", () => {
    // A tag of "" would search for every article on the site.
    expect(tagForSkill("+++")).toBeNull();
    expect(tagForSkill(" ")).toBeNull();
  });
});
