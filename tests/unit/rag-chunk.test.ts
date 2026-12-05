import { describe, expect, it } from "vitest";

import { CHUNK_DEFAULTS, chunkText, tokenLength } from "@/server/rag/chunk";

/**
 * The chunker.
 *
 * Retrieval quality is decided before any embedding exists, so these are the
 * properties the rest of phase 4 depends on: nothing silently exceeds the
 * window, structure is never cut mid-atom, and every chunk carries enough
 * context to be meaningful on its own.
 */

const resume = `# Hrishikesh Rana

Senior backend engineer.

## Experience

### Acme Corp — Staff Engineer

Led the migration of the billing service from Ruby to Go, cutting p99 latency
from 1.2s to 180ms. Owned the on-call rotation for four services.

Built an event pipeline on Kafka handling 40k messages per second.

### Globex — Senior Engineer

Maintained a Django monolith. Introduced Postgres partitioning for a 400GB
events table.

## Skills

Go, Rust, TypeScript, Postgres, Kafka, Kubernetes, Terraform.
`;

describe("chunkText", () => {
  it("returns nothing for blank input", () => {
    expect(chunkText("")).toEqual([]);
    expect(chunkText("   \n\n  ")).toEqual([]);
  });

  it("numbers chunks from zero with no gaps", () => {
    // `Chunk.position` is half of a @@unique([documentId, position]); a gap or
    // a duplicate would be a constraint violation at index time.
    const chunks = chunkText(resume, { maxTokens: 60 });

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.map((chunk) => chunk.position)).toEqual(
      Array.from({ length: chunks.length }, (_, index) => index),
    );
  });

  it("keeps every chunk inside the window", () => {
    const maxTokens = 80;
    const chunks = chunkText(resume, { maxTokens });

    for (const chunk of chunks) {
      // The merge of a short tail is allowed 30% slack, and nothing else is.
      expect(chunk.tokenCount).toBeLessThanOrEqual(Math.ceil(maxTokens * 1.3));
    }
  });

  it("reports a token count that matches the text it carries", () => {
    for (const chunk of chunkText(resume, { maxTokens: 100 })) {
      // tokenCount is written to the DB and used for quota arithmetic, so a
      // stale count from before the heading prefix was added would mislead.
      expect(chunk.tokenCount).toBe(tokenLength(chunk.text));
    }
  });

  it("carries the heading path so a bullet is attributable", () => {
    const chunks = chunkText(resume, { maxTokens: 60 });

    const kafka = chunks.find((chunk) => chunk.text.includes("40k messages"));
    expect(kafka).toBeDefined();
    // "Built an event pipeline on Kafka" alone says nothing about whose
    // experience it is; the breadcrumb is what makes the embedding useful.
    expect(kafka?.headingPath).toContain("Experience");
    expect(kafka?.headingPath).toContain("Acme Corp — Staff Engineer");
    // This chunk opens with its own heading, so the section name is already in
    // the body and the breadcrumb is not repeated.
    expect(kafka?.text.startsWith("### Acme Corp — Staff Engineer")).toBe(true);
  });

  it("prefixes a continuation chunk with the breadcrumb it would otherwise lose", () => {
    // A narrow window forces a split *inside* a section, so the second chunk
    // starts mid-prose with no heading of its own. Without the prefix its
    // embedding would describe an anonymous paragraph.
    const chunks = chunkText(resume, { maxTokens: 30 });

    const continuation = chunks.find((chunk) => !chunk.text.startsWith("#"));
    expect(continuation).toBeDefined();
    expect(continuation?.text.startsWith(continuation!.headingPath.join(" > "))).toBe(true);
  });

  it("resets deeper headings when a shallower one follows", () => {
    const chunks = chunkText(resume, { maxTokens: 60 });

    const skills = chunks.find((chunk) => chunk.text.includes("Terraform"));
    // "Skills" is an H2, so the H3 employer headings must be out of scope.
    expect(skills?.headingPath).toEqual(["Hrishikesh Rana", "Skills"]);
  });

  it("overlaps consecutive chunks so a boundary fact survives whole", () => {
    const prose = Array.from(
      { length: 12 },
      (_, index) => `Paragraph ${index} describes one distinct responsibility in detail.`,
    ).join("\n\n");

    const chunks = chunkText(prose, { maxTokens: 40, overlapRatio: 0.25 });
    expect(chunks.length).toBeGreaterThan(2);

    const tailOfFirst = chunks[0].text.split("\n\n").at(-1);
    expect(chunks[1].text).toContain(tailOfFirst);
  });

  it("honours overlapRatio: 0", () => {
    const prose = Array.from({ length: 8 }, (_, i) => `Sentence number ${i} here.`).join("\n\n");
    const chunks = chunkText(prose, { maxTokens: 20, overlapRatio: 0 });

    const seen = new Set<string>();
    for (const chunk of chunks) {
      for (const paragraph of chunk.text.split("\n\n")) {
        expect(seen.has(paragraph)).toBe(false);
        seen.add(paragraph);
      }
    }
  });

  it("never splits a fenced code block", () => {
    const withCode = `## Setup

Run the migration:

\`\`\`sql
-- # not a heading
CREATE EXTENSION IF NOT EXISTS vector;
CREATE INDEX chunk_embedding_hnsw_idx
  ON chunk USING hnsw (embedding vector_cosine_ops);
\`\`\`

Then seed the database.
`;

    const chunks = chunkText(withCode, { maxTokens: 40 });
    const fenced = chunks.filter((chunk) => chunk.text.includes("```"));

    for (const chunk of fenced) {
      // Every fence that opens inside a chunk closes inside it.
      expect((chunk.text.match(/```/g) ?? []).length % 2).toBe(0);
    }

    // A `#` inside SQL is a comment, not an H1 — the bug a regex-only
    // splitter has.
    expect(chunks.some((chunk) => chunk.headingPath.includes("not a heading"))).toBe(false);
  });

  it("splits a paragraph that is bigger than the window, by sentence", () => {
    const sentence = "This clause restates the same compliance requirement at length. ";
    const huge = sentence.repeat(40);

    const chunks = chunkText(huge, { maxTokens: 50 });
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.tokenCount).toBeLessThanOrEqual(Math.ceil(50 * 1.3));
      // Sentence-aligned: a cut mid-word is the last resort, not the default.
      expect(chunk.text.trim().endsWith(".")).toBe(true);
    }
  });

  it("splits a single unbroken run of text by token window", () => {
    // No sentence boundaries at all: the fallback path.
    const unbroken = "token ".repeat(500).trim();
    const chunks = chunkText(unbroken, { maxTokens: 60 });

    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) expect(chunk.tokenCount).toBeLessThanOrEqual(80);
    // Nothing is lost: every piece is still "token"s.
    expect(chunks.every((chunk) => /^(token\s*)+$/.test(chunk.text.trim()))).toBe(true);
  });

  it("folds a stub tail into the chunk before it", () => {
    const text = `${"A detailed paragraph about distributed systems work. ".repeat(12)}\n\nOk.`;

    const chunks = chunkText(text, { maxTokens: 120, minTokens: 32 });
    expect(chunks.at(-1)?.text).toContain("Ok.");
    // A three-token chunk would match every query weakly and none strongly.
    expect(chunks.at(-1)?.tokenCount).toBeGreaterThan(3);
  });

  it("treats plain text with no markdown as one section", () => {
    const plain =
      "We are hiring a platform engineer to own our Kubernetes estate. Remote within the EU.";
    const chunks = chunkText(plain);

    expect(chunks).toHaveLength(1);
    expect(chunks[0].headingPath).toEqual([]);
    expect(chunks[0].text).toBe(plain);
  });

  it("defaults to a 400-token window with 15% overlap", () => {
    // These two numbers are load-bearing: bge-m3's context is 8192, and the
    // HNSW index was tuned against chunks of roughly this size.
    expect(CHUNK_DEFAULTS.maxTokens).toBe(400);
    expect(CHUNK_DEFAULTS.overlapRatio).toBeCloseTo(0.15);
  });

  it("normalises CRLF so a Windows-authored resume chunks the same", () => {
    const unix = chunkText(resume, { maxTokens: 100 });
    const windows = chunkText(resume.replace(/\n/g, "\r\n"), { maxTokens: 100 });

    expect(windows.map((chunk) => chunk.text)).toEqual(unix.map((chunk) => chunk.text));
  });
});
