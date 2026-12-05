import { describe, expect, it } from "vitest";

import {
  budgetChunks,
  citationHref,
  formatExcerpts,
  linkCitations,
  mergeGroundings,
  toCitations,
  type Grounding,
} from "@/server/rag/ground";
import type { RetrievedChunk } from "@/server/rag/retrieve";

/**
 * Turning retrieval into prompt context and citations.
 *
 * Every function here is pure, and each one guards against a specific way
 * grounding goes wrong: an unbounded context that costs the user their daily
 * allowance, five chunks of the same paragraph crowding out the rest, and a
 * citation to a source the model invented.
 */

function chunk(overrides: Partial<RetrievedChunk> & { chunkId: string }): RetrievedChunk {
  return {
    documentId: `doc-${overrides.chunkId}`,
    kind: "RESUME",
    refId: "resume-1",
    title: "Resume",
    position: 0,
    text: "some text",
    tokenCount: 100,
    meta: null,
    score: 0.5,
    vectorRank: 1,
    textRank: null,
    similarity: 0.8,
    textScore: null,
    legs: ["vector"],
    ...overrides,
  };
}

describe("budgetChunks", () => {
  it("takes chunks in rank order until the budget is spent", () => {
    const chosen = budgetChunks(
      [
        chunk({ chunkId: "a", documentId: "d1", tokenCount: 200 }),
        chunk({ chunkId: "b", documentId: "d2", tokenCount: 200 }),
        chunk({ chunkId: "c", documentId: "d3", tokenCount: 200 }),
      ],
      { tokenBudget: 450 },
    );

    expect(chosen.map((item) => item.chunkId)).toEqual(["a", "b"]);
  });

  it("skips an oversized chunk rather than stopping at it", () => {
    // One 400-token passage must not cost three 50-token ones their place.
    const chosen = budgetChunks(
      [
        chunk({ chunkId: "huge", documentId: "d1", tokenCount: 400 }),
        chunk({ chunkId: "small-1", documentId: "d2", tokenCount: 50 }),
        chunk({ chunkId: "small-2", documentId: "d3", tokenCount: 50 }),
      ],
      { tokenBudget: 120 },
    );

    expect(chosen.map((item) => item.chunkId)).toEqual(["small-1", "small-2"]);
  });

  it("caps how much one document can contribute", () => {
    // Five chunks of one resume section say one thing five times.
    const chosen = budgetChunks(
      [
        chunk({ chunkId: "a1", documentId: "same", tokenCount: 10 }),
        chunk({ chunkId: "a2", documentId: "same", tokenCount: 10 }),
        chunk({ chunkId: "a3", documentId: "same", tokenCount: 10 }),
        chunk({ chunkId: "a4", documentId: "same", tokenCount: 10 }),
        chunk({ chunkId: "b1", documentId: "other", tokenCount: 10 }),
      ],
      { tokenBudget: 1_000, maxPerDocument: 2 },
    );

    expect(chosen.map((item) => item.chunkId)).toEqual(["a1", "a2", "b1"]);
  });

  it("returns nothing when even the first chunk does not fit", () => {
    expect(budgetChunks([chunk({ chunkId: "a", tokenCount: 500 })], { tokenBudget: 100 })).toEqual(
      [],
    );
  });
});

describe("citationHref", () => {
  it("links a resume into the app and a posting out to its source", () => {
    expect(citationHref({ kind: "RESUME", refId: "r1", meta: null })).toBe("/resume");
    expect(
      citationHref({ kind: "JOB", refId: "j1", meta: { url: "https://example.com/job" } }),
    ).toBe("https://example.com/job");
    expect(citationHref({ kind: "INDUSTRY_INSIGHT", refId: "i1", meta: null })).toBe("/dashboard");
    expect(
      citationHref({ kind: "LEARNING_ITEM", refId: "l1", meta: { url: "https://example.com/c" } }),
    ).toBe("https://example.com/c");
  });

  it("returns null rather than a broken link when there is no url", () => {
    expect(citationHref({ kind: "JOB", refId: "j1", meta: null })).toBeNull();
    expect(citationHref({ kind: "INDUSTRY_UPDATE", refId: "u1", meta: {} })).toBeNull();
  });
});

describe("toCitations and formatExcerpts", () => {
  const chunks = [
    chunk({ chunkId: "c1", title: "Resume — Dana", text: "Ran a Kubernetes platform." }),
    chunk({
      chunkId: "c2",
      kind: "JOB",
      refId: "job-1",
      title: "Platform Engineer",
      text: "You will own the Terraform modules.",
      meta: { url: "https://example.com/job" },
    }),
  ];

  it("labels sources S1..Sn in rank order", () => {
    const citations = toCitations(chunks);

    expect(citations.map((citation) => citation.marker)).toEqual(["S1", "S2"]);
    expect(citations[1].href).toBe("https://example.com/job");
    expect(citations[0].snippet).toBe("Ran a Kubernetes platform.");
  });

  it("collapses whitespace and truncates a long snippet", () => {
    const [citation] = toCitations([
      chunk({ chunkId: "long", text: `line one\n\nline  two ${"x".repeat(400)}` }),
    ]);

    expect(citation.snippet).not.toContain("\n");
    expect(citation.snippet.endsWith("…")).toBe(true);
    expect(citation.snippet.length).toBeLessThanOrEqual(241);
  });

  it("prefixes each excerpt with its marker and title", () => {
    const citations = toCitations(chunks);
    const excerpts = formatExcerpts(chunks, citations);

    expect(excerpts[0]).toBe("[S1] Resume — Dana\nRan a Kubernetes platform.");
    expect(excerpts[1]).toBe("[S2] Platform Engineer\nYou will own the Terraform modules.");
  });
});

describe("linkCitations", () => {
  const citations = toCitations([
    chunk({ chunkId: "c1", title: "Resume" }),
    chunk({ chunkId: "c2", kind: "JOB", title: "Job", meta: { url: "https://example.com/job" } }),
  ]);

  it("turns a marker the model used into a link", () => {
    expect(linkCitations("I ran a platform [S1].", citations)).toBe(
      "I ran a platform [S1](/resume).",
    );
    expect(linkCitations("The role wants Terraform [S2].", citations)).toBe(
      "The role wants Terraform [S2](https://example.com/job).",
    );
  });

  it("removes a marker the model invented", () => {
    // Rendering [S7] as a chip when three sources exist would present a
    // fabricated citation as a real one — worse than no citation.
    expect(linkCitations("I led the migration [S7].", citations)).toBe("I led the migration.");
  });

  it("leaves a marker unlinked when its source has no url", () => {
    const unlinkable = toCitations([chunk({ chunkId: "c3", kind: "JOB", title: "Job", meta: {} })]);
    expect(linkCitations("As described [S1].", unlinkable)).toBe("As described [S1].");
  });

  it("leaves text with no markers alone", () => {
    const text = "Dear hiring manager,\n\nI am writing about the platform role.";
    expect(linkCitations(text, citations)).toBe(text);
  });

  it("handles several markers in one sentence", () => {
    expect(linkCitations("Both [S1] and [S2] matter, unlike [S9].", citations)).toBe(
      "Both [S1](/resume) and [S2](https://example.com/job) matter, unlike.",
    );
  });
});

describe("mergeGroundings", () => {
  const grounding = (chunks: RetrievedChunk[]): Grounding => {
    const citations = toCitations(chunks);
    return {
      chunks,
      citations,
      excerpts: formatExcerpts(chunks, citations),
      tokens: chunks.reduce((total, item) => total + item.tokenCount, 0),
    };
  };

  it("re-labels the combined list S1..Sn", () => {
    const merged = mergeGroundings(
      grounding([chunk({ chunkId: "a", title: "Resume" })]),
      grounding([chunk({ chunkId: "b", kind: "JOB", title: "Job" })]),
    );

    expect(merged.citations.map((citation) => citation.marker)).toEqual(["S1", "S2"]);
    expect(merged.excerpts[1].startsWith("[S2] Job")).toBe(true);
    expect(merged.tokens).toBe(200);
  });

  it("keeps the first occurrence of a chunk both retrievals found", () => {
    const shared = chunk({ chunkId: "shared", title: "Resume" });
    const merged = mergeGroundings(grounding([shared]), grounding([shared]));

    expect(merged.chunks).toHaveLength(1);
    expect(merged.citations).toHaveLength(1);
  });

  it("is empty when everything it was given is empty", () => {
    expect(mergeGroundings(grounding([]), grounding([]))).toEqual({
      excerpts: [],
      citations: [],
      chunks: [],
      tokens: 0,
    });
  });
});
